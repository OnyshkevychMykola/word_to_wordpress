export type MediaBlockKind = "jupiter" | "tc-review";

export type CustomTheme = {
  id: string;
  name: string;
  container: string;
  section: string;
  faqRepeater: string;
  faqQuestion: string;
  faqAnswer: string;
  mediaBlock: MediaBlockKind | "";
};

const BLOCK_NAME_PATTERN = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*\/[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const BUILTIN_THEME_IDS = new Set(["tc-review", "jupiter"]);
const RESERVED_THEME_NAMES = new Set(["tc review", "jupiter"]);

export function mediaBlockKind(value: string | undefined): MediaBlockKind | "" {
  const kind = value?.trim() ?? "";
  return kind === "jupiter" || kind === "tc-review" ? kind : "";
}

export function supportsMediaBlock(themeId: string | undefined, themes: CustomTheme[] = []): boolean {
  if (themeId === "tc-review" || themeId === "jupiter") return true;
  return Boolean(themes.find((theme) => theme.id === themeId)?.mediaBlock);
}

export type CustomThemeInput = Partial<Omit<CustomTheme, "mediaBlock">> & { mediaBlock?: string };

export function normalizeCustomTheme(input: CustomThemeInput, id: string): CustomTheme {
  return {
    id,
    name: input.name?.trim() ?? "",
    container: input.container?.trim() ?? "",
    section: input.section?.trim() ?? "",
    faqRepeater: input.faqRepeater?.trim() ?? "",
    faqQuestion: input.faqQuestion?.trim() ?? "",
    faqAnswer: input.faqAnswer?.trim() ?? "",
    mediaBlock: mediaBlockKind(input.mediaBlock),
  };
}

/** Returns a Ukrainian message when the form cannot be saved. */
export function validateCustomTheme(input: CustomThemeInput, existingNames: string[]): string | null {
  const name = input.name?.trim() ?? "";
  if (!name) return "Вкажіть назву теми.";
  if (RESERVED_THEME_NAMES.has(name.toLowerCase())) return "Ця назва зарезервована для вбудованої теми.";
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
  const media = input.mediaBlock?.trim() ?? "";
  if (media && !mediaBlockKind(media)) return "Media block може бути порожнім, jupiter або tc-review.";
  return null;
}

export function normalizeStoredThemes(value: unknown): CustomTheme[] {
  if (!Array.isArray(value)) return [];
  const themes: CustomTheme[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const theme = item as CustomThemeInput;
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
  if (custom.mediaBlock) fields.mediaBlock = custom.mediaBlock;
  return fields;
}

function themeText(row: Record<string, unknown>, keys: string[]): string {
  for (const key of keys) {
    if (typeof row[key] === "string") return row[key];
  }
  return "";
}

function themeImportItems(raw: unknown): { items: unknown[]; error?: string } {
  if (Array.isArray(raw)) return { items: raw };
  if (raw && typeof raw === "object" && Array.isArray((raw as { themes?: unknown }).themes)) {
    return { items: (raw as { themes: unknown[] }).themes };
  }
  if (raw && typeof raw === "object" && typeof (raw as { name?: unknown }).name === "string") return { items: [raw] };
  return { items: [], error: "Файл має містити тему або список тем." };
}

/** Adds every valid theme from a JSON array, one object, or `{ themes: [...] }`. Existing themes stay. */
export function importCustomThemes(
  raw: unknown,
  existing: CustomTheme[],
  createId: (index: number) => string,
): { added: CustomTheme[]; errors: string[] } {
  const parsed = themeImportItems(raw);
  if (parsed.error) return { added: [], errors: [parsed.error] };
  if (parsed.items.length === 0) return { added: [], errors: ["У файлі немає тем."] };

  const added: CustomTheme[] = [];
  const errors: string[] = [];
  const names = existing.map((theme) => theme.name);
  parsed.items.forEach((item, index) => {
    const fallback = `Тема ${index + 1}`;
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      errors.push(`${fallback}: очікується об'єкт з назвою.`);
      return;
    }
    const row = item as Record<string, unknown>;
    const input: CustomThemeInput = {
      name: themeText(row, ["name"]),
      container: themeText(row, ["container", "containerBlock"]),
      section: themeText(row, ["section", "sectionBlock"]),
      faqRepeater: themeText(row, ["faqRepeater", "acfFaqRepeaterKey"]),
      faqQuestion: themeText(row, ["faqQuestion", "acfFaqQuestionKey"]),
      faqAnswer: themeText(row, ["faqAnswer", "acfFaqAnswerKey"]),
      mediaBlock: themeText(row, ["mediaBlock", "mediaMarkup"]),
    };
    const error = validateCustomTheme(input, names);
    if (error) {
      errors.push(`${input.name?.trim() || fallback}: ${error}`);
      return;
    }
    const theme = normalizeCustomTheme(input, createId(added.length));
    added.push(theme);
    names.push(theme.name);
  });
  return { added, errors };
}
