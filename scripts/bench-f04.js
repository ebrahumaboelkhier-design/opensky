// Synthetic waits only. No model, network or desktop access.
const { setTimeout: delay } = require("node:timers/promises");
const { TaskEngine } = require("../app/task-engine");
const assert = require("node:assert/strict");
async function bench() {
  const e = new TaskEngine(),
    samples = { serial: [], parallel: [], abort: [] };
  const read = () => delay(8, true);
  for (let n = 0; n < 50; n++) {
    for (const mode of n % 2
      ? ["parallel", "serial"]
      : ["serial", "parallel"]) {
      const start = performance.now();
      if (mode === "serial") {
        assert.ok(await read());
        assert.ok(await read());
      } else
        assert.equal(
          (
            await e.graph(
              [0, 1].map((id) => ({
                id,
                run: read,
                verify: (x) => x === true,
              })),
            )
          ).size,
          2,
        );
      samples[mode].push(performance.now() - start);
    }
    const c = new AbortController();
    const task = e.schedule((signal) => delay(100, null, { signal }), {
      signal: c.signal,
    });
    const start = performance.now();
    c.abort();
    await assert.rejects(task, { name: "AbortError" });
    samples.abort.push(performance.now() - start);
  }
  for (const [mode, v] of Object.entries(samples)) {
    v.sort((a, b) => a - b);
    console.log(mode, {
      n: v.length,
      medianMs: (v[24] + v[25]) / 2,
      p95Ms: v[47],
    });
  }
}
bench().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
