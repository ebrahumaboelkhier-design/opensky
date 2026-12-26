const test = require("node:test");
const assert = require("node:assert/strict");
const { setImmediate: tick } = require("node:timers/promises");
const { FastCommands, question } = require("../app/fast-voice");
const { Speech } = require("../app/speech");
const { complete } = require("../app/complete");
const LocalVision = require("../app/local-vision");
const Live = require("../app/realtime");
const { EventEmitter } = require("node:events");
const loud = Buffer.alloc(640, 20),
  quiet = Buffer.alloc(640);
async function delay(fast, text, blocks = 20) {
  let submitted = false;
  const shortcuts = new FastCommands();
  const speech = new Speech(
    () => {},
    () => {
      submitted = true;
    },
    undefined,
    16000,
  );
  if (text)
    speech.useLocalTranscription(
      async () => text,
      undefined,
      (s) => complete(s, shortcuts, "auto"),
    );
  speech.fast = fast;
  speech.quickScroll = (s) => shortcuts.peek(s)?.action === "scroll";
  for (let i = 0; i < blocks; i++)
    speech.push(blocks > 150 && i % 12 === 11 ? quiet : loud);
  assert.equal(submitted, false);
  for (let i = 1; i <= 60; i++) {
    speech.push(quiet);
    await tick();
    if (submitted) return i * 20;
  }
  return Infinity;
}
test("synthetic PCM: measure silence until dispatch, excluding network and inference", async () => {
  for (const [text, blocks, base, fast] of [
    ["scroll down", 20, 260, 160],
    ["إيه ده؟", 20, 1200, 520],
    ["type a long sentence", 20, 1200, 1200],
    [null, 20, 1200, 760],
    [null, 165, 1200, 1200],
  ]) {
    assert.equal(await delay(false, text, blocks), base);
    assert.equal(await delay(true, text, blocks), fast);
  }
});
test("only exact Egyptian navigation phrases resolve locally", () => {
  const c = new FastCommands();
  assert.deepEqual(c.peek("اِنزل تحت.", "ar"), { action: "scroll", dy: 600 });
  assert.deepEqual(c.peek("اطلع شوية"), { action: "scroll", dy: -200 });
  for (const s of [
    "انزل تحت بس استنى",
    "متنزلش",
    "اكتب انزل تحت",
    "اطلع فوق واضغط",
  ])
    assert.equal(c.peek(s), undefined);
  assert.equal(question("اكتب إيه ده"), false);
});
test("resuming speech cancels an early guess, even after Whisper returns late", async () => {
  const held = Promise.withResolvers();
  let count = 0;
  const s = new Speech(
    () => {},
    () => count++,
    null,
    16000,
  );
  s.fast = true;
  s.quickScroll = () => true;
  s.useLocalTranscription(
    () => held.promise,
    undefined,
    () => true,
  );
  for (let i = 0; i < 18; i++) s.push(loud);
  for (let i = 0; i < 6; i++) s.push(quiet);
  const signal = s.pending.controller.signal;
  for (let i = 0; i < 10; i++) s.push(loud);
  held.resolve("scroll down");
  await tick();
  assert.equal(signal.aborted, true);
  assert.equal(count, 0);
  s.reset();
});
function offline(provider = "here") {
  const events = [];
  const client = new LocalVision(
    null,
    {
      provider,
      fastVoice: true,
      server: async () => events.push("warm"),
      arm() {},
      cancel() {},
      status() {},
      partial() {},
      frame: assert.fail,
      act: assert.fail,
      error: assert.fail,
    },
    assert.fail,
  );
  client.speech.fast = true;
  client.speech.recognize = async () => "إيه ده؟";
  client.sort = async (text, signal) => {
    events.push("sort");
    return "answer";
  };
  client.look = async (text) => events.push(text);
  return { client, events };
}
test("on-device classification overlaps speech but no frame or action occurs before the final text", async () => {
  const { client, events } = offline();
  for (let i = 0; i < 20; i++) client.audio(loud);
  await tick();
  assert.deepEqual(events, ["warm", "sort"]);
  for (let i = 0; i < 26; i++) {
    client.audio(quiet);
    await tick();
  }
  assert.deepEqual(events, ["warm", "sort", "إيه ده؟"]);
  client.close();
});
test("a correction discards the plan, other endpoints never get previews", async () => {
  const { client } = offline();
  client.planQuestion("what is this");
  const old = client.plan.controller.signal;
  client.planQuestion("what is this about");
  assert.ok(old.aborted);
  client.close();
  const other = offline("studio");
  for (let i = 0; i < 20; i++) other.client.audio(loud);
  await tick();
  assert.deepEqual(other.events, []);
  other.client.close();
});
test("Egyptian scroll reaches the local action path once, with no model or frame", async () => {
  const { client, events } = offline("studio");
  client.shortcuts = new FastCommands();
  client.speech.quickScroll = (s) =>
    client.shortcuts.peek(s)?.action === "scroll";
  client.speech.recognize = async () => "انزل تحت";
  client.act = async (steps, local) => {
    assert.equal(local, true);
    events.push(steps[0].dy);
  };
  client.done = () => {};
  for (let i = 0; i < 18; i++) client.audio(loud);
  await tick();
  assert.deepEqual(events, []);
  for (let i = 0; i < 65; i++) {
    client.audio(quiet);
    await tick();
  }
  assert.deepEqual(events, [600]);
  client.close();
});
test("Realtime fast mode asks for a shorter pause without enabling automatic responses", () => {
  class Socket extends EventEmitter {
    send(msg) {
      this.msg = JSON.parse(msg);
    }
    close() {}
  }
  for (const fastVoice of [false, true]) {
    const bot = new Live("test", { fastVoice }, Socket);
    bot.ws.emit("open");
    const vad = bot.ws.msg.session.audio.input.turn_detection;
    assert.equal(vad.silence_duration_ms, fastVoice ? 220 : 270);
    assert.equal(vad.create_response, false);
    bot.close();
  }
});
