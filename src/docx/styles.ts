import { attrsOf, findAll, findFirst, parseXml } from "./ooxml.js";

const HEADING_NAME_PATTERN = /^heading\s*([1-6])$/i;

/** Maps paragraph styleId -> heading level (1-6), resolved from styles.xml w:name. */
export class StyleResolver {
  private readonly styleIdToLevel = new Map<string, number>();

  constructor(stylesXml: string | undefined) {
    if (!stylesXml) return;
    const root = parseXml(stylesXml);
    const stylesNode = root.find((n) => Object.keys(n).includes("w:styles"));
    if (!stylesNode) return;

    for (const style of findAll(stylesNode, "w:style")) {
      const styleId = attrsOf(style)["w:styleId"];
      if (!styleId) continue;
      const nameNode = findFirst(style, "w:name");
      const name = nameNode ? attrsOf(nameNode)["w:val"] ?? "" : "";
      const match = HEADING_NAME_PATTERN.exec(name) ?? HEADING_NAME_PATTERN.exec(styleId);
      if (match) {
        this.styleIdToLevel.set(styleId, Number(match[1]));
      }
    }
  }

  headingLevelForStyleId(styleId: string | undefined): number | undefined {
    if (!styleId) return undefined;
    return this.styleIdToLevel.get(styleId);
  }
}
