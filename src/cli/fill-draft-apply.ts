import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { loadWordPressCredentials, MissingCredentialsError } from "../security/credentials.js";
import { loadEnvFile } from "../security/load-env.js";
import { fetchPageForEdit, WordPressReadError, wpGetJson } from "../wordpress/rest-read.js";
import { wpPutJson, WordPressWriteError } from "../wordpress/rest-write.js";

const YOAST_TITLE = "_yoast_wpseo_title";
const YOAST_DESCRIPTION = "_yoast_wpseo_metadesc";

type FillDraftPlan = {
  version: 1;
  pageId: number;
  link: string;
  modifiedGmt: string;
  seoTitle: string;
  seoDescription: string;
  pageTitle?: string;
  slug?: string;
  excerpt?: string;
  allowNonEmpty: boolean;
  planHash: string;
};

export type FillDraftApplyOptions = {
  run: string;
  confirm: string;
};

/**
 * Writes the content produced by fill-draft to WordPress, plus the SEO title
 * and description from the Word document (MT: / MD:) into Yoast's fields.
 * Only ever sends `status: "draft"`. Never publishes. Refuses if the page has
 * picked up content or changed status/modified time since the plan was made.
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
  if (page.status !== "draft") {
    process.stderr.write(`Page ${plan.pageId} status is now "${page.status}", not "draft" - refusing to write.\n`);
    return 1;
  }
  if (page.modified_gmt !== plan.modifiedGmt) {
    process.stderr.write(`Page ${plan.pageId} was modified since the plan was made (${plan.modifiedGmt} -> ${page.modified_gmt}). Re-run fill-draft.\n`);
    return 1;
  }

  const yoastMeta: Record<string, string> = {};
  if (plan.seoTitle.trim()) yoastMeta[YOAST_TITLE] = plan.seoTitle.trim();
  if (plan.seoDescription.trim()) yoastMeta[YOAST_DESCRIPTION] = plan.seoDescription.trim();
  const pageFields: Record<string, string> = {};
  if (plan.pageTitle?.trim()) pageFields.title = plan.pageTitle.trim();
  if (plan.slug?.trim()) pageFields.slug = plan.slug.trim().toLowerCase().replace(/\s+/g, "-");
  if (plan.excerpt?.trim()) pageFields.excerpt = plan.excerpt.trim();

  try {
    const result = await wpPutJson<{ id: number; status: string; link: string }>(credentials, `/wp-json/wp/v2/pages/${plan.pageId}`, {
      content: contentHtml,
      status: "draft",
      ...pageFields,
      ...(Object.keys(yoastMeta).length > 0 ? { meta: yoastMeta } : {}),
    });
    process.stdout.write(`Wrote content to page ${result.id}. Status: ${result.status}. Link: ${result.link}\n`);
    if (pageFields.title) process.stdout.write(`Page title (H1): ${pageFields.title}\n`);
    if (pageFields.slug) process.stdout.write(`Slug: ${pageFields.slug}\n`);
    if (pageFields.excerpt) process.stdout.write(`Intro under H1 saved as the page excerpt.\n`);
    process.stdout.write(await yoastWriteReport(credentials, plan.pageId, yoastMeta, plan));
    return 0;
  } catch (error) {
    if (error instanceof WordPressWriteError) {
      process.stderr.write(`${error.message}\n`);
      return 1;
    }
    throw error;
  }
}

async function yoastWriteReport(
  credentials: Parameters<typeof wpGetJson>[0],
  pageId: number,
  sent: Record<string, string>,
  plan: FillDraftPlan,
): Promise<string> {
  if (Object.keys(sent).length === 0) {
    return "Yoast fields were left unchanged because the document has no SEO title or description.\n";
  }
  try {
    const saved = await wpGetJson<{ meta?: Record<string, unknown> }>(credentials, `/wp-json/wp/v2/pages/${pageId}?context=edit`);
    const meta = saved.meta ?? {};
    const titleSaved = !(YOAST_TITLE in sent) || meta[YOAST_TITLE] === sent[YOAST_TITLE];
    const descriptionSaved = !(YOAST_DESCRIPTION in sent) || meta[YOAST_DESCRIPTION] === sent[YOAST_DESCRIPTION];
    if (titleSaved && descriptionSaved) {
      return `Yoast SEO title: ${plan.seoTitle}\nYoast SEO description: ${plan.seoDescription}\n`;
    }
  } catch (error) {
    if (!(error instanceof WordPressReadError)) throw error;
  }
  return (
    "Content was written, but Yoast did not keep the SEO fields. On pages WordPress ignores these keys until they are registered for the REST API.\n" +
    `  SEO title: ${plan.seoTitle}\n  SEO description: ${plan.seoDescription}\n`
  );
}
