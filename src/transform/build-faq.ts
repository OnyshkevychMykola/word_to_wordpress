import type { ContentNode, FAQItem, InlineText, SectionNode } from "../model/article-ir.js";
import { plainText } from "../model/article-ir.js";
import { ImportValidationError } from "../model/validation.js";
import { contentNodeSourceRefs } from "./build-outline.js";

export type FaqExtractionResult = {
  remainingSections: SectionNode[];
  faq?: { heading: InlineText[]; items: FAQItem[]; headingSourceRef: string; lead: ContentNode[]; position: number };
};

function answerNodes(section: SectionNode): ContentNode[] {
  const nodes = [...section.directContent];
  for (const child of section.children) {
    if (plainText(child.title).trim()) {
      nodes.push({ type: "paragraph", content: child.title, sourceRef: child.sourceRef });
    }
    nodes.push(...answerNodes(child));
  }
  return nodes;
}

/**
 * A top-level section whose title matches a configured FAQ alias becomes a
 * FAQ block. Each direct child is one question. Paragraphs before the first
 * question, and lists, tables, or nested headings inside an answer, stay in
 * the article. Sections before and after the FAQ keep their original order.
 */
export function extractFaq(sections: SectionNode[], aliases: string[]): FaqExtractionResult {
  const normalizedAliases = new Set(aliases.map((a) => a.trim().toLowerCase()));
  const faqIndex = sections.findIndex((s) => normalizedAliases.has(plainText(s.title).trim().toLowerCase()));
  if (faqIndex === -1) {
    return { remainingSections: sections };
  }

  const faqSection = sections[faqIndex]!;
  const items: FAQItem[] = [];
  for (const child of faqSection.children) {
    const questionText = plainText(child.title).trim();
    if (questionText.length === 0) {
      throw new ImportValidationError("faq-empty-question", `Empty FAQ question at ${child.sourceRef}.`, child.sourceRef);
    }
    const answer = answerNodes(child);
    if (answer.length === 0) {
      throw new ImportValidationError("faq-empty-answer", `Empty FAQ answer for question "${questionText}" (${child.sourceRef}).`, child.sourceRef);
    }
    items.push({ question: child.title, answer, sourceRefs: [child.sourceRef, ...answer.flatMap(contentNodeSourceRefs)] });
  }

  if (items.length === 0) return { remainingSections: sections };

  const remainingSections = sections.filter((_, index) => index !== faqIndex);
  return {
    remainingSections,
    faq: {
      heading: faqSection.title,
      items,
      headingSourceRef: faqSection.sourceRef,
      lead: faqSection.directContent,
      position: faqIndex,
    },
  };
}
