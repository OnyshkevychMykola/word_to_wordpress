import { describe, expect, it } from "vitest";
import { welcomeAcfWrite } from "../../src/wordpress/welcome-acf.js";

describe("welcomeAcfWrite", () => {
  it("writes only the title and text keys that the page already exposes", () => {
    const result = welcomeAcfWrite(
      { title: "Old", text: "Old text", show_welcome_section: "1", background_image: "" },
      "Casino ohne Limit",
      "Ein Casino ohne Limit.",
    );
    expect(result).toEqual({ payload: { title: "Casino ohne Limit", text: "Ein Casino ohne Limit." } });
  });

  it("does not guess keys when REST still returns an empty acf list", () => {
    const result = welcomeAcfWrite([], "H1", "Intro");
    expect("message" in result && result.message).toMatch(/show_in_rest/);
  });
});
