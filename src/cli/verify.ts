export type VerifyOptions = {
  run: string;
};

/**
 * Phase 4 (post-write verification). Requires a completed `apply` run to
 * verify against - not implemented yet. See requirements doc section 13.
 */
export async function runVerify(options: VerifyOptions): Promise<number> {
  process.stderr.write(
    "verify is not implemented yet. It requires a completed `apply` run to re-fetch and validate. " +
      "See requirements doc sections 9, 10, and 13.\n",
  );
  void options;
  return 1;
}
