/**
 * Canonical, site-neutral article model (requirements doc section 8).
 * The DOCX parser produces this. Nothing here knows about WordPress.
 */

export type InlineMark =
  | { type: "strong" }
  | { type: "emphasis" }
  | { type: "link"; href: string };

export type InlineText = {
  text: string;
  marks: InlineMark[];
};

export type TableCell = {
  content: InlineText[];
};

export type ListItem = {
  content: InlineText[];
  level: number;
  sourceRef: string;
};

export type ParagraphNode = {
  type: "paragraph";
  content: InlineText[];
  sourceRef: string;
};

export type ListNode = {
  type: "list";
  ordered: boolean;
  start?: number;
  items: ListItem[];
  sourceRefs: string[];
};

export type TableNode = {
  type: "table";
  headerRows: number;
  rows: TableCell[][];
  sourceRef: string;
};

export type ContentNode = ParagraphNode | ListNode | TableNode;

export type SectionNode = {
  id: string;
  level: number;
  title: InlineText[];
  directContent: ContentNode[];
  children: SectionNode[];
  sourceRef: string;
};

export type FAQItem = {
  question: InlineText[];
  answer: ContentNode[];
  sourceRefs: string[];
};

export type IgnoredReason =
  | "preamble-before-metadata"
  | "unsupported-image"
  | "unsupported-element"
  | "blank-formatting-paragraph"
  | "empty-heading"
  | "explicit-profile-ignore";

export type IgnoredElement = {
  sourceRef: string;
  reason: IgnoredReason;
  description: string;
};

export type ValidationSeverity = "error" | "warning";

export type ValidationMessage = {
  severity: ValidationSeverity;
  code: string;
  message: string;
  sourceRef?: string;
};

export type ArticleIR = {
  source: {
    fileName: string;
    sha256: string;
    byteSize: number;
    importedAt: string;
    origin?: "docx" | "url";
    pageUrl?: string;
  };
  seo: {
    title: string;
    description: string;
    slug?: string;
  };
  welcome: {
    title: InlineText[];
    paragraph: ContentNode;
    /** Blocks after the first welcome paragraph and before the first section. */
    following?: ContentNode[];
  };
  sections: SectionNode[];
  faq?: {
    heading: InlineText[];
    items: FAQItem[];
    /** Paragraphs, lists, or tables between the FAQ heading and the first question. */
    lead?: ContentNode[];
    /** Index in `sections` where the FAQ block is inserted. Omitted means after every section. */
    position?: number;
  };
  ignored: IgnoredElement[];
  warnings: ValidationMessage[];
};

export function plainText(inline: InlineText[]): string {
  return inline.map((run) => run.text).join("");
}
