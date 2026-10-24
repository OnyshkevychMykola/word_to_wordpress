import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { loadWordPressCredentials, MissingCredentialsError } from "../security/credentials.js";
import { loadEnvFile } from "../security/load-env.js";
import type { ArticleIR, ContentNode } from "../model/article-ir.js";
import { welcomeContentHtml } from "../transform/serialize-core-content.js";
import { fetchPageForEdit, WordPressReadError, wpGetJson } from "../wordpress/rest-read.js";
import { wpPostJson, wpPutJson, WordPressWriteError } from "../wordpress/rest-write.js";
import { welcomeAcfWrite } from "../wordpress/welcome-acf.js";
import { yoastResultMatches, type YoastBulkResponse } from "../wordpress/yoast-bulk.js";

type FillDraftPlan = {
  version: 1;
  pageId: number;
  link: string;
  modifiedGmt: string;
  seoTitle: string;
  seoDescription: string;
  welcomeTitle?: string;
  welcomeText?: string;
  slug?: string;
  allowNonEmpty: boolean;
  planHash: string;
};

export type FillDraftApplyOptions = {
  run: string;
  confirm: string;
};

/**
 * Writes the planned content to WordPress. H1 and the text under it go to the
 * Welcome Section ACF fields, not the page title or excerpt. MT:/MD: go to
 * Yoast through its own endpoint. A draft stays a draft. A published page is
 * updated without changing its status.
 */
export async function runFillDraftApply(options: FillDraftApplyOptions): Promise<number> {
  loadEnvFile();

  let plan: FillDraftPlan;
  let contentHtml: string;
  try {
    plan = JSON.parse(await readFile(join(options.run, "fill-draft-plan.json"), "utf8")) as FillDraftPlan;
    contentHtml = await readFile(join(options.run, "content.html"), "utf8");
  } catch (error) {
    process.stderr.write(`Could not read fill-draft artifacts from ${options.run}: ${error instanceof Error ? error.message : String(error)}\n`);
    return 1;
  }

  if (plan.planHash !== options.confirm) {
    process.stderr.write(`Confirm hash does not match the plan hash in ${options.run}/fill-draft-plan.json. Refusing to write.\n`);
    return 1;
  }

  let credentials;
  try {
    credentials = loadWordPressCredentials();
  } catch (error) {
    if (error instanceof MissingCredentialsError) {
      process.stderr.write(`${error.message}\n`);
      return 1;
    }
    throw error;
  }

  let page;
  try {
    page = await fetchPageForEdit(credentials, plan.pageId);
  } catch (error) {
    if (error instanceof WordPressReadError) {
      process.stderr.write(`${error.message}\n`);
      return 1;
    }
    throw error;
  }

  if ((page.content.raw ?? "").trim() !== "" && !plan.allowNonEmpty) {
    process.stderr.write(`Page ${plan.pageId} already has content now - refusing to overwrite. Re-run fill-draft to see the current state.\n`);
    return 1;
  }
  if (page.status !== "draft" && page.status !== "publish") {
    process.stderr.write(`Page ${plan.pageId} status is "${page.status}", not "draft" or "publish" - refusing to write.\n`);
    return 1;
  }
  if (!plan.allowNonEmpty && page.modified_gmt !== plan.modifiedGmt) {
    process.stderr.write(`Page ${plan.pageId} was modified since the plan was made (${plan.modifiedGmt} -> ${page.modified_gmt}). Re-run fill-draft.\n`);
    return 1;
  }

  const pageFields: Record<string, string> = {};
  if (plan.slug?.trim()) pageFields.slug = plan.slug.trim().toLowerCase().replace(/\s+/g, "-");
  const welcome = welcomeAcfWrite(page.acf, plan.welcomeTitle ?? "", plan.welcomeText ?? "");
  let welcomeNote = "";
  if (!("payload" in welcome)) {
    const prefix = welcomeContentHtml(plan.welcomeTitle ?? "", await welcomeNodes(options.run));
    if (prefix.trim()) {
      contentHtml = `${prefix}\n\n${contentHtml}`;
      welcomeNote = "Welcome Section is not available over REST, so the H1 and the text under it were written at the start of the page content.\n";
    }
  }
  const body: Record<string, unknown> = { content: contentHtml, ...pageFields };
  if (page.status === "draft") body.status = "draft";
  if ("payload" in welcome) body.acf = welcome.payload;
  const yoastMeta: Record<string, string> = {};
  if (plan.seoTitle.trim()) yoastMeta._yoast_wpseo_title = plan.seoTitle.trim();
  if (plan.seoDescription.trim()) yoastMeta._yoast_wpseo_metadesc = plan.seoDescription.trim();
  if (Object.keys(yoastMeta).length > 0) body.meta = yoastMeta;

  try {
    const result = await wpPutJson<{ id: number; status: string; link: string }>(
      credentials,
      `/wp-json/wp/v2/pages/${plan.pageId}`,
      body,
    );
    process.stdout.write(`Wrote content to page ${result.id}. Status: ${result.status}. Link: ${result.link}\n`);
    if (pageFields.slug) process.stdout.write(`Slug: ${pageFields.slug}\n`);
    process.stdout.write(welcomeNote || (await welcomeReport(credentials, plan.pageId, welcome)));
    process.stdout.write(await yoastWriteReport(credentials, plan));
    return 0;
  } catch (error) {
    if (error instanceof WordPressWriteError) {
      process.stderr.write(`${error.message}\n`);
      return 1;
    }
    throw error;
  }
}

