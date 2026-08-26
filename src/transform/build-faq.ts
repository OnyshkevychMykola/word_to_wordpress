import type { FAQItem, InlineText, SectionNode } from "../model/article-ir.js";
import { plainText } from "../model/article-ir.js";
import { ImportValidationError } from "../model/validation.js";
import { contentNodeSourceRefs } from "./build-outline.js";

export type FaqExtractionResult = {
  remainingSections: SectionNode[];
  faq?: { heading: InlineText[]; items: FAQItem[]; headingSourceRef: string };
};

/**
 * FR-011: a top-level section whose title matches a configured FAQ alias
 * becomes a dedicated FAQ block instead of an ordinary Section. Each direct
 * H3 child is one question; everything until the next H3/H2 is its answer.
 * Rich content (lists, tables, nested headings) inside an answer is fatal
 * in version 1 - the site's FAQ schema has not been verified to support it.
 */
export function extractFaq(sections: SectionNode[], aliases: string[]): FaqExtractionResult {
  const normalizedAliases = new Set(aliases.map((a) => a.trim().toLowerCase()));
  const faqIndex = sections.findIndex((s) => normalizedAliases.has(plainText(s.title).trim().toLowerCase()));
  if (faqIndex === -1) {
    return { remainingSections: sections };
  }

  const faqSection = sections[faqIndex]!;

  if (faqSection.directContent.length > 0) {
    throw new ImportValidationError(
      "faq-lead-content",
      `The FAQ section at ${faqSection.sourceRef} has content before its first question. This is not supported in version 1.`,
      faqSection.sourceRef,
    );
  }

  const items: FAQItem[] = [];
  for (const child of faqSection.children) {
    const questionText = plainText(child.title).trim();
    if (questionText.length === 0) {
      throw new ImportValidationError("faq-empty-question", `Empty FAQ question at ${child.sourceRef}.`, child.sourceRef);
    }
    if (child.children.length > 0) {
      throw new ImportValidationError(
        "faq-nested-heading",
        `Nested heading found inside FAQ question "${questionText}" (${child.sourceRef}). Not supported in version 1.`,
        child.sourceRef,
      );
    }
    for (const node of child.directContent) {
      if (node.type === "list" || node.type === "table") {
        throw new ImportValidationError(
          "faq-rich-content",
          `Unsupported ${node.type} found in the answer for FAQ question "${questionText}" (${child.sourceRef}). ` +
            `Only paragraphs are supported in version 1 unless the site's FAQ schema is verified to accept rich content.`,
          child.sourceRef,
        );
      }
    }
    if (child.directContent.length === 0) {
      throw new ImportValidationError("faq-empty-answer", `Empty FAQ answer for question "${questionText}" (${child.sourceRef}).`, child.sourceRef);
    }

    const sourceRefs = [child.sourceRef, ...child.directContent.flatMap(contentNodeSourceRefs)];
    items.push({ question: child.title, answer: child.directContent, sourceRefs });
  }

  const remainingSections = sections.filter((_, index) => index !== faqIndex);
  return {
    remainingSections,
    faq: { heading: faqSection.title, items, headingSourceRef: faqSection.sourceRef },
  };
}
