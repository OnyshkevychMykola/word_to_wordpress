import { describe, expect, it } from "vitest";
import { normalizeCustomTheme, planFieldsForTheme, validateCustomTheme } from "../../src/theme/custom-theme.js";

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
  });
});
