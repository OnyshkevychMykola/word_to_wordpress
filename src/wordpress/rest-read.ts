import type { WordPressCredentials } from "../security/credentials.js";

export class WordPressReadError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "WordPressReadError";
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

/** GET-only WordPress REST helper. Never used for writes. */
export async function wpGetJson<T>(credentials: WordPressCredentials, path: string): Promise<T> {
  const url = new URL(path.startsWith("/") ? path.slice(1) : path, restOrigin(credentials.siteBaseUrl));
  const response = await fetch(url, {
    method: "GET",
    headers: { Authorization: basicAuth(credentials), Accept: "application/json" },
  });
  const text = await response.text();
  let body: unknown = text;
  try {
    body = JSON.parse(text) as unknown;
  } catch {
    /* keep text */
  }
  if (!response.ok) {
    const message =
      typeof body === "object" && body !== null && "message" in body
        ? String((body as { message: unknown }).message)
        : `HTTP ${response.status}`;
    throw new WordPressReadError(response.status, `GET ${url.pathname} failed: ${message}`);
  }
  return body as T;
}

export function parseTargetPageId(target: string): number {
  const fromQuery = target.match(/[?&]post=(\d+)/);
  if (fromQuery) return Number(fromQuery[1]);
  const fromPath = target.match(/\/(?:pages|posts)\/(\d+)/);
  if (fromPath) return Number(fromPath[1]);
  if (/^\d+$/.test(target.trim())) return Number(target.trim());
  throw new Error(`Cannot parse a page ID from target: ${target}`);
}

export type EditPage = {
  id: number;
  status: string;
  type: string;
  slug: string;
  link: string;
  modified_gmt: string;
  title: { raw?: string; rendered?: string };
  content: { raw?: string; rendered?: string };
  acf?: unknown;
  yoast_head_json?: { title?: string; description?: string };
};

export async function fetchPageForEdit(credentials: WordPressCredentials, pageId: number): Promise<EditPage> {
  return wpGetJson<EditPage>(credentials, `/wp-json/wp/v2/pages/${pageId}?context=edit`);
}
