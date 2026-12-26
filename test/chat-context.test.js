const test = require("node:test");
const assert = require("node:assert/strict");
const { contextFor, destination } = require("../app/chat-context");
const { CustomGateway } = require("../app/vercel");
const { Subscription } = require("../app/codex");
const LocalVision = require("../app/local-vision");
const { Gemini } = require("../app/gemini");
const Live = require("../app/realtime");
const { desktopMemory } = require("../app/desktop-memory");
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");
function fixture(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "sky-context-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  return () => {
    const memory = desktopMemory({
      directory,
      enabled: true,
      safeStorage: {
        isEncryptionAvailable: () => true,
        encryptString: (s) => Buffer.from(s).reverse(),
        decryptString: (b) => b.reverse().toString(),
      },
    });
    t.after(() => memory.close());
    return memory;
  };
}
const target = destination("custom", "demo", "https://example.test/v1");
function set(memory, enabled = true) {
  const { chat } = memory.browse();
  memory.browse(
    "context",
    { enabled, chat, scope: target.id, pin: "ترجمة عربية" },
    target,
  );
}
test("scope persists across restarts, rejects a different chat, model and endpoint, and can be revoked", async (t) => {
  const open = fixture(t);
  let journal = open();
  const calls = [];
  const client = {
    ask(...args) {
      calls.push(args);
    },
  };
  const send = async (text, to = target) => {
    await journal.ask(client, text, to);
    journal.reply(client, "response", false);
    return calls.at(-1)[3];
  };
  await send("first task");
  assert.equal(await send("second"), undefined);
  set(journal);
  await journal.ask(client, "Review captions", target);
  journal.close();
  journal = open();
  const packet = await send("كمّل");
  assert.match(packet, /interrupted/);
  assert.match(packet, /Review captions/);
  assert.match(packet, /ترجمة عربية/);
  assert.doesNotMatch(packet, /كمّل/);
  assert.equal(
    await send(
      "new",
      destination("custom", "other", "https://example.test/v1"),
    ),
    undefined,
  );
  assert.equal(
    await send(
      "different",
      destination("custom", "demo", "https://example.test/v2"),
    ),
    undefined,
  );
  assert.equal(await send("offline", destination("here", "demo")), undefined);
  const previous = journal.browse().chat;
  journal.browse("chat", "Other");
  assert.equal(await send("isolated"), undefined);
  assert.throws(() =>
    journal.browse(
      "context",
      { enabled: true, chat: previous, scope: target.id, pin: "" },
      target,
    ),
  );
  journal.browse("openChat", previous);
  assert.doesNotMatch(
    await send("back"),
    /isolated|Saved chat excerpts.*Saved chat excerpts/s,
  );
  set(journal, false);
  assert.equal(await send("private"), undefined);
  assert.ok(
    journal
      .browse()
      .events.every((e) => !e.text.includes("Saved chat excerpts")),
  );
});
test("multilingual ranking, omitted private strings and bounded UTF-8 output", () => {
  const rows = [];
  const add = (kind, text) =>
    rows.push({ kind, text, revision: rows.length + 1 });
  add("user", "Original goal");
  add("user", "ميزانية التصميم");
  add("assistant", "password=super-private");
  for (let i = 0; i < 12; i++) add("user", "unrelated " + i);
  add("user", "finish " + "تفاصيل".repeat(900) + " END");
  add("checkpoint", "unverified");
  for (const cap of [1200, 2400, 4800]) {
    const s = contextFor(rows, "التصميم", cap, "pinned");
    assert.ok(Buffer.byteLength(s) <= cap);
    assert.match(s, /Original goal/);
    assert.match(s, /ميزانية/);
    assert.match(s, /unverified/);
    assert.match(s, /finish .*END/);
    assert.doesNotMatch(s, /super-private/);
  }
  assert.equal(contextFor([], "hi", 1200), "");
  assert.equal(destination("minicpm", "a"), undefined);
});
const callbacks = {
  arm() {},
  cancel() {},
  status() {},
  frame: async () => "data:image/jpeg;base64,YWJj",
  act: assert.fail,
  preferences: "",
  done() {},
  error: assert.fail,
};
test("gateway sees the packet without storing it in its native four-turn history", async (t) => {
  const journal = fixture(t)();
  const bodies = [];
  const client = new CustomGateway(
    "",
    {
      ...callbacks,
      baseUrl: "http://127.0.0.1:8081/v1",
      model: "demo",
      done: (text) => journal.reply(client, text),
    },
    async (_, opts) => {
      bodies.push(JSON.parse(opts.body));
      return Response.json({
        choices: [{ message: { content: "Sample reply" } }],
      });
    },
  );
  await journal.ask(client, "Project notes", target);
  set(journal);
  await journal.ask(client, "Continue", target);
  assert.match(
    bodies.at(-1).messages.at(-1).content[0].text,
    /Project notes.*Current request:\nContinue/s,
  );
  assert.equal(client.history.at(-2).content, "Continue");
  assert.doesNotMatch(journal.recall(), /Project notes/);
  client.close();
});
test("ChatGPT receives the excerpt with the latest turn using an offline transport", async () => {
  class Mock {
    account() {
      return true;
    }
    async request(method, p) {
      if (method === "config/read") return { config: {} };
      if (method === "model/list")
        return { data: [{ model: "mock", inputModalities: ["image"] }] };
      if (method === "thread/start") return { thread: { id: "test" } };
      if (method === "turn/start") {
        this.sent = p.input;
        return { turn: { id: "t" } };
      }
    }
    close() {}
  }
  const bot = new Subscription(null, callbacks, Mock);
  try {
    await bot.ask("next", undefined, undefined, "sample context\n");
    assert.equal(bot.server.sent.at(-1).text, "sample context\nnext");
  } finally {
    bot.close();
  }
});
test("local vision sends history while retaining only the raw request", async () => {
  const bodies = [];
  const client = new LocalVision(
    null,
    { ...callbacks, provider: "studio", model: "mock" },
    async (url, opts) => {
      if (url.endsWith("/v1/models"))
        return Response.json({
          data: [
            {
              id: "mock",
              owned_by: "monstarx-studio",
              capabilities: { vision: true },
            },
          ],
        });
      bodies.push(JSON.parse(opts.body));
      return Response.json({
        choices: [
          { message: { content: JSON.stringify({ answer: "ok", steps: [] }) } },
        ],
      });
    },
  );
  await client.ask("describe", undefined, undefined, "saved\n");
  assert.match(JSON.stringify(bodies), /saved/);
  assert.equal(client.history.at(-2).content, "describe");
  client.close();
});
test("live clients keep the action checks on the original typed request", async () => {
  let sent, checked;
  const turn = {};
  const bot = {
    begin: () => turn,
    turn,
    connect: async () => {},
    screen: { previous: "data:image/jpeg;base64,YQ==", update: async () => {} },
    expect: (_, text) => (checked = text),
    wire: { text: (text) => [text] },
    send: (text) => (sent = text),
  };
  await Gemini.prototype.ask.call(
    bot,
    "Click here",
    undefined,
    undefined,
    "memory\n",
  );
  assert.equal(checked, "Click here");
  assert.equal(sent, "memory\nClick here");
  await Live.prototype.ask.call(
    { interrupt() {}, respond: (_, text) => (sent = text) },
    "go",
    undefined,
    undefined,
    "memory\n",
  );
  assert.equal(sent, "memory\ngo");
});

