import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { FillDraftSourceError, loadFillDraftArticle } from "../../src/cli/fill-draft.js";

vi.mock("../../src/docx/parse.js", () => ({
  parseDocx: () => {
    throw new Error("parseDocx should not be called");
  },
}));

describe("loadFillDraftArticle", () => {
  it("reads article-ir.json and does not parse a DOCX", async () => {
    const dir = await mkdtemp(join(tmpdir(), "word-to-wp-"));
    const irPath = join(dir, "article-ir.json");
    await writeFile(
      irPath,
      JSON.stringify({
        source: { fileName: "https://example.com", sha256: "abc", byteSize: 1, importedAt: "2026-10-16T00:00:00.000Z" },
        seo: { title: "Title", description: "Description" },
        welcome: { title: [{ text: "Title", marks: [] }], paragraph: { type: "paragraph", content: [{ text: "Body", marks: [] }], sourceRef: "p" } },
        sections: [],
        ignored: [],
        warnings: [],
      }),
      "utf8",
    );

    const ir = await loadFillDraftArticle({ ir: irPath });
    expect(ir.seo.title).toBe("Title");
    expect(ir.sections).toEqual([]);
  });

  it("refuses when both sources are set", async () => {
    await expect(loadFillDraftArticle({ docx: "a.docx", ir: "a.json" })).rejects.toBeInstanceOf(FillDraftSourceError);
  });
});
