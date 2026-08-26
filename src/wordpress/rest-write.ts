import type { WordPressCredentials } from "../security/credentials.js";

export class WordPressWriteError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "WordPressWriteError";
    this.status = status;
  }
}

function basicAuth(credentials: WordPressCredentials): string {
  const password = credentials.applicationPassword.replace(/\s+/g, "");
  return "Basic " + Buffer.from(`${credentials.username}:${password}`, "utf8").toString("base64");
}

function restOrigin(siteBaseUrl: string): string {
  return `${new URL(siteBaseUrl).origin}/`;
}

/** Narrow REST PUT helper. Only used by fill-draft-apply, and only ever for content+status on draft pages. */
export async function wpPutJson<T>(credentials: WordPressCredentials, path: string, body: Record<string, unknown>): Promise<T> {
  const url = new URL(path.startsWith("/") ? path.slice(1) : path, restOrigin(credentials.siteBaseUrl));
  const response = await fetch(url, {
    method: "PUT",
    headers: {
      Authorization: basicAuth(credentials),
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  const text = await response.text();
  let parsed: unknown = text;
  try {
    parsed = JSON.parse(text) as unknown;
  } catch {
    /* keep text */
  }
  if (!response.ok) {
    const message =
      typeof parsed === "object" && parsed !== null && "message" in parsed
        ? String((parsed as { message: unknown }).message)
        : `HTTP ${response.status}`;
    throw new WordPressWriteError(response.status, `PUT ${url.pathname} failed: ${message}`);
  }
  return parsed as T;
}
