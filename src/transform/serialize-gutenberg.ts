import type { ArticleIR, ContentNode, InlineText, SectionNode } from "../model/article-ir.js";
import { plainText } from "../model/article-ir.js";
import type { SiteProfile } from "../wordpress/site-profile.js";
import type { WpBlock } from "../wordpress/gutenberg.js";

function esc(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function inlineHtml(runs: InlineText[]): string {
  return runs
    .map((run) => {
      let html = esc(run.text);
      for (const mark of run.marks) {
        if (mark.type === "strong") html = `<strong>${html}</strong>`;
        else if (mark.type === "emphasis") html = `<em>${html}</em>`;
        else html = `<a href="${esc(mark.href)}">${html}</a>`;
      }
      return html;
    })
    .join("");
}

function open(name: string, attrs?: Record<string, unknown>): string {
  return attrs ? `<!-- wp:${name} ${JSON.stringify(attrs)} -->\n` : `<!-- wp:${name} -->\n`;
}

function close(name: string): string {
  return `<!-- /wp:${name} -->\n`;
}

function contentHtml(nodes: ContentNode[], profile: SiteProfile): string {
  return nodes
    .map((node) => {
      if (node.type === "paragraph") {
        return `${open("paragraph")}<p class="wp-block-paragraph">${inlineHtml(node.content)}</p>\n${close("paragraph")}`;
      }
      if (node.type === "list") {
        const tag = node.ordered ? "ol" : "ul";
        const attrs = node.ordered ? { ordered: true } : undefined;
        const items = node.items
          .map((item) => `${open("list-item")}<li>${inlineHtml(item.content)}</li>\n${close("list-item")}`)
          .join("");
        return `${open("list", attrs)}<${tag} class="wp-block-list">${items}</${tag}>\n${close("list")}`;
      }
      const rows = node.rows
        .map(
          (row) =>
            `<tr>${row.map((cell) => `<td>${inlineHtml(cell.content)}</td>`).join("")}</tr>`,
        )
        .join("");
      return `${open("table")}<figure class="wp-block-table"><table>${rows}</table></figure>\n${close("table")}`;
    })
    .join("\n");
}

function sectionMarkup(section: SectionNode, profile: SiteProfile, isTop: boolean): string {
  const title = plainText(section.title).trim();
  const inner: string[] = [];
  if (isTop) {
    inner.push(
      open(profile.blocks.mediaBlock, {
        name: profile.blocks.mediaBlock,
        data: { title, title_level: "h2", media: "" },
        mode: "preview",
      }),
    );
    inner.push(`<div class="media_block"><h2 class="title">${esc(title)}</h2></div>\n`);
    inner.push(close(profile.blocks.mediaBlock));
    inner.push(contentHtml(section.directContent, profile));
  } else {
    inner.push(`${open("heading", { level: section.level })}<h${section.level} class="wp-block-heading">${esc(title)}</h${section.level}>\n${close("heading")}`);
    inner.push(contentHtml(section.directContent, profile));
  }
  for (const child of section.children) inner.push(sectionMarkup(child, profile, false));
  return `${open(profile.blocks.section)}<section class="wp-block-npt-g-section">\n${inner.join("\n")}</section>\n${close(profile.blocks.section)}`;
}

function faqMarkup(ir: ArticleIR, profile: SiteProfile): string {
  if (!ir.faq) return "";
  const data: Record<string, unknown> = {};
  ir.faq.items.forEach((item, index) => {
    data[`faq_item_${index}_question`] = plainText(item.question).trim();
    data[`faq_item_${index}_answer`] = item.answer
      .map((node) => (node.type === "paragraph" ? plainText(node.content) : ""))
      .join("\n\n")
      .trim();
  });
  data.faq_item = ir.faq.items.length;
  const heading = plainText(ir.faq.heading).trim() || "FAQ";
  return (
    `${open(profile.blocks.section)}<section class="wp-block-npt-g-section">\n` +
    `${open("heading")}<h2 class="wp-block-heading">${esc(heading)}</h2>\n${close("heading")}` +
    `${open(profile.blocks.faq, { name: profile.blocks.faq, data, mode: "preview" })}` +
    `<div class="faq-container"></div>\n${close(profile.blocks.faq)}` +
    `</section>\n${close(profile.blocks.section)}`
  );
}

export function serializeManagedFragment(
  ir: ArticleIR,
  profile: SiteProfile,
  preservedInsideManaged: WpBlock[],
): string {
  const parts = ir.sections.map((section) => sectionMarkup(section, profile, true));
  const bonuses = preservedInsideManaged.find((block) => block.name === "acf/bonuses-list");
  if (bonuses && parts[1]) {
    const needle = close(profile.blocks.section);
    const last = parts[1].lastIndexOf(needle);
    if (last !== -1) parts[1] = `${parts[1].slice(0, last)}${bonuses.raw}\n${parts[1].slice(last)}`;
  }
  parts.push(faqMarkup(ir, profile));
  return parts.join("\n");
}

export function serializeFullContent(prefix: WpBlock[], managedFragment: string): string {
  return `${prefix.map((block) => block.raw).join("\n")}\n${managedFragment}`;
}
