const test = require("node:test");
const assert = require("node:assert/strict");
const { openMemory } = require("../app/workspace-memory");
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");
function fixture(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "sky-d-test-"));
  let unlocked = true,
    reads = 0;
  const safeStorage = {
    isEncryptionAvailable: () => unlocked,
    encryptString: (s) => Buffer.from(s).reverse(),
    decryptString: (b) => {
      reads++;
      return Buffer.from(b).reverse().toString();
    },
  };
  const db = openMemory({ directory, enabled: true, safeStorage });
  t.after(() => {
    db.close();
    fs.rmSync(directory, { recursive: true, force: true });
  });
  const { workspace: w, chat: c } = db.desktop();
  return {
    db,
    w,
    c,
    lock: () => (unlocked = false),
    reads: () => reads,
    find: (q, opts = {}) =>
      db.search(w, q, { signal: new AbortController().signal, ...opts }),
  };
}
test("R10D: a locked backend cannot serve pinned cards or cached search", async (t) => {
  const { db, w, c, lock, find } = fixture(t);
  db.append(w, c, 0, [{ kind: "note", text: "مصدر" }]);
  db.changeCard(w, c, {
    revision: 1,
    text: "معلومة",
    topic: "",
    skillId: "",
    pin: true,
    share: true,
  });
  assert.deepEqual(db.retrieve(w, "سؤال"), ["معلومة"]);
  await find("مصدر");
  lock();
  assert.throws(() => db.retrieve(w, "سؤال"), /unavailable/);
  await assert.rejects(find("missing"), /unavailable/);
});
test("R10D: removing source chat purges cached recall and reused row IDs", async (t) => {
  const { db, w, c, find } = fixture(t);
  db.append(w, c, 0, [{ kind: "note", text: "oldword" }]);
  db.changeCard(w, c, {
    revision: 1,
    text: "oldcard",
    topic: "",
    skillId: "",
    pin: true,
    share: true,
  });
  assert.deepEqual(db.retrieve(w, "q"), ["oldcard"]);
  await find("oldword");
  db.deleteChat(w, c);
  const next = db.createChat(w, "new");
  db.append(w, next, 0, [{ kind: "note", text: "newword" }]);
  assert.deepEqual(db.retrieve(w, "q"), []);
  assert.deepEqual(await find("oldword"), []);
  assert.equal((await find("newword"))[0].chat, next);
});
test("R10D: overflow keeps bounded prefix and merges tail, ties, related and new sources", async (t) => {
  const { db, w, c, find, reads } = fixture(t);
  const words = Array.from({ length: 599 }, (_, i) => "t" + i).join(" ");
  let rev = 0;
  for (let n = 0; n < 501; n += 10)
    rev = db.append(
      w,
      c,
      rev,
      Array.from({ length: Math.min(10, 501 - n) }, (_, i) => ({
        kind: "note",
        text: "id" + (n + i) + " " + words,
      })),
    );
  assert.equal((await find("id500"))[0].revision, 501);
  const start = reads();
  assert.equal((await find("id0"))[0].revision, 1);
  assert.ok(reads() - start < 10, "warm search rescanned prefix");
  db.append(w, c, rev, [{ kind: "note", text: "id0" }]);
  assert.deepEqual(
    (await find("id0")).map((r) => r.revision),
    [502, 1],
  );
  const tied = await find("t1");
  assert.equal(tied.length, 30);
  assert.equal(tied[0].revision, 501);
  assert.ok(
    (await find("", { related: { chat: c, revision: 501 } })).every(
      (r) => r.revision !== 501,
    ),
  );
  db.clearIndex();
  const pending = find("t1");
  await new Promise((resolve) => setImmediate(resolve));
  db.clearIndex();
  await assert.rejects(pending, /changed|abort/i);
});

test("R10D: Arabic P01 and R7 upgrade, scoped recall and both persistent revocations", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sky-upgrade-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const fixture = require("../scripts/r10d-fixture");
  const storage = {
    isEncryptionAvailable: () => true,
    encryptString: (s) => Buffer.from(s).reverse(),
    decryptString: (b) => Buffer.from(b).reverse().toString(),
  };
  fixture.seed(dir, storage);
  fixture.upgrade(dir, storage);
  await fixture.verify(dir, storage, false);
  await fixture.verify(dir, storage, true);
});
