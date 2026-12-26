const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createRequire } = require("node:module");
const { compileFunction } = require("node:vm");
const { EventEmitter } = require("node:events");
const { setImmediate: tick } = require("node:timers/promises");
const { longPause } = require("../app/commands");

function loadCommand(t, Client, driver = {}, cursor, options = {}) {
  const ipcMain = new EventEmitter();
  const handles = new Map();
  ipcMain.handle = (name, fn) => handles.set(name, fn);
  if (driver.gnome) t.after(() => ipcMain.emit("stop", {}));
  // Load the real command handler with no desktop, credentials, or provider.
  function stub(name, exports) {
    const id = require.resolve(name);
    const original = require.cache[id];
    require.cache[id] = { loaded: true, exports };
    t.after(() => {
      if (original) require.cache[id] = original;
      else delete require.cache[id];
    });
  }
  const display = {
    id: 1,
    bounds: { x: 0, y: 0, width: 1000, height: 800 },
    scaleFactor: 1,
  };
  if (options.localSpeech)
    stub("../app/local-services", {
      ...require("../app/local-services"),
      ...options.localSpeech,
    });
  stub("electron", {
    ipcMain,
    nativeImage: options.nativeImage,
    desktopCapturer: options.desktopCapturer,
    app: {
      commandLine: { appendSwitch() {} },
      relaunch() {},
      exit() {},
      requestSingleInstanceLock: () => false,
      quit() {},
      on() {},
      getVersion: () => "",
      getLoginItemSettings: () => ({}),
    },
    globalShortcut: { isRegistered: () => true, unregister() {} },
    screen: {
      getCursorScreenPoint: cursor,
      getPrimaryDisplay: () => display,
      getAllDisplays: () => [display],
      getDisplayMatching: () => ({
        ...display,
        workArea: display.bounds,
        scaleFactor: options.scale?.() ?? 1,
      }),
      screenToDipRect: (_, rect) =>
        Object.fromEntries(
          Object.entries(rect).map(([key, value]) => [key, value / 2]),
        ),
      dipToScreenRect: (_, rect) => rect,
      screenToDipPoint: (point) => point,
    },
    systemPreferences: {
      isTrustedAccessibilityClient: () => true,
      getMediaAccessStatus: () => "granted",
    },
  });
  stub("../app/updates", {
    Updates: class {
      installs() {}
    },
  });
  // The fixture uses one unscaled monitor unless it provides native geometry.
  driver.cursorPixels ??= cursor;
  driver.monitorPixels ??= (rect) => rect;
  stub("../app/native", driver);
  stub("../app/linux", { linux: () => driver });
  stub("../app/controls/platform", {
    platformAccess: () => options.access ?? { close() {} },
  });
  // Never raise a real window.
  stub("../app/controls/forward-mac", {
    bringForward: options.bringForward ?? (async () => false),
  });
  if (options.approve) {
    stub("../app/controls/review", {
      approve: options.approve,
      reviewing: () => false,
      reviewCount: () => 0,
      patchMatches: (before, after) => before === after,
    });
    stub("../app/controls/front", {
      ...require("../app/controls/front"),
      frontApp: () => ({ name: "Editor", pid: 42 }),
      frontWindow: () => "editor:42",
      keepFront: () => ({ stop() {} }),
    });
  }
  if (options.frontWindow) {
    stub("../app/controls/front", {
      ...require("../app/controls/front"),
      frontWindow: options.frontWindow,
      frontApp: () => null,
    });
    stub("../app/controls/window-mac", options.macSource);
  }
  const { sharesNames } = require("../app/providers");
  stub("../app/providers", {
    sharesNames,
    credentials: () => ({}),
    listensOnOpen: () => false,
    takeProviderEnvironment: () => ({}),
    availableKey: () => "chatgpt",
    readKey: () => "",
    modelSettings: () => ({}),
    reviewLevel: () => "all",
    slots: {},
  });
  if (options.capturesOff)
    stub("../app/windows-capture", { capturesOff: options.capturesOff });
  if (options.wakeStore)
    stub("../app/save-file", {
      saveFile: (_, text) => options.wakeStore(JSON.parse(text)),
    });
  if (options.omniTest)
    stub("../app/vercel", {
      ...require("../app/vercel"),
      CustomGateway: Client,
    });
  stub("../app/codex", { Subscription: Client });
  stub("../app/gemini", { Gemini: Client });
  stub("../app/minicpm", Client);
  const main = require.resolve("../app/main");
  // A real command must come from the bar's main frame.
  const ends = new EventEmitter();
  const webContents = {
    mainFrame: {},
    send(_channel, name, data) {
      if (name === "open") webContents.opened = data;
      if (name === "release") options.release?.();
      if (name === "media" && options.media) {
        const frame = options.media(data);
        if (frame === "no answer") return;
        queueMicrotask(() =>
          ipcMain.emit(
            "result",
            { sender: webContents, senderFrame: webContents.mainFrame },
            data.id,
            frame?.error ? null : frame,
            frame?.error,
          ),
        );
      }
      if (name === "lesson") webContents.lesson = data;
      if (name === "end") {
        webContents.last = data;
        ends.emit("end", data);
      }
    },
  };
  const fakeBar = {
    options,
    webContents,
    isDestroyed: () => false,
    isFocused: () => false,
    isVisible: () => true,
    show() {},
    focus() {},
  };
  compileFunction(
    fs.readFileSync(main, "utf8") +
      `
      bar=fakeBar;
      memory=fakeBar.options.memory;
      visibility={park(){},restore(){}};
      if (!fakeBar.options.media) guard.read=async()=>"same";
      if (fakeBar.options.foreground || fakeBar.options.frontWindow) {
        config = { oneWindow:true, reviewMode:"all", shareControls:true };
        if (fakeBar.options.foreground) windowOnly.foreground = fakeBar.options.foreground;
        fakeBar.showFromShortcut = show;
        fakeBar.selection = () => windowOnly.pin;
        fakeBar.inputPixels = () => monitorPixels(shared());
        fakeBar.prepareSelection = (target)=>{candidate=target};
        fakeBar.source = ()=>new Promise(resolve=>sharing.answer(resolve));
        fakeBar.act = act;
        fakeBar.observe = (frame)=>guard.observe(frame,true);
      }
      fakeBar.take = media;
      fakeBar.release = releaseScreen;
      if (fakeBar.options.config) {
        config = fakeBar.options.config;
        guard.observe = async (_, share) => (share ? "names" : "");
        fakeBar.settings = settings;
        fakeBar.stepped = () => (acted = true);
      }
      fakeBar.uncertain = () => {
        guard.unverified = true;
        guard.reason = "scroll";
        finish("done");
      };
    `,
    ["require", "__dirname", "fakeBar", "process"],
    { filename: main },
  )(
    createRequire(main),
    path.dirname(main),
    fakeBar,
    options.platform || options.parallel || options.voiceLab
      ? Object.create(process, {
          argv: {
            value: options.voiceLab
              ? [
                  ...process.argv,
                  options.voiceFlag ?? "--voice-session-lab",
                  ...(options.flags || []),
                ]
              : options.parallel
                ? [...process.argv, "--parallel-tasks"]
                : process.argv,
          },
          platform: { value: options.platform ?? process.platform },
          env: { value: {} },
        })
      : process,
  );
  const [command] = ipcMain.listeners("command");
  const submit = (event, input, editor) =>
    command(
      { sender: webContents, senderFrame: webContents.mainFrame, ...event },
      input,
      editor,
    );
  const [next] = ipcMain.listeners("next");
  submit.last = () => webContents.last;
  submit.opened = () => webContents.opened;
  submit.diagnostics = (event) => handles.get("testAccess")(event);
  submit.permission = (action, event = {}) =>
    handles.get("permissions")(
      { sender: webContents, senderFrame: webContents.mainFrame, ...event },
      action,
    );
  const source = { sender: webContents, senderFrame: webContents.mainFrame };
  submit.lost = (id) => ipcMain.emit("stop", source, "microphone", id);
  submit.listen = () => handles.get("voice")(source);
  submit.warm = () => ipcMain.emit("warm", source);
  submit.pcm = (data, id, event = source) =>
    ipcMain.emit("audio", event, data, id);
  submit.bar = fakeBar;
  submit.lesson = () => webContents.lesson;
  submit.retry = () => next({ sender: webContents }, "retry");
  submit.next = (act) =>
    new Promise((resolve) => {
      ends.once("end", resolve);
      next({ sender: webContents }, act);
    });
  submit.stop = () => ipcMain.emit("stop", {});
  return submit;
}

