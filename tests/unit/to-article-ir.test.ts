import { describe, expect, it } from "vitest";
import type { SourceArticle } from "../../src/html/extract-article.js";
import { sourceArticleToIr } from "../../src/html/to-article-ir.js";
import { ImportValidationError } from "../../src/model/validation.js";
import { plainText } from "../../src/model/article-ir.js";

const meta = { sha256: "abc", byteSize: 10, importedAt: "2026-10-16T00:00:00.000Z" };

function article(blocks: SourceArticle["blocks"], title = "Document title"): SourceArticle {
  return { url: "https://example.com/bonus", title, blocks, ignoredImages: 1 };
}

const structured: SourceArticle["blocks"] = [
  { type: "heading", level: 1, text: "Welcome bonus" },
  { type: "paragraph", text: "The offer is 100 free spins." },
  { type: "heading", level: 2, text: "How to claim" },
  { type: "paragraph", text: "Open the cashier." },
  { type: "list", ordered: false, items: ["Verify the account", "Deposit 20 euros"] },
  { type: "heading", level: 2, text: "Limits" },
  { type: "table", rows: [["Min", "20"], ["Max", "200"]] },
  { type: "heading", level: 2, text: "FAQ" },
  { type: "heading", level: 3, text: "Who can claim?" },
  { type: "paragraph", text: "New players only." },
];

describe("sourceArticleToIr", () => {
  it("builds welcome, sections, a list, a table, and FAQ questions", () => {
    const ir = sourceArticleToIr(article(structured), meta);
    expect(plainText(ir.welcome.title)).toBe("Welcome bonus");
    expect(ir.welcome.paragraph.type === "paragraph" && plainText(ir.welcome.paragraph.content)).toBe("The offer is 100 free spins.");
    expect(ir.sections.map((section) => plainText(section.title))).toEqual(["How to claim", "Limits"]);
    const claim = ir.sections[0]!;
    expect(claim.directContent.some((node) => node.type === "list" && node.items.length === 2)).toBe(true);
    const limits = ir.sections[1]!;
    expect(limits.directContent.some((node) => node.type === "table" && node.rows.length === 2)).toBe(true);
    expect(ir.faq?.items).toHaveLength(1);
    expect(plainText(ir.faq!.items[0]!.question)).toBe("Who can claim?");
    expect(ir.ignored).toEqual([
      { sourceRef: "img[0]", reason: "unsupported-image", description: "Image removed. Image import is out of scope." },
    ]);
    expect(ir.source.origin).toBe("url");
    expect(ir.seo.title).toBe("Welcome bonus");
  });

  it("uses the document title when the page has no H1", () => {
    const ir = sourceArticleToIr(
      article(
        [
          { type: "paragraph", text: "Intro paragraph." },
          { type: "heading", level: 2, text: "Details" },
          { type: "paragraph", text: "More detail." },
        ],
        "Page title",
      ),
      meta,
    );
    expect(plainText(ir.welcome.title)).toBe("Page title");
    expect(ir.warnings.some((warning) => warning.code === "missing-h1")).toBe(true);
    expect(ir.sections).toHaveLength(1);
  });

  it("accepts a list between the H1 and the first H2 as the welcome text", () => {
    const ir = sourceArticleToIr(
      article([
        { type: "heading", level: 1, text: "Title" },
        { type: "list", ordered: false, items: ["First point", "Second point"] },
        { type: "heading", level: 2, text: "Details" },
        { type: "paragraph", text: "Body." },
      ]),
      meta,
    );
    expect(ir.welcome.paragraph.type).toBe("list");
    expect(ir.sections.map((section) => plainText(section.title))).toEqual(["Details"]);
  });
  it("rejects a heading level jump", () => {
    expect(() =>
      sourceArticleToIr(
        article([
          { type: "heading", level: 1, text: "Title" },
          { type: "paragraph", text: "Intro." },
          { type: "heading", level: 3, text: "Too deep" },
          { type: "paragraph", text: "Body." },
        ]),
        meta,
      ),
    ).toThrow(ImportValidationError);
  });
});
