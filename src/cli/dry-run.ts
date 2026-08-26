import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parseDocx } from "../docx/parse.js";
import { ImportValidationError } from "../model/validation.js";
import { renderDryRunReport, renderInspectReport } from "../report/render-report.js";
import { loadWordPressCredentials, MissingCredentialsError } from "../security/credentials.js";
import { loadEnvFile } from "../security/load-env.js";
import { buildImportPlan } from "../transform/build-plan.js";
import { serializeFullContent, serializeManagedFragment } from "../transform/serialize-gutenberg.js";
import { parseGutenberg } from "../wordpress/gutenberg.js";
import { fetchPageForEdit, parseTargetPageId, WordPressReadError } from "../wordpress/rest-read.js";
import { splitManagedRegion } from "../wordpress/managed-region.js";
import { loadSiteProfile, SiteProfileValidationError } from "../wordpress/site-profile.js";

export type DryRunOptions = {
  docx: string;
  target: string;
  profile: string;
  out: string;
};

export async function runDryRun(options: DryRunOptions): Promise<number> {
  loadEnvFile();

  let profile;
  try {
    profile = await loadSiteProfile(options.profile);
  } catch (error) {
    if (error instanceof SiteProfileValidationError) {
      process.stderr.write(`${error.message}\n`);
      return 1;
    }
    if (error instanceof Error && "code" in error && (error as NodeJS.ErrnoException).code === "ENOENT") {
      process.stderr.write(`Profile not found: ${options.profile}\n`);
      return 1;
    }
    throw error;
  }

  const buffer = await readFile(options.docx);
  let ir;
  try {
    ir = await parseDocx(options.docx, buffer, { faqAliases: profile.source.faqAliases });
  } catch (error) {
    if (error instanceof ImportValidationError) {
      process.stderr.write(`FAIL parsing DOCX: ${error.code}\n${error.message}\n`);
      return 1;
    }
    throw error;
  }

  let credentials;
  try {
    credentials = loadWordPressCredentials();
  } catch (error) {
    if (error instanceof MissingCredentialsError) {
      process.stderr.write(`${error.message}\n`);
      return 1;
    }
    throw error;
  }

  const pageId = parseTargetPageId(options.target);
  let page;
  try {
    page = await fetchPageForEdit(credentials, pageId);
  } catch (error) {
    if (error instanceof WordPressReadError) {
      process.stderr.write(`${error.message}\n`);
      return 1;
    }
    throw error;
  }

  const raw = page.content.raw ?? "";
  const blocks = parseGutenberg(raw);
  const plan = buildImportPlan({ ir, profile, page, blocks });
  const { prefix, preservedInsideManaged } = splitManagedRegion(blocks, profile);
  const managedFragment = serializeManagedFragment(ir, profile, preservedInsideManaged);
  parseGutenberg(managedFragment);
  const proposedContent = serializeFullContent(prefix, managedFragment);

  await mkdir(options.out, { recursive: true });
  await writeFile(join(options.out, "article-ir.json"), JSON.stringify(ir, null, 2), "utf8");
  await writeFile(join(options.out, "import-plan.json"), JSON.stringify(plan, null, 2), "utf8");
  await writeFile(join(options.out, "managed-fragment.html"), managedFragment, "utf8");
  await writeFile(join(options.out, "proposed-content.html"), proposedContent, "utf8");
  const report = `${renderInspectReport(ir)}\n\n${renderDryRunReport(plan)}\n`;
  await writeFile(join(options.out, "dry-run-report.txt"), report, "utf8");

  process.stdout.write(report + "\n");
  process.stdout.write(`Wrote dry-run artifacts to ${options.out}\n`);
  process.stdout.write(`Plan hash: ${plan.planHash}\n`);
  process.stdout.write("No WordPress writes were made.\n");
  return 0;
}
