// Isolated, deterministic canvas. No desktop, audio device, or endpoint.
const { app, BrowserWindow } = require("electron");
const fs = require("node:fs");
const assert = require("node:assert/strict");
async function bench() {
  const source = document.createElement("canvas");
  source.width = source.videoWidth = 1440;
  source.height = source.videoHeight = 810;
  const ctx = source.getContext("2d");
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, 1440, 810);
  ctx.font = "16px sans-serif";
  ctx.fillStyle = "#24243a";
  for (let y = 18; y < 810; y += 24)
    for (let x = 8; x < 1440; x += 240)
      ctx.fillText("Opensky · sample " + y, x, y);
  const stream = new MotionStream(source, false);
  const base = document.createElement("canvas");
  const timings = { baseline: [], still: [], change: [], warm: [] };
  let id = 0,
    full,
    part;
  function measure(name, fn) {
    const start = performance.now();
    const result = fn();
    timings[name].push(performance.now() - start);
    return result;
  }
  function read() {
    return stream.read({ previous: id, id: ++id }, Date.now());
  }
  read();
  for (let i = 0; i < 55; i++) {
    measure("baseline", () =>
      drawScreen(base, source, { x: 0, y: 0, width: 1440, height: 810 }),
    );
    const unchanged = measure("still", read);
    if (unchanged.detail) throw Error("Unexpected change");
    ctx.fillStyle = i % 2 ? "blue" : "green";
    ctx.fillRect(512, 400, 128, 42);
    const sample = measure("change", read);
    if (!sample.detail) throw Error("No patch");
    full = sample.image.length;
    part = sample.detail.image.length;
    ctx.fillStyle = i % 2 ? "red" : "black";
    ctx.fillRect(512, 400, 128, 42);
    stream.sample(Date.now());
    measure("warm", read);
  }
  ctx.fillRect(0, 0, 1440, 810);
  if (read().detail) throw Error("Expected full view");
  stream.close();
  const result = { full, part };
  for (const [key, values] of Object.entries(timings)) {
    const sorted = values.slice(5).sort((a, b) => a - b);
    result[key] = [sorted[24], sorted[47]].map((n) => +n.toFixed(2));
  }
  return result;
}
app.whenReady().then(async () => {
  try {
    const w = new BrowserWindow({
      show: false,
      webPreferences: { sandbox: true },
    });
    await w.loadURL("about:blank");
    const code = ["screen-sample", "motion"]
      .map((name) => fs.readFileSync(require.resolve("../app/" + name), "utf8"))
      .join("\n");
    const result = await w.webContents.executeJavaScript(
      "(()=>{" + code + "\nreturn (" + bench.toString() + ")()})()",
    );
    assert.ok(result.part < result.full);
    console.log(JSON.stringify(result));
    app.exit(0);
  } catch (error) {
    console.error(error);
    app.exit(1);
  }
});
