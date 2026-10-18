import { describe, expect, it, vi } from "vitest";
import { runImportUrl } from "../../src/cli/import-url.js";

describe("runImportUrl", () => {
  it("paraphrases, plans, and applies using the plan hash", async () => {
    const rewrite = vi.fn(async () => 0);
    const plan = vi.fn(async () => 0);
    const apply = vi.fn(async () => 0);

    const code = await runImportUrl(
      { url: "https://example.com/page", target: "74", out: "artifacts/import-1" },
      { rewrite, plan, apply, readPlanHash: async () => "abc123" },
    );

    expect(code).toBe(0);
    expect(rewrite).toHaveBeenCalledWith({ url: "https://example.com/page", out: "artifacts/import-1", lang: undefined });
    expect(plan).toHaveBeenCalledWith({ ir: expect.stringMatching(/article-ir\.json$/), target: "74", out: "artifacts/import-1" });
    expect(apply).toHaveBeenCalledWith({ run: "artifacts/import-1", confirm: "abc123" });
  });

  it("stops before WordPress when paraphrase fails", async () => {
    const plan = vi.fn(async () => 0);
    const apply = vi.fn(async () => 0);
    const code = await runImportUrl(
      { url: "https://example.com/page", target: "74", out: "artifacts/import-1" },
      { rewrite: async () => 1, plan, apply, readPlanHash: async () => "abc123" },
    );
    expect(code).toBe(1);
    expect(plan).not.toHaveBeenCalled();
    expect(apply).not.toHaveBeenCalled();
  });
});
