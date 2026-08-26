import { XMLParser } from "fast-xml-parser";
import JSZip from "jszip";

/**
 * Thin wrapper around fast-xml-parser's `preserveOrder` mode.
 *
 * Per FR-002, paragraphs and tables must be walked in original document
 * order. fast-xml-parser's default object mode groups same-named siblings
 * into arrays and loses interleaving between differently-named siblings
 * (e.g. w:p followed by w:tbl followed by w:p). `preserveOrder: true` keeps
 * every child as `{ [tagName]: children, ":@"?: attrs }` in an ordered
 * array, which is the only mode that preserves body-element order.
 */
export type OrderedNode = Record<string, unknown> & {
  ":@"?: Record<string, string>;
};

const parser = new XMLParser({
  preserveOrder: true,
  ignoreAttributes: false,
  attributeNamePrefix: "",
  trimValues: false,
});

export function parseXml(xml: string): OrderedNode[] {
  return parser.parse(xml) as OrderedNode[];
}

/** The tag name of an ordered node, ignoring the ":@" attribute bucket and "#text". */
export function tagOf(node: OrderedNode): string | undefined {
  return Object.keys(node).find((key) => key !== ":@");
}

export function childrenOf(node: OrderedNode): OrderedNode[] {
  const tag = tagOf(node);
  if (!tag) return [];
  const value = node[tag];
  return Array.isArray(value) ? (value as OrderedNode[]) : [];
}

export function attrsOf(node: OrderedNode): Record<string, string> {
  return node[":@"] ?? {};
}

/** Direct children matching a tag name, e.g. "w:r", "w:t". */
export function findAll(node: OrderedNode, tag: string): OrderedNode[] {
  return childrenOf(node).filter((child) => tagOf(child) === tag);
}

export function findFirst(node: OrderedNode, tag: string): OrderedNode | undefined {
  return childrenOf(node).find((child) => tagOf(child) === tag);
}

/** Recursively finds every descendant matching a tag name (depth-first, document order). */
export function findAllDeep(node: OrderedNode, tag: string): OrderedNode[] {
  const out: OrderedNode[] = [];
  for (const child of childrenOf(node)) {
    if (tagOf(child) === tag) out.push(child);
    out.push(...findAllDeep(child, tag));
  }
  return out;
}

export function hasDescendant(node: OrderedNode, tag: string): boolean {
  return findAllDeep(node, tag).length > 0;
}

/** Concatenates every #text descendant in document order, exactly, without inserting spaces (FR-003). */
export function textOf(node: OrderedNode): string {
  let out = "";
  for (const child of childrenOf(node)) {
    const tag = tagOf(child);
    if (tag === "#text") {
      out += String((child as Record<string, unknown>)["#text"] ?? "");
    } else if (tag === "w:tab") {
      out += "\t";
    } else if (tag === "w:br" || tag === "w:cr") {
      out += "\n";
    } else {
      out += textOf(child);
    }
  }
  return out;
}

export type DocxPackage = {
  zip: JSZip;
  documentXml: string;
  numberingXml?: string;
  stylesXml?: string;
  documentRelsXml?: string;
  contentTypesXml?: string;
};

export async function loadDocxPackage(buffer: Buffer): Promise<DocxPackage> {
  const zip = await JSZip.loadAsync(buffer);

  const readText = async (path: string): Promise<string | undefined> => {
    const entry = zip.file(path);
    if (!entry) return undefined;
    return entry.async("text");
  };

  const documentXml = await readText("word/document.xml");
  if (documentXml === undefined) {
    throw new Error("Not a valid DOCX package: word/document.xml is missing.");
  }

  return {
    zip,
    documentXml,
    numberingXml: await readText("word/numbering.xml"),
    stylesXml: await readText("word/styles.xml"),
    documentRelsXml: await readText("word/_rels/document.xml.rels"),
    contentTypesXml: await readText("[Content_Types].xml"),
  };
}
