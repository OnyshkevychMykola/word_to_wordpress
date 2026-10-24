export type ThemeId = "tc-review" | "jupiter";

export type ThemePreset = {
  id: ThemeId;
  container?: string;
  section?: string;
  faqMarkup: ThemeId;
};

const PRESETS: Record<ThemeId, ThemePreset> = {
  "tc-review": {
    id: "tc-review",
    container: "hc/container",
    section: "hc/alternate-group-section",
    faqMarkup: "tc-review",
  },
  jupiter: {
    id: "jupiter",
    section: "hb/g-section",
    faqMarkup: "jupiter",
  },
};

/** Field keys written into the built-in FAQ block. The summary shows these after a run. */
export const THEME_FAQ_KEYS: Record<ThemeId, { repeater: string; question: string; answer: string }> = {
  jupiter: {
    repeater: "field_634fc7558a77a",
    question: "field_634fc77a8a77b",
    answer: "field_634fc78b8a77c",
  },
  "tc-review": {
    repeater: "field_68e275671ab90",
    question: "field_68e275771ab91",
    answer: "field_68e2757f1ab92",
  },
};

export function themePreset(id: string | undefined): ThemePreset | undefined {
  const key = id?.trim();
  if (!key) return undefined;
  return PRESETS[key as ThemeId];
}