test("a late typed command failure cannot stop its replacement", async (t) => {
  const attempts = [];
  const errors = [];
  let restartOnAsk = false;
  class Client {
    constructor(_, callbacks) {
      this.interrupt = callbacks.cancel;
    }
    ask() {
      if (restartOnAsk) this.interrupt();
      const attempt = Promise.withResolvers();
      attempts.push(attempt);
      return attempt.promise;
    }
    fail(message) {
      errors.push(message);
    }
  }
  const command = loadCommand(t, Client);
  const first = command({}, "Describe this picture");
  await tick();
  const second = command({}, "Describe the other picture");
  await tick();
  assert.equal(attempts.length, 2);
  attempts[0].reject(Error("stale"));
  await first;
  assert.deepEqual(errors, []);
  attempts[1].reject(Error("current"));
  await second;
  assert.deepEqual(errors, ["current"]);

  // OpenAI Realtime interrupts synchronously at the start of ask().
  restartOnAsk = true;
  const third = command({}, "Describe the last picture");
  await tick();
  attempts[2].reject(Error("current after restart"));
  await third;
  assert.deepEqual(errors, ["current", "current after restart"]);
});

// On Plasma the choice of a screen takes the keyboard. That looked like the
// person taking over, and Carry on only opened the same choice again.
for (const unsupported of [true, false])
  test(
    unsupported
      ? "a desktop that isn’t supported says so instead of pausing in a loop"
      : "a supported desktop can still carry on after a pause",
    async (t) => {
      const errors = [
        "Paused · You took control",
        "Paused · The target changed. Ask again.",
      ];
      class Client {
        async ask() {
          throw Error(errors[0]);
        }
        fail(message) {
          this.failed(message);
        }
        constructor(_, { error }) {
          this.failed = error;
        }
        close() {}
      }
      const driver = { unsupported };
      const command = loadCommand(t, Client, driver, () => ({ x: 0, y: 0 }));
      t.after(() => command.stop());
      for (; errors.length; errors.shift()) {
        await command({}, "Describe this picture");
        const { kind, notice } = command.last();
        if (unsupported) {
          assert.equal(kind, "notice");
          assert.match(notice.text, /^Use GNOME, Hyprland or an X11 session/);
          assert.equal(notice.left, undefined);
          assert.equal(notice.right.act, "dismiss");
        } else if (kind !== "paused") assert.equal(notice.right.act, "carry");
      }
    },
  );

test("a screen that doesn’t answer isn’t blamed on the AI or the internet", async (t) => {
  const { trouble } = require("../app/trouble");
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let asked = 0;
  const errors = [];
  class Client {
    constructor(_, { frame }) {
      this.frame = frame;
    }
    ask() {
      return this.frame();
    }
    fail(message) {
      errors.push(message);
    }
    close() {}
  }
  const command = loadCommand(t, Client, {}, () => ({ x: 0, y: 0 }), {
    media: () => (asked++, "no answer"),
  });
  const request = command({}, "Describe this picture");
  while (!asked) {
    await tick();
    t.mock.timers.tick(100);
  }
  t.mock.timers.tick(25000);
  await request;
  const tr = (words) => words;
  for (const connection of ["chatgpt", "google", "ollama", "custom"]) {
    const page = trouble(errors[0], { connection, platform: "darwin", tr });
    assert.equal(page.id, "other", connection);
    assert.equal(page.text, "Opensky couldn’t see the screen.");
    assert.equal(page.right.act, "retry");
  }
  command.stop();
});
test("AIs that button names don’t help never get them, whatever was saved", async (t) => {
  for (const [provider, shared] of [
    ["chatgpt", true],
    ["routerlive", true],
    ["gemini", false],
    ["minicpm", false],
  ])
    for (const shareControls of [true, false]) {
      let client;
      class Client {
        constructor(_, callbacks) {
          client = callbacks;
        }
        async ask() {}
        close() {}
      }
      const command = loadCommand(t, Client, {}, () => ({ x: 0, y: 0 }), {
        config: { provider, shareControls },
      });
      await command({}, "Describe this picture");
      const on = shared && shareControls;
      assert.equal(client.controlRefs, on, provider);
      // Opensky still reads them on this computer for its own checks.
      assert.equal(await client.observe({}), on ? "names" : "", provider);
      assert.equal(await client.observe({}, false), "", provider);
      // Settings only offers a switch that does something.
      const { controlNames, shareControls: shown } = command.bar.settings();
      assert.deepEqual([controlNames, shown], [shared, on], provider);
      command.stop();
    }
});

test("a request that takes long pauses and carries on where it was", async (t) => {
  const asked = [];
  class Client {
    constructor(_, callbacks) {
      Object.assign(this, callbacks);
    }
    async ask(text) {
      asked.push(text);
      this.error(longPause);
    }
    close() {}
    interrupt() {}
  }
  const command = loadCommand(t, Client, {}, () => ({ x: 0, y: 0 }));
  await command({}, "Fill in the list");
  const { kind, notice } = command.last();
  assert.equal(kind, "notice");
  assert.equal(notice.title, "Paused");
  assert.equal(
    notice.text,
    "This is taking a while. Check the screen, then carry on if it’s going well.",
  );
  assert.deepEqual(
    [notice.left, notice.right],
    [
      { label: "Stop", act: "dismiss" },
      { label: "Carry on", act: "carry" },
    ],
  );
  // It mustn't start over. Half of the list is already there.
  await command.next("carry");
  assert.match(asked[1], /^Carry on with this request.*Fill in the list$/);
  command.stop();
});

test("a pause never looks like a finished request", async (t) => {
  for (const message of [
    "Paused. Ask to continue.",
    "Paused a repeated action. Ask to continue.",
  ]) {
    class Client {
      constructor(_, callbacks) {
        this.done = callbacks.done;
      }
      async ask() {
        command.bar.stepped();
        this.done(message);
      }
      close() {}
    }
    const command = loadCommand(t, Client, {}, () => ({ x: 0, y: 0 }), {
      config: { provider: "gemini" },
    });
    await command({}, "Fill in the list");
    const { kind, text } = command.last();
    command.stop();
    assert.deepEqual([kind, text], ["reply", message]);
  }
});

test("only a held Enter waits and takeover prevents dispatch", async (t) => {
  const attempts = [];
  class Client {
    constructor(_, callbacks) {
      this.interrupt = callbacks.cancel;
    }
    async ask(text) {
      attempts.push(text);
    }
  }
  let active = "first-window";
  let x = 0;
  let held = true;
  let change;
  const checks = [];
  const driver = {
    active: () => active,
    enterHeld: () => held,
    async waitForEnterRelease({ interrupted }) {
      checks.push(interrupted());
      change();
      const paused = interrupted();
      checks.push(paused);
      if (paused) throw Error("Paused · You took control");
    },
  };
  const command = loadCommand(t, Client, driver, () => ({ x, y: 0 }));
  change = () => (active = "replacement-window");
  await command({}, "Describe the first picture");
  assert.deepEqual(attempts, []);
  // Only Linux shares one pointer with the person, so only there a moving
  // mouse takes over.
  const shared = process.platform === "linux";
  change = () => (x += 80);
  await command({}, "Describe the second picture");
  assert.deepEqual(checks, [false, true, false, shared]);
  assert.equal(attempts.length, shared ? 0 : 1);
  attempts.length = 0;

  change = () => (held = false);
  await command({}, "Describe the third picture");
  // A button submit may have no foreground window as the bar blurs.
  active = null;
  await command({}, "Describe the fourth picture");
  assert.deepEqual(checks, [false, true, false, shared, false, false]);
  assert.deepEqual(attempts, [
    "Describe the third picture",
    "Describe the fourth picture",
  ]);
});

