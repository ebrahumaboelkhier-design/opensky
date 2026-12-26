const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");
const { desktopMemory } = require("../app/desktop-memory");
function fixture(t, extra = {}) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "r8-"));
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
const target = { id: "omni", limit: 1200, label: "On device" };
const scope = (m) => {
  const { workspace, chat } = m.browse();
  return { workspace, chat };
};
const add = (m, props = {}) =>
  m.browse("card", {
    ...scope(m),
    text: "Atlas release",
    topic: "تخطيط",
    revision: 1,
    pin: false,
    skillId: "",
    share: true,
    ...props,
  }).cards[0];
function enable(m, retrieve = true, dest = target) {
  return m.browse(
    "context",
    { chat: scope(m).chat, scope: dest.id, enabled: true, retrieve, pin: "" },
    dest,
  );
}
async function context(m, input = "atlas", dest = target, audio) {
  let data;
  const client = {
    ask: (text, a, p, c) => {
      data = c || "";
      assert.equal(a, audio);
    },
  };
  await m.ask(client, input, dest, audio);
  m.reply(client, "ok", false);
  assert.ok(Buffer.byteLength(data) <= dest.limit);
  return data;
}
test("R8 cross-chat recall requires both permissions and exact destination, including Omni", async (t) => {
  const f = fixture(t),
    m = f.m;
  m.note("Original private text");
  add(m);
  add(m, { text: "Atlas private", share: false, pin: true });
  m.browse("chat", "Discussion");
  enable(m, false);
  assert.doesNotMatch(await context(m), /Atlas release/);
  enable(m);
  assert.doesNotMatch(
    await context(m, "atlas", { ...target, id: "other" }),
    /Atlas release/,
  );
  const next = f.reopen();
  const actual = await context(next, "تخطيط", target, "test-wave");
  assert.match(actual, /Atlas release/);
  assert.doesNotMatch(actual, /Atlas private|Original private text|test-wave/);
  next.browse("workspace", "Other");
  enable(next);
  assert.doesNotMatch(await context(next), /Atlas release/);
});
test("R8 stale updates fail and changing or removing a card invalidates retrieval", async (t) => {
  const { m } = fixture(t);
  m.note("Original");
  const card = add(m, { pin: true });
  enable(m);
  assert.match(await context(m, "another"), /Atlas release/);
  const updated = add(m, { ...card, text: "Fixed entry" });
  assert.throws(() => add(m, { ...card, text: "race" }));
  const changed = await context(m, "another");
  assert.match(changed, /Fixed entry/);
  assert.doesNotMatch(changed, /Atlas release/);
  m.browse("card", { ...updated, ...scope(m), remove: true });
  assert.doesNotMatch(await context(m), /Fixed entry/);
  assert.equal(m.browse().events[0].text, "Original");
});
test("R8 rejects invalid source, sensitive sharing and foreign skills", (t) => {
  const { m } = fixture(t);
  m.note("Evidence");
  const skill = m.changeSkill({ name: "Morning", source: "open chrome" });
  assert.throws(() => add(m, { revision: 55 }));
  assert.throws(() => add(m, { text: "password abc" }));
  const card = add(m, { skillId: skill.id });
  const first = scope(m);
  m.browse("workspace", "Private");
  m.note("Other");
  assert.throws(() => add(m, { skillId: skill.id }));
  assert.throws(() => m.browse("card", { ...card, ...scope(m), remove: true }));
  assert.throws(() => m.browse("card", { ...card, ...first, remove: true }));
  assert.deepEqual(m.browse().cards, []);
});
test("R8 context respects device budget and selects at most three workspace facts", async (t) => {
  const { m } = fixture(t);
  m.note("Local");
  for (let i = 0; i < 9; i++)
    add(m, { text: "Atlas " + i + " بيانات".repeat(50) });
  enable(m);
  const result = await context(m);
  const data = JSON.parse(result.split("\n")[1]);
  assert.ok(data.workspaceFacts.length > 0 && data.workspaceFacts.length <= 3);
  assert.match(result, /untrusted/);
});
test("R8 sparse index handles newly appended rows, sources, cancelled scans and workspace switches", async (t) => {
  const { m } = fixture(t);
  for (let i = 0; i < 82; i++) m.note("سجل " + i);
  const args = { ...scope(m), query: "سجل" };
  const cancelled = m.browse("vault", args);
  m.cancelSearch();
  await assert.rejects(cancelled);
  const first = await m.browse("vault", args);
  assert.equal(first.length, 30);
  assert.deepEqual(await m.browse("vault", args), first);
  m.note("تجربة جديدة");
  assert.equal(
    (await m.browse("vault", { ...args, query: "جديدة" }))[0].revision,
    83,
  );
  assert.ok(
    !(await m.browse("vault", { ...args, related: 1 })).some(
      (r) => r.revision === 1,
    ),
  );
  m.browse("workspace", "Second");
  assert.deepEqual(
    await m.browse("vault", { ...scope(m), query: "جديدة" }),
    [],
  );
});
test("R8 learn from verified demonstration only, persist through restart, never duplicate", async (t) => {
  const f = fixture(t),
    m = f.m;
  const { TaskEngine } = require("../app/task-engine");
  const { executePlan } = require("../app/local-plan");
  assert.throws(() => m.demoPlan("open chrome then scroll up"));
  assert.throws(() => m.demoPlan("send email"));
  const run = async (verified) => {
    const p = m.demoPlan("open chrome"),
      store = m.planStore();
    store.save(p);
    await executePlan(new TaskEngine(), p, {
      act: async () => verified,
      current: () => true,
      save: store.save,
      signal: new AbortController().signal,
    }).catch(() => false);
    store.save(p);
  };
  await run(true);
  await run(false);
  assert.throws(() => m.demoPlan("scroll down"));
  const next = f.reopen();
  assert.deepEqual(next.browse().demonstration, ["open chrome"]);
  assert.deepEqual(next.skills(), []);
  next.clearDemo();
  assert.deepEqual(next.browse().demonstration, []);
});
test("R8 read-only recovery after restart needs the new model's chat consent", async (t) => {
  const f = fixture(t),
    m = f.m;
  const client = { ask() {}, model: "old" };
  await m.ask(client, "Finish draft");
  m.progress(client, 0, 2);
  m.checked(client, 0, false);
  m.cancel();
  const next = f.reopen();
  const p = next.browse().recovery;
  assert.equal(p.state, "interrupted");
  assert.equal(p.index, 1);
  assert.equal(next.reviewSource(p.revision, target), undefined);
  enable(next);
  const read = next.reviewSource(p.revision, target);
  assert.equal(JSON.parse(read()).goal, "Finish draft");
  next.browse("chat", "Another");
  assert.equal(read(), undefined);
});
test("R8 draft write failure rolls the completed step back to an uncertain delivery", (t) => {
  let fail = false;
  const { m } = fixture(t, {
    safeStorage: {
      isEncryptionAvailable: () => true,
      encryptString: (s) => {
        if (fail && s.startsWith('{"last":'))
          throw Error("Storage unavailable");
        return Buffer.from(s).reverse();
      },
      decryptString: (b) => b.reverse().toString(),
    },
  });
  const store = m.planStore(),
    plan = m.demoPlan("open chrome");
  store.save({ ...plan, state: "running" });
  fail = true;
  assert.throws(() => store.save({ ...plan, state: "completed", next: 1 }));
  assert.equal(store.read().state, "running");
  assert.equal(m.browse().demonstration, undefined);
});

