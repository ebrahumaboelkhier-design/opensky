const test = require("node:test");
const assert = require("node:assert/strict");
const { mkdtempSync, rmSync } = require("node:fs");
const { join } = require("node:path");
const { tmpdir } = require("node:os");
const { desktopMemory } = require("../app/desktop-memory");
const { destination } = require("../app/chat-context");
const { TaskEngine } = require("../app/task-engine");
const { formatReview, reviewTask } = require("../app/task-review");
const { CustomGateway } = require("../app/vercel");
const LocalVision = require("../app/local-vision");
const { OpenAI } = require("../app/openai");
const frame = "data:image/jpeg;base64,YWJj";
const report = JSON.stringify({
  visible: ["Chrome is open"],
  uncertain: ["Check the current account"],
  remaining: ["Review the draft"],
});
const options = {
  provider: "custom",
  baseUrl: "http://127.0.0.1:1234/v1",
  model: "vision",
  arm() {},
  status() {},
  frame: async () => frame,
  act: assert.fail,
  done: assert.fail,
  error: assert.fail,
};
const dest = destination("custom", "vision", options.baseUrl);
const invoke = (client, load = () => "goal", signal) =>
  reviewTask(new TaskEngine(), client, load, signal);
function journal(t) {
  const directory = mkdtempSync(join(tmpdir(), "sky-review-"));
  const opts = {
    directory,
    enabled: true,
    tasks: true,
    safeStorage: {
      isEncryptionAvailable: () => true,
      encryptString: (s) => Buffer.from(s).reverse(),
      decryptString: (b) => b.reverse().toString(),
    },
  };
  const open = () => desktopMemory(opts);
  let db = open();
  t.after(() => {
    db.close();
    rmSync(directory, { recursive: true, force: true });
  });
  return {
    directory,
    get db() {
      return db;
    },
    restart() {
      db.close();
      db = open();
    },
    share(enabled = true, scope = dest) {
      const { chat } = db.browse();
      db.browse(
        "context",
        { chat, enabled, scope: scope.id, pin: "do not include this" },
        scope,
      );
    },
  };
}
const fake = { ...options, ask: async () => {} };
async function record(db, goal = "Check the draft then verify the address") {
  await db.ask(fake, goal, dest);
  db.progress(fake, 0, 3);
  db.checked(fake, 0, false);
  db.progress(fake, 1, 3);
  db.checked(fake, 1, true);
  db.progress(fake, 2, 3);
  db.checked({}, 2, false);
  db.cancel();
}
test("restart retains evidence without authorizing a replay", async (t) => {
  const j = journal(t);
  await record(j.db);
  j.restart();
  assert.equal(j.db.reviewSource(1, dest), undefined);
  j.share();
  assert.equal(j.db.reviewSource(2, dest), undefined);
  const load = j.db.reviewSource(1, dest);
  const snapshot = JSON.parse(load());
  assert.deepEqual(snapshot.recent, [
    [1, 1, "guard checked"],
    [1, 2, "uncertain"],
    [1, 3, "attempted"],
  ]);
  assert.doesNotMatch(load(), /do not include|http:|custom|vision/);
  assert.match(j.db.report(), /uncertain/);
  j.share(false);
  assert.equal(load(), undefined);
});
test("changed selection, destination, and newer user turn invalidate old packets", async (t) => {
  const j = journal(t);
  await record(j.db);
  j.share();
  const old = j.db.reviewSource(1, dest);
  const other = destination("custom", "other", options.baseUrl);
  assert.equal(j.db.reviewSource(1, other), undefined);
  j.share(true, other);
  assert.equal(old(), undefined);
  const next = j.db.reviewSource(1, other);
  await record(j.db, "second task");
  assert.equal(next(), undefined);
  const latest = j.db.reviewSource(4, other);
  j.db.browse("chat", "New");
  assert.equal(latest(), undefined);
});
test("secrets and oversized goals are never sent or silently truncated", async (t) => {
  const j = journal(t);
  j.share();
  await record(j.db, "use my password");
  assert.equal(j.db.reviewSource(1, dest), undefined);
  await record(j.db, "م".repeat(2000));
  assert.equal(j.db.reviewSource(4, dest), undefined);
});
test("only the newest 64 attempts persist; a failed check cannot complete a later step", async (t) => {
  const j = journal(t);
  await j.db.ask(fake, "inspect");
  for (let i = 0; i < 70; i++) j.db.progress(fake, 0, 1);
  j.db.checked(fake, 1, false);
  j.db.cancel();
  j.share();
  const packet = JSON.parse(j.db.reviewSource(1, dest)());
  assert.equal(packet.recent.length, 64);
  assert.deepEqual(packet.recent.at(-1), [70, 1, "attempted"]);
});
test("custom review sends one frame with no tools, history or role escalation", async (t) => {
  const j = journal(t);
  await record(j.db);
  j.share();
  let sent = 0;
  const client = new CustomGateway(
    "",
    options,
    async (url, { body, redirect }) => {
      sent++;
      const data = JSON.parse(body);
      assert.equal(redirect, "error");
      assert.equal(data.tools, undefined);
      assert.equal(data.messages.length, 2);
      assert.equal(data.messages[1].content[1].image_url.url, frame);
      assert.match(body, /Check the draft/);
      assert.doesNotMatch(body, /old private text/);
      return Response.json({ choices: [{ message: { content: report } }] });
    },
  );
  client.history.push({ role: "user", content: "old private text" });
  const before = j.db.report();
  assert.match(
    await invoke(client, j.db.reviewSource(1, dest)),
    /Check the current account/,
  );
  assert.equal(sent, 1);
  assert.equal(client.history.length, 1);
  assert.equal(j.db.report(), before);
});
test("OpenAI Responses review has no tools or storage and parses a complete stream", async () => {
  const client = new OpenAI("", options, async (url, { body }) => {
    const data = JSON.parse(body);
    assert.equal(data.tools, undefined);
    assert.equal(data.store, false);
    assert.equal(data.input[0].content[1].type, "input_image");
    const event = {
      type: "response.completed",
      response: {
        status: "completed",
        output: [
          { type: "message", content: [{ type: "output_text", text: report }] },
        ],
      },
    };
    return new Response("data: " + JSON.stringify(event) + "\n\n", {
      headers: { "Content-Type": "text/event-stream" },
    });
  });
  assert.match(await invoke(client), /Review the draft/);
});
for (const provider of ["here", "studio", "ollama"])
  test(
    provider + " checks the local image path without action tools",
    async () => {
      let calls = 0;
      const client = new LocalVision(
        "",
        { ...options, provider, server: async () => "http://127.0.0.1:5678" },
        async (url, { body }) => {
          if (url.endsWith("/api/show"))
            return Response.json({ capabilities: ["vision"] });
          if (url.endsWith("/v1/models"))
            return Response.json({
              data: [
                {
                  id: "vision",
                  owned_by: "monstarx-studio",
                  capabilities: { vision: true },
                },
              ],
            });
          calls++;
          const data = JSON.parse(body);
          assert.equal(data.tools, undefined);
          assert.equal(data.format, undefined);
          assert.equal(data.response_format, undefined);
          assert.ok(body.includes("YWJj"));
          return Response.json(
            provider === "ollama"
              ? { message: { content: report }, done: true }
              : { choices: [{ message: { content: report } }] },
          );
        },
      );
      assert.match(await invoke(client), /Chrome/);
      assert.equal(calls, 1);
    },
  );
