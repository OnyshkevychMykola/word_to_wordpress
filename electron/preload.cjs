const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("api", {
  pickDocx: () => ipcRenderer.invoke("pick-docx"),
  loadSettings: () => ipcRenderer.invoke("load-settings"),
  saveSettings: (settings) => ipcRenderer.invoke("save-settings", settings),
  saveSession: (session) => ipcRenderer.invoke("save-session", session),
  openLink: (url) => ipcRenderer.invoke("open-link", url),
  saveCustomTheme: (theme) => ipcRenderer.invoke("save-custom-theme", theme),
  deleteCustomTheme: (id) => ipcRenderer.invoke("delete-custom-theme", id),
  importCustomThemes: () => ipcRenderer.invoke("import-custom-themes"),
  runPreview: (payload) => ipcRenderer.invoke("run-preview", payload),
  runPage: (payload) => ipcRenderer.invoke("run-page", payload),
  runApply: (payload) => ipcRenderer.invoke("run-apply", payload),
});
