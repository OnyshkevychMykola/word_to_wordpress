import { describe, expect, it } from "vitest";
import type { ContentNode } from "../../src/model/article-ir.js";
import { welcomeContentHtml, welcomeFieldText } from "../../src/transform/serialize-core-content.js";

function paragraph(sourceRef: string, content: ContentNode extends { type: "paragraph" } ? ContentNode["content"] : never): ContentNode {
  return { type: "paragraph", sourceRef, content };
}

describe("welcome text markup", () => {
  it("joins paragraphs with </p><p> and marks bold words with <b>", () => {
    const text = welcomeFieldText([
      paragraph("p1", [{ text: "First  line", marks: [] }]),
      paragraph("p2", [
        { text: "ranking of ", marks: [] },
        { text: "non GamStop bookies", marks: [{ type: "strong" }] },
        { text: ", rest", marks: [] },
      ]),
    ]);
    expect(text).toBe("First  line</p><p>ranking of <b>non GamStop bookies</b>, rest");
  });

  it("turns a line break into the same paragraph join", () => {
    expect(welcomeFieldText([paragraph("p1", [{ text: "One\nTwo", marks: [] }])])).toBe("One</p><p>Two");
  });

  it("puts the H1 and coded paragraphs into the page content", () => {
    const html = welcomeContentHtml("Headline", [
      paragraph("p1", [
        { text: "Bonus ", marks: [] },
        { text: "offer", marks: [{ type: "strong" }] },
      ]),
    ]);
    expect(html).toContain("<!-- wp:html -->");
    expect(html).toContain("<h1>Headline</h1>");
    expect(html).toContain("Bonus <b>offer</b>");
    expect(html).not.toContain("wp:paragraph");
  });
});