async function welcomeNodes(run: string): Promise<ContentNode[]> {
  try {
    const ir = JSON.parse(await readFile(join(run, "article-ir.json"), "utf8")) as ArticleIR;
    return [ir.welcome.paragraph, ...(ir.welcome.following ?? [])];
  } catch {
    return [];
  }
}

async function welcomeReport(
  credentials: Parameters<typeof wpGetJson>[0],
  pageId: number,
  welcome: ReturnType<typeof welcomeAcfWrite>,
): Promise<string> {
  if (!("payload" in welcome)) return welcome.message;
  try {
    const savedPage = await wpGetJson<{ acf?: unknown }>(credentials, `/wp-json/wp/v2/pages/${pageId}?context=edit`);
    const saved = savedPage.acf && typeof savedPage.acf === "object" && !Array.isArray(savedPage.acf) ? (savedPage.acf as Record<string, unknown>) : {};
    const mismatch = Object.entries(welcome.payload).filter(([key, value]) => String(saved[key] ?? "") !== value);
    if (mismatch.length === 0) {
      return Object.entries(welcome.payload)
        .map(([key, value]) => `Welcome ${key}: ${value}\n`)
        .join("");
    }
    return (
      "Content was written, but the Welcome Section fields did not keep the sent values.\n" +
      mismatch.map(([key, value]) => `  ${key}: ${value}\n`).join("")
    );
  } catch (error) {
    if (!(error instanceof WordPressReadError)) throw error;
    return "Content was written, but the Welcome Section fields could not be read back.\n";
  }
}

async function yoastWriteReport(credentials: Parameters<typeof wpGetJson>[0], plan: FillDraftPlan): Promise<string> {
  const item: { id: number; seo_title?: string; meta_description?: string } = { id: plan.pageId };
  if (plan.seoTitle.trim()) item.seo_title = plan.seoTitle.trim();
  if (plan.seoDescription.trim()) item.meta_description = plan.seoDescription.trim();
  if (!item.seo_title && !item.meta_description) {
    return "Yoast fields were left unchanged because the document has no SEO title or description.\n";
  }
  // The content save rebuilds Yoast's index on shutdown and can put the empty
  // fields back. Write the tags after that rebuild, and repeat once if the
  // rendered values are still empty.
  await delay(1500);
  let saved: YoastBulkResponse | undefined;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      saved = await wpPostJson<YoastBulkResponse>(credentials, "/wp-json/yoast/v1/bulk_editor/update_search", { items: [item] });
    } catch (error) {
      if (!(error instanceof WordPressWriteError)) throw error;
      saved = undefined;
    }
    if (saved && yoastResultMatches(saved, plan.seoTitle, plan.seoDescription)) {
      return `Yoast SEO title: ${plan.seoTitle}\nYoast SEO description: ${plan.seoDescription}\n`;
    }
    if (attempt === 0) await delay(1500);
  }
  return (
    "Content was written, but Yoast did not keep the SEO fields.\n" +
    `  SEO title: ${plan.seoTitle}\n  SEO description: ${plan.seoDescription}\n`
  );
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
