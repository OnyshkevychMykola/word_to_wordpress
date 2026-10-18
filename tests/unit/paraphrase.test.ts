import { describe, expect, it } from "vitest";
import { DEFAULT_PARAPHRASE_PROMPT, ParaphraseError, collectLeaves, paraphraseArticle } from "../../src/ai/paraphrase.js";
import type { RewriteProvider } from "../../src/ai/rewrite-provider.js";
import type { SourceArticle } from "../../src/html/extract-article.js";
import { sourceArticleToIr } from "../../src/html/to-article-ir.js";

const meta = { sha256: "abc", byteSize: 10, importedAt: "2026-10-16T00:00:00.000Z" };

function sampleIr() {
  const blocks: SourceArticle["blocks"] = [
    { type: "heading", level: 1, text: "Welcome bonus" },
    { type: "paragraph", text: "The offer is 100 free spins." },
    { type: "heading", level: 2, text: "How to claim" },
    { type: "paragraph", text: "Open the cashier." },
  ];
  return sourceArticleToIr({ url: "https://example.com/bonus", title: "Welcome bonus", blocks, ignoredImages: 0 }, meta);
}

describe("paraphraseArticle", () => {
  it("replaces leaf text and keeps the section count", async () => {
    const ir = sampleIr();
    const provider: RewriteProvider = {
      async complete() {
        const leaves = collectLeaves(ir).map((leaf) => ({ ...leaf, text: `Edited ${leaf.text}` }));
        return { content: JSON.stringify({ leaves }) };
      },
    };
    const rewritten = await paraphraseArticle(ir, provider);
    expect(rewritten.sections).toHaveLength(ir.sections.length);
    expect(rewritten.seo.title).toBe("Edited Welcome bonus");
    expect(ir.seo.title).toBe("Welcome bonus");
  });

  it("sends a saved prompt instead of the built-in one", async () => {
    const ir = sampleIr();
    let system = "";
    const provider: RewriteProvider = {
      async complete(request) {
        system = request.system;
        const leaves = collectLeaves(ir).map((leaf) => ({ ...leaf, text: leaf.text }));
        return { content: JSON.stringify({ leaves }) };
      },
    };
    await paraphraseArticle(ir, provider, { prompt: "Use the house tone." });
    expect(system.startsWith("Use the house tone.")).toBe(true);
    expect(system).toContain("Keep any <b> tags");
    expect(system).not.toContain("You paraphrase one article");
  });

  it("uses the built-in prompt when no custom text is saved", async () => {
    const ir = sampleIr();
    let system = "";
    const provider: RewriteProvider = {
      async complete(request) {
        system = request.system;
        return { content: JSON.stringify({ leaves: collectLeaves(ir) }) };
      },
    };
    await paraphraseArticle(ir, provider, { prompt: "   " });
    expect(system.startsWith(DEFAULT_PARAPHRASE_PROMPT)).toBe(true);
  });

  it("rejects a response that drops a leaf", async () => {
    const ir = sampleIr();
    const provider: RewriteProvider = {
      async complete() {
        return { content: JSON.stringify({ leaves: collectLeaves(ir).slice(1) }) };
      },
    };
    await expect(paraphraseArticle(ir, provider)).rejects.toMatchObject({ code: "leaf-mismatch" });
  });

  it("rejects a response that adds a leaf", async () => {
    const ir = sampleIr();
    const provider: RewriteProvider = {
      async complete() {
        return { content: JSON.stringify({ leaves: [...collectLeaves(ir), { id: "extra", text: "nope" }] }) };
      },
    };
    await expect(paraphraseArticle(ir, provider)).rejects.toBeInstanceOf(ParaphraseError);
  });

  it("retries once when the first response is not JSON", async () => {
    const ir = sampleIr();
    let calls = 0;
    const provider: RewriteProvider = {
      async complete() {
        calls += 1;
        if (calls === 1) return { content: "not json" };
        return { content: JSON.stringify({ leaves: collectLeaves(ir).map((leaf) => ({ ...leaf, text: `${leaf.text} ok` })) }) };
      },
    };
    const rewritten = await paraphraseArticle(ir, provider);
    expect(calls).toBe(2);
    expect(rewritten.seo.title).toBe("Welcome bonus ok");
  });

  it("refuses an article above the prompt limit without calling the model", async () => {
    const ir = sampleIr();
    ir.welcome.paragraph = {
      type: "paragraph",
      content: [{ text: "a".repeat(80_001), marks: [] }],
      sourceRef: "block[1]",
    };
    ir.seo.description = "a".repeat(80_001);
    const provider: RewriteProvider = {
      async complete() {
        throw new Error("provider should not be called");
      },
    };
    await expect(paraphraseArticle(ir, provider)).rejects.toMatchObject({ code: "article-too-large" });
  });
});
