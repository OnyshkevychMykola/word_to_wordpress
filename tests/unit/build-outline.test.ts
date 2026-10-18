import { describe, expect, it } from "vitest";
import { buildSectionTree, extractWelcome, groupContentNodes } from "../../src/transform/build-outline.js";
import { ImportValidationError } from "../../src/model/validation.js";
import type { SourceBlock } from "../../src/docx/extract.js";
import { plainText, type ParagraphNode } from "../../src/model/article-ir.js";

function text(value: string) {
  return [{ text: value, marks: [] }];
}

function heading(index: number, level: number, value: string): SourceBlock {
  return { kind: "heading", level, text: text(value), sourceRef: `p[${index}]` };
}

function para(index: number, value: string): SourceBlock {
  return { kind: "paragraph", text: text(value), sourceRef: `p[${index}]` };
}

function listItem(index: number, value: string, numId: string, ilvl = 0, ordered = false, start?: number): SourceBlock {
  return { kind: "paragraph", text: text(value), sourceRef: `p[${index}]`, listInfo: { numId, ilvl, ordered, start } };
}

describe("buildSectionTree", () => {
  it("nests H3 children under their H2 parent", () => {
    const blocks = [
      heading(0, 2, "Section A"),
      para(1, "Lead content"),
      heading(2, 3, "Sub A.1"),
      para(3, "Body A.1"),
      heading(4, 3, "Sub A.2"),
      para(5, "Body A.2"),
    ];
    const { topLevelSections } = buildSectionTree(blocks);
    expect(topLevelSections).toHaveLength(1);
    expect(topLevelSections[0]!.children).toHaveLength(2);
    expect(topLevelSections[0]!.directContent).toHaveLength(1);
    expect(plainText(topLevelSections[0]!.children[0]!.title)).toBe("Sub A.1");
  });

  it("keeps consecutive H2 sections independent", () => {
    const blocks = [heading(0, 2, "Section A"), para(1, "A"), heading(2, 2, "Section B"), para(3, "B")];
    const { topLevelSections } = buildSectionTree(blocks);
    expect(topLevelSections).toHaveLength(2);
    expect(topLevelSections[1]!.directContent).toHaveLength(1);
  });

  it("allows an H2 with no children", () => {
    const blocks = [heading(0, 2, "Section A"), para(1, "just body text")];
    const { topLevelSections } = buildSectionTree(blocks);
    expect(topLevelSections).toHaveLength(1);
    expect(topLevelSections[0]!.children).toHaveLength(0);
  });

  it("supports H2/H3/H4 nesting", () => {
    const blocks = [heading(0, 2, "A"), heading(1, 3, "A.1"), heading(2, 4, "A.1.a"), para(3, "deep")];
    const { topLevelSections } = buildSectionTree(blocks);
    expect(topLevelSections[0]!.children[0]!.children[0]!.level).toBe(4);
    expect(topLevelSections[0]!.children[0]!.children[0]!.directContent).toHaveLength(1);
  });

  it("rejects a heading level jump from H2 to H4", () => {
    const blocks = [heading(0, 2, "A"), heading(1, 4, "A skips H3")];
    expect(() => buildSectionTree(blocks)).toThrowError(ImportValidationError);
    try {
      buildSectionTree(blocks);
    } catch (error) {
      expect((error as ImportValidationError).code).toBe("heading-level-jump");
    }
  });

  it("allows duplicate heading text and disambiguates ids by occurrence", () => {
    const blocks = [heading(0, 2, "Repeated"), heading(1, 2, "Repeated")];
    const { topLevelSections } = buildSectionTree(blocks);
    expect(topLevelSections[0]!.id).not.toBe(topLevelSections[1]!.id);
    expect(topLevelSections[0]!.id.endsWith("#0")).toBe(true);
    expect(topLevelSections[1]!.id.endsWith("#1")).toBe(true);
  });

  it("drops an empty heading as an ignored element instead of failing", () => {
    const blocks = [heading(0, 2, "   ")];
    const { topLevelSections, ignored } = buildSectionTree(blocks);
    expect(topLevelSections).toHaveLength(0);
    expect(ignored).toEqual([{ sourceRef: "p[0]", reason: "empty-heading", description: "empty H2 heading" }]);
  });

  it("skips an empty heading sandwiched between two real headings at the same level", () => {
    const blocks = [
      heading(0, 2, "Section"),
      heading(1, 3, "Before"),
      heading(2, 3, "   "),
      heading(3, 3, "After"),
    ];
    const { topLevelSections, ignored } = buildSectionTree(blocks);
    expect(topLevelSections[0]!.children.map((s) => plainText(s.title))).toEqual(["Before", "After"]);
    expect(ignored).toEqual([{ sourceRef: "p[2]", reason: "empty-heading", description: "empty H3 heading" }]);
  });
});

