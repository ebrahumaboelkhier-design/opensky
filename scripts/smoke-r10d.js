// Spawned in four separate Electron processes on the disposable CI runner.
const { app, safeStorage } = require("electron");
const assert = require("node:assert/strict");
const path = require("node:path");
const fixture = require("./r10d-fixture");
const root = process.env.OPENSKY_FIXTURE;
assert.ok(
  root &&
    path.basename(root).startsWith("sky-secret-") &&
    process.env.CI === "true",
);
app.setPath("userData", path.join(root, "profile"));
app.commandLine.appendSwitch("password-store", "gnome-libsecret");
app
  .whenReady()
  .then(async () => {
    const backend = safeStorage.getSelectedStorageBackend();
    assert.equal(backend, "gnome_libsecret");
    assert.ok(safeStorage.isEncryptionAvailable());
    const phase = process.argv.at(-1);
    if (phase === "seed") fixture.seed(root, safeStorage);
    else if (phase === "upgrade") fixture.upgrade(root, safeStorage);
    else {
      assert.ok(["revoke", "verify"].includes(phase));
      await fixture.verify(root, safeStorage, phase === "verify");
    }
    console.log("R10D protected migration", backend, phase, "ok");
    app.exit(0);
  })
  .catch((error) => {
    console.error(error);
    app.exit(1);
  });
