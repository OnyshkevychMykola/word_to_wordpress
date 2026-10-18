import type { InlineMark, InlineText, TableCell } from "../model/article-ir.js";
import { ImportValidationError } from "../model/validation.js";
import type { NumberingResolver } from "./numbering.js";
import {
  attrsOf,
  childrenOf,
  findAll,
  findFirst,
  hasDescendant,
  parseXml,
  tagOf,
  textOf,
  type OrderedNode,
} from "./ooxml.js";
import type { Relationship } from "./relationships.js";
import type { StyleResolver } from "./styles.js";

export type ListInfo = {
  numId: string;
  ilvl: number;
  ordered: boolean;
  start?: number;
};

export type SourceBlock =
  | { kind: "heading"; level: number; text: InlineText[]; sourceRef: string }
  | { kind: "paragraph"; text: InlineText[]; sourceRef: string; listInfo?: ListInfo }
  | { kind: "table"; headerRows: number; rows: TableCell[][]; sourceRef: string }
  | { kind: "image"; sourceRef: string; description: string }
  | { kind: "ignored"; sourceRef: string; description: string };

export type ExtractResult = {
  blocks: SourceBlock[];
};

const HYPERLINK_RELATIONSHIP_TYPE = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink";

/** Unsupported OOXML features that must never be silently converted (FR-001). */
const UNSUPPORTED_TAGS = [
  "w:ins",
  "w:del",
  "w:commentReference",
  "w:pict",
  "v:shape",
  "m:oMath",
  "m:oMathPara",
  "w:object",
] as const;

function isFloatingDrawing(drawing: OrderedNode): boolean {
  return findFirst(drawing, "wp:anchor") !== undefined;
}

function describeUnsupported(tag: string): string {
  switch (tag) {
    case "w:ins":
    case "w:del":
      return "tracked change (insertion/deletion)";
    case "w:commentReference":
      return "comment";
    case "w:pict":
    case "v:shape":
      return "legacy text box / VML shape";
    case "m:oMath":
    case "m:oMathPara":
      return "equation";
    case "w:object":
      return "embedded object";
    default:
      return tag;
  }
}

function buildRunMarks(run: OrderedNode): InlineMark[] {
  const marks: InlineMark[] = [];
  const rPr = findFirst(run, "w:rPr");
  if (!rPr) return marks;

  const bold = findFirst(rPr, "w:b");
  if (bold && attrsOf(bold)["w:val"] !== "0" && attrsOf(bold)["w:val"] !== "false") {
    marks.push({ type: "strong" });
  }
  const italic = findFirst(rPr, "w:i");
  if (italic && attrsOf(italic)["w:val"] !== "0" && attrsOf(italic)["w:val"] !== "false") {
    marks.push({ type: "emphasis" });
  }
  // Intentionally not preserved: w:highlight, w:color, w:sz, w:rFonts, w:u
  // (Word-specific styling that must never reach WordPress - FR-007).
  return marks;
}

/** Converts one w:r (or the runs beneath a w:hyperlink) to InlineText entries, in order. */
function extractInlineRuns(
  container: OrderedNode,
  relationships: Map<string, Relationship>,
  images: { sourceRef: string; description: string }[],
  sourceRef: string,
  linkHref?: string,
): InlineText[] {
  const out: InlineText[] = [];

  for (const child of childrenOf(container)) {
    const tag = tagOf(child);
    if (tag === "w:r") {
      if (hasDescendant(child, "w:drawing")) {
        const drawing = findFirst(child, "w:drawing");
        if (drawing) {
          images.push({
            sourceRef,
            description: isFloatingDrawing(drawing) ? "floating image" : "inline image",
          });
        }
      }
      const text = textOf(child);
      if (text.length === 0) continue;
      const marks = buildRunMarks(child);
      if (linkHref) marks.push({ type: "link", href: linkHref });
      out.push({ text, marks });
    } else if (tag === "w:hyperlink") {
      const rId = attrsOf(child)["r:id"];
      const rel = rId ? relationships.get(rId) : undefined;
      const href = rel && rel.type === HYPERLINK_RELATIONSHIP_TYPE ? rel.target : undefined;
      out.push(...extractInlineRuns(child, relationships, images, sourceRef, href ?? linkHref));
    } else if (UNSUPPORTED_TAGS.includes(tag as (typeof UNSUPPORTED_TAGS)[number])) {
      out.push(...[]); // handled by caller-level unsupported scan; nothing to append here
    }
  }

  return out;
}

