import { describe, expect, it } from "vitest";
import { yoastResultMatches } from "../../src/wordpress/yoast-bulk.js";

describe("yoastResultMatches", () => {
  it("accepts a result whose rendered fields contain the sent title and description", () => {
    expect(
      yoastResultMatches(
        { results: [{ success: true, rendered: { seo_title: "Title - Site", meta_description: "A description" } }] },
        "Title",
        "A description",
      ),
    ).toBe(true);
  });

  it("rejects a success that rendered the fields empty", () => {
    expect(yoastResultMatches({ results: [{ success: true, rendered: { seo_title: "", meta_description: "" } }] }, "Title", "Description")).toBe(
      false,
    );
  });
});
