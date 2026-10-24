export type YoastBulkResponse = {
  results?: {
    success?: boolean;
    rendered?: { seo_title?: string; meta_description?: string };
  }[];
};

function decoded(value: string): string {
  return value
    .replace(/&#0*39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}

function stored(rendered: string | undefined, expected: string): boolean {
  const needle = expected.trim();
  if (!needle) return true;
  if (!rendered?.trim()) return false;
  const got = decoded(rendered.trim());
  return got.includes(needle) || needle.includes(got);
}

/** A bare success flag is not enough: Yoast can report success and still keep the previous empty fields. */
export function yoastResultMatches(response: YoastBulkResponse, title: string, description: string): boolean {
  const row = response.results?.[0];
  if (!row?.success) return false;
  if (!row.rendered) return true;
  return stored(row.rendered.seo_title, title) && stored(row.rendered.meta_description, description);
}
