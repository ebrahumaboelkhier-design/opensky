const fs = require("node:fs");
const path = require("node:path");

const office = Object.freeze({
  name: "opensky-office",
  productName: "OpenSky Office",
  appId: "app.opensky.office",
  author: "ebrahumaboelkhier-design",
  channel: "internal-offline",
});

function folder(parent, name) {
  const dir = path.join(parent, name);
  try {
    fs.mkdirSync(dir, { mode: 0o700 });
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
  }
  if (!fs.lstatSync(dir).isDirectory())
    throw Error("Office profile must be a directory, not a link.");
  return dir;
}

const configured = new WeakSet();
function configure(app, temporary) {
  configured.add(app);
  app.setName(office.productName);
  if (process.platform === "win32") app.setAppUserModelId(office.appId);
  if (temporary) return;
  const root = folder(app.getPath("appData"), office.productName);
  for (const key of ["userData", "sessionData", "crashDumps", "logs"])
    app.setPath(key, folder(root, key));
}

module.exports = { office, configure, active: (app) => configured.has(app) };
