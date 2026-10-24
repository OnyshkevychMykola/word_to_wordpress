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
const reportSummaryEl = document.getElementById("wordReportSummary");
const openPageButton = document.getElementById("openPageButton");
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
  themes: document.getElementById("themesScreen"),
  settings: document.getElementById("settingsScreen"),
};
const tabs = {
  word: document.getElementById("wordTabButton"),
  page: document.getElementById("pageTabButton"),
  themes: document.getElementById("themesTabButton"),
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
document.getElementById("themesTabButton").addEventListener("click", () => showScreen("themes"));
document.getElementById("settingsTabButton").addEventListener("click", () => showScreen("settings"));

[targetInput, forceInput, wordThemeSelect].forEach((el) => el.addEventListener("input", () => {
  invalidateWordPlan();
  rememberSession();
}));
wordMediaBlock.addEventListener("change", rememberSession);
[pageSourceInput, pageTargetInput, pageUseAiInput, pageThemeSelect].forEach((el) => el.addEventListener("input", invalidatePagePlan));
pageWriteNowInput.addEventListener("change", updatePagePreviewLabel);

pickBtn.addEventListener("click", async () => {
  const path = await window.api.pickDocx();
  if (path) {
    docxInput.value = path;
    invalidateWordPlan();
  }
});

let sessionReady = false;
let sessionTimer;

function rememberSession() {
  if (!sessionReady) return;
  clearTimeout(sessionTimer);
  sessionTimer = setTimeout(() => {
    window.api.saveSession({
      lastTargetUrl: targetInput.value,
      lastTheme: wordThemeSelect.value,
      lastUseMedia: wordMediaBlock.checked,
    });
  }, 300);
}

function restoreSession(settings) {
  if (settings.lastTargetUrl) targetInput.value = settings.lastTargetUrl;
  if (settings.lastTheme && [...wordThemeSelect.options].some((option) => option.value === settings.lastTheme)) {
    wordThemeSelect.value = settings.lastTheme;
  }
  wordMediaBlock.checked = settings.lastUseMedia === "1";
}

function reportValue(text, label) {
  const match = String(text).match(new RegExp("^" + label + "\\s*:\\s*(.*)$", "m"));
  return match ? match[1].trim() : "";
}

function showReportSummary(text) {
  const source = String(text || "");
  const h1 = reportValue(source, "Welcome title");
  const slug = reportValue(source, "Slug");
  const lines = [];
  if (h1) lines.push("H1: " + h1);
  if (slug && slug !== "(unchanged)") lines.push("Slug: " + slug);
  else if (slug) lines.push("Slug: без змін");

  if (source.includes("Yoast did not keep")) lines.push("Yoast: метатеги не збереглись.");
  else if (source.includes("Yoast SEO title:")) lines.push("Yoast: метатеги записано.");
  else if (source.includes("Yoast fields were left unchanged")) lines.push("Yoast: у документі немає метатегів.");
  else if (source.includes("SEO title (Yoast):")) lines.push("Yoast: буде записано під час збереження.");

  const wrote = source.includes("Wrote content to page");
  if (source.includes("not available over REST")) {
    lines.push("Welcome: H1 і текст під ним записані на початок сторінки, бо секція недоступна через REST.");
  } else if (source.includes("did not keep the sent values")) {
    lines.push("Welcome: поля секції не зберегли значення.");
  } else if (source.includes("could not be read back")) {
    lines.push("Welcome: секцію не вдалося перевірити після запису.");
  } else if (wrote && h1) {
    lines.push("Welcome: записано в секцію сторінки.");
  } else if (h1) {
    lines.push("Welcome: буде записано в секцію, якщо вона доступна через REST.");
  }

  const faqKeys = reportValue(source, "FAQ keys");
  const repeater = faqKeys.match(/repeater=(\S+)/)?.[1];
  const question = faqKeys.match(/question=(\S+)/)?.[1];
  const answer = faqKeys.match(/answer=(\S+)/)?.[1];
  if (repeater && question && answer) {
    lines.push(`FAQ: повторювач ${repeater}, питання ${question}, відповідь ${answer}`);
  }

  reportSummaryEl.hidden = lines.length === 0;
  reportSummaryEl.textContent = lines.join("\n");
  const link = source.match(/Link:\s*(https?:\/\/\S+)/);
  openPageButton.hidden = !(wrote && link);
  openPageButton.dataset.url = wrote && link ? link[1] : "";
}

function confirmWrite(reportText) {
  const status = reportText.match(/Target\s*:\s*page\s+\d+\s+\[([^\]]+)\]/)?.[1];
  const message = status === "publish"
    ? "Записати цей вміст у WordPress? Сторінка вже опублікована і такою залишиться."
    : "Записати цей вміст у WordPress? Сторінка залишиться чернеткою, публікація не відбудеться.";
  return window.confirm(message);
}