function paragraphHeadingLevel(paragraph: OrderedNode, styles: StyleResolver): number | undefined {
  const pPr = findFirst(paragraph, "w:pPr");
  if (!pPr) return undefined;

  const pStyle = findFirst(pPr, "w:pStyle");
  const styleId = pStyle ? attrsOf(pStyle)["w:val"] : undefined;
  const fromStyle = styles.headingLevelForStyleId(styleId);
  if (fromStyle !== undefined) return fromStyle;

  const outlineLvl = findFirst(pPr, "w:outlineLvl");
  if (outlineLvl) {
    const val = Number(attrsOf(outlineLvl)["w:val"] ?? "0");
    return val + 1;
  }
  return undefined;
}

function paragraphListInfo(paragraph: OrderedNode, numbering: NumberingResolver): ListInfo | undefined {
  const pPr = findFirst(paragraph, "w:pPr");
  const numPr = pPr ? findFirst(pPr, "w:numPr") : undefined;
  if (!numPr) return undefined;

  const numIdNode = findFirst(numPr, "w:numId");
  const ilvlNode = findFirst(numPr, "w:ilvl");
  const numId = numIdNode ? attrsOf(numIdNode)["w:val"] : undefined;
  if (!numId || numId === "0") return undefined; // numId 0 means "no numbering" in OOXML

  const ilvl = ilvlNode ? Number(attrsOf(ilvlNode)["w:val"] ?? "0") : 0;
  const resolved = numbering.resolve(numId, ilvl);
  if (!resolved) return undefined;

  return { numId, ilvl, ordered: resolved.ordered, start: resolved.start };
}

function assertNoUnsupportedFeatures(node: OrderedNode, sourceRef: string, pastMetadataBoundary: boolean, ignored: SourceBlock[]): void {
  for (const tag of UNSUPPORTED_TAGS) {
    if (hasDescendant(node, tag)) {
      if (pastMetadataBoundary) {
        throw new ImportValidationError(
          "unsupported-element",
          `Unsupported ${describeUnsupported(tag)} found at ${sourceRef}. This is not supported in version 1.`,
          sourceRef,
        );
      }
      ignored.push({ kind: "ignored", sourceRef, description: `preamble ${describeUnsupported(tag)} (ignored)` });
      return;
    }
  }

  const drawing = findFirst(node, "w:drawing");
  if (drawing && isFloatingDrawing(drawing) && pastMetadataBoundary) {
    throw new ImportValidationError(
      "unsupported-element",
      `Floating (anchored) image found at ${sourceRef}. Only inline images are supported, and only as ignored assets.`,
      sourceRef,
    );
  }
}

function rowRepeatsAsHeader(row: OrderedNode): boolean {
  const trPr = findFirst(row, "w:trPr");
  const marker = trPr ? findFirst(trPr, "w:tblHeader") : undefined;
  if (!marker) return false;
  const val = (attrsOf(marker)["w:val"] ?? "true").toLowerCase();
  return val !== "0" && val !== "false" && val !== "off";
}

function leadingHeaderRows(table: OrderedNode): number {
  let count = 0;
  for (const row of findAll(table, "w:tr")) {
    if (!rowRepeatsAsHeader(row)) break;
    count += 1;
  }
  return count;
}

