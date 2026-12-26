const test = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { chatsWindow } = require("../app/chats-window");
test("only the current chat window main frame can read or close it", () => {
  const ipcMain = new EventEmitter();
  let panel,
    restore = 0;
  ipcMain.handle = (name, fn) => {
    ipcMain[name] = fn;
  };
  class Window extends EventEmitter {
    constructor(opts) {
      super();
      panel = this;
      assert.equal(opts.webPreferences.sandbox, true);
      assert.equal(opts.webPreferences.contextIsolation, true);
      assert.equal(opts.webPreferences.nodeIntegration, false);
      this.webContents = Object.assign(new EventEmitter(), {
        mainFrame: {},
        setWindowOpenHandler(handler) {
          assert.equal(handler().action, "deny");
        },
      });
    }
    isDestroyed() {
      return false;
    }
    async loadFile() {}
    close() {
      this.emit("closed");
    }
    destroy() {
      this.close();
    }
  }
  const chats = chatsWindow({
    BrowserWindow: Window,
    ipcMain,
    read: () => 42,
    restore: () => restore++,
  });
  chats.show("ar");
  const sender = panel.webContents;
  const ev = { sender, senderFrame: sender.mainFrame };
  assert.equal(ipcMain.journal(ev), 42);
  assert.equal(ipcMain.journal({ ...ev, senderFrame: {} }), null);
  ipcMain.emit("journal-back", { ...ev, sender: {} });
  assert.equal(restore, 0);
  ipcMain.emit("journal-back", ev);
  assert.equal(restore, 1);
  chats.show("en");
  assert.equal(ipcMain.journal(ev), null);
  chats.destroy();
  assert.equal(restore, 1);
});
