import type { ArticleIR, ContentNode, IgnoredElement, InlineText, SectionNode, ValidationMessage } from "../model/article-ir.js";
import { plainText } from "../model/article-ir.js";
import { ImportValidationError } from "../model/validation.js";
import { extractFaq } from "../transform/build-faq.js";
import type { SourceArticle, SourceBlock } from "./extract-article.js";

const FAQ_ALIASES = ["faq"];

type IndexedBlock = { block: SourceBlock; sourceRef: string; index: number };

export type ArticleSourceMeta = {
  sha256: string;
  byteSize: number;
  importedAt: string;
};

function inline(text: string): InlineText[] {
  return [{ text, marks: [] }];
}

function inlineRuns(runs: { text: string; bold: boolean }[] | undefined, fallback: string): InlineText[] {
  if (!runs?.some((run) => run.bold)) return inline(fallback);
  return runs
    .filter((run) => run.text.length > 0)
    .map((run) => ({ text: run.text, marks: run.bold ? [{ type: "strong" as const }] : [] }));
}

function toContentNode(entry: IndexedBlock): ContentNode | null {
  const { block, sourceRef } = entry;
  if (block.type === "paragraph") {
    const text = block.text.trim();
    if (!text) return null;
    return { type: "paragraph", content: inlineRuns(block.type === "paragraph" ? block.runs : undefined, text), sourceRef };
  }
  if (block.type === "list") {
    const items = block.items.map((item) => item.trim()).filter((item) => item.length > 0);
    if (items.length === 0) return null;
    const runs = block.type === "list" ? block.itemRuns : undefined;
    return {
      type: "list",
      ordered: block.ordered,
      items: items.map((item, index) => ({ content: inlineRuns(runs?.[index], item), level: 0, sourceRef })),
      sourceRefs: [sourceRef],
    };
  }
  if (block.type === "table") {
    const rows = block.rows.map((row) => row.map((cell) => cell.trim())).filter((row) => row.some((cell) => cell.length > 0));
    if (rows.length === 0) return null;
    return {
      type: "table",
      headerRows: 0,
      rows: rows.map((row) => row.map((cell) => ({ content: inline(cell) }))),
      sourceRef,
    };
  }
  return null;
}

function contentPlain(node: ContentNode): string {
  if (node.type === "paragraph") return plainText(node.content).trim();
  if (node.type === "list") return node.items.map((item) => plainText(item.content).trim()).filter(Boolean).join(" ");
  return node.rows
    .map((row) => row.map((cell) => plainText(cell.content).trim()).filter(Boolean).join(" "))
    .filter(Boolean)
    .join(" ");
}

function isLaterHeading(entry: IndexedBlock, firstH1: number): boolean {
  if (entry.block.type !== "heading") return false;
  if (entry.block.level === 1) return entry.index !== firstH1;
  return entry.block.level >= 2;
}

function buildSections(entries: IndexedBlock[], warnings: ValidationMessage[]): SectionNode[] {
  const stack: Array<{ level: number; node: SectionNode | null }> = [{ level: 1, node: null }];
  const topLevel: SectionNode[] = [];
  let pending: IndexedBlock[] = [];
  let demoted = false;

  const flush = () => {
    const target = stack[stack.length - 1]!;
    if (!target.node) {
      pending = [];
      return;
    }
    for (const entry of pending) {
      const node = toContentNode(entry);
      if (node) target.node.directContent.push(node);
    }
    pending = [];
  };

  for (const entry of entries) {
    if (entry.block.type !== "heading") {
      pending.push(entry);
      continue;
    }

    flush();
    const titleText = entry.block.text.trim();
    if (!titleText) continue;

    let level = entry.block.level;
    if (level === 1) {
      level = 2;
      if (!demoted) {
        demoted = true;
        warnings.push({
          severity: "warning",
          code: "extra-h1-demoted",
          message: "An extra H1 was treated as an H2 section.",
          sourceRef: entry.sourceRef,
        });
      }
    }

    while (stack[stack.length - 1]!.level >= level) stack.pop();
    const parent = stack[stack.length - 1]!;
    if (level !== parent.level + 1) {
      throw new ImportValidationError(
        "heading-level-jump",
        `Heading level jumped from H${parent.level} to H${level} at ${entry.sourceRef} ("${titleText}").`,
        entry.sourceRef,
      );
    }

    const node: SectionNode = {
      id: entry.sourceRef,
      level,
      title: inline(titleText),
      directContent: [],
      children: [],
      sourceRef: entry.sourceRef,
    };
    if (parent.node) parent.node.children.push(node);
    else topLevel.push(node);
    stack.push({ level, node });
  }

  flush();
  return topLevel;
}

