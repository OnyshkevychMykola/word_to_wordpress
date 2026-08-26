export type ApplyOptions = {
  plan: string;
  confirm: string;
};

/**
 * Phase 3 (safe WordPress writer). Requires a plan produced by a working
 * `dry-run` (Phase 2), which itself requires completed Phase 0 site
 * discovery. Neither exists yet for any real site - see requirements doc
 * sections 9, 10, and 13.
 */
export async function runApply(options: ApplyOptions): Promise<number> {
  process.stderr.write(
    "apply is not implemented yet. It requires a plan produced by `dry-run`, which requires completed Phase 0 " +
      "site discovery (the chosen writer, verified block schemas, and a verified Welcome/Yoast write path). " +
      "See requirements doc sections 9, 10, and 13.\n",
  );
  void options;
  return 1;
}
