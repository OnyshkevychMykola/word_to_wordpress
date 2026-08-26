import { describe, expect, it } from "vitest";
import { checkCoverage } from "../../src/transform/coverage.js";
import { ImportValidationError } from "../../src/model/validation.js";
import type { SectionNode } from "../../src/model/article-ir.js";
import type { SourceBlock } from "../../src/docx/extract.js";

function text(value: string) {
  return [{ text: value, marks: [] }];
}

describe("checkCoverage", () => {
  const allBlocks: SourceBlock[] = [
    { kind: "paragraph", text: text("MT: t"), sourceRef: "p[0]" },
    { kind: "paragraph", text: text("MD: d"), sourceRef: "p[1]" },
    { kind: "heading", level: 1, text: text("H1"), sourceRef: "p[2]" },
    { kind: "paragraph", text: text("welcome para"), sourceRef: "p[3]" },
    { kind: "heading", level: 2, text: text("Section"), sourceRef: "p[4]" },
    { kind: "paragraph", text: text("body"), sourceRef: "p[5]" },
  ];

  const wellFormedSection: SectionNode = {
    id: "Section#0",
    level: 2,
    title: text("Section"),
    directContent: [{ type: "paragraph", content: text("body"), sourceRef: "p[5]" }],
    children: [],
    sourceRef: "p[4]",
  };

  it("passes when every block is accounted for", () => {
    expect(() =>
      checkCoverage({
        allBlocks,
        mtSourceRef: "p[0]",
        mdSourceRef: "p[1]",
        h1SourceRef: "p[2]",
        welcomeParagraphSourceRef: "p[3]",
        sections: [wellFormedSection],
        ignored: [],
      }),
    ).not.toThrow();
  });

  it("throws content-loss-detected when a block is unaccounted for", () => {
    const sectionMissingBody: SectionNode = { ...wellFormedSection, directContent: [] };
    try {
      checkCoverage({
        allBlocks,
        mtSourceRef: "p[0]",
        mdSourceRef: "p[1]",
        h1SourceRef: "p[2]",
        welcomeParagraphSourceRef: "p[3]",
        sections: [sectionMissingBody],
        ignored: [],
      });
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(ImportValidationError);
      expect((error as ImportValidationError).code).toBe("content-loss-detected");
      expect((error as ImportValidationError).message).toContain("p[5]");
    }
  });

  it("counts explicitly ignored elements as covered", () => {
    const sectionMissingBody: SectionNode = { ...wellFormedSection, directContent: [] };
    expect(() =>
      checkCoverage({
        allBlocks,
        mtSourceRef: "p[0]",
        mdSourceRef: "p[1]",
        h1SourceRef: "p[2]",
        welcomeParagraphSourceRef: "p[3]",
        sections: [sectionMissingBody],
        ignored: [{ sourceRef: "p[5]", reason: "unsupported-element", description: "test" }],
      }),
    ).not.toThrow();
  });
});
