// Exercise the test paths in real Electron before it opens a browser session.
const { app, session } = require("electron");
const assert = require("node:assert/strict");
const { testProfile } = require("../app/r10-profile");
const { Updates } = require("../app/updates");
const original = app.getPath("userData");
const profile = testProfile(app, process.argv);
app
  .whenReady()
  .then(async () => {
    assert.ok(profile);
    assert.notEqual(app.getPath("userData"), original);
    assert.equal(
      session.defaultSession.storagePath,
      app.getPath("sessionData"),
    );
    const updates = new Updates({
      app,
      disabled: !!profile,
      request: assert.fail,
    });
    updates.schedule(true);
    assert.equal(updates.enabled, false);
    await updates.check();
    console.log("R10 Electron profile and disabled updates passed");
    app.exit(0);
  })
  .catch((e) => {
    console.error(e);
    app.exit(1);
  });