/** Map extracted article blocks onto ArticleIR using the same H1 / H2 / FAQ rules as the DOCX importer. */
export function sourceArticleToIr(article: SourceArticle, meta: ArticleSourceMeta): ArticleIR {
  const warnings: ValidationMessage[] = [];
  const ignored: IgnoredElement[] = [];
  for (let i = 0; i < article.ignoredImages; i++) {
    ignored.push({
      sourceRef: `img[${i}]`,
      reason: "unsupported-image",
      description: "Image removed. Image import is out of scope.",
    });
  }

  const indexed: IndexedBlock[] = article.blocks.map((block, index) => ({ block, sourceRef: `block[${index}]`, index }));
  const firstH1 = indexed.findIndex((entry) => entry.block.type === "heading" && entry.block.level === 1);

  let welcomeTitle = "";
  let contentFrom = 0;
  if (firstH1 === -1) {
    welcomeTitle = article.title.trim();
    if (!welcomeTitle) {
      throw new ImportValidationError("missing-h1", "The page has no H1 and no document title to use as the welcome title.");
    }
    warnings.push({
      severity: "warning",
      code: "missing-h1",
      message: "Page has no H1. The document title was used as the welcome title.",
    });
  } else {
    welcomeTitle = indexed[firstH1]!.block.type === "heading" ? indexed[firstH1]!.block.text.trim() : "";
    contentFrom = firstH1 + 1;
    if (!welcomeTitle) {
      throw new ImportValidationError("empty-heading", "The H1 heading is empty.", indexed[firstH1]!.sourceRef);
    }
    for (const entry of indexed.slice(0, firstH1)) {
      if (entry.block.type === "heading" && !entry.block.text.trim()) continue;
      if (entry.block.type !== "heading" && !toContentNode(entry)) continue;
      ignored.push({
        sourceRef: entry.sourceRef,
        reason: "unsupported-element",
        description: "Content before the first H1 was left out of the article body.",
      });
    }
  }

  let welcomeAt = -1;
  let sectionAt = indexed.length;
  for (let i = contentFrom; i < indexed.length; i++) {
    const entry = indexed[i]!;
    if (isLaterHeading(entry, firstH1)) {
      if (welcomeAt === -1) {
        throw new ImportValidationError(
          "missing-welcome-paragraph",
          `No content found before the first section heading at ${entry.sourceRef}.`,
          entry.sourceRef,
        );
      }
      sectionAt = i;
      break;
    }
    if (welcomeAt === -1 && toContentNode(entry)) welcomeAt = i;
  }

  if (welcomeAt === -1) {
    throw new ImportValidationError("missing-welcome-paragraph", "No content found to use as the welcome text.");
  }

  const welcomeEntry = indexed[welcomeAt]!;
  const welcomeNode = toContentNode(welcomeEntry);
  if (!welcomeNode) {
    throw new ImportValidationError("missing-welcome-paragraph", "No content found to use as the welcome text.", welcomeEntry.sourceRef);
  }
  const welcomeText = contentPlain(welcomeNode);
  const preamble = indexed.slice(welcomeAt + 1, sectionAt);
  const sections = buildSections(indexed.slice(sectionAt), warnings);
  const folded = preamble.map((entry) => toContentNode(entry)).filter((node): node is ContentNode => node !== null);
  if (folded.length > 0) {
    const first = sections[0];
    if (!first) {
      throw new ImportValidationError(
        "unmapped-welcome-content",
        `Content after the welcome paragraph (${preamble[0]!.sourceRef}) has no section to belong to.`,
        preamble[0]!.sourceRef,
      );
    }
    first.directContent.unshift(...folded);
    warnings.push({
      severity: "warning",
      code: "preamble-folded",
      message: "Paragraphs between the welcome text and the first H2 were placed at the start of the first section.",
      sourceRef: preamble[0]!.sourceRef,
    });
  }

  const { remainingSections, faq } = extractFaq(sections, FAQ_ALIASES);

  return {
    source: {
      fileName: article.url,
      sha256: meta.sha256,
      byteSize: meta.byteSize,
      importedAt: meta.importedAt,
      origin: "url",
      pageUrl: article.url,
    },
    seo: { title: welcomeTitle, description: welcomeText },
    welcome: {
      title: inline(welcomeTitle),
      paragraph: welcomeNode,
    },
    sections: remainingSections,
    faq: faq ? { heading: faq.heading, items: faq.items, lead: faq.lead, position: faq.position } : undefined,
    ignored,
    warnings,
  };
}