test("Ollama remote model is blocked before sending pixels", async () => {
  let calls = 0;
  const client = new LocalVision(
    "",
    { ...options, provider: "ollama" },
    async (url, { body }) => {
      calls++;
      assert.doesNotMatch(body, /YWJj/);
      return Response.json({ remote_host: "remote", capabilities: ["vision"] });
    },
  );
  await assert.rejects(invoke(client), /cloud/);
  assert.equal(calls, 1);
});
test("revocation during capture suppresses the HTTP request", async (t) => {
  const j = journal(t);
  await record(j.db);
  j.share();
  const client = new CustomGateway(
    "",
    {
      ...options,
      frame: async () => {
        j.share(false);
        return frame;
      },
    },
    assert.fail,
  );
  await assert.rejects(invoke(client, j.db.reviewSource(1, dest)), /changed/);
});
test("interruption during review aborts transport and discards late answers", async () => {
  const c = new AbortController(),
    gate = Promise.withResolvers(),
    started = Promise.withResolvers();
  const client = new CustomGateway("", options, async (_, { signal }) => {
    started.resolve(signal);
    await gate.promise;
    return Response.json({ choices: [{ message: { content: report } }] });
  });
  const p = invoke(client, undefined, c.signal);
  const signal = await started.promise;
  c.abort();
  assert.ok(signal.aborted);
  gate.resolve();
  await assert.rejects(p, { name: "AbortError" });
});
test("tool calls mixed with a valid review cannot reach desktop input", async () => {
  const client = new CustomGateway("", options, async () =>
    Response.json({
      choices: [
        {
          message: {
            content: report,
            tool_calls: [
              {
                id: "1",
                type: "function",
                function: { name: "desktop", arguments: "{}" },
              },
            ],
          },
        },
      ],
    }),
  );
  await assert.rejects(invoke(client));
  assert.deepEqual(client.history, []);
});
test("invalid completion claims, command payloads and empty evidence fail closed", () => {
  for (const value of [
    "Done",
    "{}",
    '{"visible":["Done"],"uncertain":[],"remaining":[]}',
    '{"visible":[],"uncertain":[],"remaining":[]}',
    '{"visible":["ok"],"steps":[],"remaining":[]}',
    report.replace("Chrome", "\\u202e"),
  ])
    assert.throws(() => formatReview(value));
});
test("unsupported connections and missing consent never capture", async () => {
  await assert.rejects(invoke({ frame: assert.fail }), /unavailable/);
  await assert.rejects(
    invoke({ frame: assert.fail, reviewFrame: assert.fail }, () => undefined),
    /sharing/,
  );
});
test("abrupt process exit preserves a 6 of 10 checkpoint without replay", (t) => {
  const { spawnSync } = require("node:child_process");
  const j = journal(t);
  j.share();
  j.db.close();
  const child = spawnSync(
    process.execPath,
    [
      "-e",
      `
 const {desktopMemory}=require("./desktop-memory");
 const db=desktopMemory({directory:process.argv[1],enabled:true,tasks:true,safeStorage:{
 isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s).reverse(),decryptString:b=>b.reverse().toString()}});
 const client={ask:async()=>{}};
 (async()=>{
 await db.ask(client,"Review ten items");
 for(let i=0;i<6;i++){
 db.progress(client,i,10);
 db.checked(client,i,false);
 }
 db.progress(client,6,10);
 process.exit(73);
 })();`,
      j.directory,
    ],
    { cwd: join(__dirname, "../app"), timeout: 5000, env: {} },
  );
  assert.equal(child.status, 73, child.stderr.toString());
  j.restart();
  const snapshot = JSON.parse(j.db.reviewSource(1, dest)());
  assert.equal(
    snapshot.recent.filter((s) => s[2] === "guard checked").length,
    6,
  );
  assert.deepEqual(snapshot.recent.at(-1), [1, 7, "attempted"]);
  assert.equal(snapshot.batchSize, 10);
  assert.match(j.db.recall(), /interrupted/);
});
test(
  "real HTTP review sends only a synthetic frame and rejects a stale result",
  { timeout: 5000 },
  async (t) => {
    const { createServer } = require("node:http");
    const { once } = require("node:events");
    const received = Promise.withResolvers();
    const server = createServer((req, res) => {
      let bytes = "";
      req.on("data", (part) => (bytes += part));
      req.on("end", () => received.resolve({ data: JSON.parse(bytes), res }));
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    t.after(() => {
      server.closeAllConnections();
      server.close();
    });
    const client = new CustomGateway("", {
      ...options,
      baseUrl: "http://127.0.0.1:" + server.address().port + "/v1",
    });
    let task = "initial";
    const result = invoke(client, () => task);
    const { data, res } = await received.promise;
    assert.equal(data.tools, undefined);
    assert.equal(data.messages[1].content[1].image_url.url, frame);
    task = "replacement";
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ choices: [{ message: { content: report } }] }));
    await assert.rejects(result, /changed/);
  },
);
