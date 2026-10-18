import type { ArticleIR, ContentNode, SectionNode } from "../model/article-ir.js";
import { plainText } from "../model/article-ir.js";

function countNodes(nodes: ContentNode[]): { paragraphs: number; lists: number; tables: number } {
  let paragraphs = 0;
  let lists = 0;
  let tables = 0;
  for (const node of nodes) {
    if (node.type === "paragraph") paragraphs++;
    else if (node.type === "list") lists++;
    else tables++;
  }
  return { paragraphs, lists, tables };
}

function renderSection(section: SectionNode, depth: number, lines: string[]): void {
  const indent = "  ".repeat(depth);
  const counts = countNodes(section.directContent);
  const parts = [`${counts.paragraphs} paragraph(s)`, `${counts.lists} list(s)`, `${counts.tables} table(s)`];
  lines.push(`${indent}H${section.level} "${plainText(section.title).trim()}" [${section.sourceRef}] - ${parts.join(", ")}`);
  for (const child of section.children) renderSection(child, depth + 1, lines);
}

/** FR-017 human-readable content outline, used by `inspect` and `dry-run`. */
export function renderInspectReport(ir: ArticleIR): string {
  const lines: string[] = [];

  lines.push("=== Word to WordPress - DOCX inspection report ===");
  lines.push("");
  lines.push(`Source file : ${ir.source.fileName}`);
  lines.push(`SHA-256     : ${ir.source.sha256}`);
  lines.push(`Byte size   : ${ir.source.byteSize}`);
  lines.push(`Imported at : ${ir.source.importedAt}`);
  lines.push("");
  lines.push("--- SEO ---");
  lines.push(`Title       : ${ir.seo.title}`);
  lines.push(`Description : ${ir.seo.description}`);
  lines.push("");
  lines.push("--- Welcome ---");
  lines.push(`Title       : ${plainText(ir.welcome.title).trim()}`);
  lines.push(`Paragraph   : ${ir.welcome.paragraph.type === "paragraph" ? plainText(ir.welcome.paragraph.content).trim() : "(non-paragraph)"}`);
  for (const node of ir.welcome.following ?? []) {
    const text = node.type === "paragraph" ? plainText(node.content).trim() : `(${node.type})`;
    lines.push(`Also        : ${text}`);
  }
  lines.push("");

  lines.push(`--- Sections (${ir.sections.length} top-level) ---`);
  for (const section of ir.sections) renderSection(section, 0, lines);
  lines.push("");

  if (ir.faq) {
    lines.push(`--- FAQ "${plainText(ir.faq.heading).trim()}" (${ir.faq.items.length} item(s)) ---`);
    ir.faq.items.forEach((item, index) => {
      lines.push(`  ${index + 1}. ${plainText(item.question).trim()}`);
    });
    lines.push("");
  } else {
    lines.push("--- FAQ ---");
    lines.push("(none detected)");
    lines.push("");
  }

  lines.push(`--- Ignored / unsupported elements (${ir.ignored.length}) ---`);
  for (const element of ir.ignored) {
    lines.push(`  [${element.sourceRef}] (${element.reason}) ${element.description}`);
  }
  lines.push("");

  lines.push(`--- Warnings (${ir.warnings.length}) ---`);
  for (const warning of ir.warnings) {
    lines.push(`  [${warning.code}] ${warning.message}${warning.sourceRef ? ` (${warning.sourceRef})` : ""}`);
  }

  return lines.join("\n");
}

export type CoverageSummary = {
  sections: number;
  nestedSubsections: number;
  unorderedLists: number;
  orderedLists: number;
  tables: number;
  faqItems: number;
  ignored: number;
};

function countAllSections(sections: SectionNode[]): { top: number; nested: number } {
  let nested = 0;
  const walk = (nodes: SectionNode[], depth: number) => {
    for (const node of nodes) {
      if (depth > 0) nested++;
      walk(node.children, depth + 1);
    }
  };
  walk(sections, 0);
  return { top: sections.length, nested };
}

function countLists(sections: SectionNode[]): { ordered: number; unordered: number; tables: number } {
  let ordered = 0;
  let unordered = 0;
  let tables = 0;
  const visit = (nodes: ContentNode[]) => {
    for (const node of nodes) {
      if (node.type === "list") {
        if (node.ordered) ordered++;
        else unordered++;
      } else if (node.type === "table") {
        tables++;
      }
    }
  };
  const walk = (nodes: SectionNode[]) => {
    for (const node of nodes) {
      visit(node.directContent);
      walk(node.children);
    }
  };
  walk(sections);
  return { ordered, unordered, tables };
}

export function renderDryRunReport(plan: {
  target: { id: number; status: string; slug: string; link: string };
  applyBlocked: { code: string; message: string }[];
  preservedPrefix: string[];
  preservedNamedBlocks: string[];
  currentManagedOutline: string[];
  intendedManagedOutline: string[];
  mapping: string[];
  metaPatch: { welcomeTitle: string; yoastTitle: string };
  planHash: string;
}): string {
  const lines: string[] = [];
  lines.push("=== Word to WordPress - dry-run plan (no writes) ===");
  lines.push("");
  lines.push(`Target      : page ${plan.target.id} (${plan.target.slug}) [${plan.target.status}]`);
  lines.push(`URL         : ${plan.target.link}`);
  lines.push(`Plan hash   : ${plan.planHash}`);
  lines.push("");
  lines.push("--- Apply blockers ---");
  for (const blocker of plan.applyBlocked) lines.push(`  [${blocker.code}] ${blocker.message}`);
  lines.push("");
  lines.push(`--- Preserved prefix (${plan.preservedPrefix.length}) ---`);
  plan.preservedPrefix.forEach((name, index) => lines.push(`  ${index + 1}. ${name}`));
  lines.push(`--- Preserved inside managed region ---`);
  for (const name of plan.preservedNamedBlocks) lines.push(`  ${name}`);
  lines.push("");
  lines.push("--- Current managed outline ---");
  for (const line of plan.currentManagedOutline) lines.push(`  ${line}`);
  lines.push("");
  lines.push("--- Intended managed outline ---");
  for (const line of plan.intendedManagedOutline) lines.push(`  ${line}`);
  lines.push("");
  lines.push("--- Mapping ---");
  for (const line of plan.mapping) lines.push(`  ${line}`);
  lines.push("");
  lines.push("--- Proposed meta ---");
  lines.push(`  Welcome title : ${plan.metaPatch.welcomeTitle}`);
  lines.push(`  Yoast title   : ${plan.metaPatch.yoastTitle}`);
  lines.push("");
  lines.push("Zero WordPress writes were made.");
  return lines.join("\n");
}

export function summarizeCoverage(ir: ArticleIR): CoverageSummary {
  const { top, nested } = countAllSections(ir.sections);
  const { ordered, unordered, tables } = countLists(ir.sections);
  return {
    sections: top,
    nestedSubsections: nested,
    unorderedLists: unordered,
    orderedLists: ordered,
    tables,
    faqItems: ir.faq?.items.length ?? 0,
    ignored: ir.ignored.length,
  };
}
