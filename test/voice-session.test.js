const test = require("node:test");
const assert = require("node:assert/strict");
const { VoiceSession } = require("../app/voice-session");
const { CustomGateway } = require("../app/vercel");
const { createServer } = require("node:http");
const { once } = require("node:events");

test("wake is local, discards trigger PCM and needs explicit host activation", () => {
  let calls = 0;
  const events = [];
  const v = new VoiceSession({
    detector: {
      detect(block, rate) {
        calls++;
        assert.equal(rate, 16000);
        return block[0] === 123;
      },
    },
    now: () => 42,
    onEvent: (e) => events.push(e),
  });
  const id = v.begin();
  assert.ok(v.ready(id, 16000, true));
  const data = new ArrayBuffer(640);
  for (const source of ["system", "tts", "preview", "model"])
    assert.equal(v.accept(id, source, data), false);
  assert.equal(calls, 0);
  assert.equal(v.accept(id, "mic", data), false);
  assert.equal(v.state, "armed");
  new Int16Array(data)[0] = 123;
  assert.equal(v.accept(id, "mic", data), false);
  assert.equal(v.wake(id), undefined);
  const next = v.generation;
  assert.equal(v.accept(next, "mic", data), false);
  assert.ok(v.ready(next, 16000));
  assert.equal(v.accept(id, "mic", data), false);
  assert.ok(v.accept(next, "mic", new ArrayBuffer(640)));
  v.stop();
  assert.equal(v.accept(next, "mic", data), false);
  assert.deepEqual(
    events.map((e) => e.state),
    ["starting", "armed", "starting", "active", "off"],
  );
  assert.ok(events.every((e) => Object.keys(e).length === 3 && e.at === 42));
});
test("manual trigger wins once; stop invalidates pending wake and late PCM", () => {
  const v = new VoiceSession({ detector: { detect: assert.fail } });
  const id = v.begin();
  v.ready(id, 24000, true);
  const next = v.wake(id);
  assert.equal(v.wake(id), undefined);
  v.stop();
  assert.equal(v.ready(next, 24000), false);
  assert.equal(v.accept(id, "mic", new ArrayBuffer(960)), false);
});
test("missing detector, malformed sample rates and detector failure fail closed", () => {
  const v = new VoiceSession({
    detector: {
      detect() {
        throw Error("broken");
      },
    },
  });
  assert.equal(v.ready(v.begin(), 0), false);
  const id = v.begin();
  v.ready(id, 16000, true);
  assert.equal(v.accept(id, "mic", new ArrayBuffer(640)), false);
  assert.equal(v.state, "off");
  const bare = new VoiceSession();
  assert.equal(bare.ready(bare.begin(), 16000, true), false);
});
test("untrusted partial or async detections cannot trigger a wake", () => {
  for (const output of [0.99, "yes", Promise.resolve(true), {}, false]) {
    const v = new VoiceSession({ detector: { detect: () => output } });
    const id = v.begin();
    v.ready(id, 16000, true);
    v.accept(id, "mic", new ArrayBuffer(640));
    assert.equal(v.state, "armed");
    v.stop();
  }
});
test(
  "one gateway client survives two HTTP turns with a new connection each time",
  { timeout: 5000 },
  async (t) => {
    const sockets = new Set(),
      answers = [];
    const server = createServer((req, res) => {
      sockets.add(req.socket);
      req.resume();
      res.writeHead(200, {
        "content-type": "application/json",
        connection: "close",
      });
      res.end(
        JSON.stringify({
          choices: [{ message: { content: "Result " + sockets.size } }],
        }),
      );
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
      act: assert.fail,
      frame: async () => "data:image/jpeg;base64,YQ==",
      done: (s) => answers.push(s),
      error: assert.fail,
    });
    await client.ask("Check the screen");
    await client.ask("Check the screen again");
    assert.deepEqual(answers, ["Result 1", "Result 2"]);
    client.close();
  },
);
