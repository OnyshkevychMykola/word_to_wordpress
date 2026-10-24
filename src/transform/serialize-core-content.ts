import type { ArticleIR, ContentNode, InlineText, SectionNode, TableNode } from "../model/article-ir.js";
import { plainText } from "../model/article-ir.js";
import { THEME_FAQ_KEYS, type ThemeId } from "../theme/presets.js";

/**
 * Renders an ArticleIR using plain core Gutenberg blocks (heading/paragraph/
 * list/table). If the caller supplies `wrapperBlocks.section` (a section
 * block name verified against that specific target site's own real page,
 * per FR-013: never derive block names from UI labels or guesses), each
 * top-level section and the FAQ is additionally wrapped in that block,
 * matching how that site's editor expects sections to be separate,
 * independently editable blocks - not one flat run of headings and
 * paragraphs. If `wrapperBlocks.container` is also supplied, the whole page
 * is further wrapped in that one outer block. The two are independent: some
 * sites want both, some want only a per-section wrapper with no outer
 * container. Without a given field, that level of wrapping is just omitted
 * (flat plain core blocks), since a block name verified on one site is not
 * registered - and will trip WordPress's "unsupported block" warning - on
 * any other site. Used by fill-draft, which only targets empty or
 * previously-generated draft pages, so there is nothing else to merge.
 */

export type WrapperBlocks = { container?: string; section?: string };

const FAQ_BLOCK = "acf/faq";

