// Internal Linux directory builds only. No upload, installer, signing or update feed.
const path = require("node:path");
const fs = require("node:fs");
const { office } = require("../app/office-identity");
const source = require("../package.json");
function config(output, revision) {
  if (![1, 2].includes(revision)) throw Error("Unknown trial revision");
  const { files, linux, icon, afterPack, extraResources } = source.build;
  const repository = "https://github.com/" + office.author + "/opensky";
  return {
    extends: null,
    appId: office.appId,
    productName: office.productName,
    files,
    linux: { ...linux, executableName: office.name, target: ["dir"] },
    icon,
    afterPack,
    extraResources,
    npmRebuild: false,
    publish: null,
    directories: { output },
    extraMetadata: {
      name: office.name,
      version: source.version + "-office." + revision,
      productName: office.productName,
      main: "app/office-main.js",
      author: office.author,
      officeChannel: office.channel,
      repository,
      homepage: repository,
      bugs: repository + "/issues",
    },
  };
}
async function pack(output, revision) {
  if (process.platform !== "linux" || process.arch !== "x64")
    throw Error("Use Linux x64 for the internal trial");
  const { build, Platform, Arch } = require("electron-builder");
  const options = config(output, revision);
  await build({
    targets: Platform.LINUX.createTarget("dir", Arch.x64),
    config: structuredClone(options),
    publish: "never",
  });
  const dir = path.join(output, "linux-unpacked");
  const resources = path.join(dir, "resources");
  const manifest = JSON.parse(
    require("@electron/asar").extractFile(
      path.join(resources, "app.asar"),
      "package.json",
    ),
  );
  for (const key of [
    "name",
    "version",
    "productName",
    "main",
    "author",
    "officeChannel",
  ])
    if (manifest[key] !== options.extraMetadata[key])
      throw Error("Unexpected Office manifest: " + key);
  if (fs.existsSync(path.join(resources, "app-update.yml")))
    throw Error("Unexpected updater");
  return path.join(dir, office.name);
}
module.exports = { config, pack };
if (require.main === module)
  pack(fs.mkdtempSync(path.resolve("dist-office-")), 2).then(console.log);
