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

export function themePreset(id: string | undefined): ThemePreset | undefined {
  const key = id?.trim();
  if (!key) return undefined;
  return PRESETS[key as ThemeId];
}
