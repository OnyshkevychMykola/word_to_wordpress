import { findAll, parseXml } from "./ooxml.js";

export type Relationship = {
  id: string;
  type: string;
  target: string;
};

/** Parses a `.rels` part (e.g. word/_rels/document.xml.rels) into id -> relationship. */
export function parseRelationships(relsXml: string | undefined): Map<string, Relationship> {
  const map = new Map<string, Relationship>();
  if (!relsXml) return map;

  const root = parseXml(relsXml);
  const relationshipsNode = root.find((n) => Object.keys(n).includes("Relationships"));
  if (!relationshipsNode) return map;

  for (const rel of findAll(relationshipsNode, "Relationship")) {
    const attrs = rel[":@"] as Record<string, string> | undefined;
    if (!attrs?.Id) continue;
    map.set(attrs.Id, {
      id: attrs.Id,
      type: attrs.Type ?? "",
      target: attrs.Target ?? "",
    });
  }
  return map;
}
