// Exercise real unpacked entry points only in a disposable home under Xvfb.
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const assert = require("node:assert/strict");
const { spawn, execFileSync } = require("node:child_process");
const { pack } = require("./office-pack");
const { office } = require("../app/office-identity");
async function run(root) {
  // Never do this on an interactive workstation with live provider credentials.
  if (
    process.env.RUNNER_ENVIRONMENT !== "github-hosted" ||
    process.env.CI !== "true"
  )
    throw Error("Parallel sessions require the disposable GitHub runner");
  const { build, Platform, Arch } = require("electron-builder");
  const original = path.join(root, "original");
  await build({
    targets: Platform.LINUX.createTarget("dir", Arch.x64),
    config: { directories: { output: original }, publish: null },
    publish: "never",
  });
  const base = path.join(original, "linux-unpacked", "opensky");
  const first = await pack(path.join(root, "first"), 1);
  const second = await pack(path.join(root, "second"), 2);
  const home = path.join(root, "home");
  const config = path.join(home, ".config");
  const env = {
    ...process.env,
    HOME: home,
    XDG_CONFIG_HOME: config,
    XDG_CACHE_HOME: path.join(home, ".cache"),
    XDG_DATA_HOME: path.join(home, ".local", "share"),
  };
  fs.mkdirSync(config, { recursive: true });
  // Keep the original Xvfb cookie after changing HOME.
  env.XAUTHORITY =
    process.env.XAUTHORITY || path.join(os.homedir(), ".Xauthority");
  function launch(bin) {
    const start = performance.now();
    execFileSync(bin, ["--stop", "--disable-gpu", "--password-store=basic"], {
      env,
      timeout: 20000,
    });
    return Math.round(performance.now() - start);
  }
  const old = path.join(config, "Opensky");
  fs.mkdirSync(old);
  const pref = path.join(old, "preferences.json");
  fs.writeFileSync(pref, '{"language":"en"}');
  const samples = (bin) =>
    Array.from({ length: 7 }, () => launch(bin)).sort((a, b) => a - b);
  const before = samples(base);
  const snapshot = () =>
    fs.readdirSync(old, { recursive: true }).map((file) => {
      const stat = fs.lstatSync(path.join(old, file));
      return [file, stat.size, stat.mtimeMs, stat.ino];
    });
  const untouched = snapshot();
  const file = path.join(
    config,
    office.productName,
    "userData",
    "preferences.json",
  );
  assert.ok(!fs.existsSync(path.dirname(file)));
  launch(first);
  fs.writeFileSync(file, '{"language":"ar"}', { flag: "wx" });
  const after = samples(second);
  assert.equal(fs.readFileSync(file, "utf8"), '{"language":"ar"}');
  launch(first);
  assert.equal(fs.readFileSync(file, "utf8"), '{"language":"ar"}');
  assert.equal(fs.readFileSync(pref, "utf8"), '{"language":"en"}');
  assert.deepEqual(snapshot(), untouched);
  // Unlike the --stop timing, launch both packaged apps side by side.
  const wait = require("node:timers/promises").setTimeout;
  async function session(bin, profile, exercise) {
    const child = spawn(
      bin,
      [
        "--login",
        "--disable-gpu",
        "--password-store=basic",
        "--disable-background-networking",
      ],
      {
        env: {
          HOME: home,
          XDG_CONFIG_HOME: config,
          XDG_DATA_HOME: env.XDG_DATA_HOME,
          XDG_CACHE_HOME: env.XDG_CACHE_HOME,
          PATH: env.PATH,
          LANG: "C.UTF-8",
          DISPLAY: env.DISPLAY,
          XAUTHORITY: env.XAUTHORITY,
        },
        stdio: ["ignore", "ignore", "inherit"],
      },
    );
    const ended = require("node:events").once(child, "exit");
    const lock = path.join(profile, "SingletonLock");
    function ownsLock() {
      try {
        return fs.readlinkSync(lock).endsWith("-" + child.pid);
      } catch {
        return false;
      }
    }
    try {
      for (let i = 0; i < 100 && !ownsLock() && child.exitCode === null; i++)
        await wait(100);
      assert.ok(
        ownsLock(),
        "missing isolated instance lock for " + path.basename(bin),
      );
      await wait(1400);
      await exercise();
      assert.ok(
        ownsLock() && child.exitCode === null && !child.signalCode,
        "session ended early",
      );
    } finally {
      if (child.exitCode === null && !child.signalCode) child.kill("SIGTERM");
      const timeout = setTimeout(() => child.kill("SIGKILL"), 5000);
      try {
        await ended;
      } finally {
        clearTimeout(timeout);
      }
    }
  }
  await session(base, old, async () => {
    for (const bin of [first, second, first]) {
      await session(bin, path.dirname(file), async () => {
        assert.equal(JSON.parse(fs.readFileSync(file)).language, "ar");
        assert.equal(JSON.parse(fs.readFileSync(pref)).language, "en");
      });
    }
  });
  console.log(
    "R10E separate live Linux locks and retained profile languages OK",
  );
  console.log(
    "R10E Linux --stop ms, sorted n=7",
    JSON.stringify({ before, after }),
  );
}
const root = fs.mkdtempSync(path.join(os.tmpdir(), "opensky-side-"));
run(root).finally(() => fs.rmSync(root, { recursive: true, force: true }));
