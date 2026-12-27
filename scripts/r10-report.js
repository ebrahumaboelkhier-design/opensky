// Never persist raw argv, account or network information.
const os = require("node:os");
const { execFileSync } = require("node:child_process");
const cases = require("./r10-cases.json");
const switches = [
  "--r10-test",
  "--r10-voice-trace",
  "--smooth-pointer",
  "--workspace-memory",
  "--parallel-tasks",
  "--early-actions",
  "--fast-voice",
  "--fast-screen",
  "--wake-word",
  "--wake-once",
  "--voice-memory",
  "--omni-local",
  "--omni-preview",
  "--omni-read-only",
  "--no-fast-screen",
];
function report(argv, commit) {
  return {
    created: new Date().toISOString(),
    commit,
    version: require("../package.json").version,
    platform: os.platform(),
    release: os.release(),
    arch: os.arch(),
    cpu: os.cpus()[0]?.model,
    ramMiB: Math.round(os.totalmem() / 1048576),
    node: process.version,
    gpu: null,
    microphone: null,
    scaling: null,
    model: null,
    flags: switches.filter((x) => argv.includes(x)),
    cases: cases.map((title) => ({
      title,
      status: "pending",
      durationMs: null,
      evidence: "",
      reason: "",
    })),
  };
}
if (require.main === module) {
  const commit = execFileSync("git", ["rev-parse", "HEAD"], {
    encoding: "utf8",
  }).trim();
  console.log(JSON.stringify(report(process.argv.slice(2), commit), null, 2));
}
module.exports = { report };
