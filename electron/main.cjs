const { app, BrowserWindow, ipcMain, dialog, shell } = require("electron");
const path = require("node:path");
const fs = require("node:fs");

let win;

const emptySettings = {
  siteBaseUrl: "",
  username: "",
  appPassword: "",
  llmBaseUrl: "",
  llmApiKey: "",
  llmModel: "",
  llmTemperature: "",
  paraphrasePrompt: "",
};

function createWindow() {
  win = new BrowserWindow({
    width: 860,
    height: 760,
    title: "Word to WordPress",
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.loadFile(path.join(__dirname, "renderer", "index.html"));
}

app.whenReady().then(createWindow);

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

function runsDir() {
  const dir = path.join(app.getPath("userData"), "runs");
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function settingsPath() {
  return path.join(app.getPath("userData"), "settings.json");
}

function readSettings() {
  try {
    const parsed = JSON.parse(fs.readFileSync(settingsPath(), "utf8"));
    return { ...emptySettings, ...parsed, themes: Array.isArray(parsed.themes) ? parsed.themes : [] };
  } catch {
    return { ...emptySettings, themes: [] };
  }
}

const sessionKeys = ["lastTargetUrl", "lastTheme", "lastUseMedia"];

function writeSettings(input, themes) {
  const previous = readSettings();
  const next = { ...emptySettings, themes };
  for (const key of Object.keys(emptySettings)) {
    next[key] = String(input?.[key] ?? "").trim();
  }
  for (const key of sessionKeys) {
    const value = input && Object.prototype.hasOwnProperty.call(input, key) ? input[key] : previous[key];
    next[key] = String(value ?? "").trim();
  }
  fs.mkdirSync(app.getPath("userData"), { recursive: true });
  fs.writeFileSync(settingsPath(), JSON.stringify(next, null, 2), "utf8");
  return next;
}

function applySettingsEnv(settings) {
  process.env.WORD_TO_WP_SITE_BASE_URL = settings.siteBaseUrl;
  process.env.WORD_TO_WP_USERNAME = settings.username;
  process.env.WORD_TO_WP_APPLICATION_PASSWORD = settings.appPassword;
  process.env.WORD_TO_WP_LLM_BASE_URL = settings.llmBaseUrl;
  process.env.WORD_TO_WP_LLM_API_KEY = settings.llmApiKey;
  process.env.WORD_TO_WP_LLM_MODEL = settings.llmModel;
  process.env.WORD_TO_WP_LLM_TEMPERATURE = settings.llmTemperature;
}

function sectionHeadings(outDir) {
  try {
    const ir = JSON.parse(fs.readFileSync(path.join(outDir, "article-ir.json"), "utf8"));
    return (ir.sections || [])
      .map((section, index) => ({
        index,
        title: (section.title || []).map((part) => part.text || "").join(""),
      }))
      .filter((section) => section.title);
  } catch {
    return [];
  }
}
function redact(text, settings) {
  let out = String(text);
  for (const secret of [settings.appPassword, settings.llmApiKey]) {
    if (secret) out = out.split(secret).join("[REDACTED]");
  }
  return out;
}

function missingWordPress(settings) {
  if (!settings.siteBaseUrl || !settings.username || !settings.appPassword) {
    return "Заповніть сайт, ім'я користувача і Application Password у налаштуваннях.";
  }
  return null;
}

/** Runs one of the existing CLI entry points and captures what it prints, without changing those functions. */
async function captureOutput(fn) {
  let buffer = "";
  const originalStdout = process.stdout.write.bind(process.stdout);
  const originalStderr = process.stderr.write.bind(process.stderr);
  process.stdout.write = (chunk, ...rest) => {
    buffer += chunk.toString();
    return originalStdout(chunk, ...rest);
  };
  process.stderr.write = (chunk, ...rest) => {
    buffer += chunk.toString();
    return originalStderr(chunk, ...rest);
  };
  try {
    const exitCode = await fn();
    return { exitCode, output: buffer };
  } finally {
    process.stdout.write = originalStdout;
    process.stderr.write = originalStderr;
  }
}

ipcMain.handle("load-settings", async () => {
  const { normalizeStoredThemes } = await themeModule();
  const settings = readSettings();
  settings.themes = normalizeStoredThemes(settings.themes);
  if (!settings.paraphrasePrompt.trim()) {
    const { DEFAULT_PARAPHRASE_PROMPT } = await import("../dist/ai/paraphrase.js");
    settings.paraphrasePrompt = DEFAULT_PARAPHRASE_PROMPT;
  }
  return settings;
});

async function themeModule() {
  return import("../dist/theme/custom-theme.js");
}

ipcMain.handle("save-settings", async (_event, input) => {
  const { normalizeStoredThemes } = await themeModule();
  const themes = Array.isArray(input?.themes) ? normalizeStoredThemes(input.themes) : readSettings().themes;
  return writeSettings(input, normalizeStoredThemes(themes));
});

ipcMain.handle("save-session", async (_event, input) => {
  const { normalizeStoredThemes } = await themeModule();
  const settings = readSettings();
  settings.lastTargetUrl = String(input?.lastTargetUrl ?? "").trim();
  settings.lastTheme = String(input?.lastTheme ?? "").trim();
  settings.lastUseMedia = input?.lastUseMedia ? "1" : "0";
  return writeSettings(settings, normalizeStoredThemes(settings.themes));
});

ipcMain.handle("open-link", async (_event, url) => {
  const target = String(url ?? "");
  if (!/^https?:\/\//i.test(target)) return { ok: false };
  await shell.openExternal(target);
  return { ok: true };
});

ipcMain.handle("save-custom-theme", async (_event, input) => {
  const { normalizeCustomTheme, normalizeStoredThemes, validateCustomTheme } = await themeModule();
  const settings = readSettings();
  const themes = normalizeStoredThemes(settings.themes);
  const id = String(input?.id ?? "").trim();
  const index = id ? themes.findIndex((theme) => theme.id === id) : -1;
  if (id && index < 0) return { ok: false, message: "Цю тему вже видалено." };
  const error = validateCustomTheme(input, themes.filter((theme) => theme.id !== id).map((theme) => theme.name));
  if (error) return { ok: false, message: error };
  const theme = normalizeCustomTheme(input, id || `custom-${Date.now().toString(36)}`);
  const nextThemes = index < 0 ? [...themes, theme] : themes.map((item, itemIndex) => (itemIndex === index ? theme : item));
  const next = writeSettings(settings, nextThemes);
  return { ok: true, theme, themes: next.themes };
});

ipcMain.handle("delete-custom-theme", async (_event, id) => {
  const { normalizeStoredThemes } = await themeModule();
  const settings = readSettings();
  const themes = normalizeStoredThemes(settings.themes).filter((theme) => theme.id !== String(id ?? ""));
  const next = writeSettings(settings, themes);
  return { ok: true, themes: next.themes };
});

ipcMain.handle("import-custom-themes", async () => {
  const result = await dialog.showOpenDialog(win, {
    title: "Імпорт тем",
    properties: ["openFile"],
    filters: [{ name: "JSON", extensions: ["json"] }],
  });
  if (result.canceled || result.filePaths.length === 0) return { canceled: true };
  let raw;
  try {
    raw = JSON.parse(fs.readFileSync(result.filePaths[0], "utf8"));
  } catch {
    return { ok: false, message: "Файл не є JSON." };
  }
  const { importCustomThemes, normalizeStoredThemes } = await themeModule();
  const settings = readSettings();
  const themes = normalizeStoredThemes(settings.themes);
  const imported = importCustomThemes(raw, themes, (index) => `custom-${Date.now().toString(36)}-${index}`);
  if (imported.added.length === 0) return { ok: false, message: imported.errors.join(" ") };
  const next = writeSettings(settings, [...themes, ...imported.added]);
  const message = imported.errors.length
    ? `Додано тем: ${imported.added.length}. ${imported.errors.join(" ")}`
    : `Додано тем: ${imported.added.length}.`;
  return { ok: true, themes: next.themes, message };
});

ipcMain.handle("pick-docx", async () => {
  const result = await dialog.showOpenDialog(win, {
    title: "Оберіть файл .docx",
    properties: ["openFile"],
    filters: [{ name: "Word Document", extensions: ["docx"] }],
  });
  if (result.canceled || result.filePaths.length === 0) return null;
  return result.filePaths[0];
});

ipcMain.handle("run-preview", async (_event, payload) => {
  const settings = readSettings();
  const missing = missingWordPress(settings);
  if (missing) return { ok: false, message: missing };
  applySettingsEnv(settings);

  const { docxPath, targetUrl, force, theme } = payload;
  const { planFieldsForTheme, normalizeStoredThemes } = await themeModule();
  const themeFields = planFieldsForTheme(theme, normalizeStoredThemes(settings.themes));

  const outDir = path.join(runsDir(), String(Date.now()));
  const { runFillDraftPlan } = await import("../dist/cli/fill-draft.js");
  const { exitCode, output } = await captureOutput(() =>
    runFillDraftPlan({
      docx: docxPath,
      target: targetUrl,
      out: outDir,
      force: Boolean(force),
      ...themeFields,
    }),
  );
  if (exitCode !== 0) {
    return { ok: false, message: redact(output.trim() || "Невідома помилка під час перегляду.", settings) };
  }
  const plan = JSON.parse(fs.readFileSync(path.join(outDir, "fill-draft-plan.json"), "utf8"));
  const report = fs.readFileSync(path.join(outDir, "fill-draft-report.txt"), "utf8");
  return { ok: true, outDir, planHash: plan.planHash, report: redact(report, settings), headings: sectionHeadings(outDir) };
});

ipcMain.handle("run-page", async (_event, payload) => {
  const settings = readSettings();
  try {
    const missing = missingWordPress(settings);
    if (missing) return { ok: false, message: missing };
    if (payload.useAi && (!settings.llmBaseUrl || !settings.llmApiKey || !settings.llmModel)) {
      return { ok: false, message: "Для переказу через ШІ заповніть адресу API, ключ і модель у налаштуваннях." };
    }
    applySettingsEnv(settings);

    const outDir = path.join(runsDir(), String(Date.now()));
    const rewriteModule = await import("../dist/cli/rewrite.js");
    const collect = payload.useAi ? rewriteModule.runRewrite : rewriteModule.runExtractUrl;
    const collected = await captureOutput(() =>
      collect({ url: payload.sourceUrl, out: outDir, prompt: settings.paraphrasePrompt }),
    );
    if (collected.exitCode !== 0) {
      return { ok: false, message: redact(collected.output.trim() || "Не вдалося зібрати сторінку.", settings) };
    }

    const { runFillDraftPlan } = await import("../dist/cli/fill-draft.js");
    const { planFieldsForTheme, normalizeStoredThemes } = await themeModule();
    const planned = await captureOutput(() =>
      runFillDraftPlan({
        ir: path.join(outDir, "article-ir.json"),
        target: payload.targetUrl,
        out: outDir,
        ...planFieldsForTheme(payload.theme, normalizeStoredThemes(settings.themes)),
      }),
    );
    if (planned.exitCode !== 0) {
      return { ok: false, message: redact(planned.output.trim() || "Не вдалося підготувати чернетку.", settings) };
    }
    const plan = JSON.parse(fs.readFileSync(path.join(outDir, "fill-draft-plan.json"), "utf8"));
    const report = fs.readFileSync(path.join(outDir, "fill-draft-report.txt"), "utf8");
    return { ok: true, outDir, planHash: plan.planHash, report: redact(report, settings), headings: sectionHeadings(outDir) };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Не вдалося зібрати сторінку.";
    return { ok: false, message: redact(message, settings) };
  }
});

ipcMain.handle("run-apply", async (_event, payload) => {
  const settings = readSettings();
  const missing = missingWordPress(settings);
  if (missing) return { ok: false, message: missing };
  applySettingsEnv(settings);

  let { outDir, confirmHash } = payload;
  if (Array.isArray(payload.mediaSections)) {
    const { runFillDraftPlan } = await import("../dist/cli/fill-draft.js");
    const { planFieldsForTheme, normalizeStoredThemes } = await themeModule();
    const planned = await captureOutput(() =>
      runFillDraftPlan({
        ir: path.join(outDir, "article-ir.json"),
        target: payload.targetUrl,
        out: outDir,
        force: Boolean(payload.force),
        mediaSections: payload.mediaSections,
        ...planFieldsForTheme(payload.theme, normalizeStoredThemes(settings.themes)),
      }),
    );
    if (planned.exitCode !== 0) {
      return { ok: false, message: redact(planned.output.trim() || "Не вдалося зібрати media block.", settings) };
    }
    confirmHash = JSON.parse(fs.readFileSync(path.join(outDir, "fill-draft-plan.json"), "utf8")).planHash;
  }
  const { runFillDraftApply } = await import("../dist/cli/fill-draft-apply.js");
  const { exitCode, output } = await captureOutput(() => runFillDraftApply({ run: outDir, confirm: confirmHash }));
  return {
    ok: exitCode === 0,
    message: redact(output.trim() || (exitCode === 0 ? "Готово." : "Невідома помилка під час запису."), settings),
  };
});
