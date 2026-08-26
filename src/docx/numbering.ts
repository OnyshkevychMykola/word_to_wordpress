import { attrsOf, findAll, findFirst, parseXml, type OrderedNode } from "./ooxml.js";

type LevelDef = {
  numFmt: string;
  start?: number;
};

type NumDef = {
  abstractNumId: string;
  levelOverrides: Map<number, Partial<LevelDef>>;
};

export type ListLevelInfo = {
  ordered: boolean;
  start?: number;
};

/**
 * Resolves Word numbering instances (numId + ilvl) to ordered/unordered plus
 * an optional start value, per FR-008: the numeric numId alone must never be
 * treated as a proxy for list type. Only w:numFmt decides that.
 */
export class NumberingResolver {
  private readonly abstractLevels = new Map<string, Map<number, LevelDef>>();
  private readonly nums = new Map<string, NumDef>();

  constructor(numberingXml: string | undefined) {
    if (!numberingXml) return;
    const root = parseXml(numberingXml);
    const numberingNode = root.find((n) => Object.keys(n).includes("w:numbering"));
    if (!numberingNode) return;

    for (const abstractNum of findAll(numberingNode, "w:abstractNum")) {
      const abstractId = attrsOf(abstractNum)["w:abstractNumId"];
      if (abstractId === undefined) continue;
      const levels = new Map<number, LevelDef>();
      for (const lvl of findAll(abstractNum, "w:lvl")) {
        const ilvl = Number(attrsOf(lvl)["w:ilvl"] ?? "0");
        const numFmt = attrsOf(findFirst(lvl, "w:numFmt") ?? ({} as OrderedNode))["w:val"] ?? "decimal";
        const startVal = attrsOf(findFirst(lvl, "w:start") ?? ({} as OrderedNode))["w:val"];
        levels.set(ilvl, { numFmt, start: startVal ? Number(startVal) : undefined });
      }
      this.abstractLevels.set(abstractId, levels);
    }

    for (const num of findAll(numberingNode, "w:num")) {
      const numId = attrsOf(num)["w:numId"];
      if (numId === undefined) continue;
      const abstractRef = findFirst(num, "w:abstractNumId");
      const abstractNumId = abstractRef ? attrsOf(abstractRef)["w:val"] ?? "" : "";

      const levelOverrides = new Map<number, Partial<LevelDef>>();
      for (const override of findAll(num, "w:lvlOverride")) {
        const ilvl = Number(attrsOf(override)["w:ilvl"] ?? "0");
        const startOverride = findFirst(override, "w:startOverride");
        const overriddenLevel = findFirst(override, "w:lvl");
        const partial: Partial<LevelDef> = {};
        if (startOverride) {
          partial.start = Number(attrsOf(startOverride)["w:val"] ?? "1");
        }
        if (overriddenLevel) {
          const numFmt = findFirst(overriddenLevel, "w:numFmt");
          if (numFmt) partial.numFmt = attrsOf(numFmt)["w:val"] ?? "decimal";
        }
        levelOverrides.set(ilvl, partial);
      }

      this.nums.set(numId, { abstractNumId, levelOverrides });
    }
  }

  /** Returns undefined if the numId is unknown (numbering.xml missing or malformed). */
  resolve(numId: string, ilvl: number): ListLevelInfo | undefined {
    const num = this.nums.get(numId);
    if (!num) return undefined;

    const baseLevels = this.abstractLevels.get(num.abstractNumId);
    const base = baseLevels?.get(ilvl);
    const override = num.levelOverrides.get(ilvl);

    const numFmt = override?.numFmt ?? base?.numFmt;
    if (!numFmt) return undefined;

    return {
      ordered: numFmt !== "bullet" && numFmt !== "none",
      start: override?.start ?? base?.start,
    };
  }
}
