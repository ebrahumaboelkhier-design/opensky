// Synthetic local search. The reversible stub isolates indexing from OS keystore costs.
const { openMemory } = require("../app/workspace-memory");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const assert = require("node:assert/strict");
async function bench() {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "opensky-index-"));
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
    const { workspace, chat } = db.desktop();
    let rev = 0;
    for (let i = 0; i < 10000; i += 10)
      rev = db.append(
        workspace,
        chat,
        rev,
        Array.from({ length: 10 }, (_, j) => ({
          kind: "note",
          text: "مراجعة تجربة البحث في المشروع " + (i + j),
        })),
      );
    const warm = [];
    for (let k = 0; k <= 15; k++) {
      const start = performance.now();
      const key = (13 + k * 743) % 10000;
      const result = await db.search(workspace, String(key), {
        signal: new AbortController().signal,
      });
      const ms = performance.now() - start;
      assert.equal(result.length, 1);
      assert.equal(result[0].revision, key + 1);
      if (k === 0) console.log("First search (ms)", ms.toFixed(2));
      else warm.push(ms);
    }
    console.log(
      "Median of 15 warm searches (ms)",
      warm.sort((a, b) => a - b)[7].toFixed(2),
    );
  } finally {
    db?.close();
    fs.rmSync(directory, { recursive: true, force: true });
  }
}
bench().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