previewBtn.addEventListener("click", async () => {
  invalidateWordPlan();
  reportEl.value = "";
  showReportSummary("");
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
    showReportSummary(result.report);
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

function mediaKindFor(themeId) {
  if (themeId === "tc-review" || themeId === "jupiter") return themeId;
  const theme = storedThemes.find((item) => item.id === themeId);
  return theme?.mediaBlock === "tc-review" || theme?.mediaBlock === "jupiter" ? theme.mediaBlock : "";
}

function showMediaForm(state, statusNode, reportNode, button, invalidate, context) {
  const kind = mediaKindFor(context?.theme);
  document.getElementById("mediaBlockHint").textContent = kind === "tc-review"
    ? "У блок входить заголовок і текст до першої таблиці або підзаголовка. Content position: center."
    : "У блок входить заголовок і текст до першої таблиці або підзаголовка. Content position: middle.";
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
    if (!mediaKindFor(context.theme)) {
      setStatus(statusNode, "Для media block оберіть TC review, Jupiter або власну тему з форматом media block.", "error");
      return;
    }
    if (!state.headings?.length) {
      setStatus(statusNode, "У статті немає розділів H2 для media block.", "error");
      return;
    }
    showMediaForm(state, statusNode, reportNode, button, invalidate, context);
    return;
  }
  if (!confirmWrite(reportNode.value)) return;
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
    const wroteStatus = String(result.message).match(/Status:\s*([a-z]+)/)?.[1];
    const done = wroteStatus === "publish" ? "Готово. Сторінка залишилась опублікованою." : "Готово. Записано як чернетку.";
    setStatus(statusNode, result.ok ? done : "Запис не вдався.", result.ok ? "ok" : "error");
    reportNode.value += "\n\n" + result.message;
    if (reportNode === reportEl) showReportSummary(reportNode.value);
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

let storedThemes = [];

async function loadSettingsForm() {
  const settings = await window.api.loadSettings();
  for (const [key, input] of Object.entries(settingsFields)) input.value = settings[key] || "";
  applyThemeList(settings.themes || []);
  if (!sessionReady) {
    restoreSession(settings);
    sessionReady = true;
  }
}

function applyThemeList(themes, preferred) {
  storedThemes = Array.isArray(themes) ? themes : [];
  fillThemeSelects(storedThemes, preferred);
  renderThemeList();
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
const customThemeStatus = document.getElementById("customThemeStatus");
const themesStatus = document.getElementById("themesStatus");
const themeList = document.getElementById("themeList");
const customThemeFields = {
  name: document.getElementById("customThemeName"),
  container: document.getElementById("customThemeContainer"),
  section: document.getElementById("customThemeSection"),
  faqRepeater: document.getElementById("customThemeFaqRepeater"),
  faqQuestion: document.getElementById("customThemeFaqQuestion"),
  faqAnswer: document.getElementById("customThemeFaqAnswer"),
  mediaBlock: document.getElementById("customThemeMedia"),
};
let editingThemeId = "";

function renderThemeList() {
  themeList.replaceChildren();
  if (storedThemes.length === 0) {
    const empty = document.createElement("p");
    empty.className = "hint";
    empty.textContent = "Ще немає власних тем.";
    themeList.append(empty);
    return;
  }
  for (const theme of storedThemes) {
    const row = document.createElement("div");
    row.className = "themeListRow";
    const name = document.createElement("span");
    name.className = "themeListName";
    const mediaLabel = theme.mediaBlock === "jupiter" ? " · media Jupiter" : theme.mediaBlock === "tc-review" ? " · media TC review" : "";
    name.textContent = theme.name + mediaLabel;
    const editButton = document.createElement("button");
    editButton.type = "button";
    editButton.className = "themeEditButton";
    editButton.textContent = "Змінити";
    editButton.addEventListener("click", () => openCustomThemeForm(theme));
    const deleteButton = document.createElement("button");
    deleteButton.type = "button";
    deleteButton.className = "themeDeleteButton";
    deleteButton.textContent = "Видалити";
    deleteButton.addEventListener("click", () => deleteCustomTheme(theme));
    row.append(name, editButton, deleteButton);
    themeList.append(row);
  }
}

function openCustomThemeForm(theme) {
  editingThemeId = theme?.id || "";
  document.getElementById("customThemeFormTitle").textContent = theme ? "Змінити тему" : "Нова тема";
  for (const [key, input] of Object.entries(customThemeFields)) input.value = theme?.[key] || "";
  setStatus(customThemeStatus, "", "");
  customThemeForm.hidden = false;
  customThemeFields.name.focus();
}

function themesAffectingPlan(themeId) {
  if (wordThemeSelect.value === themeId) invalidateWordPlan();
  if (pageThemeSelect.value === themeId) invalidatePagePlan();
}

const themeFillPresets = {
  jupiter: {
    section: "hb/g-section",
    faqRepeater: "field_634fc7558a77a",
    faqQuestion: "field_634fc77a8a77b",
    faqAnswer: "field_634fc78b8a77c",
    mediaBlock: "jupiter",
  },
  "tc-review": {
    section: "hc/alternate-group-section",
    faqRepeater: "field_68e275671ab90",
    faqQuestion: "field_68e275771ab91",
    faqAnswer: "field_68e2757f1ab92",
    mediaBlock: "tc-review",
  },
};

function fillThemePreset(kind) {
  for (const [key, value] of Object.entries(themeFillPresets[kind])) customThemeFields[key].value = value;
}

document.getElementById("fillJupiterThemeButton").addEventListener("click", () => fillThemePreset("jupiter"));
document.getElementById("fillTcThemeButton").addEventListener("click", () => fillThemePreset("tc-review"));
document.getElementById("themeAddButton").addEventListener("click", () => openCustomThemeForm());
openPageButton.addEventListener("click", () => {
  if (openPageButton.dataset.url) window.api.openLink(openPageButton.dataset.url);
});
document.getElementById("themeImportButton").addEventListener("click", async () => {
  const result = await window.api.importCustomThemes();
  if (!result || result.canceled) return;
  if (!result.ok) {
    setStatus(themesStatus, result.message, "error");
    return;
  }
  applyThemeList(result.themes);
  setStatus(themesStatus, result.message, "ok");
});
document.getElementById("customThemeCancelButton").addEventListener("click", () => {
  customThemeForm.hidden = true;
  editingThemeId = "";
});

document.getElementById("customThemeSaveButton").addEventListener("click", async () => {
  const payload = { id: editingThemeId };
  for (const [key, input] of Object.entries(customThemeFields)) payload[key] = input.value;
  const result = await window.api.saveCustomTheme(payload);
  if (!result.ok) {
    setStatus(customThemeStatus, result.message, "error");
    return;
  }
  const savedId = result.theme.id;
  applyThemeList(result.themes);
  themesAffectingPlan(savedId);
  customThemeForm.hidden = true;
  editingThemeId = "";
  setStatus(customThemeStatus, "", "");
  setStatus(themesStatus, "Тему збережено на цьому комп'ютері.", "ok");
});

async function deleteCustomTheme(theme) {
  if (!window.confirm(`Видалити тему «${theme.name}»?`)) return;
  const result = await window.api.deleteCustomTheme(theme.id);
  if (editingThemeId === theme.id) {
    customThemeForm.hidden = true;
    editingThemeId = "";
  }
  themesAffectingPlan(theme.id);
  applyThemeList(result.themes);
  setStatus(themesStatus, "Тему видалено.", "ok");
}

document.getElementById("settingsSaveButton").addEventListener("click", async () => {
  const payload = {};
  for (const [key, input] of Object.entries(settingsFields)) payload[key] = input.value;
  await window.api.saveSettings(payload);
  setStatus(document.getElementById("settingsStatus"), "Збережено на цьому комп'ютері.", "ok");
});

updatePagePreviewLabel();
loadSettingsForm();
