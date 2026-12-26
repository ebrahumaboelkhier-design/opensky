const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("journal", {
  browse: (action, value) => ipcRenderer.invoke("journal", action, value),
  back: () => ipcRenderer.send("journal-back"),
});
