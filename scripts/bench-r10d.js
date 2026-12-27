// Synthetic index only. Keep OS encryption in the separate migration smoke.
const { openMemory } = require("../app/workspace-memory");
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");
const assert = require("node:assert/strict");
async function bench(width) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "sky-d-"));
  let db;
  try {
    db = openMemory({
      directory,
      enabled: true,
      safeStorage: {
        isEncryptionAvailable: () => true,
        encryptString: (s) => Buffer.from(s).reverse(),
        decryptString: (b) => Buffer.from(b).reverse().toString(),
      },
    });
    const { workspace: w, chat: c } = db.desktop();
    const prefix = Array.from({ length: width - 1 }, (_, j) => "كلمة" + j).join(
      " ",
    );
    let rev = 0;
    for (let i = 0; i < 10000; i += 10)
      rev = db.append(
        w,
        c,
        rev,
        Array.from({ length: 10 }, (_, j) => ({
          kind: "note",
          text: prefix + " مصدر" + (i + j),
        })),
      );
    const cpu = process.cpuUsage(),
      rss = process.memoryUsage().rss,
      times = [];
    for (const n of [
      9999, 0, 9090, 9091, 9999, 513, 2345, 9977, 101, 5000, 9600, 9092, 8999,
      7123, 9911, 17,
    ]) {
      const t = performance.now();
      const result = await db.search(w, "مصدر" + n, {
        signal: new AbortController().signal,
      });
      times.push(performance.now() - t);
      assert.equal(result.length, 1);
      assert.equal(result[0].revision, n + 1);
      assert.equal(result[0].chat, c);
      assert.ok(result[0].text.endsWith("مصدر" + n));
    }
    const used = process.cpuUsage(cpu),
      cold = times.shift();
    times.sort((a, b) => a - b);
    console.log(
      "R10D",
      JSON.stringify({
        postings: width * 10000,
        cold,
        median: times[7],
        max: times.at(-1),
        cpuMs: (used.user + used.system) / 1000,
        rssDeltaMiB: (process.memoryUsage().rss - rss) / 1048576,
        peakMiB: process.resourceUsage().maxRSS / 1024,
      }),
    );
  } finally {
    db?.close();
    fs.rmSync(directory, { recursive: true, force: true });
  }
}
bench(Number(process.argv[2] || 33)).catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
