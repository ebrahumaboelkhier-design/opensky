// Run with Electron. No credentials, real desktop input or provider calls.
const { app, BrowserWindow, ipcMain } = require("electron");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { once } = require("node:events");
const { setTimeout: delay } = require("node:timers/promises");
const { chatsWindow } = require("../app/chats-window");
const { desktopMemory } = require("../app/desktop-memory");
const directory = fs.mkdtempSync(path.join(os.tmpdir(), "opensky-chats-"));
app.setPath("userData", directory);
app.on("window-all-closed", () => {});
const options = {
  directory,
  enabled: true,
  safeStorage: {
    isEncryptionAvailable: () => true,
    encryptString: (s) => Buffer.from(s).reverse(),
    decryptString: (b) => b.reverse().toString(),
  },
};
let memory;
async function smoke() {
  memory = desktopMemory(options);
  let restored = 0;
  const chats = chatsWindow({
    BrowserWindow,
    ipcMain,
    read: (action, value) =>
      memory.browse(action, value, {
        id: "test",
        label: "Offline sample",
        limit: 1200,
      }),
    restore: () => restored++,
  });
  async function open(lang) {
    chats.show(lang);
    const panel = BrowserWindow.getAllWindows()[0];
    await once(panel.webContents, "did-finish-load");
    const run = (code) => panel.webContents.executeJavaScript(code);
    for (let i = 0; i < 100; i++) {
      if (await run('!!document.querySelector("nav button")')) return run;
      await delay(20);
    }
    throw Error("Chats did not render");
  }
  const run = await open("ar");
  assert.equal(await run("document.documentElement.dir"), "rtl");
  assert.equal(await run("typeof window.sky"), "undefined");
  await run('document.querySelector("[data-view=skills]").click()');
  assert.equal(
    await run('document.querySelector("h1").textContent'),
    "المهارات",
  );
  await run('document.querySelector("#new-skill").click()');
  assert.equal(
    await run('document.querySelector(".editor select").value'),
    "افتح كروم",
  );
  await run('document.querySelector("dialog").close()');
  await run('journal.browse("workspace","Studio")');
  await run('journal.browse("chat","Captions")');
  // The click closes its own renderer. Return from executeJavaScript first
  // and observe the actual close through the restore callback below.
  await run(
    'setTimeout(() => document.querySelector("footer .pri").click(), 50)',
  );
  for (let i = 0; i < 100 && !restored; i++) await delay(20);
  assert.equal(restored, 1);
  const client = { ask: async () => {} };
  await memory.ask(client, "Check this");
  memory.reply(client, "<b>Sample text</b>", false);
  memory.close();
  memory = desktopMemory(options);
  const read = await open("en");
  assert.equal(
    await read('document.querySelector("h1").textContent'),
    "Captions",
  );
  assert.equal(
    await read('document.querySelector("article:last-child p").textContent'),
    "<b>Sample text</b>",
  );
  assert.equal(
    await read('document.querySelector("article p b")===null'),
    true,
  );
  assert.equal(await read("document.documentElement.dir"), "ltr");
  await read('document.querySelector("footer .quiet").click()');
  assert.equal(
    await read('document.querySelector("dialog input").checked'),
    false,
  );
  await read(
    'document.querySelector("dialog input").click();document.querySelector("dialog textarea").value="Captions only";document.querySelector("dialog form").requestSubmit()',
  );
  for (let i = 0; i < 100; i++) {
    if (
      await read(
        'document.querySelector("footer .quiet")?.textContent==="Context on"',
      )
    )
      break;
    await delay(20);
  }
  const saved = memory.browse("list", null, {
    id: "test",
    label: "Offline sample",
    limit: 1200,
  }).context;
  assert.equal(saved.enabled, true);
  assert.equal(saved.pin, "Captions only");
  async function waitFor(selector) {
    for (let i = 0; i < 100; i++) {
      if (
        await read("!!document.querySelector(" + JSON.stringify(selector) + ")")
      )
        return;
      await delay(20);
    }
    throw Error("Missing " + selector);
  }
  await read('document.querySelector("[data-view=skills]").click()');
  await read('document.querySelector("#new-skill").click()');
  await read(
    'document.querySelector(".editor input").value="Morning";document.querySelector(".editor").requestSubmit()',
  );
  await waitFor(".skill");
  assert.equal(memory.skills()[0].name, "Morning");
  await read('document.querySelector("[data-view=vault]").click()');
  await waitFor(".hit");
  await read(
    'document.querySelector("main input[type=search]").value="Sample";document.querySelector("main form").requestSubmit()',
  );
  await waitFor(".hit");
  await read('document.querySelector(".hit").click()');
  await waitFor(".matched");
  assert.equal(
    await read('document.querySelector(".matched p").textContent'),
    "<b>Sample text</b>",
  );
  await read('document.querySelector(".matched [data-save-card]").click()');
  await read(
    'document.querySelector(".card-form textarea").value="Captions in Arabic";document.querySelector(".card-form input").value="Studio";document.querySelector(".card-form select").selectedIndex=1;document.querySelector(".card-form").requestSubmit()',
  );
  await waitFor(".vertex");
  assert.equal(await read('document.querySelectorAll(".vertex").length'), 4);
  assert.equal(
    await read('document.querySelector(".links-panel p").textContent'),
    "Captions in Arabic",
  );
  assert.equal(
    await read(
      'document.querySelector(".graph-field").scrollWidth<=document.querySelector(".graph-field").clientWidth',
    ),
    true,
  );
  await read('document.querySelector(".links-panel .quiet").click()');
  await read(
    'document.querySelector(".card-form textarea").value="Edited memory"; document.querySelector(".card-form").requestSubmit()',
  );
  await waitFor(".links-panel p");
  for (
    let i = 0;
    i < 100 &&
    (await read('document.querySelector(".links-panel p")?.textContent')) !==
      "Edited memory";
    i++
  )
    await delay(20);
  assert.equal(memory.browse().cards[0].text, "Edited memory");
  await read(
    'document.querySelector(".links-panel .row:last-child button").click()',
  );
  await waitFor(".matched");
  chats.destroy();
}
app.whenReady().then(async () => {
  let code = 0;
  try {
    await smoke();
    console.log("Chat window smoke passed");
  } catch (error) {
    console.error(error);
    code = 1;
  } finally {
    memory?.close();
    fs.rmSync(directory, { recursive: true, force: true });
    app.exit(code);
  }
});
