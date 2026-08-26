import { describe, expect, it } from "vitest";
import { buildCoreContentHtml } from "../../src/transform/serialize-core-content.js";
import { parseGutenberg } from "../../src/wordpress/gutenberg.js";
import type { ArticleIR, SectionNode } from "../../src/model/article-ir.js";

const child: SectionNode = {
  id: "s1 > Lukrative Boni#0",
  level: 3,
  title: [{ text: "Lukrative Boni", marks: [] }],
  directContent: [{ type: "paragraph", content: [{ text: "Bonus text", marks: [] }], sourceRef: "p[2]" }],
  children: [],
  sourceRef: "p[2]",
};

const parent: SectionNode = {
  id: "s1",
  level: 2,
  title: [{ text: "Was ist BankonBet?", marks: [] }],
  directContent: [{ type: "paragraph", content: [{ text: "Intro text", marks: [] }], sourceRef: "p[1]" }],
  children: [child],
  sourceRef: "p[1]",
};

const ir: ArticleIR = {
  source: { fileName: "x.docx", sha256: "a", byteSize: 1, importedAt: "2026-01-01T00:00:00.000Z" },
  seo: { title: "T", description: "D" },
  welcome: { title: [{ text: "W", marks: [] }], paragraph: { type: "paragraph", content: [{ text: "P", marks: [] }], sourceRef: "p[0]" } },
  sections: [parent],
  ignored: [],
  warnings: [],
};

describe("buildCoreContentHtml", () => {
  it("nests an h3 child as its own Section block inside the parent, not flattened alongside it", () => {
    const html = buildCoreContentHtml(ir);
    const [container] = parseGutenberg(html);

    expect(container!.name).toBe("hc/container");
    // welcome + the one h2 parent section only - the h3 child must NOT appear as a sibling top-level section.
    const topSections = container!.innerBlocks.filter((b) => b.name === "hc/alternate-group-section");
    expect(topSections).toHaveLength(2);

    const parentSection = topSections[1]!;
    expect(parentSection.innerHTML).toContain("Was ist BankonBet?");

    const nestedSections = parentSection.innerBlocks.filter((b) => b.name === "hc/alternate-group-section");
    expect(nestedSections).toHaveLength(1);
    expect(nestedSections[0]!.innerHTML).toContain("Lukrative Boni");
  });
});
