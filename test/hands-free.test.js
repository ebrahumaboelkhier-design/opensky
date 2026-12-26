const test = require("node:test");
const assert = require("node:assert/strict");
const { setImmediate: tick } = require("node:timers/promises");
const { HandsFree, parse, transient } = require("../app/hands-free");
const { spokenStop } = require("../app/languages");
test("R4: whole wake prefix in Arabic and English, never a substring or a quoted stop", () => {
  for (const text of [
    "أوبن سكاي،",
    "يا اوبن سكاي",
    "Hey Open Sky!",
    "OpenSky",
    "أوبن سكاى",
  ]) {
    assert.equal(parse(text, true, spokenStop).kind, "wake");
  }
  for (const text of [
    "OpenSkyline",
    "hello OpenSky",
    "tell me about Open Sky",
    "افتح كروم",
    "stop the music",
  ])
    assert.equal(parse(text, true, spokenStop), undefined);
  assert.equal(
    parse("OpenSky stop the music", true, spokenStop).text,
    "stop the music",
  );
  assert.equal(parse("وَقِّفْ", false, spokenStop).kind, "stop");
});
test("R4: terminal failures never enter automatic recovery", () => {
  for (const message of [
    "Invalid API key",
    "Connection reset. Check certificate",
    "quota",
    "401 disconnected",
    "access denied",
    "Paused · connection lost",
    "Check permission",
  ])
    assert.equal(transient(message), false);
});
function host(overrides = {}) {
  return {
    indicate() {},
    detach() {},
    offline() {},
    fail: assert.fail,
    blocked: () => false,
    stopWord: spokenStop,
    loud: (b) => new Int16Array(b)[0] !== 0,
    ...overrides,
  };
}
function clip(v, count = 10) {
  for (let i = 0; i < count; i++) v.push(new Int16Array(320).fill(2000).buffer);
  for (let i = 0; i < 22; i++) v.push(new ArrayBuffer(640));
}
test("R4: long background noise, malformed PCM and short transients produce no command", async () => {
  let heard = 0;
  const v = new HandsFree(
    host({
      recognize: async () => {
        heard++;
        return "";
      },
    }),
    "wake",
  );
  v.push(new ArrayBuffer(2));
  clip(v, 3);
  clip(v, 1700);
  await tick();
  assert.equal(heard, 0);
  clip(v);
  await tick();
  assert.equal(heard, 1);
  v.close();
});
test("R4: slow local wake preserves next phrase and discards results after Stop", async () => {
  const pending = Promise.withResolvers(),
    late = Promise.withResolvers(),
    calls = [];
  const result = [pending.promise, "second", late.promise];
  const v = new HandsFree(
    host({ recognize: () => result.shift(), command: (s) => calls.push(s) }),
    "wake",
  );
  clip(v);
  clip(v);
  pending.resolve("OpenSky");
  await tick();
  assert.deepEqual(calls, ["second"]);
  clip(v);
  v.close();
  late.resolve("ignore");
  await tick();
  assert.deepEqual(calls, ["second"]);
});
test("R4: six failures back off to two-minute probes, no concurrent retry or replay", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  let attempts = 0,
    online = 0;
  const v = new HandsFree(
    host({
      indicate: () => online++,
      command: assert.fail,
      reconnect: async () => {
        if (++attempts <= 6) throw Error("Connection reset");
      },
    }),
    "continuous",
  );
  v.recover("connection reset");
  v.recover("connection reset");
  v.accept("never replay this");
  for (let i = 0; i < 6; i++) {
    t.mock.timers.tick(30000);
    await tick();
  }
  assert.equal(attempts, 6);
  t.mock.timers.tick(119999);
  await tick();
  assert.equal(attempts, 6);
  t.mock.timers.tick(1);
  await tick();
  assert.equal(attempts, 7);
  assert.equal(online, 1);
  v.close();
});
test("R4: Stop while reconnecting invalidates successful late connection", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const waiting = Promise.withResolvers();
  const v = new HandsFree(
    host({ indicate: assert.fail, reconnect: () => waiting.promise }),
    "continuous",
  );
  v.recover("network error");
  t.mock.timers.tick(500);
  v.close();
  waiting.resolve();
  await tick();
});
test("R4: editing and review block execution, name alone never interrupts work", () => {
  let blocked = true,
    stops = 0;
  const v = new HandsFree(
    host({
      blocked: () => blocked,
      interrupt: assert.fail,
      stop: () => stops++,
      command: assert.fail,
    }),
    "continuous",
  );
  v.accept("run this");
  blocked = false;
  v.accept("OpenSky");
  v.editing = true;
  v.accept("do this");
  v.accept("وقف");
  assert.equal(stops, 1);
  v.close();
});
const { wakeName } = require("../app/wake-word");
test("R5: names match complete words, preserve arbitrary command spelling and reject ambiguous controls", () => {
  const name = wakeName("  سما  ", spokenStop);
  assert.equal(
    parse("يا سَمَا، اكتب أَمَل", true, spokenStop, name).text,
    "اكتب أَمَل",
  );
  assert.equal(
    parse("Hey Night Bird, RUN ABC", true, spokenStop, "Night Bird").text,
    "RUN ABC",
  );
  for (const text of ["سماح", "انت يا سما", "OpenSky", "سماوي"])
    assert.equal(parse(text, true, spokenStop, name), undefined);
  for (const text of [
    "",
    "x",
    "Stop",
    "استنى",
    "وَقّف",
    "a.*",
    "one two three four five",
    "A".repeat(38),
    "hello\u202eabc",
  ])
    assert.throws(() => wakeName(text, spokenStop));
});
test("R5: suppress short-lived echo even after standby, never suppress explicit Stop", () => {
  let now = 5,
    stops = 0;
  const calls = [];
  const v = new HandsFree(
    host({
      stop: () => stops++,
      now: () => now,
      command: (s) => calls.push(s),
    }),
    "continuous",
  );
  v.echo.remember("OpenSky, open calendar. Stop");
  v.sleep();
  v.accept("OpenSky open calendar");
  assert.equal(v.armed, true);
  v.accept("stop");
  assert.equal(stops, 1);
  now += 3600;
  v.accept("OpenSky open calendar");
  assert.deepEqual(calls, ["open calendar"]);
  v.close();
});
test("R5: overlapping wake and next utterance can forward text but never pre-wake PCM", async () => {
  const first = Promise.withResolvers(),
    results = [first.promise, "question", "fresh"];
  const calls = [];
  const v = new HandsFree(
    host({
      command: (s, parts) => calls.push([s, parts?.length]),
      recognize: () => results.shift(),
    }),
    "wake",
  );
  clip(v);
  clip(v);
  first.resolve("OpenSky");
  await tick();
  clip(v);
  await tick();
  assert.deepEqual(calls, [
    ["question", undefined],
    ["fresh", 32],
  ]);
  v.close();
});
test("R5: local recognition outage discards queued audio and re-arms after health probe", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let calls = 0,
    probes = 0;
  const v = new HandsFree(
    host({
      command: assert.fail,
      recognize: async () => {
        calls++;
        throw Error("Local Whisper disconnected.");
      },
      localReady: async () => probes++,
    }),
    "continuous",
  );
  clip(v);
  clip(v);
  await tick();
  assert.equal(v.recovering, "speech");
  clip(v);
  assert.equal(calls, 1);
  v.online();
  v.online();
  await tick();
  t.mock.timers.tick(600);
  assert.equal(probes, 1);
  assert.equal(v.armed, true);
  assert.equal(v.recovering, false);
  v.close();
});
test("R5: recovery refuses changed destination before probing, no retry after close", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let target = true,
    stops = 0;
  const v = new HandsFree(
    host({
      stop() {
        stops++;
        v.close();
      },
      current: () => target,
      reconnect: assert.fail,
    }),
    "continuous",
  );
  v.recover("Connection reset");
  target = false;
  v.online();
  v.online();
  t.mock.timers.tick(500);
  assert.equal(stops, 1);
});
test("R5: online events coalesce across backoff and Stop aborts an in-flight probe", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let calls = 0,
    probe;
  const wait = Promise.withResolvers();
  const v = new HandsFree(
    host({
      reconnect: async (signal) => {
        calls++;
        probe = signal;
        await wait.promise;
      },
      indicate: assert.fail,
    }),
    "continuous",
  );
  v.recover("Disconnected");
  v.online();
  v.online();
  t.mock.timers.tick(600);
  assert.equal(calls, 1);
  v.close();
  assert.ok(probe.aborted);
  wait.resolve();
  await tick();
});
test("R5: idle memory stays bounded and 60s of silence never invokes Whisper", () => {
  const v = new HandsFree(host({ recognize: assert.fail }), "wake");
  const silence = new ArrayBuffer(640);
  for (let i = 0; i < 3000; i++) v.push(silence);
  assert.equal(v.parts.length, 10);
  assert.equal(v.pending, undefined);
  v.close();
});
test(
  "R5: loopback speech disconnect probes health without replaying a lost clip",
  { timeout: 6000 },
  async (t) => {
    const { once } = require("node:events");
    const { ready, transcribe } = require("../app/local-services");
    const { wave } = require("../app/speech");
    const sent = [];
    const server = require("node:http").createServer(async (req, res) => {
      for await (const data of req) void data;
      sent.push(req.url);
      if (sent.length === 1) return req.socket.destroy();
      res.setHeader("content-type", "application/json");
      res.end(
        JSON.stringify(
          req.url === "/health"
            ? { status: "ok" }
            : { text: "OpenSky new command" },
        ),
      );
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const old = process.env.OPENSKY_WHISPER_PORT;
    process.env.OPENSKY_WHISPER_PORT = String(server.address().port);
    const restored = Promise.withResolvers(),
      completed = Promise.withResolvers();
    const v = new HandsFree(
      host({
        localReady: (signal) => ready("whisper", fetch, signal),
        recognize: (parts, signal) =>
          transcribe(
            wave(Buffer.concat(parts.map((p) => Buffer.from(p))), 16000),
            fetch,
            signal,
            "en",
          ),
        indicate: (armed) => {
          if (armed && v.recovering === false && sent.length > 1)
            restored.resolve();
        },
        command: completed.resolve,
        fail: restored.reject,
      }),
      "continuous",
    );
    t.after(() => {
      v.close();
      server.closeAllConnections();
      server.close();
      if (old === undefined) delete process.env.OPENSKY_WHISPER_PORT;
      else process.env.OPENSKY_WHISPER_PORT = old;
    });
    clip(v);
    clip(v);
    await restored.promise;
    assert.deepEqual(sent, ["/inference", "/health"]);
    assert.equal(v.armed, true);
    clip(v);
    assert.equal(await completed.promise, "new command");
    assert.deepEqual(sent, ["/inference", "/health", "/inference"]);
  },
);
test("R6: two simulated hours of idle noise, wake, echo and pause remain bounded", async (t) => {
  const { Room } = require("../app/speech");
  const room = new Room(10);
  let n = 0,
    paused = 0,
    now = 0;
  const turns = [];
  const v = new HandsFree(
    host({
      now: () => now,
      label: "سما",
      loud: (b) => room.loud(Buffer.from(b), true),
      recognize: async () => {
        n++;
        return "يا سما سؤال";
      },
      command: (x) => turns.push(x),
      interrupt: () => paused++,
    }),
    "wake",
  );
  const blocks = Array.from(
    { length: 32 },
    (_, i) => new Int16Array(320).fill(i * 6).buffer,
  );
  const begin = performance.now();
  for (let i = 0; i < 360000; i++) {
    v.push(blocks[i % 32]);
    now += 20;
    if (i % 3000 === 0) {
      assert.ok(v.parts.length <= 10);
      assert.ok(room.levels.length <= 150);
    }
  }
  t.diagnostic(
    "360000 idle blocks in " + Math.round(performance.now() - begin) + " ms",
  );
  assert.equal(n, 0);
  assert.equal(v.armed, true);
  clip(v);
  await tick();
  assert.deepEqual(turns, ["سؤال"]);
  v.echo.remember("يا سما افتح كروم");
  v.accept("يا سما افتح كروم");
  v.accept("استنى");
  assert.equal(paused, 1);
  assert.equal(turns.length, 1);
  v.close();
});
test("R6: a pending pause wins over a later command while Whisper is busy", async () => {
  const pending = Promise.withResolvers(),
    events = [];
  let i = 0;
  const v = new HandsFree(
    host({
      recognize: async () => [pending.promise, "pause", "open chrome"][i++],
      command: (s) => events.push(s),
      interrupt: () => events.push("paused"),
    }),
    "continuous",
  );
  clip(v);
  clip(v);
  clip(v);
  pending.resolve("");
  await tick();
  assert.deepEqual(events, ["paused"]);
  assert.equal(i, 2);
  assert.equal(v.queue.length, 0);
  v.close();
});
test("R6: overload drops the whole backlog and invalidates delayed recognition", async () => {
  const lost = Promise.withResolvers();
  let signal;
  const v = new HandsFree(
    host({
      recognize: async (_, s) => {
        signal = s;
        return lost.promise;
      },
      command: assert.fail,
    }),
    "continuous",
  );
  for (let i = 0; i < 4; i++) clip(v);
  assert.equal(signal.aborted, true);
  assert.equal(v.armed, true);
  assert.equal(v.queue.length, 0);
  lost.resolve("OpenSky open Chrome");
  await tick();
  v.close();
});
