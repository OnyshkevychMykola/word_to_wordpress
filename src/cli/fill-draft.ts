import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parseDocx } from "../docx/parse.js";
import { ImportValidationError } from "../model/validation.js";
import { renderInspectReport } from "../report/render-report.js";
import { loadWordPressCredentials, MissingCredentialsError } from "../security/credentials.js";
import { loadEnvFile } from "../security/load-env.js";
import { buildCoreContentHtml, type AcfFaqFieldKeys, type WrapperBlocks } from "../transform/serialize-core-content.js";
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
 * Container/Section wrapper block names, verified per-site the same way as
 * VERIFIED_ACF_FAQ_FIELDS above - captured from that site's own real page,
 * never guessed. A site not listed here gets flat plain core blocks by
 * default (see serialize-core-content.ts), which is always safe since every
 * WordPress install supports core blocks. `--container-block`/`--section-block`
 * let a caller opt a not-yet-hardcoded site into wrapper blocks at the CLI
 * without a code change, once those two names have been verified against
 * that site's own real page - never guess them from the editor's UI label.
 * The two are independent: pass only `--section-block` for a site that wants
 * each section wrapped but no single outer container, or only
 * `--container-block` for the reverse.
 */
const VERIFIED_WRAPPER_BLOCKS: Record<string, WrapperBlocks> = {
  "fast-withdrawal-casino-nz.co.nz": {
    container: "hc/container",
    section: "hc/alternate-group-section",
  },
  "nv-casino-online-it.com": {
    section: "hb/g-section",
  },
};

/**
 * A real WordPress block name has the shape "namespace/block-name" (e.g.
 * "hc/container", "acf/faq") - it is registered server-side and is NOT the
 * same thing as the CSS class Gutenberg's default save() puts on the
 * wrapper element (`wp-block-<namespace>-<block-name>`). Pasting that class
 * back in as if it were the block name produces a bogus block comment like
 * `<!-- wp:core/wp-block-hb-g-section -->`, which WordPress then correctly
 * refuses as an unsupported block - but only after a write, deep in the
 * editor UI, far from the actual mistake. Catching the shape here, at the
 * CLI/GUI boundary, turns that into an immediate, actionable error.
 */
const BLOCK_NAME_PATTERN = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*\/[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;

function blockNameError(fieldName: string, value: string): string | null {
  if (BLOCK_NAME_PATTERN.test(value)) return null;
  if (value.includes("wp-block-")) {
    return (
      `${fieldName} "${value}" looks like a CSS class, not a block name - "wp-block-..." is what Gutenberg puts on the ` +
      `wrapper element, it isn't the registered block name. A block name has the shape "namespace/block-name" (e.g. ` +
      `"hc/container"); find the real one in an existing page's raw saved content (a "<!-- wp:namespace/block-name -->" ` +
      `comment, e.g. via the REST API with ?context=edit), never from a CSS class or the editor's UI label.`
    );
  }
  return (
    `${fieldName} "${value}" doesn't look like a valid block name. Expected the shape "namespace/block-name" (e.g. ` +
    `"hc/container"), verified from an existing page's raw saved content - never guessed from a UI label.`
  );
}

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
  containerBlock?: string;
  sectionBlock?: string;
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

  for (const [fieldName, value] of [
    ["--container-block", options.containerBlock],
    ["--section-block", options.sectionBlock],
  ] as const) {
    const error = value !== undefined ? blockNameError(fieldName, value) : null;
    if (error) {
      process.stderr.write(`${error}\n`);
      return 1;
    }
  }

  const host = new URL(page.link).host;
  const acfFaqFields = VERIFIED_ACF_FAQ_FIELDS[host];
  const verifiedWrapperBlocks = VERIFIED_WRAPPER_BLOCKS[host];
  const wrapperBlocks: WrapperBlocks | undefined = {
    container: options.containerBlock ?? verifiedWrapperBlocks?.container,
    section: options.sectionBlock ?? verifiedWrapperBlocks?.section,
  };
  const contentHtml = buildCoreContentHtml(ir, { acfFaqFields, wrapperBlocks });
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

  const wrapperBlocksSummary =
    wrapperBlocks.container || wrapperBlocks.section
      ? `container=${wrapperBlocks.container ?? "none"}, section=${wrapperBlocks.section ?? "none"}`
      : "none - flat plain core blocks (no wrapper block verified/given for this host)";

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
    `Wrapper blocks : ${wrapperBlocksSummary}\n` +
    `FAQ block   : ${acfFaqFields ? "real acf/faq (verified field keys for this host)" : "fallback Section (no verified acf/faq field keys for this host)"}\n` +
    `Status will remain "draft" - fill-draft-apply never publishes.\n` +
    `Zero WordPress writes were made.\n`;
  await writeFile(join(options.out, "fill-draft-report.txt"), report, "utf8");

  process.stdout.write(report);
  process.stdout.write(`Wrote fill-draft artifacts to ${options.out}\n`);
  return 0;
}
