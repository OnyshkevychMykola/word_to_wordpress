import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { parseDocx } from "../../src/docx/parse.js";
import { plainText, type ParagraphNode } from "../../src/model/article-ir.js";

const CONTENT_TYPES_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`;

const DOCUMENT_RELS_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="https://example.com/" TargetMode="External"/>
</Relationships>`;

const STYLES_XML = `<?xml version="1.0" encoding="UTF-8"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/></w:style>
  <w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/></w:style>
  <w:style w:type="paragraph" w:styleId="Heading3"><w:name w:val="heading 3"/></w:style>
</w:styles>`;

const NUMBERING_XML = `<?xml version="1.0" encoding="UTF-8"?>
<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:numFmt w:val="bullet"/></w:lvl></w:abstractNum>
  <w:abstractNum w:abstractNumId="1"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/></w:lvl></w:abstractNum>
  <w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>
  <w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num>
</w:numbering>`;

const DOCUMENT_XML = `<?xml version="1.0" encoding="UTF-8"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <w:body>
    <w:p><w:r><w:t>https://example.com/quetext-report/abc123</w:t></w:r></w:p>
    <w:p><w:r><w:t>MT: Example </w:t></w:r><w:r><w:t>Title</w:t></w:r></w:p>
    <w:p><w:r><w:t>MD: Example description.</w:t></w:r></w:p>
    <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Welcome </w:t></w:r><w:r><w:t>Heading</w:t></w:r></w:p>
    <w:p><w:r><w:t>This is the welcome paragraph.</w:t></w:r></w:p>
    <w:p><w:r><w:t>This is the second welcome paragraph.</w:t></w:r></w:p>
    <w:p><w:pPr><w:pStyle w:val="Heading2"/></w:pPr><w:r><w:t>Section One</w:t></w:r></w:p>
    <w:p>
      <w:r><w:rPr><w:b/></w:rPr><w:t>Bold lead</w:t></w:r>
      <w:r><w:t> text with </w:t></w:r>
      <w:hyperlink r:id="rId1"><w:r><w:t>a link</w:t></w:r></w:hyperlink>
      <w:r><w:rPr><w:highlight w:val="yellow"/></w:rPr><w:t> highlighted</w:t></w:r>
    </w:p>
    <w:p><w:pPr><w:pStyle w:val="Heading3"/></w:pPr><w:r><w:t>Sub One</w:t></w:r></w:p>
    <w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>Bullet item A</w:t></w:r></w:p>
    <w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>Bullet item B</w:t></w:r></w:p>
    <w:p><w:pPr><w:pStyle w:val="Heading2"/></w:pPr><w:r><w:t>Section Two</w:t></w:r></w:p>
    <w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="2"/></w:numPr></w:pPr><w:r><w:t>Step one</w:t></w:r></w:p>
    <w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="2"/></w:numPr></w:pPr><w:r><w:t>Step two</w:t></w:r></w:p>
    <w:tbl>
      <w:tr><w:trPr><w:tblHeader/></w:trPr><w:tc><w:p><w:r><w:t>H1</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>H2</w:t></w:r></w:p></w:tc></w:tr>
      <w:tr><w:tc><w:p><w:r><w:t>R1C1</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>R1C2</w:t></w:r></w:p></w:tc></w:tr>
    </w:tbl>
    <w:tbl>
      <w:tr><w:tc><w:p><w:r><w:t>A</w:t></w:r></w:p></w:tc></w:tr>
      <w:tr><w:tc><w:p><w:r><w:t>B</w:t></w:r></w:p></w:tc></w:tr>
    </w:tbl>
    <w:p><w:pPr><w:pStyle w:val="Heading2"/></w:pPr><w:r><w:t>FAQ</w:t></w:r></w:p>
    <w:p><w:pPr><w:pStyle w:val="Heading3"/></w:pPr><w:r><w:t>Question one?</w:t></w:r></w:p>
    <w:p><w:r><w:t>Answer one.</w:t></w:r></w:p>
    <w:p><w:pPr><w:pStyle w:val="Heading3"/></w:pPr><w:r><w:t>Question two?</w:t></w:r></w:p>
    <w:p><w:r><w:t>Answer two.</w:t></w:r></w:p>
    <w:p><w:pPr><w:pStyle w:val="Heading2"/></w:pPr><w:r><w:t>After FAQ</w:t></w:r></w:p>
    <w:p><w:r><w:t>Closing note.</w:t></w:r></w:p>
  </w:body>
</w:document>`;

