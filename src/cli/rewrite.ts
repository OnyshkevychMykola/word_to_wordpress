import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { MissingLlmConfigError, createOpenAiCompatibleProvider, loadLlmConfig } from "../ai/openai-compatible.js";
import { ParaphraseError, paraphraseArticle } from "../ai/paraphrase.js";
import { ExtractArticleError, extractArticle } from "../html/extract-article.js";
import { FetchPageError, fetchPublicHtml } from "../html/fetch-page.js";
import { sourceArticleToIr } from "../html/to-article-ir.js";
import { ImportValidationError } from "../model/validation.js";
import { renderInspectReport } from "../report/render-report.js";
import { loadEnvFile } from "../security/load-env.js";

export type RewriteOptions = {
  url: string;
  out: string;
  lang?: string;
  prompt?: string;
};

async function prepareArticle(url: string): Promise<{ article: Awaited<ReturnType<typeof extractArticle>>; skeleton: ReturnType<typeof sourceArticleToIr> } | number> {
  loadEnvFile();

  let fetched;
  try {
    fetched = await fetchPublicHtml(url);
  } catch (error) {
    if (error instanceof FetchPageError) {
      process.stderr.write(`FAIL fetching page: ${error.message}\n`);
      return 1;
    }
    throw error;
  }

  let article;
  try {
    article = extractArticle(fetched.html, fetched.url);
  } catch (error) {
    if (error instanceof ExtractArticleError) {
      process.stderr.write(`FAIL extracting article: ${error.message}\n`);
      return 1;
    }
    throw error;
  }

  try {
    const skeleton = sourceArticleToIr(article, {
      sha256: createHash("sha256").update(fetched.html).digest("hex"),
      byteSize: fetched.byteSize,
      importedAt: new Date().toISOString(),
    });
    return { article, skeleton };
  } catch (error) {
    if (error instanceof ImportValidationError) {
      process.stderr.write(`FAIL building article: ${error.code}\n${error.message}\n`);
      return 1;
    }
    throw error;
  }
}

async function writeArticleFiles(out: string, article: Awaited<ReturnType<typeof extractArticle>>, ir: Awaited<ReturnType<typeof sourceArticleToIr>>): Promise<void> {
  const report = `${renderInspectReport(ir)}\n\nZero WordPress writes were made.\n`;
  await mkdir(out, { recursive: true });
  await writeFile(join(out, "source-article.json"), JSON.stringify(article, null, 2), "utf8");
  await writeFile(join(out, "article-ir.json"), JSON.stringify(ir, null, 2), "utf8");
  await writeFile(join(out, "rewrite-report.txt"), report, "utf8");
  process.stdout.write(report);
  process.stdout.write(`Wrote rewrite artifacts to ${out}\n`);
}

/** Fetch one public page and write ArticleIR without calling a model. */
export async function runExtractUrl(options: RewriteOptions): Promise<number> {
  const prepared = await prepareArticle(options.url);
  if (typeof prepared === "number") return prepared;
  await writeArticleFiles(options.out, prepared.article, prepared.skeleton);
  return 0;
}

export async function runRewrite(options: RewriteOptions): Promise<number> {
  const prepared = await prepareArticle(options.url);
  if (typeof prepared === "number") return prepared;

  let provider;
  try {
    provider = createOpenAiCompatibleProvider(loadLlmConfig());
  } catch (error) {
    if (error instanceof MissingLlmConfigError) {
      process.stderr.write(`${error.message}\n`);
      return 1;
    }
    throw error;
  }

  let ir;
  try {
    ir = await paraphraseArticle(prepared.skeleton, provider, { lang: options.lang, prompt: options.prompt });
  } catch (error) {
    if (error instanceof ParaphraseError) {
      process.stderr.write(`FAIL paraphrasing: ${error.code}\n${error.message}\n`);
      return 1;
    }
    if (error instanceof Error) {
      process.stderr.write(`FAIL paraphrasing: ${error.message}\n`);
      return 1;
    }
    throw error;
  }

  await writeArticleFiles(options.out, prepared.article, ir);
  return 0;
}