test("Stop during a Linux scroll result prevents further reads and input, a moving mouse doesn’t", async (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "workflows-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  for (const stopping of [true, false]) {
    const scrolls = [];
    let frames = 0;
    const command = loadCommand(
      t,
      null,
      { typing: () => false, scroll: (dy) => scrolls.push(dy) },
      () => ({ x: frames >= 2 ? 180 : 100, y: 100 }),
      {
        platform: "linux",
        access: { close() {}, run: async () => null },
        media: () => {
          if (++frames === 2 && stopping) command.stop();
          return "unchanged";
        },
      },
    );
    t.after(command.stop);
    require("electron").app.getPath = () => directory;
    await command({}, 'save workflow twice ["scroll down","scroll down"]');
    await command({}, "run workflow twice");
    // The page stays the same, so the second scroll waits for an answer.
    assert.deepEqual(scrolls, [600]);
    if (stopping) assert.equal(frames, 2);
    else {
      assert.ok(frames > 2);
      assert.equal(command.last().kind, "notice");
    }
  }
});

test("Hyprland setup checks one local image only on an explicit screen request", async (t) => {
  const captures = [];
  let empty = true;
  let stop;
  const command = loadCommand(
    t,
    null,
    {
      hypr: true,
      monitor: async () => {
        stop?.();
        return { name: "DP-1" };
      },
      screenshot: async (name) => {
        captures.push(name);
        return Buffer.from("synthetic");
      },
    },
    null,
    {
      platform: "linux",
      nativeImage: {
        createFromBuffer: (bytes) => {
          assert.equal(bytes.toString(), "synthetic");
          return { isEmpty: () => empty };
        },
      },
      media: assert.fail,
    },
  );
  await command.permission("input");
  assert.throws(
    () => command.permission("screen", { senderFrame: {} }),
    /Unknown window/,
  );
  assert.deepEqual(captures, []);
  await assert.rejects(command.permission("screen"), /screen/i);
  empty = false;
  const result = await command.permission("screen");
  assert.doesNotMatch(JSON.stringify(result), /synthetic|DP-1/);
  stop = command.stop;
  await assert.rejects(command.permission("screen"), /aborted|Cancelled/);
  assert.deepEqual(captures, ["DP-1", "DP-1"]);
});

test("X11 setup releases the test stream on successful and failed decoding", async (t) => {
  let requests = 0,
    released = 0;
  const command = loadCommand(t, null, { x11: true }, null, {
    platform: "linux",
    media: ({ kind }) => {
      assert.equal(kind, "frame");
      requests++;
      return "synthetic";
    },
    nativeImage: {
      createFromDataURL: (data) => {
        assert.equal(data, "synthetic");
        return { isEmpty: () => requests > 1 };
      },
    },
    release: () => released++,
  });
  await command.permission("screen");
  assert.equal(released, 1);
  await assert.rejects(command.permission("screen"), /screen/i);
  assert.equal(released, 2);
  assert.equal(requests, 2);
});

test("GNOME asks to share for workflow replay only", async (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "workflows-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const file = path.join(directory, "workflows.json");
  let requests = 0;
  const driver = {
    gnome: true,
    ready: () => true,
    async open() {
      requests++;
      throw Error("Sharing declined");
    },
  };
  const command = loadCommand(t, null, driver);
  const getPath = t.mock.fn(() => directory);
  require("electron").app.getPath = getPath;
  await command({}, 'save workflow demo ["scroll down"]');
  await command({}, "Please list workflows");
  await command({}, "delete workflow");
  assert.equal(requests, 0);
  assert.equal(getPath.mock.callCount(), 3);
  assert.deepEqual(JSON.parse(fs.readFileSync(file)), {
    demo: ["scroll down"],
  });

  await command({}, "Run workflow demo");
  assert.equal(requests, 1);
  assert.equal(getPath.mock.callCount(), 3);

  await command({}, "delete workflow demo");
  assert.equal(requests, 1);
  assert.deepEqual(JSON.parse(fs.readFileSync(file)), {});
});

test("typed learning needs an explicit review and an edit bound to that review", async (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "lesson-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const file = path.join(directory, "workflows.json");
  const asked = [],
    scrolls = [];
  let voice;
  class Client {
    constructor(_, callbacks) {
      voice = this.callbacks = callbacks;
      this.interrupt = callbacks.cancel;
    }
    async ask(text) {
      asked.push(text);
      this.callbacks.done("Private model answer");
    }
    close() {}
  }
  const driver = {
    active: () => "editor",
    typing: () => false,
    scroll: (dy) => scrolls.push(dy),
  };
  const submit = loadCommand(t, Client, driver, () => ({ x: 0, y: 0 }));
  t.after(submit.stop);
  require("electron").app.getPath = () => directory;
  await submit({ senderFrame: {} }, "learn workflow denied");
  assert.equal(submit.lesson(), undefined);
  await submit({}, "learn workflow");
  await submit({}, "review workflow");
  assert.equal(submit.lesson(), undefined);
  await submit({}, "learn workflow Read Page");
  assert.deepEqual(submit.lesson(), { count: 0 });
  assert.match(submit.last().text, /ChatGPT/);
  await submit({}, "review workflow");
  assert.deepEqual(submit.lesson(), { count: 0 });
  await submit({}, "scroll down");
  await submit({}, "a little more");
  assert.deepEqual(scrolls, [600, 200]);
  await submit({}, "Describe the example");
  assert.deepEqual(submit.lesson(), { count: 2 });
  await submit({}, "learn workflow another");
  await submit({}, 'save workflow skip ["new tab"]');
  await submit({}, "review workflow");
  const { draft, editor } = submit.lesson();
  assert.equal(
    draft,
    'save workflow read-page ["scroll down 600","scroll down 200"]',
  );
  assert.match(submit.last().text, /scroll down 200/);
  assert(!fs.existsSync(file));
  for (const input of [
    "arbitrary private text",
    "browser type Search = secret",
    "scroll down",
    "delete workflow existing",
    "run workflow existing",
    'save workflow bad ["type private"]',
  ]) {
    await submit({}, input, editor);
    await submit.retry();
    assert.equal(submit.lesson().editor, editor);
    assert.equal(submit.last().kind, "reply");
    assert(!fs.existsSync(file));
  }
  await submit({ senderFrame: null }, draft, editor);
  await submit({}, draft);
  assert(!fs.existsSync(file));
  await submit({}, "cancel workflow", editor);
  assert.equal(submit.lesson(), null);
  await submit({}, draft, editor);
  await submit({}, "private text", editor);
  assert(!fs.existsSync(file));
  await submit({}, "learn workflow read");
  await submit({}, "scroll down");
  await submit({}, "review workflow");
  const current = submit.lesson();
  await submit({}, current.draft, editor);
  assert(!fs.existsSync(file));
  await Promise.all([
    submit({}, current.draft.replace("read", "edited"), current.editor),
    submit({}, current.draft.replace("read", "duplicate"), current.editor),
  ]);
  assert.deepEqual(JSON.parse(fs.readFileSync(file)), {
    edited: ["scroll down 600"],
  });
  assert.equal(submit.lesson(), null);
  assert.equal(
    voice.workflow("Please review workflow"),
    "Type workflow learning commands in the bar.",
  );
  await submit.retry();
  assert.deepEqual(asked, ["Describe the example"]);
  assert.deepEqual(scrolls, [600, 200, 600]);
});

test("learning the find command keeps the original search out of review and storage", async (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "lesson-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const file = path.join(directory, "workflows.json");
  const keys = [];
  const typed = [];
  const driver = {
    active: () => "editor",
    typing: () => false,
    press: (key) => keys.push(key),
    type: (fragment) => typed.push(fragment),
  };
  const submit = loadCommand(t, null, driver, () => ({ x: 0, y: 0 }), {
    access: { close() {}, run: async () => null },
    approve: async () => false,
  });
  t.after(submit.stop);
  require("electron").app.getPath = () => directory;
  await submit({}, "learn workflow find-text");
  await submit({}, "find on page");
  await submit({}, "type ferry tickets");
  assert.deepEqual(keys, ["primary+f"]);
  assert.equal(typed.flat().join(""), "ferry tickets");
  await submit({}, "review workflow");
  const { draft, editor } = submit.lesson();
  assert.equal(
    draft,
    'save workflow find-text ["find on page","type {{text}}"]',
  );
  assert.doesNotMatch(submit.last().text, /ferry tickets/);
  assert(!fs.existsSync(file));
  await submit({}, draft.replace("{{text}}", "{{query}}"), editor);
  assert.deepEqual(JSON.parse(fs.readFileSync(file)), {
    "find-text": ["find on page", "type {{query}}"],
  });
  await submit.retry();
  assert.equal(typed.flat().join(""), "ferry tickets");
});

