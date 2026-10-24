import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parseDocx } from "../docx/parse.js";
import type { ArticleIR } from "../model/article-ir.js";
import { plainText } from "../model/article-ir.js";
import { ImportValidationError } from "../model/validation.js";
import { renderInspectReport } from "../report/render-report.js";
import { loadWordPressCredentials, MissingCredentialsError } from "../security/credentials.js";
import { loadEnvFile } from "../security/load-env.js";
import { buildCoreContentHtml, welcomeFieldText, type AcfFaqFieldKeys, type WrapperBlocks } from "../transform/serialize-core-content.js";
import { THEME_FAQ_KEYS, themePreset } from "../theme/presets.js";
import { fetchPageForEdit, parseTargetPageId, WordPressReadError } from "../wordpress/rest-read.js";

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

function welcomeText(ir: ArticleIR): string {
  return welcomeFieldText([ir.welcome.paragraph, ...(ir.welcome.following ?? [])]);
}

function faqKeysLine(ir: ArticleIR, keys: AcfFaqFieldKeys | undefined): string {
  if (!ir.faq || !keys) return "";
  return `FAQ keys    : repeater=${keys.repeater} question=${keys.question} answer=${keys.answer}\n`;
}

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
  docx?: string;
  ir?: string;
  target: string;
  out: string;
  force?: boolean;
  containerBlock?: string;
  sectionBlock?: string;
  acfFaqRepeaterKey?: string;
  acfFaqQuestionKey?: string;
  acfFaqAnswerKey?: string;
  theme?: string;
  mediaBlock?: string;
  mediaSections?: number[];
};

export class FillDraftSourceError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FillDraftSourceError";
  }
}

function assertArticleIr(value: unknown): ArticleIR {
  if (!value || typeof value !== "object") throw new FillDraftSourceError("article-ir.json must be an object.");
  const ir = value as ArticleIR;
  if (!ir.seo || typeof ir.seo.title !== "string" || typeof ir.seo.description !== "string") {
    throw new FillDraftSourceError("article-ir.json is missing seo.title or seo.description.");
  }
  if (!ir.welcome || !Array.isArray(ir.sections) || !ir.source) {
    throw new FillDraftSourceError("article-ir.json is missing welcome, sections, or source.");
  }
  return ir;
}

/** Loads either a DOCX (parsed) or a ready article-ir.json. Exactly one of the two paths must be set. */
export async function loadFillDraftArticle(options: { docx?: string; ir?: string }): Promise<ArticleIR> {
  if (Boolean(options.docx) === Boolean(options.ir)) {
    throw new FillDraftSourceError("Pass exactly one of --docx or --ir.");
  }
  if (options.ir) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(await readFile(options.ir, "utf8")) as unknown;
    } catch (error) {
      const message = error instanceof SyntaxError ? error.message : `Cannot read ${options.ir}`;
      throw new FillDraftSourceError(`article-ir.json is not valid JSON: ${message}`);
    }
    return assertArticleIr(parsed);
  }
  return parseDocx(options.docx!, await readFile(options.docx!));
}

export async function runFillDraftPlan(options: FillDraftPlanOptions): Promise<number> {
  loadEnvFile();

  let ir;
  try {
    ir = await loadFillDraftArticle(options);
  } catch (error) {
    if (error instanceof ImportValidationError) {
      process.stderr.write(`FAIL parsing DOCX: ${error.code}\n${error.message}\n`);
      return 1;
    }
    if (error instanceof FillDraftSourceError) {
      process.stderr.write(`${error.message}\n`);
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

  const preset = themePreset(options.theme);
  if (options.theme?.trim() && !preset) {
    process.stderr.write(`Unknown theme "${options.theme}". Use tc-review or jupiter.\n`);
    return 1;
  }

  const acfFaqKeys = [options.acfFaqRepeaterKey, options.acfFaqQuestionKey, options.acfFaqAnswerKey];
  const acfFaqKeysGiven = acfFaqKeys.filter((value) => value !== undefined).length;
  const wrapperBlocks: WrapperBlocks | undefined = preset
    ? { container: preset.container, section: preset.section }
    : { container: options.containerBlock, section: options.sectionBlock };
  const acfFaqFields: AcfFaqFieldKeys | undefined = preset
    ? undefined
    : acfFaqKeysGiven === 3
      ? { repeater: options.acfFaqRepeaterKey!, question: options.acfFaqQuestionKey!, answer: options.acfFaqAnswerKey! }
      : undefined;

  if (!preset) {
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
    if (acfFaqKeysGiven > 0 && acfFaqKeysGiven < 3) {
      process.stderr.write(
        `--acf-faq-repeater-key, --acf-faq-question-key and --acf-faq-answer-key must all be passed together (or none at all).\n`,
      );
      return 1;
    }
  }

  const customMedia = options.mediaBlock === "jupiter" || options.mediaBlock === "tc-review" ? options.mediaBlock : undefined;
  const mediaMarkup = preset?.faqMarkup ?? customMedia;
  if (options.mediaSections?.some((index) => index >= 0) && !mediaMarkup) {
    process.stderr.write("A media block needs markup from tc-review or jupiter.\n");
    return 1;
  }

  const contentHtml = buildCoreContentHtml(ir, {
    acfFaqFields,
    wrapperBlocks,
    faqMarkup: preset?.faqMarkup,
    mediaMarkup,
    mediaSections: options.mediaSections,
  });
  const plan = {
    version: 1 as const,
    pageId,
    link: page.link,
    modifiedGmt: page.modified_gmt,
    seoTitle: ir.seo.title,
    seoDescription: ir.seo.description,
    welcomeTitle: plainText(ir.welcome.title).trim(),
    welcomeText: welcomeText(ir),
    slug: ir.seo.slug?.trim() ?? "",
    allowNonEmpty: Boolean(options.force),
  };
  const planHash = createHash("sha256").update(JSON.stringify(plan)).update(contentHtml).digest("hex");

  const wrapperBlocksSummary =
    wrapperBlocks.container || wrapperBlocks.section
      ? `container=${wrapperBlocks.container ?? "none"}, section=${wrapperBlocks.section ?? "none"}`
      : "none - flat plain core blocks (no wrapper block given for this run)";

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
    `Welcome title: ${plainText(ir.welcome.title).trim()}\n` +
    `Welcome text: ${welcomeText(ir)}\n` +
    `Slug        : ${ir.seo.slug?.trim() || "(unchanged)"}\n` +
    `SEO title (Yoast): ${ir.seo.title}\n` +
    `SEO description (Yoast): ${ir.seo.description}\n\n` +
    `${wrapperBlocks.container || wrapperBlocks.section
      ? "Content will be written inside the wrapper blocks below. Text inside them stays core heading, paragraph, list, and table blocks.\n"
      : "Content will be written as plain core Gutenberg blocks (heading/paragraph/list/table).\n"}` +
    `Wrapper blocks : ${wrapperBlocksSummary}\n` +
    `FAQ block   : ${preset ? `theme ${preset.id}` : acfFaqFields ? "real acf/faq (field keys given for this run)" : "fallback Section (no acf/faq field keys given for this run)"}\n` +
    `${faqKeysLine(ir, preset ? THEME_FAQ_KEYS[preset.faqMarkup] : acfFaqFields)}` +
    `Status will stay "draft". The page is not published.\n` +
    `Zero WordPress writes were made.\n`;
  await writeFile(join(options.out, "fill-draft-report.txt"), report, "utf8");

  process.stdout.write(report);
  process.stdout.write(`Wrote fill-draft artifacts to ${options.out}\n`);
  return 0;
}
