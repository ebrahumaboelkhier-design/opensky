// Render the real overlay on an isolated desktop. Never drive the OS pointer.
const { app, BrowserWindow, ipcMain } = require("electron");
const assert = require("node:assert/strict");
const { PointerFlight } = require("../app/pointer-flight");
const { setTimeout: wait } = require("node:timers/promises");
const { testProfile } = require("../app/r10-profile");
testProfile(app, ["--r10-test"]);
app.on("window-all-closed", () => {});
app
  .whenReady()
  .then(async () => {
    const window = new BrowserWindow({
      width: 800,
      height: 600,
      show: false,
      webPreferences: {
        sandbox: true,
        contextIsolation: true,
        backgroundThrottling: false,
        preload: require.resolve("../app/preload.js"),
      },
    });
    const wc = window.webContents;
    const replies = [],
      gate = new PointerFlight();
    ipcMain.on("pointer-arrived", (e, id) => {
      replies.push(id);
      gate.arrive(e, id);
    });
    await window.loadFile(require.resolve("../app/overlay.html"));
    window.showInactive();
    window.setContentSize(800, 600);
    await wait(180);
    const read = (code) => wc.executeJavaScript(code);
    const reduced = await read(
      'matchMedia("(prefers-reduced-motion: reduce)").matches',
    );
    const send = (x, y, slow = false) =>
      gate.wait(wc, new AbortController().signal, (id) =>
        wc.send("mark", { action: "pointer", id, x, y, slow }),
      );
    assert.ok(await read("innerWidth > 300 && innerHeight > 300"));
    if (process.argv.includes("--force-prefers-reduced-motion"))
      assert.ok(reduced);
    if (process.argv.includes("--check-scaling")) {
      assert.ok(!reduced);
      const pixels = (x, y) =>
        gate.wait(wc, new AbortController().signal, (id) =>
          wc.send("mark", { action: "pointer", id, slow: true }, { x, y }),
        );
      const size = await read("[innerWidth,innerHeight,devicePixelRatio]");
      const right = Math.floor(size[0] * size[2]) - 1,
        bottom = Math.floor(size[1] * size[2]) - 1;
      assert.equal(size[2], 1.5);
      for (const [x, y] of [
        [0, 0],
        [right, 0],
        [0, bottom],
        [right, bottom],
      ]) {
        await pixels(x, y);
        const diff = await read(
          `(()=>{const m=new DOMMatrix(getComputedStyle(peak).transform);return Math.hypot(m.m41*devicePixelRatio-${x},m.m42*devicePixelRatio-${y})})()`,
        );
        assert.ok(diff < 0.1, String(diff));
      }
      console.log("corners ok");
      const moving = pixels(2, 2);
      await wait(80);
      // Freeze just before arrival so a busy runner cannot race the test.
      assert.equal(
        await read(
          "(()=>{flight.pause();flight.currentTime=flight.effect.getTiming().duration-30;return flight.playState})()",
        ),
        "paused",
      );
      wc.send("clear");
      gate.cancel();
      await assert.rejects(moving);
      await wait(170);
      assert.deepEqual(replies, [1, 2, 3, 4]);
      console.log("late stop ok");
      const resize = send(800, 750, true);
      await wait(100);
      window.setContentSize(530, 390);
      await assert.rejects(resize);
      console.log("resize ok");
      const die = send(300, 300, true);
      await wait(70);
      window.destroy();
      await assert.rejects(die);
      console.log("close ok");
      return app.exit(0);
    }
    const start = performance.now();
    await send(100, 100);
    const elapsed = performance.now() - start;
    if (!reduced) {
      const a = send(900, 900, true);
      await wait(80);
      const b = send(500, 400);
      await assert.rejects(a);
      await b;
      assert.deepEqual(replies, [1, 3]);
    } else await send(500, 400);
    assert.ok(
      await read(
        '(()=>{const m=new DOMMatrix(getComputedStyle(document.querySelector(".pointer")).transform);return Math.abs(m.m41-innerWidth*.5)<.1&&Math.abs(m.m42-innerHeight*.4)<.1})()',
      ),
    );
    assert.ok(await read("arc({x:0,y:0},{x:300,y:0}).some(p=>p.y!==0)"));
    await send(999, 999);
    if (!reduced) {
      const last = send(1, 1, true);
      await wait(40);
      wc.send("clear");
      gate.cancel();
      await assert.rejects(last);
      await wait(1050);
      assert.ok(!replies.includes(5));
      assert.equal(
        await read('document.querySelectorAll(".pointer").length'),
        0,
      );
    }
    const times = [];
    for (let i = 0; i < 30; i++) {
      const x = (i * 337) % 1000,
        y = (997 * i) % 1000;
      const before = performance.now();
      await send(x, y);
      times.push(Math.round(performance.now() - before));
      assert.ok(
        await read(
          `(()=>{const m=new DOMMatrix(getComputedStyle(peak).transform);return Math.hypot(m.m41-innerWidth*${x}/1000,m.m42-innerHeight*${y}/1000)<.1})()`,
        ),
      );
    }
    await send(773, 913);
    assert.equal(await read("flight===null"), true);
    times.sort((a, b) => a - b);
    console.log(
      JSON.stringify({
        reduced,
        firstMs: Math.round(elapsed),
        samples: times.length,
        p50: times[14],
        p95: times[28],
        max: times[29],
      }),
    );
    app.exit(0);
  })
  .catch((error) => {
    console.error(error);
    app.exit(1);
  });