test("stop, inactivity, a failed action and late input erase the entire lesson", async (t) => {
  const gate = Promise.withResolvers();
  const entered = Promise.withResolvers();
  let fail = false;
  const driver = {
    active: () => "editor",
    typing: () => false,
    async scroll(dy) {
      if (fail) throw Error("Paused · You took control");
      if (dy === 100) {
        entered.resolve();
        await gate.promise;
      }
    },
  };
  const submit = loadCommand(t, null, driver, () => ({ x: 0, y: 0 }));
  t.after(submit.stop);
  await submit({}, "learn workflow original");
  await submit({}, "scroll down");
  const pending = submit({}, "scroll down 100");
  await Promise.race([
    entered.promise,
    pending.then(() =>
      assert.fail("Scroll finished without reaching the driver"),
    ),
  ]);
  submit.stop();
  await submit({}, "learn workflow replacement");
  gate.resolve();
  await pending;
  assert.deepEqual(submit.lesson(), { count: 0 });
  await submit({}, "scroll up");
  assert.deepEqual(submit.lesson(), { count: 1 });
  fail = true;
  await submit({}, "scroll down");
  assert.equal(submit.lesson(), null);
  await submit({}, "review workflow");
  assert(!submit.lesson());
  t.mock.timers.enable({ apis: ["setTimeout"] });
  await submit({}, "learn workflow idle");
  t.mock.timers.tick(300001);
  assert.equal(submit.lesson(), null);
});

test("only verified provider actions enter a draft, with no prompt, frame or answer", async (t) => {
  const scrolls = [];
  let frame = "Private screenshot";
  class Client {
    constructor(_, callbacks) {
      this.callbacks = callbacks;
      this.interrupt = callbacks.cancel;
    }
    async ask() {
      await this.callbacks.observe(frame, false);
      await this.callbacks.bind(frame)([{ action: "scroll", dy: 413 }]);
      this.callbacks.done("Private model answer");
    }
    fail(message) {
      assert.fail(message);
    }
    close() {}
  }
  const driver = {
    active: () => "editor",
    typing: () => false,
    scroll: (dy) => scrolls.push(dy),
  };
  const submit = loadCommand(t, Client, driver, () => ({ x: 0, y: 0 }), {
    access: { close() {}, run: async () => null },
    nativeImage: {
      createFromDataURL: (name) => ({
        isEmpty: () => false,
        getSize: () => ({ width: 128, height: 128 }),
        toBitmap: () => {
          const pixels = Buffer.alloc(128 * 128 * 4);
          for (let y = 0; y < 128; y++) {
            // A scroll moves the same rows upwards. An unchanged picture
            // cannot be verified, even if the provider claims success.
            const row = y + (name === "same" ? 17 : 0);
            pixels.fill(
              Math.abs(Math.floor(Math.sin(row * 45) * 100000)) % 230,
              y * 512,
              (y + 1) * 512,
            );
          }
          return pixels;
        },
      }),
    },
  });
  t.after(submit.stop);
  await submit({}, "learn workflow reports");
  await submit({}, "Private task");
  await submit({}, "review workflow");
  assert.equal(
    submit.lesson()?.draft,
    'save workflow reports ["scroll down 413"]',
  );
  assert.doesNotMatch(submit.last().text, /Private/);
  submit.stop();
  // The provider now claims success despite the desktop showing no change.
  frame = "same";
  await submit({}, "learn workflow reports");
  await submit({}, "scroll down");
  await submit({}, "Private task");
  assert.equal(submit.lesson(), null);
  assert.equal(submit.last().kind, "notice");
  assert.deepEqual(scrolls, [413, 600, 413]);
});

test("a different window or nested frame cannot submit a typed or browser command", async (t) => {
  const attempted = [];
  class Client {
    constructor(_, callbacks) {
      this.interrupt = callbacks.cancel;
    }
    async ask(text) {
      attempted.push(text);
    }
  }
  const command = loadCommand(t, Client);
  for (const event of [
    { sender: {} },
    { senderFrame: {} },
    { sender: null },
    { senderFrame: null },
  ]) {
    await command(event, "Describe the screen");
    await command(event, "browser type Search = test");
  }
  assert.deepEqual(attempted, []);
  await command({}, "Describe the second screen");
  assert.deepEqual(attempted, ["Describe the second screen"]);
});

test("retrying a numbered command stays local after its badges disappear", async (t) => {
  const asked = [],
    prompts = [],
    presses = [];
  let voice,
    onEndReason = "cancel",
    pause = false;
  class Client {
    constructor(_, callbacks) {
      voice = callbacks;
      this.interrupt = callbacks.cancel;
      this.done = callbacks.done;
    }
    async ask(text) {
      asked.push(text);
      this.done("ok");
    }
    close() {}
  }
  const driver = {
    active: () => "editor",
    monitorPixels: (bounds) => bounds,
    cursorPixels: () => ({ x: 0, y: 0 }),
    typing: () => false,
    enterHeld: () => pause,
    async waitForEnterRelease() {
      throw Error("Paused · The target changed. Ask again.");
    },
    click: () => presses.push("click"),
  };
  const access = {
    close() {},
    async run(method) {
      if (method === "snapshot")
        return {
          window: "editor",
          controls: [100, 400].map((x) => ({
            id: String(x),
            role: "button",
            name: "Save",
            x,
            y: 50,
            width: 60,
            height: 30,
          })),
        };
      if (method === "matches") return true;
      presses.push(method);
      return true;
    },
  };
  const submit = loadCommand(t, Client, driver, () => ({ x: 0, y: 0 }), {
    access,
    approve: async (proposal, _, { onEnd }) => {
      prompts.push(proposal.item.number);
      onEnd(onEndReason, "Click Save?");
      return false;
    },
  });
  t.after(submit.stop);
  const missing = {
    kind: "note",
    text: "No matching number. Try “show numbers”.",
  };
  for (const why of ["cancel", "timeout"]) {
    onEndReason = why;
    await submit({}, "show numbers");
    await submit({}, "click 2");
    const { notice } = submit.last();
    assert.equal(notice?.id, why === "cancel" ? "cancelled" : "timeout");
    assert.equal(notice.right.act, "carry");
    await submit.next(notice.right.act);
    assert.deepEqual(asked, []);
    assert.deepEqual(submit.last(), missing);
  }
  assert.deepEqual(prompts, [2, 2]);
  // These mean something else once the badges are gone. An interrupted
  // selection must never turn into a plain click or a model request.
  for (const text of ["click", "click # 2", "click Save"]) {
    await submit({}, "show numbers");
    pause = true;
    await submit({}, text);
    pause = false;
    assert.equal(submit.last().notice?.right.act, "carry");
    for (const retry of ["carry", "retry"]) {
      await submit.next(retry);
      assert.deepEqual(submit.last(), missing);
    }
  }
  assert.deepEqual(asked, []);
  assert.deepEqual(presses, []);
  await submit({}, "Describe this picture");
  await submit.next("carry");
  // Local speech recognition checks workflows before numbered controls.
  // A new spoken selection must replace the earlier model request.
  for (const text of ["show numbers", "click Save"]) {
    assert.equal(voice.workflow(text), undefined);
    await voice.numbers(text);
  }
  await submit.next("carry");
  assert.deepEqual(submit.last(), missing);
  assert.deepEqual(presses, []);
  assert.deepEqual(asked, [
    "Describe this picture",
    "Carry on with this request. Part of it may already be done, so look at the screen first: Describe this picture",
  ]);
});

test("computer commands stay local, and diagnostic IPC rejects an unrelated frame", async (t) => {
  const submit = loadCommand(
    t,
    class {
      constructor() {
        assert.fail("no client");
      }
    },
  );
  t.after(submit.stop);
  await submit({}, "check my computer");
  assert.equal(submit.opened(), "access");
  await submit({}, "use this window");
  assert.match(submit.last().text, /Turn on One window only/);
  await submit({}, "use this window private sample");
  assert.doesNotMatch(submit.last().text, /private/);
  await assert.rejects(
    submit.diagnostics({ sender: submit.bar.webContents, senderFrame: {} }),
    /current task/,
  );
});

