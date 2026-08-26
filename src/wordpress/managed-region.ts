import type { SiteProfile } from "./site-profile.js";
import { containsBlock, type WpBlock } from "./gutenberg.js";

export const PRESERVED_BLOCK_NAMES = ["acf/cards-casino-games", "core/shortcode", "acf/bonuses-list"];

export type ManagedSplit = {
  prefix: WpBlock[];
  managed: WpBlock[];
  preservedInsideManaged: WpBlock[];
};

export function splitManagedRegion(blocks: WpBlock[], profile: SiteProfile): ManagedSplit {
  const mediaName = profile.blocks.mediaBlock;
  const start = blocks.findIndex((block) => containsBlock(block, mediaName));
  if (start === -1) {
    throw new Error(
      `Target page has no ${mediaName} block, so the managed-region rule from the site profile cannot be applied.`,
    );
  }

  const prefix = blocks.slice(0, start);
  const managed = blocks.slice(start);
  const preservedInsideManaged: WpBlock[] = [];
  const walk = (nodes: WpBlock[]) => {
    for (const node of nodes) {
      if (PRESERVED_BLOCK_NAMES.includes(node.name)) preservedInsideManaged.push(node);
      walk(node.innerBlocks);
    }
  };
  walk(managed);

  return { prefix, managed, preservedInsideManaged };
}