describe("groupContentNodes", () => {
  it("groups consecutive bullet items into one unordered list", () => {
    const blocks = [listItem(0, "one", "5"), listItem(1, "two", "5"), listItem(2, "three", "5")];
    const { nodes } = groupContentNodes(blocks);
    expect(nodes).toHaveLength(1);
    expect(nodes[0]).toMatchObject({ type: "list", ordered: false });
    expect((nodes[0] as { items: unknown[] }).items).toHaveLength(3);
  });

  it("keeps two adjacent lists with different numIds independent", () => {
    const blocks = [listItem(0, "a1", "5"), listItem(1, "a2", "5"), listItem(2, "b1", "6"), listItem(3, "b2", "6")];
    const { nodes } = groupContentNodes(blocks);
    expect(nodes).toHaveLength(2);
  });

  it("preserves an ordered list start value", () => {
    const blocks = [listItem(0, "third", "9", 0, true, 3), listItem(1, "fourth", "9", 0, true)];
    const { nodes } = groupContentNodes(blocks);
    expect(nodes[0]).toMatchObject({ type: "list", ordered: true, start: 3 });
  });

  it("ends a list when a non-list paragraph appears", () => {
    const blocks = [listItem(0, "a1", "5"), para(1, "not a list item"), listItem(2, "a2", "5")];
    const { nodes } = groupContentNodes(blocks);
    expect(nodes).toHaveLength(3);
    expect(nodes[0]!.type).toBe("list");
    expect(nodes[1]!.type).toBe("paragraph");
    expect(nodes[2]!.type).toBe("list");
  });

  it("passes tables through untouched", () => {
    const blocks: SourceBlock[] = [{ kind: "table", headerRows: 1, rows: [[{ content: text("h1") }]], sourceRef: "tbl[0]" }];
    const { nodes } = groupContentNodes(blocks);
    expect(nodes).toEqual([{ type: "table", headerRows: 1, rows: [[{ content: text("h1") }]], sourceRef: "tbl[0]" }]);
  });

  it("reports images as ignored instead of dropping them", () => {
    const blocks: SourceBlock[] = [{ kind: "image", sourceRef: "p[0]", description: "inline image" }];
    const { nodes, ignored } = groupContentNodes(blocks);
    expect(nodes).toHaveLength(0);
    expect(ignored).toEqual([{ sourceRef: "p[0]", reason: "unsupported-image", description: "inline image" }]);
  });
});

describe("extractWelcome", () => {
  it("uses the first non-empty paragraph after H1 as the welcome paragraph", () => {
    const h1 = { text: text("Welcome Title"), sourceRef: "p[0]" };
    const between = [para(1, ""), para(2, "First real paragraph")];
    const result = extractWelcome(between, h1);
    expect(plainText((result.paragraph as ParagraphNode).content)).toBe("First real paragraph");
    expect(result.ignored).toHaveLength(1);
  });

  it("keeps every paragraph between the heading and the first section", () => {
    const h1 = { text: text("Welcome Title"), sourceRef: "p[0]" };
    const between = [para(1, "Welcome paragraph"), para(2, "Second intro paragraph")];
    const result = extractWelcome(between, h1);
    expect(plainText((result.paragraph as ParagraphNode).content)).toBe("Welcome paragraph");
    expect(result.following).toHaveLength(1);
    expect(plainText((result.following[0] as ParagraphNode).content)).toBe("Second intro paragraph");
  });

  it("fails when there is no non-empty paragraph after H1", () => {
    const h1 = { text: text("Welcome Title"), sourceRef: "p[0]" };
    const between = [para(1, "   ")];
    expect(() => extractWelcome(between, h1)).toThrow(ImportValidationError);
  });
});
