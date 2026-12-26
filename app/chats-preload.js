const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("journal", {
  browse: (action, value) => ipcRenderer.invoke("journal", action, value),
  back: (draft) => ipcRenderer.send("journal-back", draft),
});
