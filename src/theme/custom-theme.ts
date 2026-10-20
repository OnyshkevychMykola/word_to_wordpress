export type CustomTheme = {
  id: string;
  name: string;
  container: string;
  section: string;
  faqRepeater: string;
  faqQuestion: string;
  faqAnswer: string;
};

const BLOCK_NAME_PATTERN = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*\/[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const BUILTIN_THEME_IDS = new Set(["tc-review", "jupiter"]);

export function supportsMediaBlock(themeId: string | undefined): boolean {
  return themeId === "tc-review" || themeId === "jupiter";
}

export function normalizeCustomTheme(input: Partial<CustomTheme>, id: string): CustomTheme {
  return {
    id,
    name: input.name?.trim() ?? "",
    container: input.container?.trim() ?? "",
    section: input.section?.trim() ?? "",
    faqRepeater: input.faqRepeater?.trim() ?? "",
    faqQuestion: input.faqQuestion?.trim() ?? "",
    faqAnswer: input.faqAnswer?.trim() ?? "",
  };
}

/** Returns a Ukrainian message when the form cannot be saved. */
export function validateCustomTheme(input: Partial<CustomTheme>, existingNames: string[]): string | null {
  const name = input.name?.trim() ?? "";
  if (!name) return "Вкажіть назву теми.";
  if (existingNames.some((existing) => existing.trim().toLowerCase() === name.toLowerCase())) {
    return "Тема з такою назвою вже є.";
  }
  for (const [label, value] of [
    ["Контейнер", input.container],
    ["Секція", input.section],
  ] as const) {
    const trimmed = value?.trim() ?? "";
    if (trimmed && !BLOCK_NAME_PATTERN.test(trimmed)) {
      return `${label} має вигляд namespace/block-name, наприклад hc/container.`;
    }
  }
  const filled = [input.faqRepeater, input.faqQuestion, input.faqAnswer].filter((value) => value?.trim()).length;
  if (filled > 0 && filled < 3) return "Три ключі FAQ заповніть усі або не заповнюйте жодного.";
  return null;
}

export function normalizeStoredThemes(value: unknown): CustomTheme[] {
  if (!Array.isArray(value)) return [];
  const themes: CustomTheme[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const theme = item as Partial<CustomTheme>;
    const id = String(theme.id ?? "").trim();
    const name = String(theme.name ?? "").trim();
    if (!id || !name || BUILTIN_THEME_IDS.has(id)) continue;
    themes.push(normalizeCustomTheme(theme, id));
  }
  return themes;
}

/** Built-in themes keep their preset. A saved theme is passed as the five fill-draft fields. */
export function planFieldsForTheme(themeId: string | undefined, themes: CustomTheme[]): Record<string, string> {
  const id = themeId?.trim() ?? "";
  if (!id) return {};
  if (BUILTIN_THEME_IDS.has(id)) return { theme: id };
  const custom = themes.find((theme) => theme.id === id);
  if (!custom) return { theme: id };
  const fields: Record<string, string> = {};
  if (custom.container) fields.containerBlock = custom.container;
  if (custom.section) fields.sectionBlock = custom.section;
  if (custom.faqRepeater && custom.faqQuestion && custom.faqAnswer) {
    fields.acfFaqRepeaterKey = custom.faqRepeater;
    fields.acfFaqQuestionKey = custom.faqQuestion;
    fields.acfFaqAnswerKey = custom.faqAnswer;
  }
  return fields;
}
