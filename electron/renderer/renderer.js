const wordState = { outDir: null, planHash: null };
const pageState = { outDir: null, planHash: null };

const docxInput = document.getElementById("docxPath");
const pickBtn = document.getElementById("pickBtn");
const targetInput = document.getElementById("targetUrl");
const forceInput = document.getElementById("force");
const wordThemeSelect = document.getElementById("wordThemeSelect");
const wordMediaBlock = document.getElementById("wordMediaBlock");
const previewBtn = document.getElementById("previewBtn");
const applyBtn = document.getElementById("applyBtn");
const reportEl = document.getElementById("report");
const statusEl = document.getElementById("status");

const pageSourceInput = document.getElementById("pageSourceUrl");
const pageTargetInput = document.getElementById("pageTargetUrl");
const pageUseAiInput = document.getElementById("pageUseAi");
const pageThemeSelect = document.getElementById("pageThemeSelect");
const pageMediaBlock = document.getElementById("pageMediaBlock");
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
  wordState.headings = [];
  applyBtn.disabled = true;
  mediaBlockForm.hidden = true;
}

function invalidatePagePlan() {
  pageState.outDir = null;
  pageState.planHash = null;
  pageState.headings = [];
  pageWriteButton.disabled = true;
  mediaBlockForm.hidden = true;
}

function updatePagePreviewLabel() {
  pagePreviewButton.textContent = pageWriteNowInput.checked ? "Виконати" : "Переглянути";
}

document.getElementById("wordTabButton").addEventListener("click", () => showScreen("word"));
document.getElementById("pageTabButton").addEventListener("click", () => showScreen("page"));
document.getElementById("settingsTabButton").addEventListener("click", () => showScreen("settings"));

[targetInput, forceInput, wordThemeSelect].forEach((el) => el.addEventListener("input", invalidateWordPlan));
[pageSourceInput, pageTargetInput, pageUseAiInput, pageThemeSelect].forEach((el) => el.addEventListener("input", invalidatePagePlan));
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
  setStatus(statusEl, "Читаю документ і сторінку…", "");
  previewBtn.disabled = true;
  try {
    const result = await window.api.runPreview({
      docxPath: docxInput.value,
      targetUrl: targetInput.value,
      force: forceInput.checked,
      theme: wordThemeSelect.value || undefined,
    });
    if (!result.ok) {
      setStatus(statusEl, "Перегляд не вдався.", "error");
      reportEl.value = result.message;
      return;
    }
    wordState.outDir = result.outDir;
    wordState.planHash = result.planHash;
    wordState.headings = result.headings || [];
    reportEl.value = result.report;
    applyBtn.disabled = false;
    setStatus(statusEl, "Перегляд готовий. Перевірте звіт перед записом.", "ok");
  } catch (error) {
    setStatus(statusEl, "Помилка: " + error.message, "error");
  } finally {
    previewBtn.disabled = false;
  }
});

applyBtn.addEventListener("click", () =>
  writeDraft(wordState, statusEl, reportEl, applyBtn, invalidateWordPlan, {
    media: wordMediaBlock.checked,
    theme: wordThemeSelect.value,
    target: targetInput.value,
    force: forceInput.checked,
  }),
);

const mediaBlockForm = document.getElementById("mediaBlockForm");
const mediaBlockChoices = document.getElementById("mediaBlockChoices");
const mediaBlockSelectAll = document.getElementById("mediaBlockSelectAll");
let pendingWrite = null;

function mediaChoiceInputs() {
  return [...mediaBlockChoices.querySelectorAll("input")];
}

function syncMediaSelectAll() {
  const inputs = mediaChoiceInputs();
  mediaBlockSelectAll.checked = inputs.length > 0 && inputs.every((input) => input.checked);
}

function showMediaForm(state, statusNode, reportNode, button, invalidate, context) {
  mediaBlockChoices.replaceChildren();
  mediaBlockSelectAll.checked = false;
  for (const heading of state.headings || []) {
    const label = document.createElement("label");
    label.className = "mediaBlockChoice";
    const input = document.createElement("input");
    input.type = "checkbox";
    input.value = String(heading.index);
    input.addEventListener("change", syncMediaSelectAll);
    label.append(input, document.createTextNode(heading.title));
    mediaBlockChoices.append(label);
  }
  pendingWrite = { state, statusNode, reportNode, button, invalidate, context };
  mediaBlockForm.hidden = false;
  mediaBlockForm.scrollIntoView({ block: "nearest" });
}

mediaBlockSelectAll.addEventListener("change", () => {
  for (const input of mediaChoiceInputs()) input.checked = mediaBlockSelectAll.checked;
});

document.getElementById("mediaBlockCancelButton").addEventListener("click", () => {
  mediaBlockForm.hidden = true;
  pendingWrite = null;
});

document.getElementById("mediaBlockWriteButton").addEventListener("click", async () => {
  const pending = pendingWrite;
  if (!pending) return;
  const mediaSections = [...mediaBlockChoices.querySelectorAll("input:checked")].map((input) => Number(input.value));
  mediaBlockForm.hidden = true;
  pendingWrite = null;
  await writeDraft(pending.state, pending.statusNode, pending.reportNode, pending.button, pending.invalidate, {
    ...pending.context,
    media: false,
    mediaSections,
  });
});

