import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { runExtractUrl } from "../../src/cli/rewrite.js";

const html = `<!DOCTYPE html><html><head><title>Original title</title></head><body><main>
  <h1>Original heading</h1>
  <p>Original welcome paragraph that must stay unchanged.</p>
  <h2>Original section</h2>
  <p>Original section body.</p>
</main></body></html>`;

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("runExtractUrl", () => {
  it("writes the original article without calling a model", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(html, { status: 200, headers: { "content-type": "text/html" } })),
    );
    const out = await mkdtemp(join(tmpdir(), "extract-url-"));
    const code = await runExtractUrl({ url: "https://example.com/original", out });
    expect(code).toBe(0);
    const ir = JSON.parse(await readFile(join(out, "article-ir.json"), "utf8")) as {
      seo: { title: string };
      welcome: { paragraph: { type: string; content: Array<{ text: string }> } };
    };
    expect(ir.seo.title).toBe("Original heading");
    expect(ir.welcome.paragraph.type).toBe("paragraph");
    expect(ir.welcome.paragraph.content[0]?.text).toBe("Original welcome paragraph that must stay unchanged.");
    expect(fetch).toHaveBeenCalledOnce();
  });
});
