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
