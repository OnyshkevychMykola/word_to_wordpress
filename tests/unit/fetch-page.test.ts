import { describe, expect, it } from "vitest";
import { FetchPageError, fetchPublicHtml } from "../../src/html/fetch-page.js";

function htmlResponse(body: string, init?: { status?: number; headers?: Record<string, string> }): Response {
  return new Response(body, {
    status: init?.status ?? 200,
    headers: { "content-type": "text/html; charset=utf-8", ...init?.headers },
  });
}

describe("fetchPublicHtml", () => {
  it("follows an https redirect and returns the HTML body", async () => {
    const fetchImpl = (async (input: RequestInfo | URL) => {
      const url = input instanceof URL ? input.href : String(input);
      if (url.endsWith("/start")) {
        return new Response(null, { status: 302, headers: { location: "https://example.com/article" } });
      }
      return htmlResponse("<html><body><p>Hello</p></body></html>");
    }) as typeof fetch;

    const page = await fetchPublicHtml("https://example.com/start", fetchImpl);
    expect(page.url).toBe("https://example.com/article");
    expect(page.html).toContain("Hello");
    expect(page.byteSize).toBeGreaterThan(0);
  });

  it("refuses a non-http URL before fetching", async () => {
    const fetchImpl = (() => {
      throw new Error("fetch should not be called");
    }) as typeof fetch;
    await expect(fetchPublicHtml("ftp://example.com/file", fetchImpl)).rejects.toBeInstanceOf(FetchPageError);
  });

  it("refuses a redirect off http(s)", async () => {
    const fetchImpl = (async () =>
      new Response(null, { status: 302, headers: { location: "javascript:alert(1)" } })) as typeof fetch;
    await expect(fetchPublicHtml("https://example.com/start", fetchImpl)).rejects.toThrow(/non-http/);
  });

  it("refuses a non-HTML content type", async () => {
    const fetchImpl = (async () => htmlResponse("{}", { headers: { "content-type": "application/json" } })) as typeof fetch;
    await expect(fetchPublicHtml("https://example.com/data", fetchImpl)).rejects.toThrow(/HTML/);
  });

  it("refuses a page larger than 2 MB", async () => {
    const fetchImpl = (async () =>
      htmlResponse("x", { headers: { "content-length": "3000000" } })) as typeof fetch;
    await expect(fetchPublicHtml("https://example.com/huge", fetchImpl)).rejects.toThrow(/2 MB/);
  });
});
