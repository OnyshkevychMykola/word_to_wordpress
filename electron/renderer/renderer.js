const state = { outDir: null, planHash: null };

const docxInput = document.getElementById("docxPath");
const pickBtn = document.getElementById("pickBtn");
const targetInput = document.getElementById("targetUrl");
const usernameInput = document.getElementById("username");
const passwordInput = document.getElementById("appPassword");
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

function setStatus(text, kind) {
  statusEl.textContent = text;
  statusEl.className = "status " + (kind || "");
}

function invalidatePlan() {
  state.outDir = null;
  state.planHash = null;
  applyBtn.disabled = true;
}

[
  targetInput,
  usernameInput,
  passwordInput,
  forceInput,
  containerBlockInput,
  sectionBlockInput,
  acfFaqRepeaterKeyInput,
  acfFaqQuestionKeyInput,
  acfFaqAnswerKeyInput,
].forEach((el) => el.addEventListener("input", invalidatePlan));

pickBtn.addEventListener("click", async () => {
  const path = await window.api.pickDocx();
  if (path) {
    docxInput.value = path;
    invalidatePlan();
  }
});

previewBtn.addEventListener("click", async () => {
  invalidatePlan();
  reportEl.value = "";

  if (!docxInput.value || !targetInput.value || !usernameInput.value || !passwordInput.value) {
    setStatus("Заповніть усі поля перед переглядом.", "error");
    return;
  }
  const acfFaqValues = [acfFaqRepeaterKeyInput.value, acfFaqQuestionKeyInput.value, acfFaqAnswerKeyInput.value];
  const acfFaqGiven = acfFaqValues.filter((v) => v).length;
  if (acfFaqGiven > 0 && acfFaqGiven < 3) {
    setStatus("Усі три поля ACF FAQ потрібно заповнити разом (або жодне).", "error");
    return;
  }

  setStatus("Читаю документ і сторінку…", "");
  previewBtn.disabled = true;
  try {
    const result = await window.api.runPreview({
      docxPath: docxInput.value,
      targetUrl: targetInput.value,
      username: usernameInput.value,
      appPassword: passwordInput.value,
      force: forceInput.checked,
      containerBlock: containerBlockInput.value || undefined,
      sectionBlock: sectionBlockInput.value || undefined,
      acfFaqRepeaterKey: acfFaqRepeaterKeyInput.value || undefined,
      acfFaqQuestionKey: acfFaqQuestionKeyInput.value || undefined,
      acfFaqAnswerKey: acfFaqAnswerKeyInput.value || undefined,
    });
    if (!result.ok) {
      setStatus("Перегляд не вдався.", "error");
      reportEl.value = result.message;
      return;
    }
    state.outDir = result.outDir;
    state.planHash = result.planHash;
    reportEl.value = result.report;
    applyBtn.disabled = false;
    setStatus("Перегляд готовий. Перевірте звіт нижче перед записом.", "ok");
  } catch (error) {
    setStatus("Помилка: " + error.message, "error");
  } finally {
    previewBtn.disabled = false;
  }
});

applyBtn.addEventListener("click", async () => {
  if (!state.outDir || !state.planHash) return;
  const confirmed = window.confirm(
    "Записати цей вміст у WordPress? Сторінка залишиться чернеткою (draft), публікація не відбудеться.",
  );
  if (!confirmed) return;

  applyBtn.disabled = true;
  setStatus("Записую в WordPress…", "");
  try {
    const result = await window.api.runApply({ outDir: state.outDir, confirmHash: state.planHash });
    setStatus(result.ok ? "Готово! Записано як чернетку." : "Запис не вдався.", result.ok ? "ok" : "error");
    reportEl.value += "\n\n" + result.message;
  } catch (error) {
    setStatus("Помилка: " + error.message, "error");
  } finally {
    invalidatePlan();
  }
});
