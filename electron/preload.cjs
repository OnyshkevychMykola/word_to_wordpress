const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("api", {
  pickDocx: () => ipcRenderer.invoke("pick-docx"),
  loadSettings: () => ipcRenderer.invoke("load-settings"),
  saveSettings: (settings) => ipcRenderer.invoke("save-settings", settings),
  saveCustomTheme: (theme) => ipcRenderer.invoke("save-custom-theme", theme),
  runPreview: (payload) => ipcRenderer.invoke("run-preview", payload),
  runPage: (payload) => ipcRenderer.invoke("run-page", payload),
  runApply: (payload) => ipcRenderer.invoke("run-apply", payload),
});
