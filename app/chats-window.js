const path = require("node:path");

function chatsWindow({ BrowserWindow, ipcMain, read, restore }) {
  let win;
  const owns = (event) =>
    win &&
    !win.isDestroyed() &&
    event.sender === win.webContents &&
    event.senderFrame === win.webContents.mainFrame;
  ipcMain.handle("journal", (event, action, value) => {
    if (!owns(event)) return null;
    try {
      return read(action, value);
    } catch {
      return null;
    }
  });
  ipcMain.on("journal-back", (event) => {
    if (owns(event)) win.close();
  });
  return {
    get open() {
      return !!win;
    },
    show(lang) {
      if (win) return win.focus();
      const panel = new BrowserWindow({
        width: 940,
        height: 690,
        minWidth: 650,
        minHeight: 460,
        show: false,
        autoHideMenuBar: true,
        webPreferences: {
          sandbox: true,
          contextIsolation: true,
          nodeIntegration: false,
          preload: path.join(__dirname, "chats-preload.js"),
        },
      });
      win = panel;
      panel.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
      panel.webContents.on("will-navigate", (e) => e.preventDefault());
      panel.once("ready-to-show", () => {
        if (win === panel) panel.show();
      });
      panel.once("closed", () => {
        if (win === panel) {
          win = undefined;
          restore();
        }
      });
      panel
        .loadFile(path.join(__dirname, "chats.html"), { query: { lang } })
        .catch(() => {
          if (win === panel) panel.close();
        });
    },
    destroy() {
      const panel = win;
      win = undefined;
      panel?.destroy();
    },
  };
}
exports.chatsWindow = chatsWindow;
