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

const wrapperBlocks = { container: "hc/container", section: "hc/alternate-group-section" };

describe("buildCoreContentHtml", () => {
  it("nests an h3 child as its own Section block inside the parent, not flattened alongside it, when wrapperBlocks is supplied", () => {
    const html = buildCoreContentHtml(ir, { wrapperBlocks });
    const blocks = parseGutenberg(html);
    const container = blocks.find((block) => block.name === "hc/container");

    expect(container?.name).toBe("hc/container");
    expect(html).not.toContain(">P</p>");
    const topSections = container!.innerBlocks.filter((b) => b.name === "hc/alternate-group-section");
    expect(topSections).toHaveLength(1);

    const parentSection = topSections[0]!;
    expect(parentSection.innerHTML).toContain("Was ist BankonBet?");

    const nestedSections = parentSection.innerBlocks.filter((b) => b.name === "hc/alternate-group-section");
    expect(nestedSections).toHaveLength(1);
    expect(nestedSections[0]!.innerHTML).toContain("Lukrative Boni");
  });

  it("renders flat plain core blocks with no container/section wrapper when wrapperBlocks is omitted", () => {
    const html = buildCoreContentHtml(ir);
    const blocks = parseGutenberg(html);

    expect(blocks.some((b) => b.name === "hc/container" || b.name === "hc/alternate-group-section")).toBe(false);
    expect(html).toContain("Was ist BankonBet?");
    expect(html).toContain("Lukrative Boni");
  });

  it("wraps sections without an outer container when only wrapperBlocks.section is given", () => {
    const html = buildCoreContentHtml(ir, { wrapperBlocks: { section: "hc/alternate-group-section" } });
    const blocks = parseGutenberg(html);

    expect(blocks.some((b) => b.name === "hc/container")).toBe(false);
    const topSections = blocks.filter((b) => b.name === "hc/alternate-group-section");
    expect(topSections).toHaveLength(1);
  });

  it("wraps in an outer container without per-section wrapping when only wrapperBlocks.container is given", () => {
    const html = buildCoreContentHtml(ir, { wrapperBlocks: { container: "hc/container" } });
    const container = parseGutenberg(html).find((block) => block.name === "hc/container");

    expect(container!.name).toBe("hc/container");
    expect(container!.innerBlocks.some((b) => b.name === "hc/alternate-group-section")).toBe(false);
    expect(container!.innerHTML).toContain("Was ist BankonBet?");
  });

  it("writes TC review FAQ markup inside the hc section", () => {
    const html = buildCoreContentHtml(withFaq(), {
      wrapperBlocks: { container: "hc/container", section: "hc/alternate-group-section" },
      faqMarkup: "tc-review",
    });
    expect(html).toContain("wp:hc/container");
    expect(html).toContain("wp:acf/faq");
    expect(html).toContain('"field_68e275771ab91":"What is the bonus?"');
    expect(html).toContain('"field_68e2757f1ab92":"100 free spins."');
    expect(html).toContain('"6ad4fcab66861"');
    expect(html).not.toContain("wp:html");
  });

  it("writes Jupiter FAQ markup in an hb section and no container", () => {
    const html = buildCoreContentHtml(withFaq(), {
      wrapperBlocks: { section: "hb/g-section" },
      faqMarkup: "jupiter",
    });
    expect(html).toContain("wp:hb/g-section");
    expect(html).not.toContain("wp:hc/container");
    expect(html).toContain("wp:acf/faq");
    expect(html).toContain('"field_634fc77a8a77b":"What is the bonus?"');
    expect(html).toContain('"field_634fc78b8a77c":"100 free spins."');
    expect(html).not.toContain("wp:html");
  });

  it("puts the text before the first table into a middle media block and keeps bold words", () => {
    const section = {
      ...parent,
      directContent: [
        {
          type: "paragraph" as const,
          content: [
            { text: "First ", marks: [] },
            { text: "bonus", marks: [{ type: "strong" as const }] },
          ],
          sourceRef: "p1",
        },
        { type: "paragraph" as const, content: [{ text: "Second paragraph.", marks: [] }], sourceRef: "p2" },
        {
          type: "table" as const,
          headerRows: 0,
          rows: [[{ content: [{ text: "Cell", marks: [] }] }]],
          sourceRef: "t",
        },
      ],
    };
    const html = buildCoreContentHtml({ ...ir, sections: [section] }, { faqMarkup: "jupiter", mediaSections: [0] });
    const media = html.slice(html.indexOf("wp:acf/media-block"), html.indexOf("wp:table"));
    expect(media).toContain('"field_651e4b43c98bb":"Was ist BankonBet?"');
    expect(media).toContain('"field_64c2562aa5c0e":"middle"');
    expect(media).toContain("<p>First <strong>bonus</strong></p>");
    expect(media).toContain("<p>Second paragraph.</p>");
    expect(media).not.toContain("wp:html");
    expect(media).not.toContain("Cell");
    expect(media).not.toContain("Lukrative Boni");
    expect(html).toContain("Cell");
    expect(html).toContain("Lukrative Boni");

    const tc = buildCoreContentHtml({ ...ir, sections: [section] }, { faqMarkup: "tc-review", mediaSections: [0] });
    const tcMedia = tc.slice(tc.indexOf("wp:acf/media-block-v2"), tc.indexOf("wp:table"));
    expect(tcMedia).toContain('"field_68511e4468631":"Was ist BankonBet?"');
    expect(tcMedia).toContain('"field_692453d1310e3":"center"');
    expect(tcMedia).toContain("<p>First <strong>bonus</strong></p>");
    expect(tcMedia).toContain("<p>Second paragraph.</p>");
    expect(tcMedia).not.toContain("wp:html");
    expect(tcMedia).not.toContain("Cell");

    const custom = buildCoreContentHtml(
      { ...ir, sections: [section] },
      { wrapperBlocks: { section: "custom/section" }, mediaMarkup: "jupiter", mediaSections: [0] },
    );
    expect(custom).toContain("wp:custom/section");
    expect(custom).toContain("wp:acf/media-block");
    expect(custom).not.toContain("media-block-v2");
    expect(custom).not.toContain("field_634fc7558a77a");
  });

  it("writes a second welcome paragraph and keeps a section that follows the FAQ after it", () => {
    const html = buildCoreContentHtml({
      ...ir,
      welcome: {
        ...ir.welcome,
        following: [{ type: "paragraph", content: [{ text: "Second intro paragraph.", marks: [] }], sourceRef: "w2" }],
      },
      sections: [parent, { ...parent, id: "s2", title: [{ text: "Closing note", marks: [] }], directContent: [], children: [] }],
      faq: { ...withFaq().faq!, position: 1 },
    });
    expect(html).not.toContain("Second intro paragraph.");
    expect(html.indexOf("Was ist BankonBet?")).toBeLessThan(html.indexOf(">FAQ</h2>"));
    expect(html.indexOf(">FAQ</h2>")).toBeLessThan(html.indexOf("Closing note"));
  });
});

function withFaq(): ArticleIR {
  return {
    ...ir,
    faq: {
      heading: [{ text: "FAQ", marks: [] }],
      items: [
        {
          question: [{ text: "What is the bonus?", marks: [] }],
          answer: [{ type: "paragraph", content: [{ text: "100 free spins.", marks: [] }], sourceRef: "a" }],
          sourceRefs: ["q"],
        },
      ],
    },
  };
}
