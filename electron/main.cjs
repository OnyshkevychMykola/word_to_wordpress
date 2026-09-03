const { app, BrowserWindow, ipcMain, dialog } = require("electron");
const path = require("node:path");
const fs = require("node:fs");

let win;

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
  const {
    docxPath,
    targetUrl,
    username,
    appPassword,
    force,
    containerBlock,
    sectionBlock,
    acfFaqRepeaterKey,
    acfFaqQuestionKey,
    acfFaqAnswerKey,
  } = payload;
  // Credentials only ever flow through process.env, matching the CLI's own security rule
  // (never as CLI arguments) - see src/security/credentials.ts.
  process.env.WORD_TO_WP_SITE_BASE_URL = targetUrl;
  process.env.WORD_TO_WP_USERNAME = username;
  process.env.WORD_TO_WP_APPLICATION_PASSWORD = appPassword;

  const outDir = path.join(runsDir(), String(Date.now()));
  const { runFillDraftPlan } = await import("../dist/cli/fill-draft.js");
  const { exitCode, output } = await captureOutput(() =>
    runFillDraftPlan({
      docx: docxPath,
      target: targetUrl,
      out: outDir,
      force: Boolean(force),
      containerBlock,
      sectionBlock,
      acfFaqRepeaterKey,
      acfFaqQuestionKey,
      acfFaqAnswerKey,
    }),
  );
  if (exitCode !== 0) {
    return { ok: false, message: output.trim() || "Невідома помилка під час перегляду." };
  }
  const plan = JSON.parse(fs.readFileSync(path.join(outDir, "fill-draft-plan.json"), "utf8"));
  const report = fs.readFileSync(path.join(outDir, "fill-draft-report.txt"), "utf8");
  return { ok: true, outDir, planHash: plan.planHash, report };
});

ipcMain.handle("run-apply", async (_event, payload) => {
  const { outDir, confirmHash } = payload;
  const { runFillDraftApply } = await import("../dist/cli/fill-draft-apply.js");
  const { exitCode, output } = await captureOutput(() => runFillDraftApply({ run: outDir, confirm: confirmHash }));
  return { ok: exitCode === 0, message: output.trim() || (exitCode === 0 ? "Готово." : "Невідома помилка під час запису.") };
});
