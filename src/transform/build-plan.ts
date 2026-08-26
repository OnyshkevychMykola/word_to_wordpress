import { createHash } from "node:crypto";
import type { ArticleIR, ContentNode, InlineText, SectionNode } from "../model/article-ir.js";
import { plainText } from "../model/article-ir.js";
import { acfData, findBlocks, type WpBlock } from "../wordpress/gutenberg.js";
import { splitManagedRegion } from "../wordpress/managed-region.js";
import type { SiteProfile } from "../wordpress/site-profile.js";
import type { EditPage } from "../wordpress/rest-read.js";

export type PlanBlocker = { code: string; message: string };

export type ImportPlan = {
  version: 1;
  target: {
    id: number;
    status: string;
    type: string;
    slug: string;
    link: string;
    modifiedGmt: string;
    contentSha256: string;
  };
  applyBlocked: PlanBlocker[];
  preservedPrefix: string[];
  preservedNamedBlocks: string[];
  currentManagedOutline: string[];
  intendedManagedOutline: string[];
  mapping: string[];
  metaPatch: {
    welcomeTitle: string;
    welcomeParagraph: string;
    yoastTitle: string;
    yoastDescription: string;
    preserveWelcome: string[];
  };
  ignored: ArticleIR["ignored"];
  planHash: string;
};

function sha256(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

function stableHash(plan: Omit<ImportPlan, "planHash">): string {
  return sha256(JSON.stringify(plan));
}

function headingText(block: WpBlock): string | null {
  const data = acfData(block);
  if (typeof data.title === "string" && data.title.trim()) return data.title.trim();
  const html = block.innerHTML.match(/<h[1-6][^>]*>([\s\S]*?)<\/h[1-6]>/i);
  if (!html) return null;
  return html[1]!.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").trim() || null;
}

function outlineSections(blocks: WpBlock[], profile: SiteProfile): string[] {
  const lines: string[] = [];
  for (const block of blocks) {
    if (block.name === profile.blocks.mediaBlock) {
      lines.push(`H2 ${headingText(block) ?? "(untitled media block)"}`);
    } else if (block.name === profile.blocks.faq) {
      const data = acfData(block);
      const count = Object.keys(data).filter((key) => /^faq_item_\d+_question$/.test(key)).length;
      lines.push(`FAQ (${count} item(s))`);
    } else if (block.name === profile.blocks.section) {
      const nested = outlineSections(block.innerBlocks, profile);
      const ownHeading = headingText(block);
      if (ownHeading && !nested.some((line) => line.includes(ownHeading))) lines.push(`H ${ownHeading}`);
      lines.push(...nested.map((line) => `  ${line}`));
    } else if (block.name === "core/heading") {
      const level = typeof block.attrs.level === "number" ? block.attrs.level : 2;
      const text = headingText(block) ?? block.innerHTML.replace(/<[^>]+>/g, "").trim();
      lines.push(`H${level} ${text}`);
    } else if (block.name === "acf/bonuses-list") {
      lines.push("preserved acf/bonuses-list");
    }
  }
  return lines;
}

function walkSections(sections: SectionNode[], lines: string[], depth: number): void {
  for (const section of sections) {
    lines.push(`${"  ".repeat(depth)}H${section.level} ${plainText(section.title).trim()}`);
    walkSections(section.children, lines, depth + 1);
  }
}

function intendedOutline(ir: ArticleIR): string[] {
  const lines: string[] = [];
  walkSections(ir.sections, lines, 0);
  if (ir.faq) lines.push(`FAQ (${ir.faq.items.length} item(s))`);
  return lines;
}

function paragraphText(node: ContentNode): string {
  if (node.type !== "paragraph") return "";
  return plainText(node.content).trim();
}

export function buildImportPlan(input: {
  ir: ArticleIR;
  profile: SiteProfile;
  page: EditPage;
  blocks: WpBlock[];
}): ImportPlan {
  const { ir, profile, page, blocks } = input;
  const split = splitManagedRegion(blocks, profile);
  const currentContent = page.content.raw ?? "";

  const applyBlocked: PlanBlocker[] = [];
  if (profile.behavior.rejectPublishedTarget && page.status === "publish") {
    applyBlocked.push({
      code: "published-target",
      message: "Target is published. apply will refuse until you use a draft or explicitly opt in.",
    });
  }
  applyBlocked.push({
    code: "meta-write-unverified",
    message:
      "Welcome ACF and Yoast values are visible in the editor but not REST-writable yet. Content blocks can be planned; meta apply still needs a verified write path.",
  });

  const welcomeParagraph =
    ir.welcome.paragraph.type === "paragraph" ? paragraphText(ir.welcome.paragraph) : plainText((ir.welcome.paragraph as { content?: InlineText[] }).content ?? []);

  const withoutHash: Omit<ImportPlan, "planHash"> = {
    version: 1,
    target: {
      id: page.id,
      status: page.status,
      type: page.type,
      slug: page.slug,
      link: page.link,
      modifiedGmt: page.modified_gmt,
      contentSha256: sha256(currentContent),
    },
    applyBlocked,
    preservedPrefix: split.prefix.map((block) => block.name),
    preservedNamedBlocks: split.preservedInsideManaged.map((block) => block.name),
    currentManagedOutline: outlineSections(split.managed, profile),
    intendedManagedOutline: intendedOutline(ir),
    mapping: [
      `SEO title → ${profile.meta.yoastTitle}`,
      `SEO description → ${profile.meta.yoastDescription}`,
      `Welcome title → ${profile.meta.welcomeTitle}`,
      `Welcome paragraph → ${profile.meta.welcomeParagraph}`,
      `${ir.sections.length} H2 section(s) → ${profile.blocks.section} + ${profile.blocks.mediaBlock}`,
      ir.faq ? `${ir.faq.items.length} FAQ item(s) → ${profile.blocks.faq}` : "No FAQ in source",
    ],
    metaPatch: {
      welcomeTitle: plainText(ir.welcome.title).trim(),
      welcomeParagraph,
      yoastTitle: ir.seo.title,
      yoastDescription: ir.seo.description,
      preserveWelcome: ["is_active", "button", "image", "promocodes", "custom_json", "common_page_setting"],
    },
    ignored: ir.ignored,
  };

  return { ...withoutHash, planHash: stableHash(withoutHash) };
}

export function findMediaTitles(blocks: WpBlock[], mediaBlockName: string): string[] {
  return findBlocks(blocks, mediaBlockName)
    .map((block) => acfData(block).title)
    .filter((title): title is string => typeof title === "string");
}
