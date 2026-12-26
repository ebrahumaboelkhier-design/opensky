const test = require("node:test");
const assert = require("node:assert/strict");
const { setImmediate: tick } = require("node:timers/promises");
const { EarlyActions } = require("../app/early-actions");
const { Speech } = require("../app/speech");
function harness() {
  const events = [];
  let final = "";
  const c = {
    act: async ([step], local) => {
      assert.equal(local, true);
      events.push(step.text || step.dy);
    },
    done: (t) => events.push(t),
    error: assert.fail,
    cancel: () => events.push("cancel"),
    ask: async (text) => events.push(text),
    speech: { transcript: async () => final },
  };
  const e = new EarlyActions(c, () => true);
  const say = async (s) => {
    e.partial(s);
    e.partial(s);
    await tick();
  };
  const finish = async (s) => {
    final = s;
    await e.deliver("raw", {}, () => events.push("normal"));
  };
  return { c, e, events, say, finish };
}
test("Arabic stable completed commands only, preserving the last instruction", async () => {
  const { events, say, finish } = harness();
  await say("افتح كروم وبعدين انزل");
  await say("افتح كروم وبعدين انزل تحت وبعد كده اقرأ");
  assert.deepEqual(events, ["chrome", 600]);
  await finish("افتح كروم وبعدين انزل تحت وبعد كده اقرأ العنوان");
  assert.deepEqual(events, ["chrome", 600, "اقرأ العنوان"]);
});
test("never dispatch typing, send, clicks, negated or quoted instructions on previews", async () => {
  for (const phrase of [
    "open chrome",
    "send email then continue",
    "click ok then more",
    "اكتب افتح كروم وبعدين اخرج",
    "افتح كروم وبعدين لا",
    "don't open chrome then wait",
  ]) {
    const { say, events } = harness();
    await say(phrase);
    assert.deepEqual(events, []);
  }
});
test("changing or stopping before the second reading suppresses the old prefix", async () => {
  const { e, events, finish } = harness();
  e.partial("scroll down then read");
  e.partial("scroll up then read");
  e.partial("stop");
  await finish("stop");
  assert.match(events[0], /^Paused/);
  assert.equal(events.length, 1);
});
test("correction runs only its replacement and stop never repeats a completed action", async () => {
  const { events, say, finish } = harness();
  await say("افتح كروم وبعدين انزل");
  await say("افتح كروم وبعدين لا قصدي اطلع فوق");
  await finish("افتح كروم وبعدين لا قصدي اطلع فوق");
  assert.deepEqual(events, ["chrome", -600, "Done"]);
});
test("reset invalidates the final transcript and queued input", async () => {
  const { e, events, c, say, finish } = harness();
  await say("open chrome then read");
  const late = Promise.withResolvers();
  c.speech.transcript = () => late.promise;
  const task = finish("open chrome then read");
  e.reset();
  late.resolve("open chrome then read");
  await task;
  assert.deepEqual(events, ["chrome"]);
});
test("stop while an action is pending cancels the active desktop batch", async () => {
  const { e, c, events, say, finish } = harness();
  const p = Promise.withResolvers();
  c.act = () => p.promise;
  await say("open chrome then scroll down");
  e.partial("open chrome then stop");
  p.resolve();
  await finish("open chrome then stop");
  assert.equal(events.shift(), "cancel");
  assert.match(events.at(-1), /^Paused/);
});
test("PCM dispatch before end of speech without replay", async (t) => {
  const { c, events } = harness();
  let block = 0,
    first = 0;
  const speech = (c.speech = new Speech(
    () => {},
    () => events.push("raw"),
    () => {},
    16000,
  ));
  speech.fast = true;
  speech.useLocalTranscription(
    async () => "open chrome then read the title",
    () => {},
    () => false,
  );
  speech.early = new EarlyActions(c, () => true);
  for (block = 1; block <= 100; block++) {
    speech.push(Buffer.alloc(640, 20));
    await tick();
    if (!first && events.length) first = block;
  }
  assert.ok(first && first < 100);
  assert.deepEqual(events, ["chrome"]);
  for (let i = 0; i < 65; i++) {
    speech.push(Buffer.alloc(640));
    await tick();
  }
  assert.deepEqual(events, ["chrome", "read the title"]);
  t.diagnostic(
    "Synthetic 2000 ms utterance, first dispatch at " +
      first * 20 +
      " ms, mocked ASR",
  );
});
test("an unverified launch prevents further early actions and final replay", async () => {
  const { c, say, events, finish } = harness();
  c.earlyFeedback = () => false;
  await say("open chrome then scroll down");
  await say("open chrome then scroll down then read");
  await finish("open chrome then scroll down then read");
  assert.equal(events.length, 2);
  assert.equal(events[0], "chrome");
  assert.match(events[1], /^Paused/);
});
