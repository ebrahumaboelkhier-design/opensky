const test = require("node:test"),
  assert = require("node:assert/strict");
const { motionRect, MotionStream } = require("../app/motion");
const {
  capabilities,
  effortPayload,
  localOmni,
  previewClip,
} = require("../app/f02");
const { View } = require("../app/zoom");
const { wave } = require("../app/speech");
const { CustomGateway } = require("../app/vercel");
const full = "data:image/jpeg;base64,AAAA",
  crop = "data:image/jpeg;base64,BBBB";
test("single-pixel edits, distant changes, unchanged frames and bounds", () => {
  const a = new Uint32Array(1000 * 600),
    b = a.slice();
  assert.equal(motionRect(a, b, 1000, 600), null);
  b[b.length - 1] = 1;
  assert.deepEqual(motionRect(a, b, 1000, 600), {
    x: 935,
    y: 551,
    width: 65,
    height: 49,
  });
  b[0] = 1;
  assert.equal(motionRect(a, b, 1000, 600), undefined);
});
test("only an adjacent frame of this turn can zoom and use crop coordinates", async () => {
  let id = 0;
  const view = new View({
    zoom: assert.fail,
    frame: async () => {
      id++;
      return full;
    },
    packet: () => ({
      id,
      previous: id - 1,
      bounds: { width: 1000, height: 1000 },
      detail: { image: crop, region: { x: 100, y: 300, w: 200, h: 200 } },
    }),
    observe: () => "controls",
  });
  const read = () => view.read(() => true);
  assert.equal((await read()).image, full);
  const shot = await read();
  assert.equal(shot.image, crop);
  assert.equal(shot.hint, "");
  const click = { action: "click", x: 500, y: 500, effect: "none" };
  const step = view.resolve([click]).steps[0];
  assert.equal(step.x, 200);
  assert.equal(step.y, 400);
  assert.throws(() => view.resolve([{ ...click, x: 1000 }]));
  assert.equal((await read()).image, full);
  id++;
  assert.equal((await read()).image, full);
});
test("capture retains bounded PCM, clears on stop and never replays an old clip", () => {
  const t = new MotionStream({}, true, () => ({ width: 12, height: 12 }));
  t.sample = () => ({ image: full, pixels: [] });
  for (let i = 0; i < 300; i++) t.push(new ArrayBuffer(640), i * 20);
  assert.equal(t.sound.length, 200);
  const arg = { id: 3, clip: { ms: 500, end: 6000 } };
  assert.equal(t.read(arg, 6100).sound.length, 25);
  assert.deepEqual(t.read(arg, 6200).sound, []);
  t.close();
  t.push(new ArrayBuffer(640), 6300);
  assert.equal(t.sound.length, 0);
});
test("provider levels respect declared options and never assume max", () => {
  assert.deepEqual(capabilities("chatgpt", "x", {}, ["low", "xhigh"]), {
    low: "low",
    max: "xhigh",
  });
  assert.deepEqual(capabilities("custom", "x"), {});
  assert.deepEqual(
    capabilities("ollama", "x", { ollama: { x: ["none", "medium"] } }),
    { none: "none", medium: "medium" },
  );
  assert.deepEqual(effortPayload({}, "deepseek", "none"), {
    thinking: { type: "disabled" },
  });
  assert.deepEqual(effortPayload({}, "deepseek", "max"), {
    thinking: { type: "enabled" },
    reasoning_effort: "max",
  });
  assert.deepEqual(effortPayload({}, "openai", "high"), {
    reasoning: { effort: "high" },
  });
  assert.equal(
    effortPayload({ options: { num_predict: 80 } }, "ollama", "medium").options
      .num_predict,
    2048,
  );
  assert.deepEqual(effortPayload({}, "custom"), {});
});
test("omni only activates on explicit local addresses", () => {
  for (const root of ["http://127.0.0.1:8080/v1", "http://[::1]:1234"])
    assert.equal(localOmni(true, "custom", root), true);
  for (const root of [
    "https://example.com",
    "http://192.168.1.1",
    "https://127.0.0.1.example.com",
  ])
    assert.equal(localOmni(true, "custom", root), false);
  assert.equal(localOmni(true, "openai", "http://127.0.0.1"), false);
});
function gateway(systemAudio, reply) {
  const packets = [],
    done = [],
    errors = [];
  const bot = new CustomGateway(
    "",
    {
      baseUrl: "http://127.0.0.1:8080/v1",
      model: "mock",
      provider: "custom",
      omni: true,
      systemAudio,
      arm() {},
      status() {},
      cancel() {},
      preferences: "",
      frame: async () => full,
      packet: () => ({
        frames: [{ ms: 125, url: crop }],
        sound: [new ArrayBuffer(640)],
      }),
      done: (t) => done.push(t),
      error: (t) => errors.push(t),
      act: assert.fail,
    },
    async (url, options) => {
      packets.push(JSON.parse(options.body));
      return Response.json({ choices: [{ message: reply }] });
    },
  );
  bot.speech.recognize = null;
  return { bot, packets, errors, done };
}
test("local API receives mic, selected history, distinct system WAV and fresh screen", async () => {
  const { bot, packets, errors, done } = gateway(true, { content: "sample" });
  await bot.ask(null, wave(Buffer.alloc(32000), 16000));
  assert.deepEqual(errors, []);
  assert.deepEqual(done, ["sample"]);
  const body = packets[0];
  assert.equal(body.tools, undefined);
  const parts = body.messages.at(-1).content;
  assert.deepEqual(
    parts.filter((p) => p.image_url).map((p) => p.image_url.url),
    [crop, full],
  );
  assert.deepEqual(
    parts
      .filter((p) => p.input_audio)
      .map((p) => Buffer.from(p.input_audio.data, "base64").length),
    [32044, 684],
  );
  assert.ok(!JSON.stringify(bot.history).includes("base64"));
});
test("unsolicited tool from system sound cannot act", async () => {
  const { bot, errors } = gateway(true, { tool_calls: [{ id: "1" }] });
  await bot.ask(null, wave(Buffer.alloc(32000), 16000));
  assert.match(errors[0], /read only/);
});
test("live observations have no tools, stop cancels late answers", async () => {
  const { bot, packets } = gateway(false, { content: "test" });
  bot.speech.active = true;
  bot.omniPreview = async () => ({ image: full });
  const answers = [];
  bot.partial = (t) => answers.push(t);
  await previewClip(bot, Buffer.alloc(32000), new AbortController().signal);
  assert.deepEqual(answers, ["≈ test"]);
  assert.equal(packets[0].tools, undefined);
  const c = new AbortController();
  const late = previewClip(bot, Buffer.alloc(32000), c.signal);
  c.abort();
  await late;
  assert.equal(packets.length, 1);
});
test("Ollama metadata handles toggles, named levels and unsupported models", () => {
  assert.deepEqual(capabilities("ollama", "x", {}, [false, true]), {
    none: "none",
    on: true,
  });
  assert.deepEqual(capabilities("ollama", "x", {}, ["medium", "high"]), {
    medium: "medium",
    high: "high",
  });
  assert.deepEqual(capabilities("ollama", "x", {}, [false]), {});
});
test("real loopback HTTP preview while talking and final mic turn with tools", async (t) => {
  const http = require("node:http");
  const calls = [];
  const server = http.createServer(async (req, res) => {
    const bytes = [];
    for await (const part of req) bytes.push(part);
    calls.push({ url: req.url, body: JSON.parse(Buffer.concat(bytes)) });
    res.setHeader("Content-Type", "application/json");
    res.end(
      JSON.stringify({
        choices: [{ message: { role: "assistant", content: "ok" } }],
      }),
    );
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  const partial = Promise.withResolvers(),
    final = Promise.withResolvers();
  const bot = new CustomGateway("", {
    baseUrl: "http://127.0.0.1:" + server.address().port + "/v1",
    model: "sample",
    omni: true,
    provider: "custom",
    preview: assert.fail,
    omniPreview: async () => ({ image: crop }),
    preferences: "",
    arm() {},
    status() {},
    cancel() {},
    prepare() {},
    partial: partial.resolve,
    frame: async () => full,
    act: assert.fail,
    done: final.resolve,
    error: final.reject,
  });
  bot.speech.recognize = bot.speech.onPartial = null;
  bot.speech.pauseBlocks = 38;
  for (let i = 0; i < 55; i++) bot.audio(Buffer.alloc(640, 20));
  assert.equal(await partial.promise, "≈ ok");
  for (let i = 0; i < 42; i++) bot.audio(Buffer.alloc(640));
  assert.equal(await final.promise, "ok");
  assert.equal(calls.length, 2);
  assert.equal(calls[0].url, "/v1/chat/completions");
  assert.equal(calls[0].body.tools, undefined);
  assert.ok(calls[1].body.tools.length);
  bot.close();
});
test("R5: read-only Omni does not expose tools on a wake transcript without audio", async () => {
  const { bot, packets } = gateway(false, { content: "answer" });
  bot.handsOmni = bot.omniReadOnly = true;
  await bot.ask("describe this screen");
  assert.equal(packets.length, 1);
  assert.equal(packets[0].tools, undefined);
  assert.ok(!JSON.stringify(packets[0]).includes("input_audio"));
  bot.close();
});
test("R6: interrupted local Omni HTTP reply cannot run tools or enter history", async () => {
  const { bot, done, errors } = gateway(false, {});
  const sent = Promise.withResolvers(),
    finish = Promise.withResolvers();
  bot.request = async (_, options) => {
    sent.resolve(options);
    return finish.promise;
  };
  const task = bot.ask(null, wave(Buffer.alloc(32000), 16000));
  const { signal, body } = await sent.promise;
  assert.match(body, /input_audio/);
  assert.match(body, /image_url/);
  bot.interrupt();
  assert.equal(signal.aborted, true);
  finish.resolve(
    Response.json({
      choices: [
        {
          message: {
            content: "stale",
            tool_calls: [
              {
                id: "tool",
                function: { name: "desktop", arguments: '{"steps":[]}' },
              },
            ],
          },
        },
      ],
    }),
  );
  await task;
  assert.deepEqual(done, []);
  assert.deepEqual(errors, []);
  assert.ok(!JSON.stringify(bot.history).includes("stale"));
  bot.close();
});
test("R7 local Omni includes enabled context alongside microphone input once", async () => {
  const { bot, packets, errors } = gateway(false, { content: "sample" });
  await bot.ask(
    "question",
    wave(Buffer.alloc(32000), 16000),
    undefined,
    "Saved chat excerpts",
  );
  assert.deepEqual(errors, []);
  const parts = packets[0].messages.at(-1).content;
  assert.equal(parts.filter((p) => p.text === "Saved chat excerpts").length, 1);
  assert.ok(parts.some((p) => p.input_audio));
  assert.ok(!JSON.stringify(bot.history).includes("Saved chat excerpts"));
});
