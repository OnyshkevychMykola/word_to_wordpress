import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { runFillDraftApply } from "./fill-draft-apply.js";
import { runFillDraftPlan } from "./fill-draft.js";
import { runRewrite } from "./rewrite.js";

export type ImportUrlOptions = {
  url: string;
  target: string;
  out: string;
  lang?: string;
};

type ImportUrlDeps = {
  rewrite: typeof runRewrite;
  plan: typeof runFillDraftPlan;
  apply: typeof runFillDraftApply;
  readPlanHash: (out: string) => Promise<string>;
};

async function readPlanHash(out: string): Promise<string> {
  const plan = JSON.parse(await readFile(join(out, "fill-draft-plan.json"), "utf8")) as { planHash?: string };
  if (!plan.planHash) throw new Error(`fill-draft-plan.json in ${out} has no planHash.`);
  return plan.planHash;
}

/** Paraphrase one public page and write it into an empty WordPress draft. The separate commands stay available. */
export async function runImportUrl(options: ImportUrlOptions, deps: ImportUrlDeps = { rewrite: runRewrite, plan: runFillDraftPlan, apply: runFillDraftApply, readPlanHash }): Promise<number> {
  const rewritten = await deps.rewrite({ url: options.url, out: options.out, lang: options.lang });
  if (rewritten !== 0) return rewritten;

  const planned = await deps.plan({
    ir: join(options.out, "article-ir.json"),
    target: options.target,
    out: options.out,
  });
  if (planned !== 0) return planned;

  const confirm = await deps.readPlanHash(options.out);
  return deps.apply({ run: options.out, confirm });
}
