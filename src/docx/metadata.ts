import { plainText } from "../model/article-ir.js";
import { ImportValidationError } from "../model/validation.js";
import type { SourceBlock } from "./extract.js";

export type MetadataPatterns = {
  metaTitlePattern: RegExp;
  metaDescriptionPattern: RegExp;
};

// Capture groups use `.*` (not `.+`) so a bare "MT:"/"MD:" with nothing after
// it still matches the prefix and hits the explicit empty-value check below,
// instead of falling through as unrecognized preamble and reporting a
// confusing "missing" error for a prefix that was actually present.
export const DEFAULT_METADATA_PATTERNS: MetadataPatterns = {
  metaTitlePattern: /^\s*MT\s*:\s*(.*)$/i,
  metaDescriptionPattern: /^\s*MD\s*:\s*(.*)$/i,
};

export type MetadataExtractionResult = {
  seo: { title: string; description: string };
  /** Blocks before the first Heading 1, excluding the MT:/MD: paragraphs themselves. */
  preamble: SourceBlock[];
  /** Index (within `blocks`) of the first Heading 1, or blocks.length if none exists. */
  firstH1Index: number;
  /** sourceRef of the MT: paragraph, if one was found. */
  mtSourceRef?: string;
  /** sourceRef of the MD: paragraph, if one was found. */
  mdSourceRef?: string;
};

/**
 * FR-004: metadata must never fall back to "first two non-empty paragraphs" -
 * only explicit MT:/MD: prefixed paragraphs found before the first Heading 1
 * are accepted. Everything else before that boundary - including MT:/MD: not
 * being present at all - is reported as ignored preamble (FR-005 handles the
 * boundary itself), since the importer does not yet write SEO meta anywhere.
 */
export function extractMetadata(blocks: SourceBlock[], patterns: MetadataPatterns = DEFAULT_METADATA_PATTERNS): MetadataExtractionResult {
  const firstH1Index = blocks.findIndex((b) => b.kind === "heading" && b.level === 1);
  if (firstH1Index === -1) {
    throw new ImportValidationError("missing-h1", "The document has no Heading 1. Exactly one primary Heading 1 is required.");
  }

  const beforeH1 = blocks.slice(0, firstH1Index);

  let titleMatch: { value: string; sourceRef: string } | undefined;
  let descriptionMatch: { value: string; sourceRef: string } | undefined;
  const preamble: SourceBlock[] = [];

  for (const block of beforeH1) {
    if (block.kind !== "paragraph") {
      preamble.push(block);
      continue;
    }
    const text = plainText(block.text);
    const trimmed = text.trim();
    if (trimmed.length === 0) {
      preamble.push(block);
      continue;
    }

    const titleGroups = patterns.metaTitlePattern.exec(trimmed);
    const descriptionGroups = patterns.metaDescriptionPattern.exec(trimmed);

    if (titleGroups) {
      if (titleMatch) {
        throw new ImportValidationError(
          "duplicate-mt",
          `Duplicate MT: paragraph found at ${block.sourceRef} (first seen at ${titleMatch.sourceRef}).`,
          block.sourceRef,
        );
      }
      const value = titleGroups[1]?.trim() ?? "";
      if (value.length === 0) {
        throw new ImportValidationError("empty-mt", `MT: paragraph at ${block.sourceRef} has no value after the prefix.`, block.sourceRef);
      }
      titleMatch = { value, sourceRef: block.sourceRef };
    } else if (descriptionGroups) {
      if (descriptionMatch) {
        throw new ImportValidationError(
          "duplicate-md",
          `Duplicate MD: paragraph found at ${block.sourceRef} (first seen at ${descriptionMatch.sourceRef}).`,
          block.sourceRef,
        );
      }
      const value = descriptionGroups[1]?.trim() ?? "";
      if (value.length === 0) {
        throw new ImportValidationError("empty-md", `MD: paragraph at ${block.sourceRef} has no value after the prefix.`, block.sourceRef);
      }
      descriptionMatch = { value, sourceRef: block.sourceRef };
    } else {
      preamble.push(block);
    }
  }

  if (titleMatch && descriptionMatch) {
    const titleIndex = beforeH1.findIndex((b) => b.kind === "paragraph" && b.sourceRef === titleMatch!.sourceRef);
    const descriptionIndex = beforeH1.findIndex((b) => b.kind === "paragraph" && b.sourceRef === descriptionMatch!.sourceRef);
    if (titleIndex > descriptionIndex) {
      throw new ImportValidationError(
        "mt-after-md",
        `MT: (${titleMatch.sourceRef}) must appear before MD: (${descriptionMatch.sourceRef}) by default.`,
      );
    }
  }

  return {
    seo: { title: titleMatch?.value ?? "", description: descriptionMatch?.value ?? "" },
    preamble,
    firstH1Index,
    mtSourceRef: titleMatch?.sourceRef,
    mdSourceRef: descriptionMatch?.sourceRef,
  };
}