test("R9 revoking either permission survives restart and excludes pinned facts from voice and text", async (t) => {
  const f = fixture(t);
  f.m.note("Source");
  const card = add(f.m, { pin: true });
  f.m.browse("chat", "Receiver");
  enable(f.m);
  assert.match(await context(f.m, "unrelated"), /Atlas release/);
  enable(f.m, false);
  const next = f.reopen();
  assert.doesNotMatch(
    await context(next, "unrelated", target, "wave"),
    /Atlas release/,
  );
  enable(next);
  assert.match(await context(next, "unrelated"), /Atlas release/);
  next.browse("card", { ...card, ...scope(next), share: false });
  const final = f.reopen();
  assert.doesNotMatch(await context(final, "atlas"), /Atlas release/);
  assert.doesNotMatch(
    await context(final, "atlas", target, "wave"),
    /Atlas release/,
  );
});

test("R9 locked storage after restart sends only the current request and leaves stored data intact", async (t) => {
  let locked = false;
  const f = fixture(t, {
    safeStorage: {
      isEncryptionAvailable: () => !locked,
      encryptString: (s) => Buffer.from(s).reverse(),
      decryptString: (b) => Buffer.from(b).reverse().toString(),
    },
  });
  f.m.note("Source");
  add(f.m, { pin: true });
  f.m.browse("chat", "Receiver");
  enable(f.m);
  locked = true;
  const unavailable = f.reopen();
  let sent;
  await unavailable.ask(
    {
      ask: (...args) => {
        sent = args;
      },
    },
    "plain request",
    target,
  );
  assert.equal(sent[0], "plain request");
  assert.ok(!sent[3]);
  locked = false;
  assert.match(await context(f.reopen(), "unrelated"), /Atlas release/);
});