async function writeDraft(state, statusNode, reportNode, button, invalidate, context) {
  if (!state.outDir || !state.planHash) return;
  if (context?.media) {
    if (context.theme !== "tc-review" && context.theme !== "jupiter") {
      setStatus(statusNode, "Для media block оберіть тему TC review або Jupiter.", "error");
      return;
    }
    if (!state.headings?.length) {
      setStatus(statusNode, "У статті немає розділів H2 для media block.", "error");
      return;
    }
    showMediaForm(state, statusNode, reportNode, button, invalidate, context);
    return;
  }
  const confirmed = window.confirm("Записати цей вміст у WordPress? Сторінка залишиться чернеткою, публікація не відбудеться.");
  if (!confirmed) return;
  button.disabled = true;
  setStatus(statusNode, "Записую в WordPress…", "");
  try {
    const result = await window.api.runApply({
      outDir: state.outDir,
      confirmHash: state.planHash,
      mediaSections: context?.mediaSections,
      theme: context?.theme,
      targetUrl: context?.target,
      force: context?.force,
    });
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
      theme: pageThemeSelect.value || undefined,
    });
    if (!result.ok) {
      setStatus(pageStatusEl, "Не вдалося підготувати сторінку.", "error");
      pageReportEl.value = result.message;
      return;
    }
    pageState.outDir = result.outDir;
    pageState.planHash = result.planHash;
    pageState.headings = result.headings || [];
    pageReportEl.value = result.report;
    pageWriteButton.disabled = false;
    setStatus(pageStatusEl, "Перегляд готовий. Перевірте звіт перед записом.", "ok");
    if (pageWriteNowInput.checked) {
      await writeDraft(pageState, pageStatusEl, pageReportEl, pageWriteButton, invalidatePagePlan, {
        media: pageMediaBlock.checked,
        theme: pageThemeSelect.value,
        target: pageTargetInput.value,
        force: false,
      });
    }
  } catch (error) {
    setStatus(pageStatusEl, "Помилка: " + error.message, "error");
  } finally {
    pagePreviewButton.disabled = false;
  }
});

pageWriteButton.addEventListener("click", () =>
  writeDraft(pageState, pageStatusEl, pageReportEl, pageWriteButton, invalidatePagePlan, {
    media: pageMediaBlock.checked,
    theme: pageThemeSelect.value,
    target: pageTargetInput.value,
    force: false,
  }),
);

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
  fillThemeSelects(settings.themes || []);
}

const builtinThemeOptions = [
  ["", "Без теми"],
  ["tc-review", "TC review"],
  ["jupiter", "Jupiter"],
];

function fillThemeSelects(themes, preferred) {
  for (const select of [wordThemeSelect, pageThemeSelect]) {
    const current = preferred?.select === select ? preferred.value : select.value;
    select.replaceChildren();
    for (const [value, label] of builtinThemeOptions) {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = label;
      select.append(option);
    }
    for (const theme of themes) {
      const option = document.createElement("option");
      option.value = theme.id;
      option.textContent = theme.name;
      select.append(option);
    }
    select.value = [...select.options].some((option) => option.value === current) ? current : "";
  }
}

const customThemeForm = document.getElementById("customThemeForm");
const customThemeFields = {
  name: document.getElementById("customThemeName"),
  container: document.getElementById("customThemeContainer"),
  section: document.getElementById("customThemeSection"),
  faqRepeater: document.getElementById("customThemeFaqRepeater"),
  faqQuestion: document.getElementById("customThemeFaqQuestion"),
  faqAnswer: document.getElementById("customThemeFaqAnswer"),
};
let customThemeTarget = wordThemeSelect;

function openCustomThemeForm(select) {
  customThemeTarget = select;
  for (const input of Object.values(customThemeFields)) input.value = "";
  setStatus(document.getElementById("customThemeStatus"), "", "");
  customThemeForm.hidden = false;
  customThemeForm.scrollIntoView({ block: "nearest" });
  customThemeFields.name.focus();
}

document.getElementById("wordAddThemeButton").addEventListener("click", () => openCustomThemeForm(wordThemeSelect));
document.getElementById("pageAddThemeButton").addEventListener("click", () => openCustomThemeForm(pageThemeSelect));
document.getElementById("customThemeCancelButton").addEventListener("click", () => {
  customThemeForm.hidden = true;
});

document.getElementById("customThemeSaveButton").addEventListener("click", async () => {
  const payload = {};
  for (const [key, input] of Object.entries(customThemeFields)) payload[key] = input.value;
  const result = await window.api.saveCustomTheme(payload);
  if (!result.ok) {
    setStatus(document.getElementById("customThemeStatus"), result.message, "error");
    return;
  }
  fillThemeSelects(result.themes, { select: customThemeTarget, value: result.theme.id });
  customThemeTarget.dispatchEvent(new Event("input"));
  customThemeForm.hidden = true;
});

document.getElementById("settingsSaveButton").addEventListener("click", async () => {
  const payload = {};
  for (const [key, input] of Object.entries(settingsFields)) payload[key] = input.value;
  await window.api.saveSettings(payload);
  setStatus(document.getElementById("settingsStatus"), "Збережено на цьому комп'ютері.", "ok");
});

updatePagePreviewLabel();
loadSettingsForm();
