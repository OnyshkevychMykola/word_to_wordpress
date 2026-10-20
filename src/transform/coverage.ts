import type { ContentNode, FAQItem, IgnoredElement, SectionNode } from "../model/article-ir.js";
import { ImportValidationError } from "../model/validation.js";
import type { SourceBlock } from "../docx/extract.js";
import { contentNodeSourceRefs } from "./build-outline.js";

function collectContentRefs(node: ContentNode, out: Set<string>): void {
  for (const ref of contentNodeSourceRefs(node)) out.add(ref);
}

function collectSectionRefs(section: SectionNode, out: Set<string>): void {
  out.add(section.sourceRef);
  for (const node of section.directContent) collectContentRefs(node, out);
  for (const child of section.children) collectSectionRefs(child, out);
}

export type CoverageInput = {
  allBlocks: SourceBlock[];
  mtSourceRef?: string;
  mdSourceRef?: string;
  slugSourceRef?: string;
  h1SourceRef: string;
  welcomeParagraphSourceRef: string;
  welcomeSourceRefs?: string[];
  sections: SectionNode[];
  faq?: { headingSourceRef: string; items: FAQItem[]; lead?: ContentNode[] };
  ignored: IgnoredElement[];
};

/**
 * Enforces the invariant from requirements doc section 8: every source body
 * element must end in exactly one of seo / welcome / sections / faq /
 * ignored(with reason) / fatal error. This is the last line of defense
 * against silent content loss - if the parser has a bug that drops an
 * element without reporting it, this check fails loudly instead.
 */
export function checkCoverage(input: CoverageInput): void {
  const covered = new Set<string>();
  if (input.mtSourceRef) covered.add(input.mtSourceRef);
  if (input.mdSourceRef) covered.add(input.mdSourceRef);
  if (input.slugSourceRef) covered.add(input.slugSourceRef);
  covered.add(input.h1SourceRef);
  covered.add(input.welcomeParagraphSourceRef);
  for (const ref of input.welcomeSourceRefs ?? []) covered.add(ref);

  for (const section of input.sections) collectSectionRefs(section, covered);

  if (input.faq) {
    covered.add(input.faq.headingSourceRef);
    for (const item of input.faq.items) {
      for (const ref of item.sourceRefs) covered.add(ref);
    }
    for (const node of input.faq.lead ?? []) collectContentRefs(node, covered);
  }

  for (const element of input.ignored) covered.add(element.sourceRef);

  const missing = input.allBlocks.map((b) => b.sourceRef).filter((ref) => !covered.has(ref));
  if (missing.length > 0) {
    throw new ImportValidationError(
      "content-loss-detected",
      `Internal error: ${missing.length} source element(s) were not mapped to any destination and would be silently dropped: ${missing.join(", ")}.`,
    );
  }
}
