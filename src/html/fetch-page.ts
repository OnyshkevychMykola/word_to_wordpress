const MAX_BYTES = 2_000_000;
const TIMEOUT_MS = 15_000;
const MAX_REDIRECTS = 5;

export class FetchPageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FetchPageError";
  }
}

export type FetchedPage = {
  url: string;
  html: string;
  byteSize: number;
};

function isHttp(url: URL): boolean {
  return url.protocol === "http:" || url.protocol === "https:";
}

async function readCapped(response: Response): Promise<Buffer> {
  const declared = response.headers.get("content-length");
  if (declared && Number(declared) > MAX_BYTES) {
    throw new FetchPageError("Page is larger than 2 MB.");
  }
  if (!response.body) {
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.byteLength > MAX_BYTES) throw new FetchPageError("Page is larger than 2 MB.");
    return buffer;
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    received += value.byteLength;
    if (received > MAX_BYTES) {
      await reader.cancel();
      throw new FetchPageError("Page is larger than 2 MB.");
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

/** GET one public HTML page. Redirects stay on http(s). No cookies and no credentials. */
export async function fetchPublicHtml(rawUrl: string, fetchImpl: typeof fetch = fetch): Promise<FetchedPage> {
  let current: URL;
  try {
    current = new URL(rawUrl);
  } catch {
    throw new FetchPageError(`Invalid URL: ${rawUrl}`);
  }
  if (!isHttp(current)) throw new FetchPageError("Only http(s) URLs are supported.");

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const response = await fetchImpl(current, {
      redirect: "manual",
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { Accept: "text/html", "User-Agent": "word-to-wp" },
    });

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (!location) throw new FetchPageError("Redirect missing a Location header.");
      let next: URL;
      try {
        next = new URL(location, current);
      } catch {
        throw new FetchPageError("Redirect Location is not a valid URL.");
      }
      if (!isHttp(next)) throw new FetchPageError("Redirect to a non-http(s) URL was refused.");
      current = next;
      continue;
    }

    if (!response.ok) throw new FetchPageError(`GET ${current.href} failed: HTTP ${response.status}`);

    const contentType = response.headers.get("content-type") ?? "";
    if (!/text\/html|application\/xhtml\+xml/i.test(contentType)) {
      throw new FetchPageError(`Expected an HTML page, got "${contentType || "no content type"}".`);
    }

    const buffer = await readCapped(response);
    return { url: current.href, html: buffer.toString("utf8"), byteSize: buffer.byteLength };
  }

  throw new FetchPageError("Too many redirects.");
}