test("window selection, reviewed native press, capture and Stop stay bound to the same source", async (t) => {
  const frame = { x: 100, y: 80, width: 800, height: 600 };
  const workArea = { x: 0, y: 20, width: 1080, height: 940 };
  const pin = {
    id: "123",
    token: "w",
    frame,
    display: { id: 1, bounds: frame, workArea, scaleFactor: 1, rotation: 0 },
  };
  let focus = pin;
  let changeAtApproval = false;
  const events = [];
  const control = {
    id: "one",
    role: "button",
    name: "Next",
    x: 480,
    y: 365,
    width: 40,
    height: 30,
  };
  const submit = loadCommand(
    t,
    class {
      constructor() {
        assert.fail("no model");
      }
    },
    {
      active: () => 123n,
      typing: () => false,
      click: assert.fail,
      press: assert.fail,
      move: assert.fail,
    },
    () => ({ x: 200, y: 200 }),
    {
      foreground: async () => focus,
      desktopCapturer: {
        getSources: async (options) => {
          assert.deepEqual(options, {
            types: ["window"],
            thumbnailSize: { width: 0, height: 0 },
            fetchWindowIcons: false,
          });
          return [{ id: "screen:123:0" }, { id: "window:123:0" }];
        },
      },
      media: (data) => {
        assert.equal(data.windowOnly, true);
        return events.includes("press") ? "after" : "before";
      },
      access: {
        close() {},
        run: async (method) => {
          if (method === "snapshot")
            return { window: "w", controls: [control] };
          if (method === "press") events.push("press");
          return true;
        },
      },
      approve: async (proposal, _, { display }) => {
        assert.deepEqual(display.workArea, workArea);
        assert.equal(proposal.item.name, "Next");
        events.push("review");
        if (changeAtApproval) focus = { ...pin, token: "other" };
        return true;
      },
    },
  );
  t.after(submit.stop);
  const bar = submit.bar;
  assert.equal(await bar.source(), null);
  await submit({}, "private request");
  assert.match(submit.last().text, /shortcut/);
  bar.prepareSelection("different");
  await submit({}, "use this window");
  assert.equal(await bar.source(), null);
  bar.prepareSelection("w");
  await submit({}, "use this window");
  assert.equal(submit.last().text, "Using this window only.");
  assert.deepEqual(await bar.source(), { video: { id: "window:123:0" } });
  assert.equal(await bar.take("frame"), "before");
  await assert.rejects(bar.take("record", 1), /One window only/);
  const click = { action: "click", x: 500, y: 500 };
  await bar.observe("before");
  await assert.rejects(
    bar.act([click, { action: "open", text: "browser" }]),
    /One window only/,
  );
  await assert.rejects(bar.act([{ ...click, x: 10 }]), /One window only/);
  assert.deepEqual(events, []);
  await bar.act([click]);
  assert.deepEqual(events, ["review", "press"]);
  changeAtApproval = true;
  await bar.observe("after");
  await assert.rejects(bar.act([click]), /shortcut/);
  assert.deepEqual(events, ["review", "press", "review"]);
  assert.equal(await bar.source(), null);
  await assert.rejects(bar.take("frame"), /shortcut/);
  focus = pin;
  submit.stop();
  assert.equal(await bar.source(), null);
  await assert.rejects(bar.take("frame"), /shortcut/);
});
test("Look again can inspect a model result but cannot execute more desktop actions", async (t) => {
  const inputs = [];
  let blocked = false;
  class Client {
    constructor(_, callbacks) {
      this.callbacks = callbacks;
      this.interrupt = callbacks.cancel;
    }
    async ask(text) {
      inputs.push(text);
      if (inputs.length === 1) return;
      await assert.rejects(
        this.callbacks.act([{ action: "scroll", dy: 40 }]),
        /only checks/,
      );
      blocked = true;
      this.callbacks.done("I looked again");
    }
    close() {}
  }
  const submit = loadCommand(t, Client, { scroll: assert.fail });
  t.after(submit.stop);
  await submit({}, "Read a document");
  submit.bar.uncertain();
  assert.equal(submit.last().notice.right.act, "carry");
  await submit.next("carry");
  assert.equal(blocked, true);
  assert.equal(inputs.length, 2);
  assert.match(inputs[1], /without taking any action/);
});

for (const platform of ["darwin", "win32", "linux"]) {
  test(
    platform +
      " window selection binds the pre-shortcut foreground identity and native geometry",
    async (t) => {
      let generation = 1;
      const pid = process.pid + 100;
      let scale = platform === "win32" ? 2 : 1;
      const bounds = { x: -600, y: 20, width: 600, height: 480 };
      const frame = Object.fromEntries(
        Object.entries(bounds).map(([k, v]) => [k, v * scale]),
      );
      const handle = { darwin: "941", win32: "942", linux: "943" }[platform];
      const desktopCapturer = {
        getSources: async ({ types }) => {
          assert.deepEqual(types, ["window"]);
          return [{ id: "window:" + handle + ":0" }, { id: "window:99:0" }];
        },
      };
      const access = {
        close() {},
        focus: async () => ({
          window: "stable-" + generation,
          source: "943",
          frame,
        }),
      };
      const submit = loadCommand(
        t,
        class {
          constructor() {
            assert.fail("no model");
          }
        },
        { active: () => 942n, monitorPixels: assert.fail },
        () => ({ x: 0, y: 0 }),
        {
          platform,
          desktopCapturer,
          access,
          scale: () => scale,
          frontWindow: () => pid + ":" + generation,
          macSource: (owner, rect) =>
            owner === pid && rect === frame ? "941" : null,
        },
      );
      t.after(submit.stop);
      await submit.bar.showFromShortcut();
      generation++;
      await submit({}, "use this window");
      assert.equal(
        submit.bar.selection(),
        null,
        "never authorize a replacement that reused an ID",
      );
      await submit.bar.showFromShortcut();
      await submit({}, "use this window");
      const pin = submit.bar.selection();
      assert.equal(pin?.id, handle);
      assert.deepEqual(pin.frame, frame);
      assert.deepEqual(pin.display.bounds, bounds);
      if (platform === "win32")
        assert.deepEqual(submit.bar.inputPixels(), frame);
      assert.deepEqual(await submit.bar.source(), {
        video: { id: "window:" + handle + ":0" },
      });
      scale = 1.5;
      assert.equal(
        await submit.bar.source(),
        null,
        "fail closed if the scale changes",
      );
      scale = platform === "win32" ? 2 : 1;
      generation++;
      assert.equal(
        await submit.bar.source(),
        null,
        "changed owner is never shared",
      );
    },
  );
}

