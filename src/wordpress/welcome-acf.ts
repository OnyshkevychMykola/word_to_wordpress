export type WelcomeAcfWrite =
  | { payload: Record<string, string> }
  | { message: string };

function matches(keys: string[], pattern: RegExp): string | undefined {
  const found = keys.filter((key) => pattern.test(key));
  return found.length === 1 ? found[0] : undefined;
}

/**
 * Picks only the Welcome Title and Text keys present on the page. Other group
 * fields, such as Show Welcome Section and Background Image, stay untouched.
 * An empty `acf` array means the field group is not exposed to REST yet.
 */
export function welcomeAcfWrite(acf: unknown, title: string, text: string): WelcomeAcfWrite {
  if (!acf || typeof acf !== "object" || Array.isArray(acf)) {
    return {
      message:
        "Welcome Section was not written. The page REST response has no ACF fields. The Welcome field group needs show_in_rest before Title and Text can be saved.\n",
    };
  }
  const keys = Object.keys(acf);
  const titleKey = matches(keys, /(^|_)title$/i);
  const textKey = matches(keys, /(^|_)text$/i);
  if (!titleKey || !textKey) {
    return {
      message: `Welcome Section was not written. Could not identify Title and Text among ACF keys: ${keys.join(", ") || "(none)"}.\n`,
    };
  }
  const payload: Record<string, string> = {};
  if (title.trim()) payload[titleKey] = title.trim();
  if (text.trim()) payload[textKey] = text.trim();
  if (Object.keys(payload).length === 0) {
    return { message: "Welcome Section was left unchanged because the document has no H1 or text under it.\n" };
  }
  return { payload };
}
