const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { office, active, configure } = require("../app/office-identity");
const { Login } = require("../app/login");
const { config } = require("../scripts/office-pack");
const { Updates } = require("../app/updates");

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "office-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const paths = { appData: root };
  const app = {
    isPackaged: true,
    getVersion: () => "0.9.17-office.2",
    setName: (n) => (app.name = n),
    setAppUserModelId: (id) => (app.id = id),
    getPath: (k) => paths[k],
    setPath: (k, v) => (paths[k] = v),
  };
  return { root, paths, app };
}
test("Office profile is separate and stable across upgrade and rollback", (t) => {
  const { root, paths, app } = fixture(t);
  assert.equal(active(app), false);
  for (const revision of [1, 2, 1]) {
    configure(app, false);
    assert.equal(active(app), true);
    assert.equal(app.name, office.productName);
    for (const key of ["userData", "sessionData", "logs", "crashDumps"]) {
      assert.equal(paths[key], path.join(root, office.productName, key));
      assert.ok(fs.statSync(paths[key]).isDirectory());
    }
    const cfg = config(root, revision);
    assert.equal(cfg.publish, null);
    assert.notEqual(cfg.appId, require("../package.json").build.appId);
    assert.equal(cfg.extraMetadata.officeChannel, "internal-offline");
    assert.equal(cfg.extraMetadata.main, "app/office-main.js");
    assert.doesNotMatch(JSON.stringify(cfg), /saadkamal|Monstar Lab/);
  }
  assert.throws(() => config(root, "../"), /revision/);
});
test("Office refuses a redirected profile and leaves R10 temporary paths alone", (t) => {
  const { root, app } = fixture(t);
  configure(app, true);
  assert.deepEqual(fs.readdirSync(root), []);
  const original = path.join(root, "Opensky");
  fs.mkdirSync(original);
  fs.symlinkSync(original, path.join(root, office.productName), "junction");
  assert.throws(() => configure(app, false), /link/);
  assert.deepEqual(fs.readdirSync(original), []);
});
test("Office startup entries are independent and update requests stay offline", async (t) => {
  const { root, app } = fixture(t);
  configure(app, false);
  const opts = {
    app,
    platform: "linux",
    home: root,
    env: {},
    execPath: "/trial/opensky",
  };
  const original = new Login(opts);
  original.set(true);
  const before = fs.readFileSync(original.file);
  const copy = new Login({
    ...opts,
    officeBuild: true,
    execPath: "/trial/opensky-office",
  });
  copy.set(true);
  assert.match(fs.readFileSync(copy.file, "utf8"), /Name=OpenSky Office/);
  copy.set(false);
  assert.deepEqual(fs.readFileSync(original.file), before);
  const u = new Updates({
    app,
    disabled: active(app),
    request: assert.fail,
    shell: { openExternal: assert.fail },
  });
  u.schedule(true);
  await u.check();
  await u.latest();
  u.page();
  await u.restart();
  assert.equal(u.enabled, false);
  assert.equal(u.shouldTell(undefined), false);
});

test("Windows preview keeps Office isolation and bundles the existing native engines", () => {
  const { windowsConfig } = require("../scripts/office-windows");
  const options = windowsConfig("12");
  assert.equal(options.appId, "app.opensky.office");
  assert.equal(options.extraMetadata.main, "app/office-main.js");
  assert.equal(
    options.extraMetadata.version,
    require("../package.json").version + "-office.12",
  );
  assert.equal(options.publish, null);
  assert.equal(options.nsis.perMachine, false);
  assert.equal(options.nsis.deleteAppDataOnUninstall, false);
  assert.deepEqual(
    [
      ...require("../package.json").build.win.extraResources,
      ...(options.win.extraResources || []),
    ].map((item) => item.to),
    ["whisper", "llama", "controls"],
  );
  assert.doesNotMatch(JSON.stringify(options), /saadkamal|Monstar Lab/);
  assert.throws(() => windowsConfig("0"));
  assert.throws(() => windowsConfig("../x"));
});