function esc(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function inlineHtml(runs: InlineText[], boldTag: "b" | "strong" = "strong"): string {
  return runs
    .map((run) => {
      let html = esc(run.text);
      for (const mark of run.marks) {
        if (mark.type === "strong") html = `<${boldTag}>${html}</${boldTag}>`;
        else if (mark.type === "emphasis") html = `<em>${html}</em>`;
        else html = `<a href="${esc(mark.href)}">${html}</a>`;
      }
      return html;
    })
    .join("");
}

function open(name: string, attrs?: Record<string, unknown>): string {
  return attrs ? `<!-- wp:${name} ${JSON.stringify(attrs)} -->\n` : `<!-- wp:${name} -->\n`;
}

function close(name: string): string {
  return `<!-- /wp:${name} -->`;
}

function heading(level: number, text: string): string {
  const l = Math.min(6, Math.max(2, level));
  return `${open("heading", { level: l })}<h${l} class="wp-block-heading">${esc(text)}</h${l}>\n${close("heading")}`;
}

function paragraph(html: string): string {
  return `${open("paragraph")}<p class="wp-block-paragraph">${html}</p>\n${close("paragraph")}`;
}

function codedParagraph(runs: InlineText[]): string {
  return inlineHtml(runs, "b").replace(/\s*\n+\s*/g, "</p><p>").trim();
}

/** Text under the H1 for the Welcome field: paragraph breaks as </p><p>, bold as <b>. */
export function welcomeFieldText(nodes: ContentNode[]): string {
  return nodes
    .filter((node) => node.type === "paragraph")
    .map((node) => codedParagraph(node.content))
    .filter((text) => text.length > 0)
    .join("</p><p>");
}

/**
 * H1 plus the text under it, when the Welcome Section cannot be written.
 * A Custom HTML block keeps </p><p> and <b> in the saved source. A core
 * paragraph block rewrites that markup and drops the tags.
 */
export function welcomeContentHtml(title: string, nodes: ContentNode[]): string {
  const raw: string[] = [];
  if (title.trim()) raw.push(`<h1>${esc(title.trim())}</h1>`);
  const text = welcomeFieldText(nodes);
  if (text) raw.push(text);
  const blocks: string[] = [];
  if (raw.length > 0) blocks.push(`${open("html")}${raw.join("\n")}\n${close("html")}`);
  for (const node of nodes) {
    if (node.type !== "paragraph") blocks.push(contentNodeHtml(node));
  }
  return blocks.join("\n\n");
}

/**
 * Matches core/table's real save() output: rows are grouped into <thead>/
 * <tbody>/<tfoot> sections (header cells as <th>, others as <td>) - a plain
 * flat run of <tr> with no section wrappers parses back with zero head/body
 * rows and trips Gutenberg's "unexpected or invalid content" block-validity
 * check, even though the HTML renders fine on the front end.
 */
function tableSectionsHtml(node: TableNode): string {
  const headerRows = node.rows.slice(0, node.headerRows);
  const bodyRows = node.rows.slice(node.headerRows);
  const rowHtml = (row: TableNode["rows"][number], cellTag: "th" | "td") =>
    `<tr>${row.map((cell) => `<${cellTag}>${inlineHtml(cell.content)}</${cellTag}>`).join("")}</tr>`;
  const thead = headerRows.length ? `<thead>${headerRows.map((row) => rowHtml(row, "th")).join("")}</thead>` : "";
  const tbody = bodyRows.length ? `<tbody>${bodyRows.map((row) => rowHtml(row, "td")).join("")}</tbody>` : "";
  return `${thead}${tbody}`;
}

function contentNodeHtml(node: ContentNode): string {
  if (node.type === "paragraph") return paragraph(inlineHtml(node.content));
  if (node.type === "list") {
    const tag = node.ordered ? "ol" : "ul";
    const attrs = node.ordered ? { ordered: true } : undefined;
    const items = node.items.map((item) => `${open("list-item")}<li>${inlineHtml(item.content)}</li>\n${close("list-item")}`).join("\n\n");
    return `${open("list", attrs)}<${tag} class="wp-block-list">${items}</${tag}>\n${close("list")}`;
  }
  return `${open("table")}<figure class="wp-block-table"><table>${tableSectionsHtml(node)}</table></figure>\n${close("table")}`;
}

/** Byte-for-byte matches the real hc/* save markup: no blank line right inside the wrapper tag, one blank line between sibling blocks. */
function wrapInTag(blockName: string, tag: string, children: string[]): string {
  const className = `wp-block-${blockName.replace("/", "-")}`;
  const inner = children.map((c) => c.trim()).join("\n\n");
  return `${open(blockName)}<${tag} class="${className}">${inner}</${tag}>\n${close(blockName)}`;
}

/** Flattens siblings with no wrapper block - used whenever no verified wrapperBlocks exist for the target site. */
function joinFlat(children: string[]): string {
  return children.map((c) => c.trim()).join("\n\n");
}

function wrapSection(children: string[], wrapperBlocks?: WrapperBlocks): string {
  return wrapperBlocks?.section ? wrapInTag(wrapperBlocks.section, "section", children) : joinFlat(children);
}

function wrapContainer(children: string[], wrapperBlocks?: WrapperBlocks): string {
  return wrapperBlocks?.container ? wrapInTag(wrapperBlocks.container, "div", children) : joinFlat(children);
}

function sectionChildren(section: SectionNode, wrapperBlocks?: WrapperBlocks, mediaKind?: ThemeId): string[] {
  const title = plainText(section.title).trim();
  if (!mediaKind) {
    const items = [heading(section.level, title), ...section.directContent.map(contentNodeHtml)];
    for (const child of section.children) items.push(wrapSection(sectionChildren(child, wrapperBlocks), wrapperBlocks));
    return items;
  }
  const lead: ContentNode[] = [];
  const rest: ContentNode[] = [];
  let stopped = false;
  for (const node of section.directContent) {
    if (!stopped && node.type === "table") stopped = true;
    (stopped ? rest : lead).push(node);
  }
  const items = [mediaBlockHtml(mediaKind, title, lead), ...rest.map(contentNodeHtml)];
  for (const child of section.children) items.push(wrapSection(sectionChildren(child, wrapperBlocks), wrapperBlocks));
  return items;
}

function mediaInnerBlocks(nodes: ContentNode[]): string {
  return nodes
    .map((node) => {
      if (node.type === "paragraph") return `${open("paragraph")}<p>${inlineHtml(node.content)}</p>\n${close("paragraph")}`;
      if (node.type === "list") return contentNodeHtml(node);
      return "";
    })
    .filter((block) => block.length > 0)
    .join("");
}

/** Saved shape from the Jupiter editor: acf/media-block, content position middle, paragraphs as inner blocks. */
function jupiterMediaBlock(title: string, nodes: ContentNode[]): string {
  const attrs = {
    name: "acf/media-block",
    data: {
      field_651e4b43c98bb: title,
      field_651e4c665f395: "2",
      field_64c2562aa5b99: "",
      field_651ff7a670f60: {
        field_64c2562aa5c0e: "middle",
        field_64c2562aa5c47: "left",
        field_64c2562aa5c82: "40",
        field_651e9502ebc9a: "",
        field_651ff7fa70f61: "",
      },
    },
    mode: "preview",
  };
  return `${open("acf/media-block", attrs)}${mediaInnerBlocks(nodes)}${close("acf/media-block")}`;
}

/** Saved shape from the TC review editor: acf/media-block-v2, content position center. */
function tcMediaBlock(title: string, nodes: ContentNode[]): string {
  const attrs = {
    name: "acf/media-block-v2",
    data: {
      field_68e537f2998b3: "1",
      field_68511e4468631: title,
      field_68511e6668632: "h2",
      field_692453d1310e3: "center",
      field_683ffda05e4b3: "",
      field_683ffda06d265: "40",
      field_683ffda0698d7: "right",
    },
    align: "wide",
    mode: "preview",
  };
  return `${open("acf/media-block-v2", attrs)}${mediaInnerBlocks(nodes)}${close("acf/media-block-v2")}`;
}

function mediaBlockHtml(kind: ThemeId, title: string, nodes: ContentNode[]): string {
  return kind === "jupiter" ? jupiterMediaBlock(title, nodes) : tcMediaBlock(title, nodes);
}

/** acf/faq only accepts plain text (confirmed on this site - no HTML in the saved question/answer values). */
function plainAnswerText(nodes: ContentNode[]): string {
  return nodes
    .map((node) => {
      if (node.type === "paragraph") return plainText(node.content);
      if (node.type === "list") return node.items.map((item) => plainText(item.content)).join("\n");
      return node.rows.map((row) => row.map((cell) => plainText(cell.content)).join(" | ")).join("\n");
    })
    .join("\n\n")
    .trim();
}

/**
 * ACF repeater field keys backing the acf/faq block's `data.faq` repeater on
 * this site. Repeaters are ACF's internal "value key" / "reference key" pairs
 * (e.g. faq_0_question + _faq_0_question: field_key) per row, plus a row-count
 * key. These are NOT guessable or derivable from the block-types REST schema
 * or from the dynamic block-renderer preview (which happily renders a
 * differently-shaped `data.faq: [{question,answer}]` array too, but that shape
 * only feeds the front-end preview - it is not what ACF's own edit-form/
 * sidebar reads, which is why an earlier attempt looked right on the page but
 * showed an empty Question/Answer table in the editor). This exact shape was
 * captured by asking a human to add one real FAQ row through the WordPress
 * editor UI and save it, then reading back the saved block comment - the
 * "one reversible test on a disposable draft" Phase 0 discovery step.
 */
export type AcfFaqFieldKeys = {
  repeater: string;
  question: string;
  answer: string;
};

function realFaqBlock(ir: NonNullable<ArticleIR["faq"]>, keys: AcfFaqFieldKeys): string {
  const data: Record<string, unknown> = { faq: ir.items.length, _faq: keys.repeater };
  ir.items.forEach((item, i) => {
    data[`faq_${i}_question`] = plainText(item.question).trim();
    data[`_faq_${i}_question`] = keys.question;
    data[`faq_${i}_answer`] = plainAnswerText(item.answer);
    data[`_faq_${i}_answer`] = keys.answer;
  });
  const attrs = { name: FAQ_BLOCK, data, align: "wide", mode: "preview" };
  return `<!-- wp:${FAQ_BLOCK} ${JSON.stringify(attrs)} /-->`;
}

/** Fallback used only when no verified AcfFaqFieldKeys are supplied for the target site - real, plain, fully editable core blocks, never a guessed acf/faq shape. */
function faqAsSection(ir: NonNullable<ArticleIR["faq"]>): string[] {
  const items: string[] = [];
  for (const item of ir.items) {
    items.push(heading(3, plainText(item.question).trim()));
    items.push(...item.answer.map(contentNodeHtml));
  }
  return items;
}

/** Saved shape from the Jupiter editor: one self-closing acf/faq, questions in row-0, row-1, ... */
function jupiterFaqBlock(ir: NonNullable<ArticleIR["faq"]>): string {
  const keys = THEME_FAQ_KEYS.jupiter;
  const rows: Record<string, Record<string, string>> = {};
  ir.items.forEach((item, index) => {
    rows[`row-${index}`] = {
      [keys.question]: plainText(item.question).trim(),
      [keys.answer]: plainAnswerText(item.answer),
    };
  });
  const attrs = { name: "acf/faq", data: { [keys.repeater]: rows }, mode: "auto" };
  return `<!-- wp:acf/faq ${JSON.stringify(attrs)} /-->\n`;
}

/** Saved shape from the TC review editor. Row ids stay stable so the plan hash does not change between runs. */
function tcFaqBlock(ir: NonNullable<ArticleIR["faq"]>): string {
  const keys = THEME_FAQ_KEYS["tc-review"];
  const rows: Record<string, Record<string, string>> = {};
  ir.items.forEach((item, index) => {
    rows[(0x6ad4fcab66861 + index).toString(16)] = {
      [keys.question]: plainText(item.question).trim(),
      [keys.answer]: plainAnswerText(item.answer),
    };
  });
  const attrs = { name: "acf/faq", data: { [keys.repeater]: rows }, align: "wide", mode: "preview" };
  return `<!-- wp:acf/faq ${JSON.stringify(attrs)} /-->\n`;
}

function faqMarkupHtml(ir: NonNullable<ArticleIR["faq"]>, markup: ThemeId): string {
  return markup === "jupiter" ? jupiterFaqBlock(ir) : tcFaqBlock(ir);
}

function faqChildren(ir: ArticleIR, acfFaqFields?: AcfFaqFieldKeys, faqMarkup?: ThemeId): string[] {
  if (!ir.faq) return [];
  const heading2 = heading(2, plainText(ir.faq.heading).trim() || "FAQ");
  const lead = (ir.faq.lead ?? []).map(contentNodeHtml);
  const body = faqMarkup
    ? [faqMarkupHtml(ir.faq, faqMarkup)]
    : acfFaqFields
      ? [realFaqBlock(ir.faq, acfFaqFields)]
      : faqAsSection(ir.faq);
  return [heading2, ...lead, ...body];
}

export function buildCoreContentHtml(
  ir: ArticleIR,
  options?: { acfFaqFields?: AcfFaqFieldKeys; wrapperBlocks?: WrapperBlocks; faqMarkup?: ThemeId; mediaMarkup?: ThemeId; mediaSections?: number[] },
): string {
  const wrapperBlocks = options?.wrapperBlocks;
  const media = new Set(options?.mediaSections ?? []);
  const mediaKind = options?.mediaMarkup ?? options?.faqMarkup;
  const sectionBlocks = ir.sections.map((section, index) =>
    wrapSection(sectionChildren(section, wrapperBlocks, media.has(index) ? mediaKind : undefined), wrapperBlocks),
  );
  const faqAt = ir.faq ? Math.min(ir.faq.position ?? sectionBlocks.length, sectionBlocks.length) : -1;
  if (ir.faq && faqAt >= 0) sectionBlocks.splice(faqAt, 0, wrapSection(faqChildren(ir, options?.acfFaqFields, options?.faqMarkup), wrapperBlocks));
  return wrapContainer(sectionBlocks, wrapperBlocks);
}
