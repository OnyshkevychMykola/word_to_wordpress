import { describe, expect, it } from "vitest";
import { NumberingResolver } from "../../src/docx/numbering.js";

const NUMBERING_XML = `<?xml version="1.0" encoding="UTF-8"?>
<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:abstractNum w:abstractNumId="0">
    <w:lvl w:ilvl="0"><w:numFmt w:val="bullet"/></w:lvl>
    <w:lvl w:ilvl="1"><w:numFmt w:val="bullet"/></w:lvl>
  </w:abstractNum>
  <w:abstractNum w:abstractNumId="1">
    <w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/></w:lvl>
  </w:abstractNum>
  <w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>
  <w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num>
  <w:num w:numId="3">
    <w:abstractNumId w:val="1"/>
    <w:lvlOverride w:ilvl="0"><w:startOverride w:val="5"/></w:lvlOverride>
  </w:num>
</w:numbering>`;

describe("NumberingResolver", () => {
  const resolver = new NumberingResolver(NUMBERING_XML);

  it("resolves a bullet numFmt as unordered regardless of numId value", () => {
    expect(resolver.resolve("1", 0)).toEqual({ ordered: false, start: undefined });
  });

  it("resolves a decimal numFmt as ordered", () => {
    expect(resolver.resolve("2", 0)).toEqual({ ordered: true, start: 1 });
  });

  it("does not assume a higher numId means ordered - it still reads numFmt", () => {
    // numId 1 (bullet, unordered) has a numerically higher-looking sibling (numId 2) that IS ordered;
    // the point is the resolver never infers type from the id itself, only from w:numFmt.
    expect(resolver.resolve("1", 1)).toEqual({ ordered: false, start: undefined });
  });

  it("applies a startOverride from w:lvlOverride", () => {
    expect(resolver.resolve("3", 0)).toEqual({ ordered: true, start: 5 });
  });

  it("returns undefined for an unknown numId", () => {
    expect(resolver.resolve("999", 0)).toBeUndefined();
  });

  it("returns an empty resolver when numbering.xml is absent", () => {
    const empty = new NumberingResolver(undefined);
    expect(empty.resolve("1", 0)).toBeUndefined();
  });
});