// The helper that knows the window isn't running at first, and leaves on Stop.
test("Windows starts its helper again to choose and check one window", async (t) => {
  const { createKeys } = require("../app/controls/windows");
  const { PassThrough } = require("node:stream");
  const token = "a".repeat(64);
  const frame = { x: 0, y: 0, width: 600, height: 480 };
  const helpers = [];
  let answers = true;
  let front = 942n;
  const keys = createKeys(() => {
    const child = Object.assign(new EventEmitter(), { exitCode: null });
    child.stdin = new PassThrough();
    child.stdout = new PassThrough();
    child.kill = () => (child.exitCode = 0);
    child.stdin.on("data", (line) => {
      const { id, self } = JSON.parse(line);
      if (!answers) return;
      const focus = self && { window: token, frame };
      setImmediate(() =>
        child.stdout.write(JSON.stringify({ id, focus }) + "\n"),
      );
    });
    helpers.push(child);
    return child;
  });
  t.after(keys.dispose);
  const running = () => helpers.filter((h) => h.exitCode === null).length;
  const submit = loadCommand(
    t,
    class {
      constructor() {
        assert.fail("no model");
      }
    },
    { active: () => front, monitorPixels: assert.fail },
    () => ({ x: 0, y: 0 }),
    {
      platform: "win32",
      frontWindow: () => null,
      access: {
        close: (options) => keys.close(options),
        warm: (signal) => keys.warm(signal),
        focus: () => keys.focus(),
      },
      desktopCapturer: { getSources: async () => [{ id: "window:942:0" }] },
    },
  );
  t.after(submit.stop);
  const select = async () => {
    await submit.bar.showFromShortcut();
    await submit({}, "use this window");
    return submit.last().text;
  };
  for (const attempt of ["first", "again"]) {
    assert.equal(await select(), "Using this window only.", attempt);
    assert.equal(submit.bar.selection().token, token);
    assert.equal(running(), 1);
  }
  // Another window came to the front while the helper was starting.
  submit.stop();
  let opening = submit.bar.showFromShortcut();
  await Promise.resolve();
  front = 943n;
  await opening;
  front = 942n;
  await submit({}, "use this window");
  assert.match(submit.last().text, /^Focus the window/);
  assert.equal(submit.bar.selection(), null);

  // Pressing the shortcut twice while it starts still chooses that window.
  submit.stop();
  let shown = 0;
  submit.bar.focus = () => shown++;
  submit.bar.isFocused = () => shown > 0;
  opening = [submit.bar.showFromShortcut(), submit.bar.showFromShortcut()];
  await Promise.all(opening);
  assert.equal(shown, 1);
  submit.bar.isFocused = () => false;
  await submit({}, "use this window");
  assert.equal(submit.last().text, "Using this window only.");

  // It left by itself, and the next picture still comes from that window.
  keys.dispose();
  assert.equal(running(), 0);
  assert.deepEqual(await submit.bar.source(), {
    video: { id: "window:942:0" },
  });

  // Stop doesn't wait for a helper that never answers, and chooses nothing.
  submit.stop();
  assert.equal(running(), 0);
  answers = false;
  opening = submit.bar.showFromShortcut();
  await tick();
  assert.equal(running(), 1);
  submit.stop();
  await opening;
  assert.equal(running(), 0);
  assert.equal(submit.bar.selection(), null);
});

// Windows 11 26H2 refuses live video of the screen to an app like this one.
function refusal(t, { off = false, empty = false } = {}) {
  const refused =
    "Opensky couldn’t see the screen. Check screen capture in Windows Settings.";
  const seen = { live: 0, sizes: [], screens: 1 };
  const image = (name, width, height) => ({
    isEmpty: () => empty,
    getSize: () => ({ width, height }),
    crop: ({ x, y, width, height }) =>
      image(name + [x, y, width, height], width, height),
    resize: ({ width: wide }) => image(name + "<" + wide, wide, wide / 2),
    toJPEG: () => Buffer.from(name),
    toDataURL: () => name,
  });
  const command = loadCommand(
    t,
    class {},
    {
      monitorPixels: () => ({ x: 0, y: 0, width: 2000, height: 1000 }),
      primaryScreen: () => 0,
    },
    () => ({ x: 0, y: 0 }),
    {
      platform: "win32",
      capturesOff: () => off,
      media: () => (seen.live++, seen.answer ?? { error: refused }),
      desktopCapturer: {
        async getSources({ types, thumbnailSize }) {
          assert.deepEqual(types, ["screen"]);
          seen.sizes.push(thumbnailSize);
          const { width, height } = thumbnailSize;
          return [
            {
              id: "screen:0:0",
              display_id: "1",
              thumbnail: image("still", width, height),
            },
          ];
        },
      },
    },
  );
  const read = async (kind, arg) => {
    const got = await command.bar.take(kind, arg);
    const words = (url) => Buffer.from(url.split(",")[1], "base64").toString();
    return typeof got === "string"
      ? got
      : { ...got, frame: words(got.frame), image: words(got.image) };
  };
  return { seen, read, refused, command };
}
test("if Windows refuses live video of the screen, Opensky takes single pictures", async (t) => {
  const { seen, read, command, refused } = refusal(t);
  // The bar says this only for that.
  const bar = fs.readFileSync(require.resolve("../app/bar.js"), "utf8");
  assert(bar.includes(`const refused =\n  "${refused}";`));
  const jpeg = "data:image/jpeg;base64,";
  const frame = jpeg + Buffer.from("still<1440").toString("base64");
  assert.equal(await read("frame"), frame);
  assert.deepEqual(seen.sizes, [{ width: 2000, height: 1000 }]);
  // It doesn't ask for live video again before every picture.
  assert.equal(await read("frame"), frame);
  assert.equal(
    await read("crop", { x: 100, y: 200, w: 500, h: 250 }),
    "still200,200,1000,250",
  );
  const { image, region } = await read("zoom", {
    x: 100,
    y: 200,
    w: 500,
    h: 250,
  });
  assert.equal(image, "still200,200,1000,250");
  assert.deepEqual(region, { x: 100, y: 200, w: 500, h: 250 });
  assert.equal(seen.live, 1);
  assert.equal(seen.sizes.length, 4);
  // A recording needs live video.
  await assert.rejects(read("record", 5), /couldn’t see the screen/);
  // The next request tries live video first.
  command.bar.release();
  seen.answer = "live";
  assert.equal(await read("frame"), "live");
});
test("single pictures never go around a choice in Windows", async (t) => {
  const { read, refused, seen } = refusal(t, { off: true });
  await assert.rejects(read("frame"), { message: refused });
  assert.equal(seen.sizes.length, 0);
});
test("an empty single picture is no picture", async (t) => {
  const { read, refused } = refusal(t, { empty: true });
  await assert.rejects(read("frame"), { message: refused });
});
test("only a refusal by Windows leads to single pictures", async (t) => {
  const { read, seen } = refusal(t);
  seen.answer = { error: "Cancelled" };
  await assert.rejects(read("frame"), { message: "Cancelled" });
  assert.equal(seen.sizes.length, 0);
});
test("each of Windows’ settings for pictures of the screen counts", () => {
  const { capturesOff, consent, ...roots } = require("../app/windows-capture");
  const { localMachine, currentUser } = roots;
  assert.equal(
    capturesOff(() => undefined),
    false,
  );
  assert.equal(
    capturesOff((root, key, name) => (name === "Value" ? "Allow" : 0)),
    false,
  );
  for (const root of [localMachine, currentUser])
    for (const key of [consent, consent + "\\NonPackaged"])
      assert.equal(
        capturesOff((at, of) => (at === root && of === key ? "Deny" : "Allow")),
        true,
      );
  assert.equal(
    capturesOff((root) => (root === localMachine ? 2 : "Allow")),
    true,
  );
  // If Windows doesn't say, nobody gets around it.
  assert.equal(
    capturesOff(() => {
      throw Error("denied");
    }),
    true,
  );
});
test(
  "Windows’ settings for pictures of the screen can be read",
  { skip: process.platform !== "win32" },
  () => {
    const { stored, localMachine } = require("../app/windows-capture");
    const version = "SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion";
    assert.match(stored(localMachine, version, "CurrentBuild"), /^\d{5,}$/);
    assert.equal(
      stored(localMachine, version, "CurrentMajorVersionNumber"),
      10,
    );
    assert.equal(stored(localMachine, version, "Not there"), undefined);
    assert.equal(stored(localMachine, version + "\\None", "Value"), undefined);
  },
);

test("typed model turns persist locally and /memory never asks a provider", async (t) => {
  const { desktopMemory } = require("../app/desktop-memory");
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "opensky-turns-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const options = {
    directory,
    enabled: true,
    safeStorage: {
      isEncryptionAvailable: () => true,
      encryptString: (s) => Buffer.from(s).reverse(),
      decryptString: (b) => b.reverse().toString(),
    },
  };
  const memory = desktopMemory(options);
  t.after(() => memory.close());
  const calls = [];
  class Client {
    constructor(_, callbacks) {
      Object.assign(this, callbacks);
    }
    interrupt() {
      this.cancel();
    }
    close() {}
    async ask(text) {
      this.interrupt();
      calls.push(text);
      if (calls.length === 1) this.done("First reply");
      else this.error("Network disconnected");
    }
  }
  const command = loadCommand(t, Client, {}, () => ({ x: 0, y: 0 }), {
    memory,
  });
  await command({}, "Describe this picture");
  await command({}, "/memory");
  assert.equal(
    command.last().text,
    "replied\n\nDescribe this picture\n\nFirst reply",
  );
  await command({}, "Describe another picture");
  await command({}, "/memory");
  assert.equal(command.last().text, "interrupted\n\nDescribe another picture");
  await command({}, "check my computer");
  assert.deepEqual(calls, [
    "Describe this picture",
    "Describe another picture",
  ]);
  memory.close();
  const reopened = desktopMemory(options);
  t.after(() => reopened.close());
  assert.equal(reopened.recall(), "interrupted\n\nDescribe another picture");
});

