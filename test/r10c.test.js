const test = require("node:test");
const assert = require("node:assert/strict");
const { HandsFree, parse } = require("../app/hands-free");
const { spokenStop } = require("../app/languages");
const { VoiceSession } = require("../app/voice-session");
const { VoiceTrace, metrics } = require("../app/voice-trace");
function session(extra = {}) {
  return new HandsFree(
    {
      stopWord: spokenStop,
      blocked: () => false,
      indicate() {},
      detach() {},
      offline() {},
      fail: assert.fail,
      command: assert.fail,
      ...extra,
    },
    "wake",
  );
}
test("R10C 16–18: accented wake only at a boundary, preserve mixed case and punctuation", () => {
  for (const name of [
    "يا أُوبن سكاي",
    "يَا أوبِن سكاى",
    "يا OpenSky",
    "Hey Open Sky",
  ])
    assert.equal(
      parse(name + "، افتح MyFile.PDF", true, spokenStop)?.text,
      "افتح MyFile.PDF",
    );
  for (const name of ["فيلم يا أُوبن سكاي", "OpenSkyline", "قال أوبن سكاي"])
    assert.equal(parse(name, true, spokenStop), undefined);
  const v = new VoiceSession();
  const id = v.begin();
  v.ready(id, 16000);
  for (const source of ["system", "tv", "tts", "preview"])
    assert.equal(v.accept(id, source, new ArrayBuffer(640)), false);
});
test("R10C 19–20: tail of long playback, overlapping references and immediate Stop", () => {
  let now = 0,
    stops = 0;
  const v = session({ now: () => now, stop: () => stops++ });
  v.echo.remember("س ".repeat(300) + "يا أوبن سكاي افتح كروم");
  v.accept("يا أوبن سكاي افتح كروم");
  v.echo.remember("another response");
  now = 4500;
  v.accept("يا أوبن سكاي افتح كروم");
  v.accept("وقف");
  assert.equal(stops, 1);
  assert.ok(v.armed);
  v.close();
});
test("R10C 21: correction clears both queued and late work, never repeats a confirmed step", async () => {
  const late = Promise.withResolvers(),
    events = ["confirmed"];
  const v = session({
    recognize: () => late.promise,
    interrupt: () => events.push("abort"),
    command: (text) => events.push(text),
  });
  v.activate();
  const pending = v.hear({ parts: [] });
  v.queue.push({ parts: [] });
  v.accept("لا، قصدي افتح Chrome");
  late.resolve("افتح الحاسبة");
  await pending;
  assert.deepEqual(events, ["confirmed", "abort", "افتح Chrome"]);
  assert.equal(v.queue.length, 0);
});
test("R10C 22–25: stale recovery callbacks cannot reconnect twice or rearm a closed session", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let attempts = 0;
  const network = Promise.withResolvers();
  const v = session({
    reconnect: () => {
      attempts++;
      return network.promise;
    },
  });
  v.activate();
  v.recover("network error");
  const duplicate = v.probe;
  v.online();
  duplicate();
  assert.equal(attempts, 1);
  v.close();
  network.resolve();
  await Promise.resolve();
  assert.equal(v.closed, true);
});
test("R10C: telemetry uses one clock, bounded retention and no transcript or raw source", () => {
  let time = 0;
  const trace = new VoiceTrace(() => ++time);
  for (let i = 0; i < 500; i++) trace.record(17, "mic", "clip");
  trace.record(17, "private device", "password");
  const rows = trace.snapshot();
  assert.equal(rows.length, 128);
  assert.deepEqual(rows.at(-1), {
    session: 17,
    source: "mic",
    event: "clip",
    at: 500,
  });
  assert.deepEqual(metrics([9, 1, 3], 2, 10, 1, 2), {
    p50: 3,
    p95: 9,
    max: 9,
    missRatio: 0.2,
    falsePerHour: 0.5,
  });
  assert.throws(() => metrics([], 0, 0, 0, 0));
});

test("R10C 22–23: real renderer adapter discards muted PCM and a changed device before forwarding", async () => {
  const { readFileSync } = require("node:fs");
  const { runInNewContext } = require("node:vm");
  const bar = readFileSync(require.resolve("../app/bar"), "utf8");
  const src = bar.slice(
    bar.indexOf("async function attachMicrophone("),
    bar.indexOf('$("command").onsubmit'),
  );
  for (const mode of ["group", "default", "ended", "timeout", "same"]) {
    let now = 0,
      changed,
      port;
    const sent = [];
    const settings = {
      deviceId: mode === "default" ? "default" : "earbuds",
      groupId: mode === "default" ? "" : "left",
    };
    const track = {
      readyState: "live",
      muted: false,
      getSettings: () => settings,
    };
    const sandbox = {
      AbortController,
      deviceWatch: null,
      performance: { now: () => now },
      version: 1,
      voice: true,
      audioReady: true,
      setTimeout() {},
      refresh() {},
      loudness: () => 0,
      wave: { set() {} },
      reset() {
        sandbox.version++;
      },
      navigator: {
        mediaDevices: {
          getUserMedia: async () => ({ getAudioTracks: () => [track] }),
          addEventListener: (name, fn) => {
            changed = fn;
          },
        },
      },
      AudioContext: class {
        audioWorklet = { addModule: async () => {} };
        createMediaStreamSource() {
          return { connect: () => ({ connect() {} }) };
        }
        async resume() {}
      },
      AudioWorkletNode: class {
        constructor() {
          this.port = port = {};
        }
      },
      sky: { send: (name, ...args) => sent.push([name, ...args]) },
    };
    const start = runInNewContext(src + "\nattachMicrophone", sandbox);
    await start({ hands: true, rate: 16000, captureId: 7 }, 1);
    const send = () => port.onmessage({ data: new ArrayBuffer(640) });
    if (mode === "default") changed();
    else if (mode === "group") settings.groupId = "other";
    else if (mode === "ended") track.readyState = "ended";
    else {
      track.muted = true;
      track.onmute();
      track.onmute();
      send();
      assert.deepEqual(sent, [["next", "voice-stall", 7]]);
      now = mode === "same" ? 100 : 12000;
      track.muted = false;
      track.onunmute();
    }
    send();
    assert.equal(sent.at(-1)[0], mode === "same" ? "audio" : "stop");
    if (mode !== "same")
      assert.equal(
        sent.some((e) => e[0] === "audio"),
        false,
      );
  }
});
test("R10C 24: lock and suspend retire capture during startup and after wake", () => {
  const power = new (require("node:events").EventEmitter)();
  const voice = new VoiceSession();
  const { watchVoicePower } = require("../app/voice-trace");
  let stops = 0;
  watchVoicePower(
    power,
    () => voice.state !== "off",
    () => {
      stops++;
      voice.stop();
    },
  );
  for (const event of ["lock-screen", "suspend"]) {
    const id = voice.begin();
    if (event === "suspend") voice.ready(id, 16000);
    power.emit(event);
    power.emit(event);
    assert.equal(voice.ready(id, 16000), false);
    assert.equal(voice.accept(id, "mic", new ArrayBuffer(640)), false);
  }
  assert.equal(stops, 2);
});
