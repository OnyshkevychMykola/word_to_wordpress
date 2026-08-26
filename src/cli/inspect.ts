import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parseDocx } from "../docx/parse.js";
import { ImportValidationError } from "../model/validation.js";
import { renderInspectReport, summarizeCoverage } from "../report/render-report.js";

export type InspectOptions = {
  docx: string;
  out?: string;
  faqAlias?: string[];
};

export async function runInspect(options: InspectOptions): Promise<number> {
  const buffer = await readFile(options.docx);

  let ir;
  try {
    ir = await parseDocx(options.docx, buffer, {
      faqAliases: options.faqAlias && options.faqAlias.length > 0 ? options.faqAlias : undefined,
    });
  } catch (error) {
    if (error instanceof ImportValidationError) {
      process.stderr.write(`\nFAIL: ${error.code}\n${error.message}\n`);
      if (error.sourceRef) process.stderr.write(`  at: ${error.sourceRef}\n`);
      return 1;
    }
    throw error;
  }

  const report = renderInspectReport(ir);
  process.stdout.write(report + "\n");

  const summary = summarizeCoverage(ir);
  process.stdout.write(
    `\nPASS - ${summary.sections} top-level section(s), ${summary.nestedSubsections} nested subsection(s), ` +
      `${summary.unorderedLists} unordered list(s), ${summary.orderedLists} ordered list(s), ${summary.tables} table(s), ` +
      `${summary.faqItems} FAQ item(s), ${summary.ignored} ignored element(s).\n`,
  );

  if (options.out) {
    await mkdir(options.out, { recursive: true });
    await writeFile(join(options.out, "article-ir.json"), JSON.stringify(ir, null, 2), "utf-8");
    await writeFile(join(options.out, "inspect-report.txt"), report, "utf-8");
    process.stdout.write(`\nWrote article-ir.json and inspect-report.txt to ${options.out}\n`);
  }

  if (ir.warnings.length > 0) {
    process.stdout.write(`\n${ir.warnings.length} warning(s) were reported above. Review them before proceeding to dry-run.\n`);
  }

  return 0;
}
