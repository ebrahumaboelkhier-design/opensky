const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");
const { desktopMemory } = require("../app/desktop-memory");
const lib = require("../app/skill-library");
const { TaskEngine } = require("../app/task-engine");
const { executePlan } = require("../app/local-plan");
function fixture(t, extra = {}) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "r7-"));
  const init = () =>
    desktopMemory({
      enabled: true,
      tasks: true,
      directory,
      safeStorage: {
        isEncryptionAvailable: () => true,
        encryptString: (s) => Buffer.from(s).reverse(),
        decryptString: (b) => Buffer.from(b).reverse().toString(),
      },
      ...extra,
    });
  let m = init();
  t.after(() => {
    m.close();
    fs.rmSync(directory, { recursive: true, force: true });
  });
  return {
    m,
    reopen() {
      m.close();
      return (m = init());
    },
  };
}
const example = lib.spoken(
  "اتعلم مهارة صباح خطواتها افتح كروم وبعدين افتح الحاسبة",
);
test("Workspace skills persist and cannot be silently replaced or accessed across spaces", (t) => {
  const f = fixture(t),
    m = f.m;
  const before = m.browse();
  const item = m.changeSkill(example);
  assert.equal(lib.spoken("شغّل مهارة صباح").op, "run");
  assert.equal(lib.spoken("كمل مهارة صباح").op, "resume");
  assert.throws(() => m.changeSkill({ ...example, name: "صَبَاح" }));
  assert.throws(() => m.changeSkill({ name: "mail", source: "send email" }));
  m.changeSkill({ name: "Second", source: "scroll down" });
  assert.equal(f.reopen().skills().length, 2);
  // original instance closed
  assert.throws(() => m.browse());
  const other = f.reopen();
  other.browse("workspace", "Other");
  assert.deepEqual(other.skills(), []);
  assert.throws(() => other.changeSkill({ ...example, id: item.id }));
  assert.throws(() => other.browse("skill", { ...before, ...example }));
  assert.deepEqual(other.changeSkill(example).commands, item.commands);
});
test("Restart runs only unstarted suffix after a confirmed step", async (t) => {
  const f = fixture(t),
    m = f.m;
  const item = m.changeSkill(example);
  const run = lib.resolve([item], "run", "صباح");
  const seen = [];
  const execute = (plan, store, current) =>
    executePlan(new TaskEngine(), plan, {
      current,
      save: store.save,
      signal: new AbortController().signal,
      act: async (s) => {
        seen.push(s.text);
        return true;
      },
    });
  await assert.rejects(execute(run, m.planStore(), () => run.next === 0));
  const next = f.reopen(),
    store = next.planStore();
  assert.equal(store.read().state, "paused");
  assert.throws(() => next.changeSkill({ id: item.id, remove: true }));
  const plan = lib.resolve(next.skills(), "resume", "صباح", store.read());
  assert.equal(plan.next, 1);
  assert.equal(await execute(plan, store, () => true), true);
  assert.deepEqual(seen, ["chrome", "calculator"]);
  assert.throws(() =>
    lib.resolve(next.skills(), "resume", "صباح", store.read()),
  );
  next.changeSkill({ id: item.id, remove: true });
  assert.equal(next.skills().length, 0);
});
test("An ambiguous delivery requires explicit verification, never automatic replay", (t) => {
  const { m } = fixture(t);
  m.changeSkill(example);
  const run = { ...lib.resolve(m.skills(), "run", "صباح"), state: "running" };
  for (const op of ["run", "resume"])
    assert.throws(() => lib.resolve(m.skills(), op, "صباح", run));
  assert.equal(lib.resolve(m.skills(), "verified", "صباح", run).next, 1);
  assert.equal(
    lib.resolve(m.skills(), "verified", "صباح", { ...run, next: 1 }).state,
    "completed",
  );
  m.planStore().save(run);
  const original = m.browse().chat;
  const next = m.browse("chat", "Another");
  assert.deepEqual(next.pendingSkills, [{ id: run.skillId, chat: original }]);
  assert.throws(() =>
    m.planStore().save(lib.resolve(m.skills(), "run", "صباح")),
  );
  assert.equal(m.planStore().read(), null);
  assert.throws(() => m.changeSkill({ id: run.skillId, remove: true }));
});
test("Vault jumps across chats to an old event, isolates workspaces and keeps audio out", async (t) => {
  const { m } = fixture(t);
  const client = { ask: (s, a) => assert.equal(a, "raw-clip") };
  await m.ask(client, "أعمال اليوم", undefined, "raw-clip");
  m.reply(client, "Done", false);
  const { chat } = m.browse();
  for (let i = 0; i < 78; i++) m.note("Action " + i);
  const a = m.browse("chat", "Another");
  const rows = await m.browse("vault", { ...a, query: "اعمال" });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].chat, chat);
  assert.equal(
    (await m.browse("vault", { ...a, query: "raw-clip" })).length,
    0,
  );
  const b = m.browse("jump", {
    ...a,
    target: chat,
    revision: rows[0].revision,
  });
  assert.equal(
    b.events.find((x) => x.revision === b.focus).text,
    "أعمال اليوم",
  );
  const other = m.browse("workspace", "Other");
  assert.deepEqual(await m.browse("vault", { ...other, query: "اعمال" }), []);
  assert.throws(() =>
    m.browse("jump", { ...other, target: chat, revision: 1 }),
  );
});
test("Optional semantic vectors cache locally, omit sensitive data and reject cloud aliases", async (t) => {
  let cloud = false;
  const sent = [];
  const f = fixture(t, {
    embeddingModel: "offline",
    embeddingRequest: async (url, opts) => {
      assert.ok(url.startsWith("http://127.0.0.1:11434/api/"));
      assert.equal(opts.redirect, "error");
      if (url.endsWith("/show"))
        return Response.json({
          capabilities: ["embedding"],
          remote_model: cloud ? "remote" : "",
        });
      const { input } = JSON.parse(opts.body);
      sent.push(...input);
      return Response.json({
        embeddings: input.map((x) => (x === "cat" ? [0, 1] : [1, 0])),
      });
    },
  });
  const m = f.m;
  m.note("car");
  m.note("cat");
  m.note("password example");
  const scope = { ...m.browse(), query: "vehicle", semantic: true };
  assert.deepEqual(
    (await m.browse("vault", scope)).map((x) => x.text),
    ["car"],
  );
  const n = f.reopen();
  await n.browse("vault", scope);
  assert.deepEqual(sent, ["vehicle", "car", "cat", "vehicle"]);
  cloud = true;
  await assert.rejects(n.browse("vault", scope));
  assert.equal(sent.length, 4);
});
test("Related activity links a source to other chats without returning itself", async (t) => {
  const { m } = fixture(t);
  m.note("Calendar sync");
  const a = m.browse();
  m.browse("chat", "Second");
  m.note("Calendar review");
  m.note("Unrelated");
  const state = m.browse("openChat", a.chat);
  assert.deepEqual(
    (await m.browse("vault", { ...state, related: 1 })).map((r) => r.text),
    ["Calendar review"],
  );
});
