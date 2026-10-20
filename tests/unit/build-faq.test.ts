import { describe, expect, it } from "vitest";
import { extractFaq } from "../../src/transform/build-faq.js";
import { ImportValidationError } from "../../src/model/validation.js";
import { plainText, type ContentNode, type SectionNode } from "../../src/model/article-ir.js";

function text(value: string) {
  return [{ text: value, marks: [] }];
}

function paragraph(sourceRef: string, value: string): ContentNode {
  return { type: "paragraph", content: text(value), sourceRef };
}

function section(params: {
  level: number;
  sourceRef: string;
  title?: ReturnType<typeof text>;
  directContent?: ContentNode[];
  children?: SectionNode[];
}): SectionNode {
  return {
    id: params.sourceRef,
    level: params.level,
    sourceRef: params.sourceRef,
    title: params.title ?? text("Untitled"),
    directContent: params.directContent ?? [],
    children: params.children ?? [],
  };
}

describe("extractFaq", () => {
  it("converts four ordinary question/answer H3 pairs into FAQ items, in order", () => {
    const faqSection = section({
      level: 2,
      sourceRef: "p[0]",
      title: text("FAQ"),
      children: [
        section({ level: 3, sourceRef: "p[1]", title: text("Q1"), directContent: [paragraph("p[2]", "A1")] }),
        section({ level: 3, sourceRef: "p[3]", title: text("Q2"), directContent: [paragraph("p[4]", "A2")] }),
        section({ level: 3, sourceRef: "p[5]", title: text("Q3"), directContent: [paragraph("p[6]", "A3")] }),
        section({ level: 3, sourceRef: "p[7]", title: text("Q4"), directContent: [paragraph("p[8]", "A4")] }),
      ],
    });

    const { faq, remainingSections } = extractFaq([faqSection], ["faq"]);
    expect(faq?.items).toHaveLength(4);
    expect(faq?.items.map((i) => i.question[0]!.text)).toEqual(["Q1", "Q2", "Q3", "Q4"]);
    expect(remainingSections).toHaveLength(0);
  });

  it("joins multiple answer paragraphs in order", () => {
    const faqSection = section({
      level: 2,
      sourceRef: "p[0]",
      title: text("FAQ"),
      children: [
        section({
          level: 3,
          sourceRef: "p[1]",
          title: text("Q1"),
          directContent: [paragraph("p[2]", "part one"), paragraph("p[3]", "part two")],
        }),
      ],
    });
    const { faq } = extractFaq([faqSection], ["faq"]);
    expect(faq?.items[0]!.answer).toHaveLength(2);
  });

  it("rejects an empty question", () => {
    const faqSection = section({
      level: 2,
      sourceRef: "p[0]",
      title: text("FAQ"),
      children: [section({ level: 3, sourceRef: "p[1]", title: text("   "), directContent: [paragraph("p[2]", "A")] })],
    });
    try {
      extractFaq([faqSection], ["faq"]);
      expect.unreachable();
    } catch (error) {
      expect((error as ImportValidationError).code).toBe("faq-empty-question");
    }
  });

  it("rejects an empty answer", () => {
    const faqSection = section({
      level: 2,
      sourceRef: "p[0]",
      title: text("FAQ"),
      children: [section({ level: 3, sourceRef: "p[1]", title: text("Q1"), directContent: [] })],
    });
    try {
      extractFaq([faqSection], ["faq"]);
      expect.unreachable();
    } catch (error) {
      expect((error as ImportValidationError).code).toBe("faq-empty-answer");
    }
  });

  it("keeps a list inside an FAQ answer", () => {
    const listNode: ContentNode = { type: "list", ordered: false, items: [{ content: text("x"), level: 0, sourceRef: "p[3]" }], sourceRefs: ["p[3]"] };
    const faqSection = section({
      level: 2,
      sourceRef: "p[0]",
      title: text("FAQ"),
      children: [section({ level: 3, sourceRef: "p[1]", title: text("Q1"), directContent: [listNode] })],
    });
    const { faq } = extractFaq([faqSection], ["faq"]);
    expect(faq?.items[0]!.answer).toEqual([listNode]);
  });

  it("keeps a nested heading inside the answer", () => {
    const faqSection = section({
      level: 2,
      sourceRef: "p[0]",
      title: text("FAQ"),
      children: [
        section({
          level: 3,
          sourceRef: "p[1]",
          title: text("Q1"),
          directContent: [paragraph("p[2]", "A1")],
          children: [section({ level: 4, sourceRef: "p[3]", title: text("nested"), directContent: [paragraph("p[4]", "detail")] })],
        }),
      ],
    });
    const { faq } = extractFaq([faqSection], ["faq"]);
    expect(faq?.items[0]!.answer.map((node) => (node.type === "paragraph" ? plainText(node.content) : ""))).toEqual(["A1", "nested", "detail"]);
  });

  it("keeps a section that follows the FAQ and records where the FAQ belongs", () => {
    const before = section({ level: 2, sourceRef: "p[0]", title: text("Intro") });
    const faqSection = section({
      level: 2,
      sourceRef: "p[1]",
      title: text("FAQ"),
      directContent: [paragraph("p[2]", "A short note before the questions.")],
      children: [section({ level: 3, sourceRef: "p[3]", title: text("Q1"), directContent: [paragraph("p[4]", "A1")] })],
    });
    const after = section({ level: 2, sourceRef: "p[5]", title: text("Closing"), directContent: [paragraph("p[6]", "Thanks for reading.")] });
    const { faq, remainingSections } = extractFaq([before, faqSection, after], ["faq"]);
    expect(remainingSections.map((item) => item.title[0]!.text)).toEqual(["Intro", "Closing"]);
    expect(faq?.position).toBe(1);
    expect(faq?.lead?.[0] && plainText(faq.lead[0].type === "paragraph" ? faq.lead[0].content : [])).toBe("A short note before the questions.");
  });

  it("treats a translated frequently-asked heading as the FAQ block", () => {
    const before = section({ level: 2, sourceRef: "p[0]", title: text("Intro") });
    const faqSection = section({
      level: 2,
      sourceRef: "p[1]",
      title: text("Perguntas frequentes sobre a Superbet Brasil"),
      children: [section({ level: 3, sourceRef: "p[2]", title: text("O site é legal?"), directContent: [paragraph("p[3]", "Sim.")] })],
    });
    const { faq, remainingSections } = extractFaq([before, faqSection], ["faq"]);
    expect(remainingSections.map((item) => item.title[0]!.text)).toEqual(["Intro"]);
    expect(plainText(faq!.heading)).toBe("Perguntas frequentes sobre a Superbet Brasil");
    expect(faq?.items[0]!.question[0]!.text).toBe("O site é legal?");
  });

  it("returns undefined when no section matches the configured aliases", () => {
    const ordinary = section({ level: 2, sourceRef: "p[0]", title: text("Bonuses") });
    const { faq, remainingSections } = extractFaq([ordinary], ["faq"]);
    expect(faq).toBeUndefined();
    expect(remainingSections).toEqual([ordinary]);
  });
});
