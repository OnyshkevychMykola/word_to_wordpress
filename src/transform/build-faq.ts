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

function looksLikeFaq(title: string, aliases: Set<string>): boolean {
  const normalized = title.trim().toLowerCase().replace(/\s+/g, " ");
  if (!normalized) return false;
  if (aliases.has(normalized)) return true;
  if (/(^|[^a-z0-9])faq([^a-z0-9]|$)/i.test(normalized)) return true;
  const phrases = [
    "perguntas frequentes",
    "preguntas frecuentes",
    "frequently asked",
    "foire aux questions",
    "questions fréquentes",
    "häufig gestellte",
    "häufige fragen",
    "domande frequenti",
    "veelgestelde vragen",
    "często zadawane",
    "vanliga frågor",
    "sıkça sorulan",
    "часті запитання",
    "часті питання",
    "часто задаваем",
  ];
  return phrases.some((phrase) => normalized.includes(phrase));
}

/**
 * A top-level section whose title is an FAQ heading becomes a FAQ block.
 * The heading does not have to be exactly "FAQ": a title that contains FAQ,
 * or a translation such as "Perguntas frequentes", counts too. Each direct
 * child is one question. Sections before and after the FAQ keep their order.
 */
export function extractFaq(sections: SectionNode[], aliases: string[]): FaqExtractionResult {
  const normalizedAliases = new Set(aliases.map((alias) => alias.trim().toLowerCase()));
  const matches = sections
    .map((section, index) => ({ section, index }))
    .filter(({ section }) => looksLikeFaq(plainText(section.title), normalizedAliases));
  if (matches.length === 0) return { remainingSections: sections };

  const faqIndex = matches.reduce((best, current) => {
    if (current.section.children.length > best.section.children.length) return current;
    if (current.section.children.length === best.section.children.length && current.index > best.index) return current;
    return best;
  }).index;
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
