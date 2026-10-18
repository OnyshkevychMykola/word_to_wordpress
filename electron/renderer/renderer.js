const wordState = { outDir: null, planHash: null };
const pageState = { outDir: null, planHash: null };

const docxInput = document.getElementById("docxPath");
const pickBtn = document.getElementById("pickBtn");
const targetInput = document.getElementById("targetUrl");
const forceInput = document.getElementById("force");
const containerBlockInput = document.getElementById("containerBlock");
const sectionBlockInput = document.getElementById("sectionBlock");
const acfFaqRepeaterKeyInput = document.getElementById("acfFaqRepeaterKey");
const acfFaqQuestionKeyInput = document.getElementById("acfFaqQuestionKey");
const acfFaqAnswerKeyInput = document.getElementById("acfFaqAnswerKey");
const previewBtn = document.getElementById("previewBtn");
const applyBtn = document.getElementById("applyBtn");
const reportEl = document.getElementById("report");
const statusEl = document.getElementById("status");

const pageSourceInput = document.getElementById("pageSourceUrl");
const pageTargetInput = document.getElementById("pageTargetUrl");
const pageUseAiInput = document.getElementById("pageUseAi");
const pageWriteNowInput = document.getElementById("pageWriteNow");
const pagePreviewButton = document.getElementById("pagePreviewButton");
const pageWriteButton = document.getElementById("pageWriteButton");
const pageReportEl = document.getElementById("pageReport");
const pageStatusEl = document.getElementById("pageStatus");

const screens = {
  word: document.getElementById("wordScreen"),
  page: document.getElementById("pageScreen"),
  settings: document.getElementById("settingsScreen"),
};
const tabs = {
  word: document.getElementById("wordTabButton"),
  page: document.getElementById("pageTabButton"),
  settings: document.getElementById("settingsTabButton"),
};

function setStatus(el, text, kind) {
  el.textContent = text;
  el.className = "status " + (kind || "");
}

function showScreen(name) {
  for (const key of Object.keys(screens)) {
    screens[key].hidden = key !== name;
    tabs[key].classList.toggle("appTabButtonActive", key === name);
  }
  if (name === "settings") loadSettingsForm();
}

function invalidateWordPlan() {
  wordState.outDir = null;
  wordState.planHash = null;
  applyBtn.disabled = true;
}

function invalidatePagePlan() {
  pageState.outDir = null;
  pageState.planHash = null;
  pageWriteButton.disabled = true;
}

function updatePagePreviewLabel() {
  pagePreviewButton.textContent = pageWriteNowInput.checked ? "Виконати" : "Переглянути";
}

document.getElementById("wordTabButton").addEventListener("click", () => showScreen("word"));
document.getElementById("pageTabButton").addEventListener("click", () => showScreen("page"));
document.getElementById("settingsTabButton").addEventListener("click", () => showScreen("settings"));

[targetInput, forceInput, containerBlockInput, sectionBlockInput, acfFaqRepeaterKeyInput, acfFaqQuestionKeyInput, acfFaqAnswerKeyInput].forEach(
  (el) => el.addEventListener("input", invalidateWordPlan),
);
[pageSourceInput, pageTargetInput, pageUseAiInput].forEach((el) => el.addEventListener("input", invalidatePagePlan));
pageWriteNowInput.addEventListener("change", updatePagePreviewLabel);

pickBtn.addEventListener("click", async () => {
  const path = await window.api.pickDocx();
  if (path) {
    docxInput.value = path;
    invalidateWordPlan();
  }
});

previewBtn.addEventListener("click", async () => {
  invalidateWordPlan();
  reportEl.value = "";
  if (!docxInput.value || !targetInput.value) {
    setStatus(statusEl, "Оберіть файл і посилання на чернетку.", "error");
    return;
  }
  const acfFaqValues = [acfFaqRepeaterKeyInput.value, acfFaqQuestionKeyInput.value, acfFaqAnswerKeyInput.value];
  const acfFaqGiven = acfFaqValues.filter((value) => value).length;
  if (acfFaqGiven > 0 && acfFaqGiven < 3) {
    setStatus(statusEl, "Усі три поля ACF FAQ потрібно заповнити разом (або жодне).", "error");
    return;
  }

  setStatus(statusEl, "Читаю документ і сторінку…", "");
  previewBtn.disabled = true;
  try {
    const result = await window.api.runPreview({
      docxPath: docxInput.value,
      targetUrl: targetInput.value,
      force: forceInput.checked,
      containerBlock: containerBlockInput.value || undefined,
      sectionBlock: sectionBlockInput.value || undefined,
      acfFaqRepeaterKey: acfFaqRepeaterKeyInput.value || undefined,
      acfFaqQuestionKey: acfFaqQuestionKeyInput.value || undefined,
      acfFaqAnswerKey: acfFaqAnswerKeyInput.value || undefined,
    });
    if (!result.ok) {
      setStatus(statusEl, "Перегляд не вдався.", "error");
      reportEl.value = result.message;
      return;
    }
    wordState.outDir = result.outDir;
    wordState.planHash = result.planHash;
    reportEl.value = result.report;
    applyBtn.disabled = false;
    setStatus(statusEl, "Перегляд готовий. Перевірте звіт перед записом.", "ok");
  } catch (error) {
    setStatus(statusEl, "Помилка: " + error.message, "error");
  } finally {
    previewBtn.disabled = false;
  }
});

