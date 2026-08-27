import type { ContentNode, IgnoredElement, InlineText, ListItem, SectionNode } from "../model/article-ir.js";
import { plainText } from "../model/article-ir.js";
import { ImportValidationError } from "../model/validation.js";
import type { SourceBlock } from "../docx/extract.js";

export type GroupResult = {
  nodes: ContentNode[];
  ignored: IgnoredElement[];
};

/**
 * Groups a run of non-heading blocks into paragraphs / lists / tables.
 * FR-008: consecutive paragraphs sharing the same Word numId become one
 * list; a numId change ends the current list even if bullet/decimal style
 * is unchanged ("two adjacent independent lists" must stay independent).
 */
export function groupContentNodes(blocks: SourceBlock[]): GroupResult {
  const nodes: ContentNode[] = [];
  const ignored: IgnoredElement[] = [];
  let i = 0;

  while (i < blocks.length) {
    const block = blocks[i]!;

    if (block.kind === "paragraph" && block.listInfo) {
      const numId = block.listInfo.numId;
      const ordered = block.listInfo.ordered;
      const items: ListItem[] = [];
      const sourceRefs: string[] = [];
      let start: number | undefined;

      while (i < blocks.length) {
        const current = blocks[i]!;
        if (current.kind !== "paragraph" || !current.listInfo || current.listInfo.numId !== numId) break;
        if (start === undefined && current.listInfo.start !== undefined) start = current.listInfo.start;
        items.push({ content: current.text, level: current.listInfo.ilvl, sourceRef: current.sourceRef });
        sourceRefs.push(current.sourceRef);
        i++;
      }

      nodes.push({ type: "list", ordered, start, items, sourceRefs });
      continue;
    }

    if (block.kind === "paragraph") {
      if (plainText(block.text).trim().length === 0) {
        ignored.push({ sourceRef: block.sourceRef, reason: "blank-formatting-paragraph", description: "blank paragraph" });
      } else {
        nodes.push({ type: "paragraph", content: block.text, sourceRef: block.sourceRef });
      }
      i++;
      continue;
    }

    if (block.kind === "table") {
      nodes.push({ type: "table", headerRows: block.headerRows, rows: block.rows, sourceRef: block.sourceRef });
      i++;
      continue;
    }

    if (block.kind === "image") {
      ignored.push({ sourceRef: block.sourceRef, reason: "unsupported-image", description: block.description });
      i++;
      continue;
    }

    if (block.kind === "heading") {
      throw new Error(`Internal error: groupContentNodes received a heading block at ${block.sourceRef}; headings must be handled by the caller.`);
    }

    // block.kind === "ignored"
    ignored.push({ sourceRef: block.sourceRef, reason: "unsupported-element", description: block.description });
    i++;
  }

  return { nodes, ignored };
}

export function contentNodeSourceRefs(node: ContentNode): string[] {
  return node.type === "list" ? node.sourceRefs : [node.sourceRef];
}

type StackEntry = { level: number; node: SectionNode | null };

const occurrenceCounts = new Map<string, number>();

function nextOccurrenceIndex(pathKey: string): number {
  const count = occurrenceCounts.get(pathKey) ?? 0;
  occurrenceCounts.set(pathKey, count + 1);
  return count;
}

export type SectionTreeResult = {
  topLevelSections: SectionNode[];
  ignored: IgnoredElement[];
};

/**
 * FR-006: builds the section tree with a stack - a heading becomes a child
 * of the closest preceding heading with a lower level number, and closes all
 * open sections at the same or deeper level. Headings with no text are
 * dropped as ignored elements (Word leaves these behind when heading text is
 * deleted but the paragraph style is not); level jumps (e.g. H2 directly to
 * H4) are still rejected by default.
 *
 * `blocks` must contain only the content strictly between the Welcome
 * paragraph and the end of the document (headings level >= 2 plus their
 * interleaved content) - the caller resolves the H1/Welcome boundary first.
 */
