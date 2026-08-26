import { readFile } from "node:fs/promises";
import { parse as parseYaml } from "yaml";
import { z } from "zod";

const PLACEHOLDER = "DISCOVER_FROM_SITE";

/**
 * A resolved (non-placeholder) string. Section 11: "DISCOVER_FROM_SITE is not
 * an acceptable runtime value. Profile validation must fail until every
 * required value is resolved [by the mandatory site discovery phase]."
 */
function resolved(fieldLabel: string) {
  return z.string().min(1, `${fieldLabel} must not be empty.`).refine((value) => value !== PLACEHOLDER, {
    message:
      `${fieldLabel} is still "${PLACEHOLDER}". This value can only be resolved by the Phase 0 site discovery ` +
      `phase against a real reference WordPress page - it must never be guessed from screenshots or UI labels.`,
  });
}

export const SiteProfileSchema = z.object({
  profileVersion: z.literal(1),

  site: z.object({
    baseUrl: z.string().url(),
    postType: resolved("site.postType"),
    restCollection: resolved("site.restCollection"),
    writer: z.enum(["rest", "companion-plugin", "browser"]),
  }),

  source: z.object({
    metaTitlePattern: z.string().min(1),
    metaDescriptionPattern: z.string().min(1),
    faqAliases: z.array(z.string().min(1)).min(1),
    preserveStrong: z.boolean(),
    preserveEmphasis: z.boolean(),
    importImages: z.literal(false, {
      errorMap: () => ({ message: "Image import is out of scope for version 1 (FR-010); importImages must be false." }),
    }),
  }),

  managedRegion: z.discriminatedUnion("strategy", [
    z.object({
      strategy: z.literal("markers"),
      startMarker: z.string().min(1),
      endMarker: z.string().min(1),
    }),
    z.object({
      strategy: z.literal("block-structure"),
      rule: z.string().min(1),
    }),
  ]),

  blocks: z.object({
    section: resolved("blocks.section"),
    mediaBlock: resolved("blocks.mediaBlock"),
    faq: resolved("blocks.faq"),
    paragraph: z.string().min(1),
    list: z.string().min(1),
    table: z.string().min(1),
  }),

  meta: z.object({
    welcomeTitle: resolved("meta.welcomeTitle"),
    welcomeParagraph: resolved("meta.welcomeParagraph"),
    yoastTitle: resolved("meta.yoastTitle"),
    yoastDescription: resolved("meta.yoastDescription"),
  }),

  behavior: z.object({
    preserveExistingMedia: z.literal(true, {
      errorMap: () => ({ message: "preserveExistingMedia must be true by default (FR-019 / FR-010)." }),
    }),
    preservePostTitle: z.boolean(),
    preserveSlug: z.boolean(),
    rejectPublishedTarget: z.literal(true, {
      errorMap: () => ({ message: "rejectPublishedTarget must be true unless the user explicitly opts in elsewhere (section 5.2)." }),
    }),
  }),

  compatibility: z
    .object({
      wordpressVersion: z.string().min(1),
      themeId: z.string().min(1).optional(),
      blockPluginId: z.string().min(1).optional(),
      blockSchemaHash: z.string().min(1),
    })
    .optional(),
});

export type SiteProfile = z.infer<typeof SiteProfileSchema>;

export class SiteProfileValidationError extends Error {
  readonly issues: z.ZodIssue[];

  constructor(issues: z.ZodIssue[]) {
    const summary = issues.map((issue) => `  - ${issue.path.join(".") || "(root)"}: ${issue.message}`).join("\n");
    super(`Site profile failed validation:\n${summary}`);
    this.name = "SiteProfileValidationError";
    this.issues = issues;
  }
}

export async function loadSiteProfile(path: string): Promise<SiteProfile> {
  const raw = await readFile(path, "utf-8");
  const parsed = parseYaml(raw);
  const result = SiteProfileSchema.safeParse(parsed);
  if (!result.success) {
    throw new SiteProfileValidationError(result.error.issues);
  }
  return result.data;
}
