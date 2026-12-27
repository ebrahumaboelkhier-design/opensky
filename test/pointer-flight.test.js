const test = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { PointerFlight } = require("../app/pointer-flight");
const { Pointer } = require("../app/pointer");

function fixture() {
  const gate = new PointerFlight(),
    sender = Object.assign(new EventEmitter(), { mainFrame: {} });
  const event = { sender, senderFrame: sender.mainFrame },
    stop = new AbortController();
  const sent = [];
  const start = (timeout) =>
    gate.wait(sender, stop.signal, (id) => sent.push(id), timeout);
  return { gate, sender, event, stop, sent, start };
}

test("R10B only a current overlay/main frame receipt releases a flight", async () => {
  const { gate, event, sender, sent, start } = fixture();
  const one = start();
  const two = start();
  await assert.rejects(one, /Paused/);
  gate.arrive(event, sent[0]);
  gate.arrive({ ...event, sender: {} }, sent[1]);
  gate.arrive({ ...event, senderFrame: {} }, sent[1]);
  assert.ok(gate.pending);
  gate.arrive(event, sent[1]);
  await two;
  gate.arrive(event, sent[1]);
  assert.equal(gate.pending, null);
  assert.equal(sender.listenerCount("destroyed"), 0);
});
for (const cause of [
  "stop",
  "timeout",
  "destroyed",
  "render-process-gone",
  "clear",
])
  test("R10B blocks input on " + cause, async () => {
    const { gate, event, sender, stop, start, sent } = fixture();
    let clicks = 0;
    const result = start(cause === "timeout" ? 10 : 1800).then(() => clicks++);
    if (cause === "stop") stop.abort();
    else if (cause === "clear") gate.cancel();
    else if (cause !== "timeout") sender.emit(cause);
    await assert.rejects(result);
    gate.arrive(event, sent[0]);
    assert.equal(clicks, 0);
    assert.equal(gate.pending, null);
    assert.equal(sender.listenerCount("render-process-gone"), 0);
  });
test("R10B moving the borrowed pointer aborts without corrective click", async () => {
  let pos = { x: 0, y: 0 },
    inputs = 0;
  const pointer = new Pointer({
    driver: { move: (p) => (pos = p) },
    cursor: () => pos,
    delay: async () => (pos = { x: 52, y: 50 }),
  });
  await assert.rejects(
    pointer.borrow(
      { x: 50, y: 50 },
      async () => {},
      () => inputs++,
      15,
      true,
    ),
    /took control/,
  );
  assert.equal(inputs, 0);
});