test("the bar reviews the selected task without normal command submission or retry", async (t) => {
  const calls = [];
  const memory = {
    cancel() {},
    reviewSource(n, target) {
      calls.push(["load", n]);
      if (n === 7 && target?.id) return () => "goal";
    },
  };
  class Client {
    constructor(_, callbacks) {
      Object.assign(this, callbacks);
      assert.equal(this.reviewOnly, true);
    }
    close() {}
    interrupt() {
      this.cancel();
    }
    ask() {
      assert.fail("ordinary provider dispatch");
    }
    async reviewFrame(_, packet, frame) {
      calls.push([packet, frame]);
      return JSON.stringify({
        visible: ["Review OK"],
        uncertain: [],
        remaining: [],
      });
    }
  }
  const command = loadCommand(t, Client, {}, () => ({ x: 0, y: 0 }), {
    parallel: true,
    memory,
    media: () => "data:image/jpeg;base64,YQ==",
  });
  await command({ senderFrame: {} }, "/review-task 7");
  assert.deepEqual(calls, []);
  await command({}, "/review-task 8");
  assert.match(command.last().text, /Check sharing/);
  await command({}, "/review-task #7");
  assert.match(command.last().text, /Review OK/);
  await command.retry();
  assert.deepEqual(calls, [
    ["load", 8],
    ["load", 7],
    ["goal", "data:image/jpeg;base64,YQ=="],
  ]);
});

function voiceHarness(t, voiceLab, ready) {
  const counts = { opens: 0, closes: 0, turns: 0 };
  class Client {
    constructor(_, callbacks) {
      Object.assign(this, callbacks);
      this.rate = 16000;
      counts.opens++;
    }
    async voiceReady() {
      await ready;
    }
    audio() {
      counts.turns++;
      this.done("Result");
    }
    close() {
      counts.closes++;
    }
  }
  const bar = loadCommand(t, Client, {}, () => ({ x: 0, y: 0 }), { voiceLab });
  return { bar, counts };
}
test("R3: warm connection stays open across 100 replies and over 90s idle", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const { bar, counts } = voiceHarness(t, false);
  bar.warm();
  const session = await bar.listen();
  assert.equal(session.rate, 16000);
  for (let n = 0; n < 100; n++) {
    bar.pcm(new ArrayBuffer(640));
    t.mock.timers.tick(95000);
  }
  assert.deepEqual(counts, { opens: 1, closes: 0, turns: 100 });
  bar.stop();
  bar.pcm(new ArrayBuffer(640));
  assert.deepEqual(counts, { opens: 1, closes: 1, turns: 100 });
});
test("R3: reject stale microphone blocks across restart, nested frames and duplicate starts", async (t) => {
  const { bar, counts } = voiceHarness(t, true);
  const first = await bar.listen();
  assert.equal(await bar.listen(), undefined);
  bar.stop();
  const next = await bar.listen();
  assert.notEqual(first.captureId, next.captureId);
  const data = new ArrayBuffer(640);
  bar.lost(first.captureId);
  bar.pcm(data, first.captureId);
  bar.pcm(data, next.captureId, { senderFrame: {} });
  bar.pcm(new ArrayBuffer(20), next.captureId);
  bar.pcm(data, next.captureId);
  bar.stop();
  assert.equal(counts.turns, 1);
});
test("R3: Stop during connection rejects late startup and permits a new session", async (t) => {
  const pending = Promise.withResolvers();
  const { bar, counts } = voiceHarness(t, true, pending.promise);
  const start = bar.listen();
  await tick();
  assert.equal(await bar.listen(), undefined);
  bar.stop();
  pending.resolve();
  assert.equal(await start, undefined);
  const next = await bar.listen();
  bar.pcm(new ArrayBuffer(640), next.captureId);
  bar.stop();
  assert.deepEqual(counts, { opens: 2, closes: 2, turns: 1 });
});
test("R3: active lab capture keeps the warm client after idle", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const { bar, counts } = voiceHarness(t, true);
  bar.warm();
  const { captureId } = await bar.listen();
  for (let i = 0; i < 100; i++) {
    t.mock.timers.tick(95000);
    bar.pcm(new ArrayBuffer(640), captureId);
  }
  assert.deepEqual(counts, { opens: 1, closes: 0, turns: 100 });
  bar.stop();
});

function handsBar(t, voiceFlag, localSpeech = {}, options = {}) {
  const calls = [],
    clients = [];
  let words = "";
  class Provider {
    constructor(_, callbacks) {
      Object.assign(this, callbacks);
      this.speech = {};
      clients.push(this);
    }
    interrupt() {
      this.cancel();
    }
    close() {
      this.closed = true;
    }
    async ask(input, audio) {
      options.inspect?.(input, audio);
      calls.push(input);
      this.done("Result");
    }
    audio() {
      throw Error("Provider received microphone audio");
    }
  }
  const bar = loadCommand(t, Provider, {}, () => ({ x: 0, y: 0 }), {
    ...options,
    voiceFlag,
    voiceLab: true,
    localSpeech: {
      ready: async () => {},
      transcribe: async () => words,
      ...localSpeech,
    },
  });
  t.after(() => bar.stop());
  async function speak(id, text) {
    words = text;
    for (let i = 0; i < 32; i++)
      bar.pcm(new Int16Array(320).fill(i < 8 ? 2400 : 0).buffer, id);
    await tick();
    await tick();
  }
  return { bar, calls, clients, speak };
}
test("R4: local wake discards ambient speech, keeps inline command and 100 turns", async (t) => {
  const { bar, calls, clients, speak } = handsBar(t, "--wake-word");
  const session = await bar.listen();
  assert.equal(session?.armed, true);
  assert.equal(session.capture, false);
  const id = session.captureId;
  await speak(id, "talk about OpenSky");
  assert.equal(clients.length, 0);
  await speak(id, "أوبن سكاي، سؤال جديد");
  assert.deepEqual(calls, ["سؤال جديد"]);
  for (let i = 0; i < 100; i++) await speak(id, "question " + i);
  assert.equal(calls.length, 101);
  assert.equal(clients.length, 1);
  await speak(id, "استنى");
  assert.equal(clients[0].closed, true);
  await speak(id, "لا قصدي سؤال تاني");
  assert.equal(calls.at(-1), "سؤال تاني");
  await speak(id, "ارجع لوضع الانتظار");
  await speak(id, "ignore");
  assert.equal(calls.length, 102);
  await speak(id, "OpenSky");
  await speak(id, "another question");
  assert.equal(calls.length, 103);
  await speak(id, "وقف");
  await speak(id, "OpenSky ignore");
  assert.equal(calls.length, 103);
  assert.equal(clients.at(-1).closed, true);
});
test("R4: one-shot returns to local standby and closes provider after reply", async (t) => {
  const { bar, calls, speak, clients } = handsBar(t, "--wake-once");
  const { captureId: id } = await bar.listen();
  await speak(id, "Open Sky, describe this");
  await speak(id, "ignore");
  await speak(id, "Hey OpenSky question");
  assert.deepEqual(calls, ["describe this", "question"]);
  assert.ok(clients.every((c) => c.closed));
});
test("R4: reconnect ignores stale failures and never replays interrupted input", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const { bar, calls, speak, clients } = handsBar(t, "--continuous-voice");
  const { captureId: id } = await bar.listen();
  await speak(id, "first question");
  clients[0].error("Lost the connection to Codex.");
  assert.equal(clients[0].closed, true);
  await speak(id, "not queued");
  t.mock.timers.tick(500);
  await tick();
  assert.equal(clients.length, 2);
  clients[0].error("late");
  await speak(id, "new question");
  assert.deepEqual(calls, ["first question", "new question"]);
  clients[1].error("Connection reset");
  await speak(id, "وقف");
  t.mock.timers.tick(5000);
  assert.equal(clients.length, 2);
});
test("R4: local ASR startup fails closed and never opens provider", async (t) => {
  const { bar, clients } = handsBar(t, "--wake-word", {
    ready: async () => {
      throw Error("Local speech unavailable");
    },
  });
  assert.equal(await bar.listen(), undefined);
  assert.equal(clients.length, 0);
});

