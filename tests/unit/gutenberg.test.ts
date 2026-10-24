import { describe, expect, it } from "vitest";
import { parseGutenberg } from "../../src/wordpress/gutenberg.js";
import { splitManagedRegion } from "../../src/wordpress/managed-region.js";
import { parseTargetPageId } from "../../src/wordpress/rest-read.js";
import type { SiteProfile } from "../../src/wordpress/site-profile.js";
import { serializeManagedFragment } from "../../src/transform/serialize-gutenberg.js";
import type { ArticleIR } from "../../src/model/article-ir.js";

const profile: SiteProfile = {
  profileVersion: 1,
  site: { baseUrl: "https://example.com", postType: "page", restCollection: "/wp-json/wp/v2/pages", writer: "rest" },
  source: {
    metaTitlePattern: "^\\s*MT\\s*:\\s*(.+)$",
    metaDescriptionPattern: "^\\s*MD\\s*:\\s*(.+)$",
    faqAliases: ["faq"],
    preserveStrong: true,
    preserveEmphasis: true,
    importImages: false,
  },
  managedRegion: { strategy: "block-structure", rule: "Keep blocks before the first media block." },
  blocks: {
    section: "npt/g-section",
    mediaBlock: "acf/media-block",
    faq: "acf/faq",
    paragraph: "core/paragraph",
    list: "core/list",
    table: "core/table",
  },
  meta: {
    welcomeTitle: "acf.welcome_section.title:field_example",
    welcomeParagraph: "acf.welcome_section.paragraph:field_example",
    yoastTitle: "yoast-seo/editor.getSeoTitle",
    yoastDescription: "yoast-seo/editor.getDescription",
  },
  behavior: { preserveExistingMedia: true, preservePostTitle: true, preserveSlug: true, rejectPublishedTarget: true },
};

const source = `<!-- wp:npt/g-section -->
<section><!-- wp:acf/cards-casino-games {"name":"acf/cards-casino-games","data":{"x":1}} /-->
</section>
<!-- /wp:npt/g-section -->
<!-- wp:npt/g-section -->
<section><!-- wp:acf/media-block {"name":"acf/media-block","data":{"title":"Was ist BankonBet?"}} -->
<div></div>
<!-- /wp:acf/media-block -->
<!-- wp:acf/bonuses-list {"name":"acf/bonuses-list","data":{}} /-->
</section>
<!-- /wp:npt/g-section -->`;

describe("gutenberg + managed region", () => {
  it("parses nested ACF JSON and splits prefix from managed content", () => {
    const blocks = parseGutenberg(source);
    expect(blocks.map((b) => b.name)).toEqual(["npt/g-section", "npt/g-section"]);
    expect(blocks[0]!.innerBlocks[0]!.name).toBe("acf/cards-casino-games");

    const split = splitManagedRegion(blocks, profile);
    expect(split.prefix).toHaveLength(1);
    expect(split.managed).toHaveLength(1);
    expect(split.preservedInsideManaged.map((b) => b.name)).toEqual(["acf/bonuses-list"]);
  });

  it("re-parses a generated managed fragment", () => {
    const ir: ArticleIR = {
      source: { fileName: "x.docx", sha256: "a", byteSize: 1, importedAt: "2026-01-01T00:00:00.000Z" },
      seo: { title: "T", description: "D" },
      welcome: { title: [{ text: "W", marks: [] }], paragraph: { type: "paragraph", content: [{ text: "P", marks: [] }], sourceRef: "p[0]" } },
      sections: [
        {
          id: "s1",
          level: 2,
          title: [{ text: "One", marks: [] }],
          directContent: [{ type: "paragraph", content: [{ text: "Hello", marks: [] }], sourceRef: "p[1]" }],
          children: [],
          sourceRef: "p[1]",
        },
      ],
      ignored: [],
      warnings: [],
    };
    const fragment = serializeManagedFragment(ir, profile, []);
    const parsed = parseGutenberg(fragment);
    expect(parsed[0]!.name).toBe("npt/g-section");
    expect(parsed[0]!.innerBlocks[0]!.name).toBe("acf/media-block");
  });
});

describe("parseTargetPageId", () => {
  it("reads post= from an edit URL", () => {
    expect(parseTargetPageId("https://example.com/wp-admin/post.php?post=2&action=edit")).toBe(2);
  });
});