export function buildSectionTree(blocks: SourceBlock[]): SectionTreeResult {
  occurrenceCounts.clear();
  const stack: StackEntry[] = [{ level: 1, node: null }];
  const topLevelSections: SectionNode[] = [];
  const ignored: IgnoredElement[] = [];
  let pendingContent: SourceBlock[] = [];

  const flushPending = () => {
    if (pendingContent.length === 0) return;
    const { nodes, ignored: groupIgnored } = groupContentNodes(pendingContent);
    const target = stack[stack.length - 1]!;
    if (target.node) {
      target.node.directContent.push(...nodes);
    }
    ignored.push(...groupIgnored);
    pendingContent = [];
  };

  for (const block of blocks) {
    if (block.kind !== "heading") {
      pendingContent.push(block);
      continue;
    }

    flushPending();

    const titleText = plainText(block.text).trim();
    if (titleText.length === 0) {
      ignored.push({ sourceRef: block.sourceRef, reason: "empty-heading", description: `empty H${block.level} heading` });
      continue;
    }

    while (stack[stack.length - 1]!.level >= block.level) stack.pop();
    const parent = stack[stack.length - 1]!;

    if (block.level !== parent.level + 1) {
      throw new ImportValidationError(
        "heading-level-jump",
        `Heading level jumped from H${parent.level} to H${block.level} at ${block.sourceRef} ("${titleText}"). ` +
          `Skipping intermediate levels is rejected by default.`,
        block.sourceRef,
      );
    }

    let cursor: SectionNode | null = parent.node;
    const ancestorTitles: string[] = [];
    while (cursor) {
      ancestorTitles.unshift(plainText(cursor.title).trim());
      cursor = findParentInStack(stack, cursor);
    }

    const path = [...ancestorTitles, titleText];
    const pathKey = path.join(" > ");
    const occurrence = nextOccurrenceIndex(pathKey);
    const id = `${pathKey}#${occurrence}`;

    const node: SectionNode = {
      id,
      level: block.level,
      title: block.text,
      directContent: [],
      children: [],
      sourceRef: block.sourceRef,
    };

    if (parent.node) {
      parent.node.children.push(node);
    } else {
      topLevelSections.push(node);
    }
    stack.push({ level: block.level, node });
  }

  flushPending();

  return { topLevelSections, ignored };
}

/** Walks the stack to find the entry whose node is the parent of `node` (stack is ordered root-to-leaf). */
function findParentInStack(stack: StackEntry[], node: SectionNode): SectionNode | null {
  const index = stack.findIndex((entry) => entry.node === node);
  if (index <= 0) return null;
  return stack[index - 1]!.node;
}

export type WelcomeExtractionResult = {
  title: InlineText[];
  paragraph: ContentNode;
  h1SourceRef: string;
  paragraphSourceRef: string;
  ignored: IgnoredElement[];
};

/**
 * FR-005: exactly one primary Heading 1; its text is the Welcome title and
 * the first non-empty normal paragraph after it is the Welcome paragraph.
 * Any other non-blank content between H1 and the first following heading is
 * a validation error by default (no silent drops, no profile rule configured yet).
 */
export function extractWelcome(betweenH1AndFirstHeading: SourceBlock[], h1: { text: InlineText[]; sourceRef: string }): WelcomeExtractionResult {
  let paragraph: { content: InlineText[]; sourceRef: string } | undefined;
  const extras: SourceBlock[] = [];
  const ignored: IgnoredElement[] = [];

  for (const block of betweenH1AndFirstHeading) {
    if (block.kind === "paragraph") {
      const text = plainText(block.text).trim();
      if (text.length === 0) {
        ignored.push({ sourceRef: block.sourceRef, reason: "blank-formatting-paragraph", description: "blank paragraph" });
        continue;
      }
      if (!paragraph) {
        paragraph = { content: block.text, sourceRef: block.sourceRef };
        continue;
      }
      extras.push(block);
    } else if (block.kind === "image") {
      ignored.push({ sourceRef: block.sourceRef, reason: "unsupported-image", description: block.description });
    } else if (block.kind === "ignored") {
      ignored.push({ sourceRef: block.sourceRef, reason: "unsupported-element", description: block.description });
    } else {
      extras.push(block);
    }
  }

  if (!paragraph) {
    throw new ImportValidationError(
      "missing-welcome-paragraph",
      `No non-empty paragraph found after the Heading 1 at ${h1.sourceRef} to use as the Welcome paragraph.`,
      h1.sourceRef,
    );
  }

  if (extras.length > 0) {
    throw new ImportValidationError(
      "unmapped-welcome-content",
      `Content found between Heading 1 (${h1.sourceRef}) and the first following heading that has no defined destination ` +
        `(first unmapped element at ${extras[0]!.sourceRef}). Configure an explicit profile rule to map it, or remove it from the source.`,
      extras[0]!.sourceRef,
    );
  }

  return {
    title: h1.text,
    paragraph: { type: "paragraph", content: paragraph.content, sourceRef: paragraph.sourceRef },
    h1SourceRef: h1.sourceRef,
    paragraphSourceRef: paragraph.sourceRef,
    ignored,
  };
}