test("a long chat keeps the goal and retrieves a relevant earlier sample", async (t) => {
  const journal = fixture(t)();
  const calls = [];
  const client = {
    ask(...args) {
      calls.push(args);
    },
  };
  for (let i = 0; i < 120; i++) {
    await journal.ask(
      client,
      i === 0
        ? "First objective"
        : i === 16
          ? "caption revision"
          : "draft " + i,
      target,
    );
    journal.reply(client, "reply " + i, false);
  }
  set(journal);
  await journal.ask(client, "caption", target);
  const prompt = calls.at(-1)[3];
  assert.match(prompt, /First objective/);
  assert.match(prompt, /caption revision/);
  assert.match(prompt, /draft 119/);
  assert.ok(Buffer.byteLength(prompt) <= target.limit);
});

test("a P02 upgrade keeps the chat selected with sharing off", (t) => {
  const { DatabaseSync } = require("node:sqlite");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "opensky-v2-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const opts = {
    directory: dir,
    enabled: true,
    safeStorage: {
      isEncryptionAvailable: () => true,
      encryptString: (s) => Buffer.from(s).reverse(),
      decryptString: (b) => b.reverse().toString(),
    },
  };
  const old = desktopMemory(opts);
  const { chat } = old.browse("chat", "Legacy chat");
  old.close();
  const db = new DatabaseSync(path.join(dir, "memory", "workspaces.sqlite"));
  db.exec("DROP TABLE context_settings; PRAGMA user_version=2;");
  db.close();
  const current = desktopMemory(opts);
  t.after(() => current.close());
  const state = current.browse("list", null, target);
  assert.equal(state.chat, chat);
  assert.equal(state.context.enabled, false);
});