async function buildTestDocx(): Promise<Buffer> {
  const zip = new JSZip();
  zip.file("[Content_Types].xml", CONTENT_TYPES_XML);
  zip.file("word/document.xml", DOCUMENT_XML);
  zip.file("word/styles.xml", STYLES_XML);
  zip.file("word/numbering.xml", NUMBERING_XML);
  zip.file("word/_rels/document.xml.rels", DOCUMENT_RELS_XML);
  return zip.generateAsync({ type: "nodebuffer" });
}

describe("parseDocx (end-to-end against an in-memory synthetic DOCX)", () => {
  it("produces the expected canonical ArticleIR", async () => {
    const buffer = await buildTestDocx();
    const ir = await parseDocx("synthetic.docx", buffer);

    expect(ir.seo).toEqual({ title: "Example Title", description: "Example description." });
    expect(plainText(ir.welcome.title)).toBe("Welcome Heading");
    expect(plainText((ir.welcome.paragraph as ParagraphNode).content)).toBe("This is the welcome paragraph.");
    expect(ir.welcome.following?.map((node) => (node.type === "paragraph" ? plainText(node.content) : ""))).toEqual([
      "This is the second welcome paragraph.",
    ]);

    // Section One / Section Two / FAQ = 2 ordinary top-level sections (FAQ pulled out separately)
    expect(ir.sections.map((s) => plainText(s.title))).toEqual(["Section One", "Section Two", "After FAQ"]);

    const sectionOne = ir.sections[0]!;
    expect(sectionOne.children.map((c) => plainText(c.title))).toEqual(["Sub One"]);

    const leadParagraph = sectionOne.directContent[0];
    expect(leadParagraph?.type).toBe("paragraph");
    if (leadParagraph?.type === "paragraph") {
      const combinedText = plainText(leadParagraph.content);
      expect(combinedText).toBe("Bold lead text with a link highlighted");
      // Bold + link marks preserved; highlight is Word-only styling and must never appear as a mark.
      expect(leadParagraph.content[0]).toMatchObject({ text: "Bold lead", marks: [{ type: "strong" }] });
      expect(leadParagraph.content.some((run) => run.marks.some((m) => m.type === "link" && m.href === "https://example.com/"))).toBe(true);
      expect(leadParagraph.content.every((run) => run.marks.every((m) => m.type === "strong" || m.type === "emphasis" || m.type === "link"))).toBe(
        true,
      );
    }

    const subOne = sectionOne.children[0]!;
    expect(subOne.directContent).toEqual([
      {
        type: "list",
        ordered: false,
        start: undefined,
        items: [
          { content: [{ text: "Bullet item A", marks: [] }], level: 0, sourceRef: expect.any(String) },
          { content: [{ text: "Bullet item B", marks: [] }], level: 0, sourceRef: expect.any(String) },
        ],
        sourceRefs: [expect.any(String), expect.any(String)],
      },
    ]);

    const sectionTwo = ir.sections[1]!;
    expect(sectionTwo.directContent[0]).toMatchObject({ type: "list", ordered: true, start: 1 });
    expect(sectionTwo.directContent[1]).toMatchObject({ type: "table", headerRows: 1 });
    expect(sectionTwo.directContent[2]).toMatchObject({ type: "table", headerRows: 0 });
    if (sectionTwo.directContent[1]?.type === "table") {
      expect(sectionTwo.directContent[1].rows).toHaveLength(2);
      expect(sectionTwo.directContent[1].rows[0]!.map((cell) => plainText(cell.content))).toEqual(["H1", "H2"]);
    }

    expect(ir.faq?.items).toHaveLength(2);
    expect(ir.faq?.position).toBe(2);
    expect(ir.faq?.items.map((i) => plainText(i.question))).toEqual(["Question one?", "Question two?"]);
    expect(ir.faq?.items.map((i) => (i.answer[0]?.type === "paragraph" ? plainText(i.answer[0].content) : ""))).toEqual([
      "Answer one.",
      "Answer two.",
    ]);

    expect(ir.ignored.map((i) => i.sourceRef)).toContain("p[0]"); // leading URL paragraph
    expect(ir.ignored.every((i) => i.reason === "preamble-before-metadata")).toBe(true);
  });
});
