import { describe, expect, it } from "vitest";
import { extractBlocks } from "../../src/docx/extract.js";
import { NumberingResolver } from "../../src/docx/numbering.js";
import { StyleResolver } from "../../src/docx/styles.js";

function tableBlock(rows: string) {
  const xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
  <w:tbl>${rows}</w:tbl>
</w:body></w:document>`;
  const { blocks } = extractBlocks(xml, {
    styles: new StyleResolver(undefined),
    numbering: new NumberingResolver(undefined),
    relationships: new Map(),
  });
  const table = blocks.find((block) => block.kind === "table");
  if (table?.kind !== "table") throw new Error("expected a table");
  return table;
}

const cell = (text: string) => `<w:tc><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:tc>`;

describe("extractBlocks table header", () => {
  it("keeps every row in the body when Word did not pin a header row", () => {
    const table = tableBlock(`<w:tr>${cell("A")}</w:tr><w:tr>${cell("B")}</w:tr>`);
    expect(table.headerRows).toBe(0);
    expect(table.rows).toHaveLength(2);
  });

  it("counts only leading rows marked w:tblHeader", () => {
    const pinned = tableBlock(
      `<w:tr><w:trPr><w:tblHeader/></w:trPr>${cell("H")}</w:tr><w:tr><w:trPr><w:tblHeader w:val="true"/></w:trPr>${cell("H2")}</w:tr><w:tr>${cell("B")}</w:tr>`,
    );
    expect(pinned.headerRows).toBe(2);

    const turnedOff = tableBlock(`<w:tr><w:trPr><w:tblHeader w:val="0"/></w:trPr>${cell("A")}</w:tr><w:tr>${cell("B")}</w:tr>`);
    expect(turnedOff.headerRows).toBe(0);

    const notFirst = tableBlock(`<w:tr>${cell("A")}</w:tr><w:tr><w:trPr><w:tblHeader/></w:trPr>${cell("B")}</w:tr>`);
    expect(notFirst.headerRows).toBe(0);
  });
});
