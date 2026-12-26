const test = require("node:test");
const assert = require("node:assert/strict");
const {
  setImmediate: tick,
  setTimeout: delay,
} = require("node:timers/promises");
const { TaskEngine } = require("../app/task-engine");
const {
  createPlan,
  describe,
  executePlan,
  resume,
} = require("../app/local-plan");
const { EarlyActions } = require("../app/early-actions");
const { desktopMemory } = require("../app/desktop-memory");
const { CustomGateway } = require("../app/vercel");
const http = require("node:http");
const { once } = require("node:events");
const fs = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const yes = (x) => x === true;

test("independent reads overlap; dependent sees verified results", async () => {
  const e = new TaskEngine(),
    gate = Promise.withResolvers(),
    seen = [];
  const job = e.graph([
    ...["a", "b"].map((id) => ({
      id,
      run: async () => {
        seen.push(id);
        await gate.promise;
        return true;
      },
      verify: yes,
    })),
    {
      id: "c",
      after: ["a", "b"],
      run: (_, values) => {
        assert.deepEqual(values, [true, true]);
        seen.push("c");
        return true;
      },
      verify: yes,
    },
  ]);
  await tick();
  assert.deepEqual(seen, ["a", "b"]);
  gate.resolve();
  await job;
  assert.equal(seen.at(-1), "c");
});
test("bad dependencies fail before input, even beside valid tasks", async () => {
  let sent = 0;
  const node = { run: () => ++sent, verify: yes };
  for (const after of [["b"], ["missing"]])
    await assert.rejects(
      new TaskEngine().graph([
        { ...node, id: "a" },
        { ...node, id: "b", after },
      ]),
    );
  assert.equal(sent, 0);
});
test("Done is not evidence; unrelated work survives a failed provider", async () => {
  const seen = [];
  await assert.rejects(
    new TaskEngine().graph([
      { id: 0, run: () => "Done", verify: yes },
      ...[1, 2].map((id) => ({
        id,
        after: id === 1 ? [0] : [],
        run: () => {
          seen.push(id);
          return true;
        },
        verify: yes,
      })),
    ]),
    /verification/,
  );
  assert.deepEqual(seen, [2]);
});
test("cancellation rejects promptly but never transfers a live input lock", async () => {
  const e = new TaskEngine(),
    c = new AbortController(),
    gate = Promise.withResolvers(),
    seen = [];
  const first = e.schedule(() => gate.promise, {
    resource: "desktop",
    signal: c.signal,
  });
  c.abort();
  await assert.rejects(first, { name: "AbortError" });
  const next = e.schedule(() => seen.push("second"), { resource: "desktop" });
  await tick();
  assert.deepEqual(seen, []);
  gate.resolve("late");
  await next;
  assert.deepEqual(seen, ["second"]);
});
test("bounded queue, priority and removal of cancelled queued work", async () => {
  const e = new TaskEngine(1, 3),
    gate = Promise.withResolvers(),
    seen = [],
    c = new AbortController();
  const a = e.schedule(() => gate.promise),
    b = e.schedule(() => seen.push(1)),
    d = e.schedule(() => seen.push(2), { signal: c.signal });
  await assert.rejects(e.schedule(assert.fail), /full/);
  c.abort();
  await assert.rejects(d);
  const f = e.schedule(() => seen.push(3), { priority: 10 });
  gate.resolve();
  await Promise.all([a, b, f]);
  assert.deepEqual(seen, [3, 1]);
});
test("timeouts abort in-flight work; retries only for bounded transient reads", async () => {
  const e = new TaskEngine();
  let calls = 0;
  await assert.rejects(
    e.schedule((signal) => delay(500, null, { signal }), { timeout: 10 }),
    { name: "TimeoutError" },
  );
  await assert.rejects(
    e.schedule(assert.fail, {
      resource: "desktop",
      retries: 1,
      readOnly: true,
    }),
  );
  assert.equal(
    await e.schedule(
      () => {
        if (++calls < 3)
          throw Object.assign(Error("connection"), { transient: true });
        return 7;
      },
      { readOnly: true, retries: 2 },
    ),
    7,
  );
  assert.equal(calls, 3);
});
function fixture() {
  const events = [];
  let final;
  const client = {
    act: async ([s]) => events.push(s.text ?? s.dy),
    speech: { transcript: async () => final },
    ask: async (s) => events.push(s),
    error: assert.fail,
    cancel: () => events.push("cancel"),
    done: (s) => events.push(s),
  };
  const early = new EarlyActions(client, () => true, new TaskEngine());
  const finish = async (s) => {
    final = s;
    await early.deliver("synthetic", null, (_, p) => events.push(p.text));
  };
  const partial = async (s) => {
    early.partial(s);
    early.partial(s);
    await tick();
  };
  return { client, early, events, finish, partial };
}
test("correction before execution never starts the first command", async () => {
  const { finish, events } = fixture();
  await finish("open chrome actually open calculator");
  assert.deepEqual(events, ["calculator", "Done"]);
});
test("correcting a completed prefix does not replay it", async () => {
  const { partial, finish, events } = fixture();
  await partial("افتح كروم وبعدين اقرأ");
  await finish("افتح كروم لا قصدي افتح كروم وبعدين افتح الحاسبة");
  assert.deepEqual(events, ["chrome", "calculator", "Done"]);
});
test("final transcription overlaps early input and interrupts it", async () => {
  const { partial, finish, events, client } = fixture();
  const gate = Promise.withResolvers();
  client.act = () => gate.promise;
  await partial("open chrome then read");
  const p = finish("stop");
  await tick();
  assert.deepEqual(events, ["cancel"]);
  gate.resolve();
  await p;
  assert.match(events.at(-1), /^Paused/);
});
test("pause and resume a completed voice instruction once", async () => {
  const { finish, events } = fixture();
  await finish("افتح كروم استنى");
  await finish("كمل");
  await finish("resume");
  assert.equal(events.filter((x) => x === "chrome").length, 1);
});
test("cancel discards paused speech and system audio cannot start a job", async () => {
  const { finish, events, client, partial } = fixture();
  await finish("open chrome pause");
  await finish("سيبك من ده");
  await finish("resume");
  for (const flag of ["systemAudio", "omniReadOnly"]) {
    client[flag] = true;
    await partial("open chrome then read");
    await finish("open chrome");
    client[flag] = false;
  }
  assert.ok(events.every((x) => x.startsWith("Paused")));
});
test("late recognition after reset cannot act", async () => {
  const { client, early, events, finish } = fixture(),
    gate = Promise.withResolvers();
  client.speech.transcript = () => gate.promise;
  const p = finish("");
  early.reset();
  gate.resolve("actually open chrome");
  await p;
  assert.deepEqual(events, []);
});
test("slower ASR needs three stable previews", async () => {
  const { early, client, events, partial } = fixture();
  client.speech.took = 600;
  await partial("open chrome then read");
  assert.deepEqual(events, []);
  early.partial("open chrome then read");
  await tick();
  assert.deepEqual(events, ["chrome"]);
});
test("sensitive steps and arbitrary programs cannot enter local recovery", () => {
  for (const phrase of [
    "open chrome then pay",
    "delete",
    "type a password",
    "open shell",
    Array(9).fill("scroll up").join(" then "),
  ])
    assert.equal(createPlan(phrase), undefined);
  assert.equal(
    resume(
      { commands: ["type secret"], next: 0, state: "paused" },
      "type secret",
    ),
    undefined,
  );
});
test("interrupted state survives SQLite restart and never crosses chat or shares model excerpts", async (t) => {
  const directory = fs.mkdtempSync(join(tmpdir(), "sky-f04-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const opts = {
    directory,
    enabled: true,
    safeStorage: {
      isEncryptionAvailable: () => true,
      encryptString: (s) => Buffer.from(s).reverse(),
      decryptString: (b) => b.reverse().toString(),
    },
  };
  let db = desktopMemory(opts);
  const plan = createPlan("open chrome then scroll down then open calculator"),
    sent = [];
  const run = (p) =>
    executePlan(new TaskEngine(), p, {
      current: () => true,
      save: db.planStore().save,
      act: async (s) => {
        sent.push(s.action);
        return s.action === "open";
      },
    });
  await assert.rejects(run(plan), /verification/);
  db.close();
  db = desktopMemory(opts);
  t.after(() => db.close());
  const store = db.planStore(),
    saved = store.read();
  assert.equal(saved.next, 1);
  assert.match(describe(saved), /uncertain/);
  assert.equal(resume(saved, "open calculator"), undefined);
  assert.equal(
    resume(saved, "verified scroll down then open calculator"),
    undefined,
  );
  assert.equal(await run(resume(saved, "verified open calculator")), true);
  assert.deepEqual(sent, ["open", "scroll", "open"]);
  assert.equal(db.recall(), "No saved request.");
  db.browse("chat", "Separate");
  assert.equal(db.planStore().read(), null);
  assert.throws(() => store.save(saved));
});
test("crash before confirmation requires explicit review; cancelled work stays closed", () => {
  const plan = createPlan("open chrome then scroll up");
  plan.state = "running";
  assert.equal(resume(plan, "scroll up"), undefined);
  assert.equal(resume(plan, "verified scroll up").next, 1);
  plan.state = "cancelled";
  assert.equal(resume(plan, "verified scroll up"), undefined);
});
test(
  "real loopback HTTP cancellation closes the provider stream without actions",
  { timeout: 5000 },
  async (t) => {
    const received = Promise.withResolvers(),
      closed = Promise.withResolvers(),
      seen = [];
    const server = http.createServer((req, res) => {
      req.resume();
      res.on("close", closed.resolve);
      res.writeHead(200, { "Content-Type": "application/json" });
      res.write("{");
      received.resolve();
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    t.after(() => {
      server.closeAllConnections();
      server.close();
    });
    const client = new CustomGateway("", {
      baseUrl: "http://127.0.0.1:" + server.address().port + "/v1",
      model: "test",
      arm() {},
      status() {},
      cancel() {},
      frame: async () => "data:image/jpeg;base64,YQ==",
      act: () => seen.push("act"),
      done: () => seen.push("done"),
      error: () => seen.push("error"),
    });
    const p = client.ask("inspect the desktop");
    await received.promise;
    client.interrupt();
    await Promise.all([closed.promise, p]);
    assert.deepEqual(seen, []);
    client.close();
  },
);
test("last uncertain input can be checked explicitly without re-running it", async () => {
  const plan = createPlan("scroll down");
  await assert.rejects(
    executePlan(new TaskEngine(), plan, {
      current: () => true,
      save: () => {},
      act: async () => false,
    }),
  );
  assert.equal(resume(plan, "scroll down"), undefined);
  assert.equal(resume(plan, "verified").state, "completed");
});
test("a failed checkpoint never authorizes input or marks a step complete", async () => {
  for (const at of [1, 2]) {
    let writes = 0,
      actions = 0;
    const plan = createPlan("open chrome then scroll down");
    await assert.rejects(
      executePlan(new TaskEngine(), plan, {
        current: () => true,
        save: () => {
          if (++writes === at) throw Error("disk");
        },
        act: async () => {
          actions++;
          return true;
        },
      }),
      /disk/,
    );
    assert.equal(actions, at - 1);
    assert.equal(plan.next, 0);
    assert.notEqual(plan.state, "completed");
  }
});
test("stopping between steps permits only the exact pending suffix", async () => {
  const plan = createPlan("open chrome then open calculator"),
    c = new AbortController(),
    seen = [];
  const run = (p, signal) =>
    executePlan(new TaskEngine(), p, {
      signal,
      current: () => !signal.aborted,
      save: (v) => {
        if (v.state === "paused") c.abort();
      },
      act: async (s) => {
        seen.push(s.text);
        return true;
      },
    });
  await assert.rejects(run(plan, c.signal));
  assert.equal(resume(plan, "open chrome"), undefined);
  await run(resume(plan, "open calculator"), new AbortController().signal);
  assert.deepEqual(seen, ["chrome", "calculator"]);
});
test("late provider tool after interruption cannot reach input", async () => {
  const req = Promise.withResolvers(),
    gate = Promise.withResolvers(),
    seen = [];
  const client = new CustomGateway(
    "",
    {
      baseUrl: "http://127.0.0.1:1234/v1",
      model: "test",
      arm() {},
      status() {},
      cancel() {},
      frame: async () => "data:image/jpeg;base64,YQ==",
      act: () => seen.push("act"),
      done: () => seen.push("done"),
      error: () => seen.push("error"),
    },
    async () => {
      req.resolve();
      return gate.promise;
    },
  );
  const p = client.ask("Check the current window");
  await req.promise;
  client.interrupt();
  gate.resolve(
    Response.json({
      choices: [
        {
          message: {
            tool_calls: [
              {
                id: "late",
                function: {
                  name: "desktop",
                  arguments: JSON.stringify({
                    steps: [{ action: "scroll", dy: 200 }],
                  }),
                },
              },
            ],
          },
        },
      ],
    }),
  );
  await p;
  assert.deepEqual(seen, []);
  client.close();
});
test("explicit retry after a provider error starts a fresh request", async () => {
  const events = [];
  for (const status of [503, 200]) {
    const client = new CustomGateway(
      "",
      {
        baseUrl: "http://127.0.0.1:1234/v1",
        model: "test",
        arm() {},
        status() {},
        cancel() {},
        frame: async () => "data:image/jpeg;base64,YQ==",
        act: assert.fail,
        done: (s) => events.push(s),
        error: () => events.push("failed"),
      },
      async () =>
        Response.json(
          { choices: [{ message: { content: "Checked" } }] },
          { status },
        ),
    );
    await client.ask("Check the current window");
    client.close();
  }
  assert.deepEqual(events, ["failed", "Checked"]);
});
test(
  "reconnecting a dropped loopback read does not repeat desktop input",
  { timeout: 5000 },
  async (t) => {
    let count = 0;
    const server = http.createServer((req, res) => {
      if (!count++) req.socket.destroy();
      else res.end("ok");
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    t.after(() => {
      server.closeAllConnections();
      server.close();
    });
    const read = async (signal) => {
      try {
        return await (
          await fetch("http://127.0.0.1:" + server.address().port, { signal })
        ).text();
      } catch (e) {
        throw Object.assign(e, { transient: true });
      }
    };
    assert.equal(
      await new TaskEngine().schedule(read, { readOnly: true, retries: 1 }),
      "ok",
    );
    assert.equal(count, 2);
  },
);
test("model recovery records attempts only, scoped by active client and chat", async (t) => {
  const directory = fs.mkdtempSync(join(tmpdir(), "sky-run-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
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
  const client = {
    provider: "custom",
    model: "local-model",
    ask: async () => {},
  };
  let db = desktopMemory(opts);
  await db.ask(client, "private request");
  db.progress(client, 0, 3);
  db.progress(client, 1, 3);
  db.progress({}, 2, 3);
  db.cancel();
  db.close();
  db = desktopMemory(opts);
  t.after(() => db.close());
  assert.match(
    db.report(),
    /interrupted.*\ncustom · local-model\nBatch 1 · last attempted 2\/3/,
  );
  assert.doesNotMatch(db.report(), /private request/);
  assert.match(db.recall(), /private request/);
  db.browse("chat", "Second");
  assert.equal(db.report(), "No saved request.");
});
test("R6: replay an explicitly taught skill twice via independent verified plans", async () => {
  const { skill } = require("../app/local-skill");
  const { createPlan, executePlan } = require("../app/local-plan");
  const { TaskEngine } = require("../app/task-engine");
  const { save } = skill("/skill-learn تصفح = open chrome then scroll down");
  const events = [],
    ids = new Set();
  for (let i = 0; i < 2; i++) {
    const plan = createPlan(
      skill("/skill-run تصفح", JSON.parse(JSON.stringify(save))).source,
    );
    ids.add(plan.id);
    const ok = await executePlan(new TaskEngine(), plan, {
      signal: new AbortController().signal,
      current: () => true,
      save: () => {},
      act: async (step) => {
        events.push(step.action);
        return true;
      },
    });
    assert.equal(ok, true);
  }
  assert.equal(ids.size, 2);
  assert.deepEqual(events, ["open", "scroll", "open", "scroll"]);
  assert.equal(
    skill("/skill-run تصفح", {
      ...save,
      commands: ["open chrome then scroll down"],
    }).source,
    undefined,
  );
});
