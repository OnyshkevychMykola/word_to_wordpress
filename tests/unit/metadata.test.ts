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

  it("rejects a missing MT: paragraph", () => {
    const blocks: SourceBlock[] = [para(0, "MD: only description"), heading(1, 1, "Title")];
    expectCode(() => extractMetadata(blocks), "missing-mt");
  });

  it("rejects a missing MD: paragraph", () => {
    const blocks: SourceBlock[] = [para(0, "MT: only title"), heading(1, 1, "Title")];
    expectCode(() => extractMetadata(blocks), "missing-md");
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
    expectCode(() => extractMetadata(blocks), "missing-mt");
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
