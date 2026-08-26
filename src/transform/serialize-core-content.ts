import type { ArticleIR, ContentNode, InlineText, SectionNode, TableNode } from "../model/article-ir.js";
import { plainText } from "../model/article-ir.js";

/**
 * Renders an ArticleIR using plain core Gutenberg blocks (heading/paragraph/
 * list/table) wrapped in this site's real "Container"/"Section" blocks
 * (hc/container, hc/alternate-group-section), captured verbatim from the
 * site's own "About Us" page (FR-013: never derive block names from UI
 * labels or guesses). Each top-level section and the FAQ becomes its own
 * hc/alternate-group-section block, matching how the site's editor expects
 * sections to be separate, independently editable blocks - not one flat run
 * of headings and paragraphs. Used by fill-draft, which only targets empty
 * or previously-generated draft pages, so there is nothing else to merge.
 */

const CONTAINER_BLOCK = "hc/container";
const SECTION_BLOCK = "hc/alternate-group-section";
const FAQ_BLOCK = "acf/faq";

function esc(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function inlineHtml(runs: InlineText[]): string {
  return runs
    .map((run) => {
      let html = esc(run.text);
      for (const mark of run.marks) {
        if (mark.type === "strong") html = `<strong>${html}</strong>`;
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
function wrapInTag(blockName: string, tag: string, className: string, children: string[]): string {
  const inner = children.map((c) => c.trim()).join("\n\n");
  return `${open(blockName)}<${tag} class="${className}">${inner}</${tag}>\n${close(blockName)}`;
}

function wrapSection(children: string[]): string {
  return wrapInTag(SECTION_BLOCK, "section", "wp-block-hc-alternate-group-section", children);
}

function wrapContainer(children: string[]): string {
  return wrapInTag(CONTAINER_BLOCK, "div", "wp-block-hc-container", children);
}

function sectionChildren(section: SectionNode): string[] {
  const items = [heading(section.level, plainText(section.title).trim()), ...section.directContent.map(contentNodeHtml)];
  for (const child of section.children) items.push(wrapSection(sectionChildren(child)));
  return items;
}

function welcomeChildren(ir: ArticleIR): string[] {
  const items: string[] = [];
  const title = plainText(ir.welcome.title).trim();
  if (title) items.push(heading(2, title));
  items.push(contentNodeHtml(ir.welcome.paragraph));
  return items;
}

/** acf/faq only accepts plain text (confirmed on this site - no HTML in the saved question/answer values). */
function plainAnswerText(nodes: ContentNode[]): string {
  return nodes
    .map((node) => {
      if (node.type === "paragraph") return plainText(node.content);
      if (node.type === "list") return node.items.map((item) => plainText(item.content)).join("\n");
      return "";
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

function faqChildren(ir: ArticleIR, acfFaqFields?: AcfFaqFieldKeys): string[] {
  if (!ir.faq) return [];
  const heading2 = heading(2, plainText(ir.faq.heading).trim() || "FAQ");
  return acfFaqFields ? [heading2, realFaqBlock(ir.faq, acfFaqFields)] : [heading2, ...faqAsSection(ir.faq)];
}

export function buildCoreContentHtml(ir: ArticleIR, options?: { acfFaqFields?: AcfFaqFieldKeys }): string {
  const topBlocks = [wrapSection(welcomeChildren(ir)), ...ir.sections.map((section) => wrapSection(sectionChildren(section)))];
  if (ir.faq) topBlocks.push(wrapSection(faqChildren(ir, options?.acfFaqFields)));
  return wrapContainer(topBlocks);
}
