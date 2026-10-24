import { describe, expect, it } from "vitest";
import { importCustomThemes, normalizeCustomTheme, planFieldsForTheme, supportsMediaBlock, validateCustomTheme } from "../../src/theme/custom-theme.js";

const saved = normalizeCustomTheme(
  {
    name: "Nova",
    container: "hc/container",
    section: "hb/g-section",
    faqRepeater: "field_a",
    faqQuestion: "field_b",
    faqAnswer: "field_c",
  },
  "custom-nova",
);

describe("custom themes", () => {
  it("rejects a blank name, a duplicate name, a bad block name, and a partial FAQ key set", () => {
    expect(validateCustomTheme({ name: "  " }, [])).toBe("Вкажіть назву теми.");
    expect(validateCustomTheme({ name: "Nova" }, ["nova"])).toBe("Тема з такою назвою вже є.");
    expect(validateCustomTheme({ name: "Site", container: "wp-block-hc-container" }, [])).toMatch(/^Контейнер/);
    expect(validateCustomTheme({ name: "Site", faqRepeater: "field_a" }, [])).toBe("Три ключі FAQ заповніть усі або не заповнюйте жодного.");
    expect(validateCustomTheme({ name: "Jupiter" }, [])).toBe("Ця назва зарезервована для вбудованої теми.");
    expect(validateCustomTheme({ name: "Site", mediaBlock: "wp" }, [])).toBe("Media block може бути порожнім, jupiter або tc-review.");
  });

  it("imports several themes and skips invalid rows", () => {
    const result = importCustomThemes(
      [
        { name: "Atlas", containerBlock: "hc/container", section: "hb/g-section" },
        { name: "Jupiter", container: "hc/container" },
        { name: "Nova", section: "hb/g-section" },
        null,
      ],
      [saved],
      (index) => `custom-import-${index}`,
    );
    expect(result.added.map((theme) => theme.id)).toEqual(["custom-import-0"]);
    expect(result.added[0]?.container).toBe("hc/container");
    expect(result.errors).toEqual([
      "Jupiter: Ця назва зарезервована для вбудованої теми.",
      "Nova: Тема з такою назвою вже є.",
      "Тема 4: очікується об'єкт з назвою.",
    ]);
    expect(importCustomThemes({ themes: [] }, [], (index) => `custom-${index}`).errors).toEqual(["У файлі немає тем."]);
  });

  it("maps a saved theme onto the container, section, and FAQ keys", () => {
    expect(validateCustomTheme(saved, [])).toBeNull();
    expect(planFieldsForTheme("tc-review", [saved])).toEqual({ theme: "tc-review" });
    expect(planFieldsForTheme("", [saved])).toEqual({});
    expect(planFieldsForTheme("custom-nova", [saved])).toEqual({
      containerBlock: "hc/container",
      sectionBlock: "hb/g-section",
      acfFaqRepeaterKey: "field_a",
      acfFaqQuestionKey: "field_b",
      acfFaqAnswerKey: "field_c",
    });
    const withMedia = normalizeCustomTheme({ ...saved, mediaBlock: "jupiter" }, "custom-nova");
    expect(planFieldsForTheme("custom-nova", [withMedia]).mediaBlock).toBe("jupiter");
    expect(supportsMediaBlock("custom-nova", [saved])).toBe(false);
    expect(supportsMediaBlock("custom-nova", [withMedia])).toBe(true);
    expect(supportsMediaBlock("tc-review")).toBe(true);
    expect(importCustomThemes([{ name: "Atlas 2", mediaBlock: "tc-review" }], [], (index) => `custom-${index}`).added[0]?.mediaBlock).toBe("tc-review");
  });
});
