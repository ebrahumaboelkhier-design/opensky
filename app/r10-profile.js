// Configure Electron before any code opens the default session or takes the lock.
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
function testProfile(app, args, root = os.tmpdir()) {
  if (!args.includes("--r10-test")) return null;
  const dir = fs.mkdtempSync(path.join(root, "opensky-r10-"));
  for (const key of ["userData", "sessionData", "crashDumps", "logs"]) {
    const folder = path.join(dir, key);
    fs.mkdirSync(folder, { mode: 0o700 });
    app.setPath(key, folder);
  }
  return dir;
}
module.exports = { testProfile };
