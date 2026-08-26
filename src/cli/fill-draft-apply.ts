import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { loadWordPressCredentials, MissingCredentialsError } from "../security/credentials.js";
import { loadEnvFile } from "../security/load-env.js";
import { fetchPageForEdit, WordPressReadError } from "../wordpress/rest-read.js";
import { wpPutJson, WordPressWriteError } from "../wordpress/rest-write.js";

type FillDraftPlan = {
  version: 1;
  pageId: number;
  link: string;
  modifiedGmt: string;
  seoTitle: string;
  seoDescription: string;
  allowNonEmpty: boolean;
  planHash: string;
};

export type FillDraftApplyOptions = {
  run: string;
  confirm: string;
};

/**
 * Writes the content produced by fill-draft to WordPress. Only ever sends
 * `content` and an explicit `status: "draft"` - it never touches ACF/Yoast
 * meta (no verified write path exists for those on this site) and never
 * publishes. Refuses if the page has picked up content or changed status/
 * modified time since the plan was made, since the whole safety model here
 * is "only ever fill a page that is still empty".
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

  try {
    const result = await wpPutJson<{ id: number; status: string; modified_gmt: string; link: string }>(
      credentials,
      `/wp-json/wp/v2/pages/${plan.pageId}`,
      { content: contentHtml, status: "draft" },
    );
    process.stdout.write(`Wrote content to page ${result.id}. Status: ${result.status}. Link: ${result.link}\n`);
    process.stdout.write(`SEO title/description were NOT written (no verified meta path) - set manually if needed:\n`);
    process.stdout.write(`  SEO title: ${plan.seoTitle}\n  SEO description: ${plan.seoDescription}\n`);
    return 0;
  } catch (error) {
    if (error instanceof WordPressWriteError) {
      process.stderr.write(`${error.message}\n`);
      return 1;
    }
    throw error;
  }
}
