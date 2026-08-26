import type { ArticleIR, IgnoredElement } from "../model/article-ir.js";
import { plainText } from "../model/article-ir.js";
import { ImportValidationError, WarningCollector } from "../model/validation.js";
import { extractFaq } from "../transform/build-faq.js";
import { extractWelcome, buildSectionTree } from "../transform/build-outline.js";
import { checkCoverage } from "../transform/coverage.js";
import { extractBlocks, type SourceBlock } from "./extract.js";
import { DEFAULT_METADATA_PATTERNS, extractMetadata, type MetadataPatterns } from "./metadata.js";
import { NumberingResolver } from "./numbering.js";
import { loadDocxPackage } from "./ooxml.js";
import { preflightDocx } from "./preflight.js";
import { parseRelationships } from "./relationships.js";
import { StyleResolver } from "./styles.js";

export const DEFAULT_FAQ_ALIASES = ["faq"];

export type ParseDocxOptions = {
  metadataPatterns?: MetadataPatterns;
  faqAliases?: string[];
};

function describePreambleBlock(block: SourceBlock): string {
  switch (block.kind) {
    case "paragraph": {
      const text = plainText(block.text).trim();
      return text.length === 0 ? "blank paragraph" : `non-metadata paragraph: "${text.slice(0, 80)}"`;
    }
    case "image":
      return block.description;
    case "ignored":
      return block.description;
    case "table":
      return "table before metadata";
    case "heading":
      return `heading before metadata: "${plainText(block.text).trim()}"`;
  }
}

export async function parseDocx(filePath: string, buffer: Buffer, options: ParseDocxOptions = {}): Promise<ArticleIR> {
  const preflight = await preflightDocx(filePath, buffer);
  const pkg = await loadDocxPackage(buffer);

  const styles = new StyleResolver(pkg.stylesXml);
  const numbering = new NumberingResolver(pkg.numberingXml);
  const relationships = parseRelationships(pkg.documentRelsXml);

  const { blocks } = extractBlocks(pkg.documentXml, { styles, numbering, relationships });

  const metadataPatterns = options.metadataPatterns ?? DEFAULT_METADATA_PATTERNS;
  const metadata = extractMetadata(blocks, metadataPatterns);

  const h1Block = blocks[metadata.firstH1Index];
  if (!h1Block || h1Block.kind !== "heading") {
    throw new ImportValidationError("missing-h1", "Internal error: expected a Heading 1 block at the resolved index.");
  }

  const nextHeadingIndex = blocks.findIndex((b, i) => i > metadata.firstH1Index && b.kind === "heading");
  const boundaryIndex = nextHeadingIndex === -1 ? blocks.length : nextHeadingIndex;
  const betweenH1AndFirstHeading = blocks.slice(metadata.firstH1Index + 1, boundaryIndex);

  const welcome = extractWelcome(betweenH1AndFirstHeading, { text: h1Block.text, sourceRef: h1Block.sourceRef });

  const sectionBlocks = blocks.slice(boundaryIndex);
  const { topLevelSections, ignored: sectionIgnored } = buildSectionTree(sectionBlocks);

  const faqAliases = options.faqAliases ?? DEFAULT_FAQ_ALIASES;
  const { remainingSections, faq } = extractFaq(topLevelSections, faqAliases);

  const mtSourceRef = findMetadataSourceRef(blocks, metadataPatterns, "title");
  const mdSourceRef = findMetadataSourceRef(blocks, metadataPatterns, "description");

  const preambleIgnored: IgnoredElement[] = metadata.preamble.map((block) => ({
    sourceRef: block.sourceRef,
    reason: "preamble-before-metadata",
    description: describePreambleBlock(block),
  }));

  const ignored: IgnoredElement[] = [...preambleIgnored, ...welcome.ignored, ...sectionIgnored];

  checkCoverage({
    allBlocks: blocks,
    mtSourceRef,
    mdSourceRef,
    h1SourceRef: welcome.h1SourceRef,
    welcomeParagraphSourceRef: welcome.paragraphSourceRef,
    sections: remainingSections,
    faq: faq ? { headingSourceRef: faq.headingSourceRef, items: faq.items } : undefined,
    ignored,
  });

  const warnings = new WarningCollector();

  return {
    source: {
      fileName: filePath,
      sha256: preflight.sha256,
      byteSize: preflight.byteSize,
      importedAt: preflight.importedAt,
    },
    seo: metadata.seo,
    welcome: { title: welcome.title, paragraph: welcome.paragraph },
    sections: remainingSections,
    faq: faq ? { heading: faq.heading, items: faq.items } : undefined,
    ignored,
    warnings: warnings.warnings,
  };
}

function findMetadataSourceRef(blocks: SourceBlock[], patterns: MetadataPatterns, which: "title" | "description"): string {
  const pattern = which === "title" ? patterns.metaTitlePattern : patterns.metaDescriptionPattern;
  const match = blocks.find((b) => b.kind === "paragraph" && pattern.test(plainText(b.text).trim()));
  if (!match) {
    throw new ImportValidationError("missing-metadata-ref", `Internal error: could not relocate the ${which} metadata paragraph.`);
  }
  return match.sourceRef;
}
