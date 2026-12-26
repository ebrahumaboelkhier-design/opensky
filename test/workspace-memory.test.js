const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { join } = require("node:path");
const { tmpdir } = require("node:os");
const { DatabaseSync } = require("node:sqlite");
const { openMemory } = require("../app/workspace-memory");

function fixture(t) {
  const directory = fs.mkdtempSync(join(tmpdir(), "opensky-memory-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  // Reversible test double only. No desktop or real credentials.
  const safeStorage = {
    isEncryptionAvailable: () => true,
    getSelectedStorageBackend: () => "test",
    encryptString: (text) => Buffer.from(text).reverse(),
    decryptString: (bytes) => bytes.reverse().toString(),
  };
  const options = { directory, safeStorage, enabled: true };
  const file = join(directory, "memory", "workspaces.sqlite");
  return { options, file, open: () => openMemory(options) };
}
const message = { kind: "user", text: "كمّل تجربة المشروع" };
const point = { kind: "checkpoint", text: "step 3 pending" };

test("disabled by default and refuses unprotected storage", (t) => {
  const { options, file, open } = fixture(t);
  assert.equal(openMemory({ directory: options.directory }), null);
  options.safeStorage.getSelectedStorageBackend = () => "basic_text";
  assert.throws(open, /unavailable/);
  options.safeStorage.isEncryptionAvailable = () => false;
  assert.throws(open, /unavailable/);
  assert.equal(fs.existsSync(file), false);
});

test("titles, messages and latest checkpoint survive restart", (t) => {
  const { open, file } = fixture(t);
  const a = open();
  const w = a.createWorkspace("OpenSky");
  const c = a.createChat(w, "تجربة");
  assert.equal(a.latest(w, c), null);
  assert.equal(a.append(w, c, 0, [message, point]), 2);
  a.append(w, c, 2, [
    { ...point, text: "step 4" },
    { kind: "assistant", text: "ok" },
  ]);
  a.close();
  for (const text of ["OpenSky", "تجربة", message.text, point.text])
    assert.equal(fs.readFileSync(file).includes(text), false);
  const b = open();
  assert.deepEqual(b.workspaces(), [{ id: w, title: "OpenSky" }]);
  assert.deepEqual(b.chats(w), [{ id: c, title: "تجربة" }]);
  assert.equal(b.history(w, c)[0].text, message.text);
  assert.equal(b.latest(w, c).text, "step 4");
  assert.equal(b.history(w, c, 3)[0].kind, "assistant");
  b.close();
});

test("rollback and competing writers preserve confirmed progress", (t) => {
  const { open } = fixture(t);
  const a = open(),
    b = open();
  const w = a.createWorkspace("first"),
    c = a.createChat(w, "chat");
  a.append(w, c, 0, [point]);
  assert.throws(() => b.append(w, c, 0, [message]), /Stale/);
  assert.throws(() =>
    a.append(w, c, 1, [message, { kind: "action", text: "test" }]),
  );
  assert.equal(b.history(w, c).length, 1);
  assert.equal(b.append(w, c, 1, [message]), 2);
  a.close();
  b.close();
});

test("workspace isolation and cascade deletion", (t) => {
  const { open, file } = fixture(t);
  const a = open();
  const w = a.createWorkspace("A"),
    other = a.createWorkspace("B");
  const c = a.createChat(w, "chat");
  a.append(w, c, 0, [point]);
  assert.throws(() => a.latest(other, c), /Unknown/);
  assert.throws(() => a.history(other, c), /Unknown/);
  assert.throws(() => a.append(other, c, 1, [message]), /Unknown/);
  assert.equal(a.deleteChat(other, c), 0);
  assert.equal(a.deleteWorkspace(w), 1);
  assert.deepEqual(a.chats(w), []);
  assert.equal(a.workspaces()[0].id, other);
  a.close();
  const db = new DatabaseSync(file);
  assert.equal(db.prepare("SELECT count(*) AS n FROM events").get().n, 0);
  db.exec("PRAGMA user_version=4");
  db.close();
  assert.throws(open, /Unsupported/);
});

test("a storage failure midway through a batch rolls back both writes", (t) => {
  const { open, options } = fixture(t);
  const a = open();
  const w = a.createWorkspace("A");
  const c = a.createChat(w, "B");
  let calls = 0;
  options.safeStorage.isEncryptionAvailable = () => ++calls !== 2;
  assert.throws(() => a.append(w, c, 0, [message, point]), /unavailable/);
  assert.deepEqual(a.history(w, c), []);
  assert.equal(a.append(w, c, 0, [point]), 1);
  a.close();
});

const { desktopMemory } = require("../app/desktop-memory");

test("abrupt process exit leaves a recoverable request without action replay", (t) => {
  const { options } = fixture(t);
  const { spawnSync } = require("node:child_process");
  const child = spawnSync(
    process.execPath,
    [
      "-e",
      `
    const { desktopMemory } = require("./app/desktop-memory");
    const journal = desktopMemory({
      enabled: true, directory: process.argv[1],
      safeStorage: {
        isEncryptionAvailable: () => true,
        encryptString: s => Buffer.from(s).reverse(),
        decryptString: b => b.reverse().toString(),
      }
    });
    journal.ask({ask() {process.exit(42)}}, "unfinished task");
  `,
      options.directory,
    ],
    { cwd: join(__dirname, "..") },
  );
  assert.equal(child.status, 42);
  const journal = desktopMemory(options);
  assert.equal(journal.recall(), "interrupted\n\nunfinished task");
  journal.close();
  journal.close();
});

test("late results from a closed client cannot overwrite the new client", (t) => {
  const { options } = fixture(t);
  const journal = desktopMemory(options);
  const old = { ask() {} },
    current = { ask() {} };
  journal.ask(old, "previous");
  journal.ask(current, "new");
  journal.reply(old, "late response");
  journal.reply(current, "check this", true);
  journal.cancel();
  assert.equal(journal.recall(), "unverified\n\nnew\n\ncheck this");
  journal.close();
});

test("opt out and unavailable storage never prevent the original request", (t) => {
  const { options, file } = fixture(t);
  assert.equal(desktopMemory({}), undefined);
  options.safeStorage.isEncryptionAvailable = () => false;
  const journal = desktopMemory(options);
  let calls = 0;
  journal.ask(
    {
      ask() {
        calls++;
      },
    },
    "test",
  );
  assert.equal(calls, 1);
  assert.equal(journal.recall(), "Workspace memory unavailable.");
  assert.equal(fs.existsSync(file), false);
  journal.close();
});

test("a late rejection on the same connection leaves the replacement intact", async (t) => {
  const { options } = fixture(t);
  const journal = desktopMemory(options);
  t.after(() => journal.close());
  const pending = Promise.withResolvers();
  const client = { ask: () => pending.promise };
  const first = journal.ask(client, "old");
  client.ask = async () => {};
  await journal.ask(client, "replacement");
  pending.reject(Error("stale"));
  await assert.rejects(first, /stale/);
  journal.reply(client, "new reply", false);
  assert.equal(journal.recall(), "replied\n\nreplacement\n\nnew reply");
  client.ask = async () => {
    throw Error("offline");
  };
  await assert.rejects(journal.ask(client, "next request"), /offline/);
  assert.equal(journal.recall(), "interrupted\n\nnext request");
});

test("P02 migrates a populated P01 database and remembers each workspace's chat", async (t) => {
  const { options, file } = fixture(t);
  const client = { ask: async () => {} };
  const previous = desktopMemory(options);
  await previous.ask(client, "old request");
  previous.reply(client, "old reply");
  previous.close();
  const db = new DatabaseSync(file);
  db.exec(
    "DROP TABLE context_settings; DROP TABLE selections; PRAGMA user_version=1;",
  );
  db.close();
  const journal = desktopMemory(options);
  assert.match(journal.recall(), /old reply/);
  const first = journal.browse("workspace", "مساحة جديدة");
  assert.deepEqual(first.events, []);
  const second = journal.browse("chat", "second");
  assert.throws(() => journal.browse("openChat", "typed"), /Unknown/);
  assert.throws(() => journal.browse("workspace", "  "));
  assert.throws(() => journal.browse("deleteWorkspace", "desktop"));
  assert.equal(journal.browse().workspaces.length, 2);
  await journal.ask(client, "second request");
  assert.throws(() => journal.browse("openWorkspace", "desktop"), /not ready/);
  journal.reply(client, "second reply");
  journal.browse("renameChat", "renamed");
  journal.browse("renameWorkspace", "Studio");
  journal.browse("openWorkspace", "desktop");
  assert.doesNotMatch(journal.recall(), /second/);
  assert.equal(
    journal.browse("openWorkspace", first.workspace).chat,
    second.chat,
  );
  journal.close();
  const reopened = desktopMemory(options);
  t.after(() => reopened.close());
  const current = reopened.browse();
  assert.equal(current.chat, second.chat);
  assert.equal(current.workspaces.at(-1).title, "Studio");
  assert.equal(current.chats.at(-1).title, "renamed");
  assert.match(reopened.recall(), /second reply/);
});

test("older events are paged without duplicates", async (t) => {
  const journal = desktopMemory(fixture(t).options);
  t.after(() => journal.close());
  const client = { ask: async () => {} };
  for (let i = 0; i < 23; i++) {
    await journal.ask(client, "turn " + i);
    journal.reply(client, "answer");
  }
  let rows = journal.browse().events;
  assert.equal(rows.length, 40);
  while (rows[0].revision > 1)
    rows = [...journal.browse("older", rows[0].revision).events, ...rows];
  assert.deepEqual(
    rows.map((e) => e.revision),
    Array.from({ length: 92 }, (_, i) => i + 1),
  );
  assert.throws(() => journal.browse("older", -1));
});
