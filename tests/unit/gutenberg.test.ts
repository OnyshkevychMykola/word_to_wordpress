import { describe, expect, it } from "vitest";
import { parseGutenberg } from "../../src/wordpress/gutenberg.js";
import { splitManagedRegion } from "../../src/wordpress/managed-region.js";
import { parseTargetPageId } from "../../src/wordpress/rest-read.js";
import { loadSiteProfile } from "../../src/wordpress/site-profile.js";
import { serializeManagedFragment } from "../../src/transform/serialize-gutenberg.js";
import type { ArticleIR } from "../../src/model/article-ir.js";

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
  it("parses nested ACF JSON and splits prefix from managed content", async () => {
    const blocks = parseGutenberg(source);
    expect(blocks.map((b) => b.name)).toEqual(["npt/g-section", "npt/g-section"]);
    expect(blocks[0]!.innerBlocks[0]!.name).toBe("acf/cards-casino-games");

    const profile = await loadSiteProfile("profiles/bankonbet-deutschland.yaml");
    const split = splitManagedRegion(blocks, profile);
    expect(split.prefix).toHaveLength(1);
    expect(split.managed).toHaveLength(1);
    expect(split.preservedInsideManaged.map((b) => b.name)).toEqual(["acf/bonuses-list"]);
  });

  it("re-parses a generated managed fragment", async () => {
    const profile = await loadSiteProfile("profiles/bankonbet-deutschland.yaml");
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