applyBtn.addEventListener("click", () => writeDraft(wordState, statusEl, reportEl, applyBtn, invalidateWordPlan));

async function writeDraft(state, statusNode, reportNode, button, invalidate) {
  if (!state.outDir || !state.planHash) return;
  const confirmed = window.confirm("Записати цей вміст у WordPress? Сторінка залишиться чернеткою, публікація не відбудеться.");
  if (!confirmed) return;
  button.disabled = true;
  setStatus(statusNode, "Записую в WordPress…", "");
  try {
    const result = await window.api.runApply({ outDir: state.outDir, confirmHash: state.planHash });
    setStatus(statusNode, result.ok ? "Готово. Записано як чернетку." : "Запис не вдався.", result.ok ? "ok" : "error");
    reportNode.value += "\n\n" + result.message;
  } catch (error) {
    setStatus(statusNode, "Помилка: " + error.message, "error");
  } finally {
    invalidate();
  }
}

pagePreviewButton.addEventListener("click", async () => {
  invalidatePagePlan();
  pageReportEl.value = "";
  if (!pageSourceInput.value || !pageTargetInput.value) {
    setStatus(pageStatusEl, "Вкажіть адресу джерела і посилання на чернетку.", "error");
    return;
  }
  setStatus(pageStatusEl, pageUseAiInput.checked ? "Знімаю сторінку і переказую…" : "Знімаю сторінку…", "");
  pagePreviewButton.disabled = true;
  try {
    const result = await window.api.runPage({
      sourceUrl: pageSourceInput.value,
      targetUrl: pageTargetInput.value,
      useAi: pageUseAiInput.checked,
    });
    if (!result.ok) {
      setStatus(pageStatusEl, "Не вдалося підготувати сторінку.", "error");
      pageReportEl.value = result.message;
      return;
    }
    pageState.outDir = result.outDir;
    pageState.planHash = result.planHash;
    pageReportEl.value = result.report;
    pageWriteButton.disabled = false;
    setStatus(pageStatusEl, "Перегляд готовий. Перевірте звіт перед записом.", "ok");
    if (pageWriteNowInput.checked) {
      await writeDraft(pageState, pageStatusEl, pageReportEl, pageWriteButton, invalidatePagePlan);
    }
  } catch (error) {
    setStatus(pageStatusEl, "Помилка: " + error.message, "error");
  } finally {
    pagePreviewButton.disabled = false;
  }
});

pageWriteButton.addEventListener("click", () => writeDraft(pageState, pageStatusEl, pageReportEl, pageWriteButton, invalidatePagePlan));

const settingsFields = {
  siteBaseUrl: document.getElementById("settingsSiteUrl"),
  username: document.getElementById("settingsUsername"),
  appPassword: document.getElementById("settingsAppPassword"),
  llmBaseUrl: document.getElementById("settingsLlmBaseUrl"),
  llmApiKey: document.getElementById("settingsLlmApiKey"),
  llmModel: document.getElementById("settingsLlmModel"),
  llmTemperature: document.getElementById("settingsLlmTemperature"),
  paraphrasePrompt: document.getElementById("settingsParaphrasePrompt"),
};

async function loadSettingsForm() {
  const settings = await window.api.loadSettings();
  for (const [key, input] of Object.entries(settingsFields)) input.value = settings[key] || "";
}

document.getElementById("settingsSaveButton").addEventListener("click", async () => {
  const payload = {};
  for (const [key, input] of Object.entries(settingsFields)) payload[key] = input.value;
  await window.api.saveSettings(payload);
  setStatus(document.getElementById("settingsStatus"), "Збережено на цьому комп'ютері.", "ok");
});

updatePagePreviewLabel();
loadSettingsForm();
