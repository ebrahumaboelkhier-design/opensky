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
  a.append(w, c, 2, [{ ...point, text: "step 4" }, { kind: "assistant", text: "ok" }]);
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
  const a = open(), b = open();
  const w = a.createWorkspace("first"), c = a.createChat(w, "chat");
  a.append(w, c, 0, [point]);
  assert.throws(() => b.append(w, c, 0, [message]), /Stale/);
  assert.throws(() => a.append(w, c, 1, [message, { kind: "action", text: "test" }]));
  assert.equal(b.history(w, c).length, 1);
  assert.equal(b.append(w, c, 1, [message]), 2);
  a.close();
  b.close();
});

test("workspace isolation and cascade deletion", (t) => {
  const { open, file } = fixture(t);
  const a = open();
  const w = a.createWorkspace("A"), other = a.createWorkspace("B");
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
  db.exec("PRAGMA user_version=2");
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
