const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { testProfile } = require("../app/r10-profile");
const { Updates } = require("../app/updates");
const { report } = require("../scripts/r10-report");
test("R10 each test launch stays separate and normal launches leave paths alone", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "r10-test-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const paths = {};
  const app = { setPath: (key, value) => (paths[key] = value) };
  assert.equal(testProfile(app, [], root), null);
  assert.deepEqual(paths, {});
  const first = testProfile(app, ["--r10-test"], root);
  const next = testProfile(app, ["--r10-test"], root);
  assert.notEqual(first, next);
  for (const key of ["userData", "sessionData", "crashDumps", "logs"]) {
    assert.equal(path.dirname(paths[key]), next);
    assert.ok(fs.statSync(paths[key]).isDirectory());
  }
});
test("R10 no automatic update, manual fetch, release page, installer or restart", async () => {
  let calls = 0;
  const forbidden = () => {
    calls++;
    throw Error("unexpected update");
  };
  const u = new Updates({
    disabled: true,
    app: { isPackaged: true, getVersion: () => "0.9.17" },
    shell: { openExternal: forbidden },
    engine: forbidden,
    request: forbidden,
    ask: forbidden,
  });
  u.schedule(true);
  assert.equal(u.enabled, false);
  assert.equal(u.shouldTell(undefined), false);
  assert.equal(u.timer, undefined);
  await u.check();
  await u.latest();
  await u.page();
  await u.download({});
  await u.restart();
  u.close();
  assert.equal(calls, 0);
});
test("R10 fifty pending checks without raw command arguments", () => {
  const r = report(
    ["--r10-test", "--secret=private-value", "--fast-voice"],
    "baseline",
  );
  assert.equal(r.cases.length, 50);
  r.cases.forEach(({ title, status }, i) => {
    assert.equal(Number(title.slice(0, 2)), i + 1);
    assert.equal(status, "pending");
  });
  assert.ok(r.flags.includes("--fast-voice"));
  assert.ok(!JSON.stringify(r).includes("private-value"));
});
test("R10 and A01 agree on calculator in Arabic and English and never substitute a missing app", () => {
  const { local } = require("../app/commands");
  const entries = Object.fromEntries(
    fs
      .readFileSync(
        path.join(__dirname, "../shared/mobile/commands.tsv"),
        "utf8",
      )
      .trim()
      .split("\n")
      .map((row) => {
        const [id, ...names] = row.split("\t");
        return [id, names];
      }),
  );
  for (const [verb, app] of [
    ["افتح", "الحاسبة"],
    ["open", "calculator"],
  ]) {
    assert.ok(entries.open.includes(verb));
    assert.ok(entries.calculator.includes(app));
    assert.deepEqual(local(verb + " " + app, "ar"), {
      action: "open",
      text: "calculator",
    });
    assert.equal(local(verb + " missingA01", "ar"), undefined);
  }
});
