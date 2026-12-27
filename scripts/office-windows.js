const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { office } = require("../app/office-identity");
const source = require("../package.json");
const { config } = require("./office-pack");

function windowsConfig(number) {
  assert.match(number, /^[1-9]\d{0,5}$/);
  const options = config("dist-office", 1);
  delete options.linux;
  options.extraMetadata.version = source.version + "-office." + number;
  options.win = {
    // electron-builder merges the on-disk win.extraResources array. Adding
    // copies of its objects schedules competing writes to the same files.
    target: ["nsis"],
    signAndEditExecutable: true,
  };
  options.nsis = {
    ...source.build.nsis,
    artifactName: "OpenSky-Office-Setup.exe",
    deleteAppDataOnUninstall: false,
    runAfterFinish: false,
  };
  options.toolsets = source.build.toolsets;
  return options;
}

async function main() {
  assert.equal(process.platform, "win32");
  const { build, Platform, Arch } = require("electron-builder");
  const options = windowsConfig(process.argv[2]);
  // Preserve the pinned bundle and integrity checks. The cmd wrapper reparses
  // quoted NSIS version strings containing spaces. Invoke its native compiler.
  const { getMakeNsisPath } = require("app-builder-lib/out/toolsets/windows");
  const bundle = await getMakeNsisPath(options.toolsets.nsis);
  const native = path.join(path.dirname(bundle.path), "windows");
  assert.ok(fs.statSync(path.join(native, "Bin", "makensis.exe")).isFile());
  process.env.ELECTRON_BUILDER_NSIS_DIR = native;
  await build({
    targets: Platform.WINDOWS.createTarget("nsis", Arch.x64),
    config: structuredClone(options),
    publish: "never",
  });
  const dir = path.resolve(options.directories.output, "win-unpacked");
  const resources = path.join(dir, "resources");
  const data = JSON.parse(
    require("@electron/asar").extractFile(
      path.join(resources, "app.asar"),
      "package.json",
    ),
  );
  for (const k of [
    "name",
    "productName",
    "version",
    "main",
    "author",
    "officeChannel",
  ])
    assert.equal(data[k], options.extraMetadata[k]);
  assert.ok(
    !fs.existsSync(path.join(resources, "app-update.yml")),
    "Unexpected update feed",
  );
  const installer = path.resolve(
    options.directories.output,
    options.nsis.artifactName,
  );
  assert.ok(fs.statSync(installer).size > 10000000);
  // Isolate both session data and the single-instance lock from any user profile.
  execFileSync(
    path.join(dir, office.productName + ".exe"),
    ["--r10-test", "--stop"],
    { timeout: 30000 },
  );
  console.log("Office Windows x64 package verified", data.version);
}
module.exports = { windowsConfig };
if (require.main === module)
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