test(
  "R4: PCM crosses the real local Whisper HTTP adapter, only post-wake text reaches provider",
  { timeout: 5000 },
  async (t) => {
    const { once } = require("node:events");
    const { ready, transcribe } = require("../app/local-services");
    const original = process.env.OPENSKY_WHISPER_PORT;
    const requests = [];
    const done = Promise.withResolvers();
    const server = require("node:http").createServer(async (req, res) => {
      const parts = [];
      for await (const part of req) parts.push(part);
      requests.push({ path: req.url, body: Buffer.concat(parts) });
      res.setHeader("content-type", "application/json");
      res.end(
        JSON.stringify(
          req.url === "/health"
            ? { status: "ok" }
            : { text: "OpenSky, check this." },
        ),
      );
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    process.env.OPENSKY_WHISPER_PORT = String(server.address().port);
    t.after(() => {
      server.closeAllConnections();
      server.close();
      if (original === undefined) delete process.env.OPENSKY_WHISPER_PORT;
      else process.env.OPENSKY_WHISPER_PORT = original;
    });
    const { bar, speak, calls } = handsBar(t, "--wake-word", {
      ready,
      transcribe: async (...args) => {
        const text = await transcribe(...args);
        done.resolve();
        return text;
      },
    });
    const session = await bar.listen();
    await speak(session.captureId, "");
    await done.promise;
    await tick();
    await tick();
    assert.deepEqual(
      requests.map((r) => r.path),
      ["/health", "/inference"],
    );
    const body = requests[1].body,
      offset = body.indexOf("RIFF");
    assert.ok(offset >= 0);
    assert.equal(body.readUInt32LE(offset + 24), 16000);
    assert.equal(body.readUInt16LE(offset + 22), 1);
    assert.deepEqual(calls, ["check this"]);
  },
);
test("R5: pronunciation test never calls the provider, save and reset are explicit", async (t) => {
  const saved = [];
  const { bar, clients, calls, speak } = handsBar(
    t,
    "--wake-word",
    {},
    { wakeStore: (c) => saved.push(c) },
  );
  bar({}, "/wake-name سما");
  const trial = await bar.listen();
  assert.equal(trial.testing, true);
  await speak(trial.captureId, "سما افتح كروم");
  assert.equal(clients.length, 0);
  bar({}, "/wake-save");
  assert.equal(saved.length, 0);
  bar({}, "/wake-name سما");
  const good = await bar.listen();
  await speak(good.captureId, "يا سَمَا");
  assert.equal(saved.length, 0);
  bar({}, "/wake-save");
  assert.equal(saved[0]?.wakeName, "سما");
  const session = await bar.listen();
  assert.equal(session.wakeLabel, "سما");
  await speak(session.captureId, "OpenSky ignore");
  await speak(session.captureId, "يا سما، سؤال");
  assert.deepEqual(calls, ["سؤال"]);
  bar.stop();
  bar({}, "/wake-reset");
  assert.equal(Object.hasOwn(saved[1], "wakeName"), false);
  assert.equal((await bar.listen()).wakeLabel, "OpenSky");
});
test("R5: local Omni never gets pre-wake audio, inline wake or correction clips", async (t) => {
  const payload = [];
  const config = {
    provider: "custom",
    customBaseUrl: "http://127.0.0.1:8080/v1",
  };
  const { bar, speak, clients } = handsBar(
    t,
    "--wake-word",
    {},
    {
      config,
      omniTest: true,
      flags: ["--omni-local"],
      inspect: (text, audio) => payload.push({ text, audio }),
    },
  );
  const session = await bar.listen();
  assert.equal(session?.destination, "Local Omni");
  const id = session.captureId;
  await speak(id, "ambient");
  assert.equal(clients.length, 0);
  await speak(id, "OpenSky first question");
  await speak(id, "second question");
  await speak(id, "no I mean something else");
  assert.deepEqual(
    payload.map((x) => x.text),
    ["first question", "second question", "something else"],
  );
  assert.equal(payload[0].audio, undefined);
  assert.equal(payload[2].audio, undefined);
  const wav = Buffer.from(payload[1].audio.split(",")[1], "base64");
  assert.equal(wav.readUInt32LE(24), 16000);
  assert.equal(wav.readUInt32LE(40), 30 * 640);
  config.customBaseUrl = "http://127.0.0.1:8081/v1";
  await speak(id, "never transfer to another server");
  assert.equal(payload.length, 3);
  assert.ok(clients.at(-1).closed);
});
test("R5: remote custom API cannot start the local Omni path", async (t) => {
  const { bar, clients } = handsBar(
    t,
    "--wake-word",
    {},
    {
      config: { provider: "custom", customBaseUrl: "https://example.com/v1" },
      omniTest: true,
      flags: ["--omni-local"],
    },
  );
  assert.equal(await bar.listen(), undefined);
  assert.equal(clients.length, 0);
});
test("R6: local skill saves only validated commands, rejects overwrite and forgets by name", async (t) => {
  const saved = [];
  const bar = loadCommand(t, class {}, {}, () => ({ x: 0, y: 0 }), {
    parallel: true,
    wakeStore: (c) => saved.push(c),
  });
  await bar({}, "/skill-learn شغل = type password");
  assert.equal(saved.length, 0);
  await bar({}, "/skill-learn شغل = افتح كروم وبعدين انزل تحت");
  assert.deepEqual(saved[0].localSkill, {
    name: "شغل",
    commands: ["افتح كروم", "انزل تحت"],
  });
  await bar({}, "/skill-learn test = open chrome");
  await bar({}, "/skill-run wrong");
  assert.match(bar.last().text, /افتح كروم/);
  await bar({}, "/skill-forget wrong");
  assert.equal(saved.length, 1);
  await bar({}, "/skill-forget شغل");
  assert.equal(saved.length, 2);
  assert.equal(saved[1].localSkill, undefined);
  bar.stop();
});
test("R7 wake learns and dispatches a skill without forwarding it to a provider", async (t) => {
  const items = [],
    saved = [];
  const memory = {
    cancel() {},
    changeSkill(s) {
      items.push({ ...s, id: "test", commands: ["open chrome"] });
      return items[0];
    },
    skills: () => items,
    planStore: () => ({ read: () => null, save: (p) => saved.push({ ...p }) }),
  };
  const { bar, clients, speak } = handsBar(
    t,
    "--wake-word",
    {},
    { memory, flags: ["--parallel-tasks"] },
  );
  const { captureId } = await bar.listen();
  await speak(captureId, "أوبن سكاي، اتعلم مهارة صباح خطواتها افتح كروم");
  assert.equal(items[0]?.name, "صباح");
  assert.equal(saved.length, 0);
  await speak(captureId, "شغل مهارة صباح");
  assert.equal(saved[0]?.skillId, "test");
  assert.equal(clients.length, 0);
});
test("R7 hands-free voice journaling requires opt-in and stores the active transcript", async (t) => {
  const calls = [];
  const memory = {
    cancel() {},
    reply() {},
    ask(client, input, target, audio, spoken) {
      calls.push([input, spoken]);
      return client.ask(input, audio);
    },
  };
  for (const flags of [[], ["--voice-memory"]]) {
    const { bar, speak } = handsBar(t, "--wake-word", {}, { memory, flags });
    const { captureId } = await bar.listen();
    await speak(captureId, "ambient words");
    await speak(captureId, "OpenSky describe this");
    bar.stop();
    assert.equal(calls.length, flags.length);
  }
  assert.deepEqual(calls, [["describe this", true]]);
});
test("R8 bar keeps invalid demonstration commands local and supports draft reset", async (t) => {
  const observed = [];
  const memory = {
    demoPlan: (s) => {
      observed.push(s);
      throw Error("Unsupported");
    },
    clearDemo: () => observed.push("cleared"),
    cancel() {},
  };
  const bar = loadCommand(
    t,
    class {
      constructor() {
        assert.fail("Unexpected provider");
      }
    },
    {},
    () => ({ x: 0, y: 0 }),
    { parallel: true, memory },
  );
  await bar({}, "/demo type password");
  await bar({}, "/demo-clear");
  assert.deepEqual(observed, ["type password", "cleared"]);
  bar.stop();
});
