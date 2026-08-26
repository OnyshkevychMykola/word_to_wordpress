import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parseDocx } from "../docx/parse.js";
import { ImportValidationError } from "../model/validation.js";
import { renderInspectReport } from "../report/render-report.js";
import { loadWordPressCredentials, MissingCredentialsError } from "../security/credentials.js";
import { loadEnvFile } from "../security/load-env.js";
import { buildCoreContentHtml, type AcfFaqFieldKeys } from "../transform/serialize-core-content.js";
import { fetchPageForEdit, parseTargetPageId, WordPressReadError } from "../wordpress/rest-read.js";

/**
 * acf/faq repeater field keys, verified per-site (see serialize-core-content.ts
 * for how). Only ever applied to the exact host they were captured from - any
 * other target falls back to the safe, plain, fully-editable Section rendering
 * for its FAQ rather than guessing a schema that would look right on save but
 * show empty in the ACF sidebar.
 */
const VERIFIED_ACF_FAQ_FIELDS: Record<string, AcfFaqFieldKeys> = {
  "fast-withdrawal-casino-nz.co.nz": {
    repeater: "field_68e275671ab90",
    question: "field_68e275771ab91",
    answer: "field_68e2757f1ab92",
  },
};

/**
 * Plans a content-only fill for a page whose current content is empty
 * (typically a brand-new draft). Unlike `dry-run`, this never assumes an
 * existing managed region or ACF/media-block anchor - it renders the DOCX as
 * plain core Gutenberg blocks and refuses outright if the target already has
 * content, so it can never clobber a real page. No WordPress writes happen
 * here; `fill-draft-apply` performs the actual write against the plan hash
 * produced below.
 */
export type FillDraftPlanOptions = {
  docx: string;
  target: string;
  out: string;
  force?: boolean;
};

export async function runFillDraftPlan(options: FillDraftPlanOptions): Promise<number> {
  loadEnvFile();

  const buffer = await readFile(options.docx);
  let ir;
  try {
    ir = await parseDocx(options.docx, buffer);
  } catch (error) {
    if (error instanceof ImportValidationError) {
      process.stderr.write(`FAIL parsing DOCX: ${error.code}\n${error.message}\n`);
      return 1;
    }
    throw error;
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

  const pageId = parseTargetPageId(options.target);
  let page;
  try {
    page = await fetchPageForEdit(credentials, pageId);
  } catch (error) {
    if (error instanceof WordPressReadError) {
      process.stderr.write(`${error.message}\n`);
      return 1;
    }
    throw error;
  }

  const currentContent = page.content.raw ?? "";
  if (currentContent.trim() !== "" && !options.force) {
    process.stderr.write(
      `Target page ${pageId} already has content (${currentContent.length} chars). fill-draft only targets empty pages ` +
        `- use dry-run/apply for pages with existing content to merge into, or pass --force to overwrite (still draft-only).\n`,
    );
    return 1;
  }
  if (page.status !== "draft") {
    process.stderr.write(`Target page ${pageId} has status "${page.status}", not "draft". fill-draft only targets draft pages.\n`);
    return 1;
  }

  const acfFaqFields = VERIFIED_ACF_FAQ_FIELDS[new URL(page.link).host];
  const contentHtml = buildCoreContentHtml(ir, { acfFaqFields });
  const plan = {
    version: 1 as const,
    pageId,
    link: page.link,
    modifiedGmt: page.modified_gmt,
    seoTitle: ir.seo.title,
    seoDescription: ir.seo.description,
    allowNonEmpty: Boolean(options.force),
  };
  const planHash = createHash("sha256").update(JSON.stringify(plan)).update(contentHtml).digest("hex");

  await mkdir(options.out, { recursive: true });
  await writeFile(join(options.out, "article-ir.json"), JSON.stringify(ir, null, 2), "utf8");
  await writeFile(join(options.out, "content.html"), contentHtml, "utf8");
  await writeFile(join(options.out, "fill-draft-plan.json"), JSON.stringify({ ...plan, planHash }, null, 2), "utf8");

  const report =
    `${renderInspectReport(ir)}\n\n` +
    `=== fill-draft plan (no writes) ===\n\n` +
    `Target      : page ${pageId} [${page.status}]\n` +
    `URL         : ${page.link}\n` +
    `Plan hash   : ${planHash}\n\n` +
    `SEO title (not written, no verified meta path): ${ir.seo.title}\n` +
    `SEO description (not written, no verified meta path): ${ir.seo.description}\n\n` +
    `Content will be written as plain core Gutenberg blocks (heading/paragraph/list/table).\n` +
    `FAQ block   : ${acfFaqFields ? "real acf/faq (verified field keys for this host)" : "fallback Section (no verified acf/faq field keys for this host)"}\n` +
    `Status will remain "draft" - fill-draft-apply never publishes.\n` +
    `Zero WordPress writes were made.\n`;
  await writeFile(join(options.out, "fill-draft-report.txt"), report, "utf8");

  process.stdout.write(report);
  process.stdout.write(`Wrote fill-draft artifacts to ${options.out}\n`);
  return 0;
}
