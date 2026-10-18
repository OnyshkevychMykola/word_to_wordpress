/// <reference lib="dom" />
import { Readability } from "@mozilla/readability";
import { parseHTML } from "linkedom";

export class ExtractArticleError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ExtractArticleError";
  }
}

export type SourceBlock =
  | { type: "heading"; level: 1 | 2 | 3; text: string }
  | { type: "paragraph"; text: string; runs?: TextRun[] }
  | { type: "list"; ordered: boolean; items: string[]; itemRuns?: TextRun[][] }
  | { type: "table"; rows: string[][] };

export type TextRun = { text: string; bold: boolean };

export type SourceArticle = {
  url: string;
  title: string;
  blocks: SourceBlock[];
  ignoredImages: number;
};

const SKIP_TAGS = new Set(["script", "style", "nav", "footer", "header", "aside", "noscript", "form", "svg"]);

function normalizedText(node: { textContent?: string | null }): string {
  return (node.textContent ?? "").replace(/\s+/g, " ").trim();
}

function elementsFrom(list: { length: number; item(index: number): Element | null }): Element[] {
  const out: Element[] = [];
  for (let i = 0; i < list.length; i++) {
    const item = list.item(i);
    if (item) out.push(item);
  }
  return out;
}

function childElements(node: ParentNode): Element[] {
  return elementsFrom(node.children);
}

function hasClass(element: Element, name: string): boolean {
  return (element.getAttribute("class") ?? "").split(/\s+/).includes(name);
}

function textRuns(element: Element): TextRun[] {
  const runs: TextRun[] = [];
  const visit = (node: Node, bold: boolean) => {
    if (node.nodeType === 3) {
      const text = (node.textContent ?? "").replace(/\s+/g, " ");
      if (text) runs.push({ text, bold });
      return;
    }
    if (node.nodeType !== 1) return;
    const el = node as Element;
    const tag = el.tagName.toUpperCase();
    if (tag === "SCRIPT" || tag === "STYLE" || tag === "SVG") return;
    const nested = el.childNodes;
    const childBold = bold || tag === "B" || tag === "STRONG";
    for (let i = 0; i < nested.length; i++) {
      const child = nested.item(i);
      if (child) visit(child, childBold);
    }
  };
  visit(element, false);
  while (runs[0]?.text.startsWith(" ")) {
    runs[0].text = runs[0].text.trimStart();
    if (!runs[0].text) runs.shift();
  }
  const last = runs[runs.length - 1];
  if (last?.text.endsWith(" ")) {
    last.text = last.text.trimEnd();
    if (!last.text) runs.pop();
  }
  return runs;
}

function paragraphBlock(element: Element): SourceBlock | null {
  const runs = textRuns(element);
  const text = runs.map((run) => run.text).join("").replace(/\s+/g, " ").trim();
  if (!text) return null;
  return runs.some((run) => run.bold) ? { type: "paragraph", text, runs } : { type: "paragraph", text };
}

function walk(node: ParentNode, blocks: SourceBlock[], images: { count: number }): void {
  for (const child of childElements(node)) {
    const tag = child.tagName.toLowerCase();
    if (SKIP_TAGS.has(tag)) continue;
    if (tag === "img") {
      images.count += 1;
      continue;
    }

    if (/^h[1-6]$/.test(tag)) {
      const text = normalizedText(child);
      if (!text) continue;
      const level = Number(tag.slice(1));
      if (level <= 3) blocks.push({ type: "heading", level: level as 1 | 2 | 3, text });
      else blocks.push({ type: "paragraph", text });
      continue;
    }

    if (tag === "p" || hasClass(child, "welcome-section-hero__text") || hasClass(child, "bk_cards_full__item-title")) {
      const block = paragraphBlock(child);
      if (block) blocks.push(block);
      continue;
    }

    if (tag === "ul" || tag === "ol" || hasClass(child, "pros_cons__list")) {
      const itemElements = childElements(child).filter((item) => item.tagName === "LI" || hasClass(item, "pros_cons__list__elem"));
      const itemRuns = itemElements.map((item) => textRuns(item));
      const items = itemRuns.map((runs) => runs.map((run) => run.text).join("").replace(/\s+/g, " ").trim()).filter((item) => item.length > 0);
      if (items.length > 0) {
        const block: SourceBlock = { type: "list", ordered: tag === "ol", items };
        if (itemRuns.some((runs) => runs.some((run) => run.bold))) block.itemRuns = itemRuns;
        blocks.push(block);
      }
      continue;
    }

    if (hasClass(child, "faq-item")) {
      const question = childElements(child).find((item) => hasClass(item, "faq-item--question"));
      const answer = childElements(child).find((item) => hasClass(item, "faq-item--answer"));
      const questionText = question ? normalizedText(question) : "";
      const answerText = answer ? normalizedText(answer) : "";
      if (questionText) blocks.push({ type: "heading", level: 3, text: questionText });
      if (answerText) blocks.push({ type: "paragraph", text: answerText });
      continue;
    }

    if (tag === "table") {
      const rows = elementsFrom(child.querySelectorAll("tr"))
        .map((row) =>
          childElements(row)
            .filter((cell) => cell.tagName === "TD" || cell.tagName === "TH")
            .map((cell) => normalizedText(cell)),
        )
        .filter((row) => row.some((cell) => cell.length > 0));
      if (rows.length > 0) blocks.push({ type: "table", rows });
      continue;
    }

    if (child.children.length > 0) walk(child, blocks, images);
  }
}

function articleFrom(document: Document, root: ParentNode, pageUrl: string): SourceArticle {
  const blocks: SourceBlock[] = [];
  const images = { count: 0 };
  walk(root, blocks, images);
  if (blocks.length === 0) {
    throw new ExtractArticleError("The article had no headings, paragraphs, lists, or tables.");
  }
  const heading = blocks.find((block) => block.type === "heading" && block.level === 1);
  const title = (heading?.type === "heading" ? heading.text : document.querySelector("title")?.textContent || "")
    .replace(/\s+/g, " ")
    .trim();
  return { url: pageUrl, title, blocks, ignoredImages: images.count };
}

/**
 * Prefer the page's own main/article so section headings survive. Readability drops
 * headings inside classes it treats as chrome (`media_block` matches its "media" rule)
 * and then an H3 is left directly under the H1.
 */
export function extractArticle(html: string, pageUrl: string): SourceArticle {
  const { document } = parseHTML(html);
  const root = document.querySelector("main") ?? document.querySelector("article");
  if (root) return articleFrom(document as unknown as Document, root, pageUrl);

  const parsed = new Readability(document as unknown as Document, { charThreshold: 80 }).parse();
  if (!parsed?.content) throw new ExtractArticleError("No article content found on this page.");
  const articleDom = parseHTML(`<html><body>${parsed.content}</body></html>`).document;
  return articleFrom(articleDom as unknown as Document, articleDom.body, pageUrl);
}
