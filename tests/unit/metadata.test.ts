import { describe, expect, it } from "vitest";
import { extractMetadata } from "../../src/docx/metadata.js";
import { ImportValidationError } from "../../src/model/validation.js";
import type { SourceBlock } from "../../src/docx/extract.js";

function text(value: string): { text: string; marks: [] }[] {
  return [{ text: value, marks: [] }];
}

function para(index: number, value: string): SourceBlock {
  return { kind: "paragraph", text: text(value), sourceRef: `p[${index}]` };
}

function heading(index: number, level: number, value: string): SourceBlock {
  return { kind: "heading", level, text: text(value), sourceRef: `p[${index}]` };
}

function expectCode(fn: () => unknown, code: string): void {
  expect.assertions(1);
  try {
    fn();
  } catch (error) {
    expect((error as ImportValidationError).code).toBe(code);
  }
}

describe("extractMetadata", () => {
  it("finds MT:/MD: despite a leading image and a leading URL paragraph", () => {
    const blocks: SourceBlock[] = [
      { kind: "image", sourceRef: "p[0]", description: "inline image" },
      para(1, "https://example.com/quetext-report/123"),
      para(2, "MT: BankonBet Casino Online"),
      para(3, "MD: Learn about BankonBet."),
      heading(4, 1, "BankonBet Casino Online in Deutschland 2026"),
    ];

    const result = extractMetadata(blocks);
    expect(result.seo.title).toBe("BankonBet Casino Online");
    expect(result.seo.description).toBe("Learn about BankonBet.");
    expect(result.preamble.map((b) => b.sourceRef)).toEqual(["p[0]", "p[1]"]);
  });

  it("treats a missing MT: paragraph as an empty title, not an error", () => {
    const blocks: SourceBlock[] = [para(0, "MD: only description"), heading(1, 1, "Title")];
    const result = extractMetadata(blocks);
    expect(result.seo.title).toBe("");
    expect(result.seo.description).toBe("only description");
  });

  it("treats a missing MD: paragraph as an empty description, not an error", () => {
    const blocks: SourceBlock[] = [para(0, "MT: only title"), heading(1, 1, "Title")];
    const result = extractMetadata(blocks);
    expect(result.seo.title).toBe("only title");
    expect(result.seo.description).toBe("");
  });

  it("reads Meta Title, Meta Description, and the slug line", () => {
    const blocks: SourceBlock[] = [
      para(0, "Meta Title: Non GamStop Betting Sites UK: 10 Bookies Compared for 2026"),
      para(1, ""),
      para(2, "Meta Description: Non GamStop betting sites for UK punters, ranked on payout speed."),
      para(3, "slug: new"),
      heading(4, 1, "Non GamStop Betting Sites UK"),
    ];
    const result = extractMetadata(blocks);
    expect(result.seo.title).toBe("Non GamStop Betting Sites UK: 10 Bookies Compared for 2026");
    expect(result.seo.description).toBe("Non GamStop betting sites for UK punters, ranked on payout speed.");
    expect(result.seo.slug).toBe("new");
    expect(result.preamble.map((block) => block.sourceRef)).toEqual(["p[1]"]);
  });

  it("treats no title or description line as empty metadata, ignoring any preamble", () => {
    const blocks: SourceBlock[] = [para(0, "Notes for the editor"), para(1, "slug: new"), heading(2, 1, "Title")];
    const result = extractMetadata(blocks);
    expect(result.seo.title).toBe("");
    expect(result.seo.description).toBe("");
    expect(result.seo.slug).toBe("new");
    expect(result.preamble.map((b) => b.sourceRef)).toEqual(["p[0]"]);
  });

  it("rejects a duplicate MT: paragraph", () => {
    const blocks: SourceBlock[] = [
      para(0, "MT: first"),
      para(1, "MT: second"),
      para(2, "MD: description"),
      heading(3, 1, "Title"),
    ];
    expectCode(() => extractMetadata(blocks), "duplicate-mt");
  });

  it("rejects an empty MT: value", () => {
    const blocks: SourceBlock[] = [para(0, "MT:"), para(1, "MD: description"), heading(2, 1, "Title")];
    expectCode(() => extractMetadata(blocks), "empty-mt");
  });

  it("treats MT:/MD: appearing after H1 as missing (never searched there)", () => {
    const blocks: SourceBlock[] = [heading(0, 1, "Title"), para(1, "MT: too late"), para(2, "MD: too late")];
    const result = extractMetadata(blocks);
    expect(result.seo.title).toBe("");
    expect(result.seo.description).toBe("");
  });

  it("does not match prefixes that merely look similar to MT:/MD:", () => {
    const blocks: SourceBlock[] = [
      para(0, "MTX: not metadata"),
      para(1, "MDsomething: not metadata either"),
      para(2, "MT: real title"),
      para(3, "MD: real description"),
      heading(4, 1, "Title"),
    ];
    const result = extractMetadata(blocks);
    expect(result.seo.title).toBe("real title");
    expect(result.preamble.map((b) => b.sourceRef)).toEqual(["p[0]", "p[1]"]);
  });

  it("requires MT: before MD: by default", () => {
    const blocks: SourceBlock[] = [para(0, "MD: description"), para(1, "MT: title"), heading(2, 1, "Title")];
    expectCode(() => extractMetadata(blocks), "mt-after-md");
  });

  it("requires at least one Heading 1", () => {
    const blocks: SourceBlock[] = [para(0, "MT: title"), para(1, "MD: description")];
    expectCode(() => extractMetadata(blocks), "missing-h1");
  });
});
