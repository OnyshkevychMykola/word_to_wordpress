#!/usr/bin/env node
import { Command } from "commander";
import { runApply } from "./apply.js";
import { runDryRun } from "./dry-run.js";
import { runFillDraftApply } from "./fill-draft-apply.js";
import { runFillDraftPlan } from "./fill-draft.js";
import { runImportUrl } from "./import-url.js";
import { runInspect } from "./inspect.js";
import { runRewrite } from "./rewrite.js";
import { runVerify } from "./verify.js";

const program = new Command();

program.name("word-to-wp").description("Deterministic Word DOCX to WordPress importer").version("0.1.0");

program
  .command("inspect")
  .description("Parse a DOCX file into the canonical article model and print a coverage report. No WordPress access.")
  .requiredOption("--docx <path>", "path to the source .docx file")
  .option("--out <dir>", "directory to write article-ir.json and inspect-report.txt into")
  .option("--faq-alias <alias>", "additional FAQ heading alias (repeatable)", (value, previous: string[]) => [...previous, value], [])
  .action(async (opts) => {
    process.exitCode = await runInspect({ docx: opts.docx, out: opts.out, faqAlias: opts.faqAlias });
  });

program
  .command("dry-run")
  .description("Validate a DOCX against a site profile and produce a reviewable plan. No WordPress writes.")
  .requiredOption("--docx <path>", "path to the source .docx file")
  .requiredOption("--target <url>", "target WordPress edit URL or page ID")
  .requiredOption("--profile <path>", "path to a site profile YAML file")
  .requiredOption("--out <dir>", "directory to write the dry-run artifacts into")
  .action(async (opts) => {
    process.exitCode = await runDryRun({ docx: opts.docx, target: opts.target, profile: opts.profile, out: opts.out });
  });

program
  .command("apply")
  .description("Write a previously generated, hash-confirmed plan to WordPress.")
  .requiredOption("--plan <path>", "path to import-plan.json produced by dry-run")
  .requiredOption("--confirm <hash>", "the exact plan hash printed by dry-run")
  .action(async (opts) => {
    process.exitCode = await runApply({ plan: opts.plan, confirm: opts.confirm });
  });

program
  .command("verify")
  .description("Re-fetch and validate a page after apply.")
  .requiredOption("--run <dir>", "path to the run's artifact directory")
  .action(async (opts) => {
    process.exitCode = await runVerify({ run: opts.run });
  });

program
  .command("fill-draft")
  .description(
    "Plan filling an EMPTY draft page with plain core-block content from a DOCX or an article-ir.json file. " +
      "Refuses if the target has any content or isn't a draft. No WordPress writes. No SEO/meta writes ever (no verified path).",
  )
  .option("--docx <path>", "path to the source .docx file. Mutually exclusive with --ir.")
  .option("--ir <path>", "path to article-ir.json produced by rewrite (or inspect). Mutually exclusive with --docx.")
  .requiredOption("--target <url>", "target WordPress edit URL or page ID")
  .requiredOption("--out <dir>", "directory to write the plan artifacts into")
  .option("--force", "allow targeting a page that already has content (still requires status=draft)", false)
  .option("--theme <id>", "tc-review or jupiter. Sets the container, section, and FAQ markup for that theme.")
  .option(
    "--container-block <name>",
    "outer container block name (e.g. hc/container), verified against this target site's own real page. Independent of --section-block - pass either, both, or neither.",
  )
  .option(
    "--section-block <name>",
    "per-section wrapper block name (e.g. hc/alternate-group-section), verified against this target site's own real page. Independent of --container-block - pass either, both, or neither.",
  )
  .option(
    "--acf-faq-repeater-key <key>",
    "acf/faq repeater field key (e.g. field_68e275671ab90), verified against this target site's own real page. Use together with --acf-faq-question-key and --acf-faq-answer-key.",
  )
  .option(
    "--acf-faq-question-key <key>",
    "acf/faq question field key, verified against this target site's own real page. Use together with --acf-faq-repeater-key and --acf-faq-answer-key.",
  )
  .option(
    "--acf-faq-answer-key <key>",
    "acf/faq answer field key, verified against this target site's own real page. Use together with --acf-faq-repeater-key and --acf-faq-question-key.",
  )
  .action(async (opts) => {
    process.exitCode = await runFillDraftPlan({
      docx: opts.docx,
      ir: opts.ir,
      target: opts.target,
      out: opts.out,
      force: opts.force,
      theme: opts.theme,
      containerBlock: opts.containerBlock,
      sectionBlock: opts.sectionBlock,
      acfFaqRepeaterKey: opts.acfFaqRepeaterKey,
      acfFaqQuestionKey: opts.acfFaqQuestionKey,
      acfFaqAnswerKey: opts.acfFaqAnswerKey,
    });
  });

program
  .command("fill-draft-apply")
  .description("Write the content from a fill-draft plan to WordPress. Always keeps status=draft; never touches SEO/meta.")
  .requiredOption("--run <dir>", "directory produced by fill-draft")
  .requiredOption("--confirm <hash>", "the exact plan hash printed by fill-draft")
  .action(async (opts) => {
    process.exitCode = await runFillDraftApply({ run: opts.run, confirm: opts.confirm });
  });

program
  .command("rewrite")
  .description("Fetch one public HTML page, paraphrase its text, and write an ArticleIR. No WordPress access.")
  .requiredOption("--url <url>", "public http(s) page to read")
  .requiredOption("--out <dir>", "directory to write article-ir.json, source-article.json, and the report")
  .option("--lang <language>", "language for the paraphrased text. Defaults to the language of the source.")
  .action(async (opts) => {
    process.exitCode = await runRewrite({ url: opts.url, out: opts.out, lang: opts.lang });
  });

program
  .command("import-url")
  .description("Paraphrase one public page and write it into an empty WordPress draft. Never publishes.")
  .requiredOption("--url <url>", "public http(s) page to read")
  .requiredOption("--target <url>", "target WordPress edit URL or page ID. The page must be an empty draft.")
  .requiredOption("--out <dir>", "directory for the rewrite and fill-draft artifacts")
  .option("--lang <language>", "language for the paraphrased text. Defaults to the language of the source.")
  .action(async (opts) => {
    process.exitCode = await runImportUrl({ url: opts.url, target: opts.target, out: opts.out, lang: opts.lang });
  });

program.parseAsync(process.argv).catch((error: unknown) => {
  process.stderr.write(`Unexpected error: ${error instanceof Error ? error.stack ?? error.message : String(error)}\n`);
  process.exitCode = 1;
});
