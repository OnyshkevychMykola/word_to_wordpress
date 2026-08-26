const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("api", {
  pickDocx: () => ipcRenderer.invoke("pick-docx"),
  runPreview: (payload) => ipcRenderer.invoke("run-preview", payload),
  runApply: (payload) => ipcRenderer.invoke("run-apply", payload),
});