function extractTableCell(cell: OrderedNode, relationships: Map<string, Relationship>, images: { sourceRef: string; description: string }[], sourceRef: string): TableCell {
  const tcPr = findFirst(cell, "w:tcPr");
  if (tcPr && (findFirst(tcPr, "w:gridSpan") || findFirst(tcPr, "w:vMerge"))) {
    throw new ImportValidationError(
      "merged-cell",
      `Merged table cell found at ${sourceRef}. Merged cells are not supported in version 1.`,
      sourceRef,
    );
  }
  if (findFirst(cell, "w:tbl")) {
    throw new ImportValidationError(
      "nested-table",
      `Nested table found inside a cell at ${sourceRef}. Nested tables are not supported in version 1.`,
      sourceRef,
    );
  }

  const content: InlineText[] = [];
  for (const paragraph of findAll(cell, "w:p")) {
    content.push(...extractInlineRuns(paragraph, relationships, images, sourceRef));
  }
  return { content };
}

/**
 * Traverses word/document.xml body children in original order (FR-002) and
 * produces a flat, typed block list. Heading/hierarchy/list/FAQ *structure*
 * is built later in transform/build-outline.ts - this stage only resolves
 * exact text, marks, heading level, and list identity per block.
 */
export function extractBlocks(
  documentXml: string,
  options: {
    styles: StyleResolver;
    numbering: NumberingResolver;
    relationships: Map<string, Relationship>;
  },
): ExtractResult {
  const root = parseXml(documentXml);
  const documentNode = root.find((n) => tagOf(n) === "w:document");
  if (!documentNode) {
    throw new ImportValidationError("corrupted-or-encrypted", "word/document.xml has no <w:document> root element.");
  }
  const body = findFirst(documentNode, "w:body");
  if (!body) {
    throw new ImportValidationError("corrupted-or-encrypted", "word/document.xml has no <w:body> element.");
  }

  const blocks: SourceBlock[] = [];
  const images: { sourceRef: string; description: string }[] = [];
  let seenH1 = false;
  let bodyIndex = 0;

  for (const child of childrenOf(body)) {
    const tag = tagOf(child);
    if (tag === "w:sectPr" || tag === "w:bookmarkStart" || tag === "w:bookmarkEnd") continue;

    if (tag === "w:p") {
      const sourceRef = `p[${bodyIndex++}]`;
      assertNoUnsupportedFeatures(child, sourceRef, seenH1, blocks);

      const level = paragraphHeadingLevel(child, options.styles);
      const localImages: { sourceRef: string; description: string }[] = [];
      const text = extractInlineRuns(child, options.relationships, localImages, sourceRef);

      for (const img of localImages) {
        blocks.push({ kind: "image", sourceRef: img.sourceRef, description: img.description });
      }

      if (level !== undefined && level >= 1 && level <= 6) {
        if (level === 1) seenH1 = true;
        blocks.push({ kind: "heading", level, text, sourceRef });
      } else {
        const listInfo = paragraphListInfo(child, options.numbering);
        blocks.push({ kind: "paragraph", text, sourceRef, listInfo });
      }
    } else if (tag === "w:tbl") {
      const sourceRef = `tbl[${bodyIndex++}]`;
      assertNoUnsupportedFeatures(child, sourceRef, seenH1, blocks);

      const rows: TableCell[][] = [];
      for (const row of findAll(child, "w:tr")) {
        const cells: TableCell[] = [];
        for (const cell of findAll(row, "w:tc")) {
          cells.push(extractTableCell(cell, options.relationships, images, sourceRef));
        }
        rows.push(cells);
      }
      for (const img of images.splice(0)) {
        blocks.push({ kind: "image", sourceRef: img.sourceRef, description: img.description });
      }
      blocks.push({ kind: "table", headerRows: leadingHeaderRows(child), rows, sourceRef });
    } else if (tag === "w:sdt") {
      const sourceRef = `sdt[${bodyIndex++}]`;
      if (seenH1) {
        throw new ImportValidationError(
          "unsupported-element",
          `Unsupported structured document tag (content control) found at ${sourceRef}.`,
          sourceRef,
        );
      }
      blocks.push({ kind: "ignored", sourceRef, description: "preamble structured document tag (ignored)" });
    }
  }

  return { blocks };
}
