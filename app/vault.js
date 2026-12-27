// First scan builds a bounded sparse index in RAM. Cached vectors and
// documents use the same OS protection as chat messages.
const { clean } = require("./chat-context");
const { setImmediate: yieldTurn } = require("node:timers/promises");
function normalize(values) {
  const norm = Math.hypot(...values) || 1;
  return values.map((n) => n / norm);
}
function lexical(input) {
  const counts = new Map();
  for (const word of input
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\u064b-\u065fـ]/gu, "")
    .replace(/[أإآ]/gu, "ا")
    .match(/[\p{L}\p{N}]+/gu) || []) {
    if (counts.size >= 600 && !counts.has(word)) continue;
    counts.set(word, 1 + (counts.get(word) || 0));
  }
  const values = normalize([...counts.values()].map((n) => 1 + Math.log(n)));
  return [...counts.keys()].map((key, i) => [key, values[i]]);
}
async function localModel(model, request, signal) {
  if (!/^[a-z0-9][a-z0-9._:/-]{0,99}$/i.test(model) || /cloud/i.test(model))
    throw Error("Invalid embedding model");
  async function post(route, body) {
    const response = await request("http://127.0.0.1:11434/api/" + route, {
      method: "POST",
      redirect: "error",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model, ...body }),
      signal: AbortSignal.any([signal, AbortSignal.timeout(30000)]),
    });
    if (!response.ok) throw Error("Local embeddings unavailable");
    return response.json();
  }
  const info = await post("show", {});
  if (
    info.remote_model ||
    info.remote_host ||
    !info.capabilities?.includes("embedding")
  )
    throw Error("Local embedding model required");
  let size;
  return async (input) => {
    const { embeddings } = await post("embed", { input, truncate: true });
    if (!Array.isArray(embeddings) || embeddings.length !== input.length)
      throw Error("Incomplete embeddings");
    return embeddings.map((row) => {
      if (
        !Array.isArray(row) ||
        !row.length ||
        row.length > 4096 ||
        !row.every(Number.isFinite) ||
        (size && size !== row.length)
      )
        throw Error("Invalid embedding");
      size = row.length;
      return normalize(row).map((n) => Number(n.toFixed(7)));
    });
  };
}
function vault({ db, run, all, read, seal, atomic, checkStorage }) {
  db.exec(`CREATE TABLE IF NOT EXISTS local_plans(chat TEXT REFERENCES chats ON DELETE CASCADE, slot TEXT NOT NULL, body BLOB NOT NULL, PRIMARY KEY(chat,slot)) STRICT;
 CREATE TABLE IF NOT EXISTS workspace_skills(id TEXT PRIMARY KEY, workspace TEXT NOT NULL REFERENCES workspaces ON DELETE CASCADE, body BLOB NOT NULL) STRICT;
 CREATE INDEX IF NOT EXISTS skill_scope ON workspace_skills(workspace);
 CREATE TABLE IF NOT EXISTS vault_vectors(chat TEXT NOT NULL, revision INTEGER NOT NULL, model TEXT NOT NULL, body BLOB NOT NULL, PRIMARY KEY(chat,revision,model), FOREIGN KEY(chat,revision) REFERENCES events(chat,revision) ON DELETE CASCADE) STRICT;`);
  let index,
    generation = 0;
  const knowledge = require("./knowledge").knowledge({
    db,
    all,
    run,
    read,
    seal,
    atomic,
    lexical,
  });
  return {
    ...knowledge,
    retrieve(w, input) {
      checkStorage();
      return knowledge.retrieve(w, input);
    },
    clearIndex() {
      generation++;
      index = undefined;
      knowledge.clearKnowledge();
    },
    pendingSkills(w) {
      return all(
        "SELECT p.chat,p.body FROM local_plans p JOIN chats c ON c.id=p.chat WHERE c.workspace=? AND p.slot='local'",
        w,
      ).flatMap((r) => {
        const plan = JSON.parse(read(r.body));
        return plan.skillId && !["completed", "cancelled"].includes(plan.state)
          ? [{ chat: r.chat, id: plan.skillId }]
          : [];
      });
    },
    skills: (w) =>
      all(
        "SELECT id,body FROM workspace_skills WHERE workspace=? ORDER BY rowid DESC",
        w,
      ).map((r) => ({ ...JSON.parse(read(r.body)), id: r.id })),
    saveSkill(w, id, body) {
      if (body === null)
        return run(
          "DELETE FROM workspace_skills WHERE workspace=? AND id=?",
          w,
          id,
        );
      run(
        "INSERT INTO workspace_skills VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET body=excluded.body WHERE workspace=excluded.workspace",
        id,
        w,
        seal(JSON.stringify(body)),
      );
    },
    async search(w, query, { model, request = fetch, signal, related }) {
      const token = generation;
      const stamp = all("PRAGMA data_version")[0].data_version;
      function current() {
        signal.throwIfAborted();
        if (token !== generation) throw Error("Workspace changed");
        checkStorage();
      }
      current();
      if (related) {
        if (!Number.isSafeInteger(related.revision))
          throw Error("Invalid source");
        const [row] = all(
          "SELECT e.body FROM events e JOIN chats c ON c.id=e.chat WHERE c.workspace=? AND e.chat=? AND e.revision=? AND e.kind!='checkpoint'",
          w,
          related.chat,
          related.revision,
        );
        if (!row) throw Error("Missing source");
        query = clean(read(row.body)).slice(0, 300);
      }
      if (query === "")
        return all(
          "SELECT e.* FROM events e JOIN chats c ON c.id=e.chat WHERE c.workspace=? AND e.kind!='checkpoint' ORDER BY e.rowid DESC LIMIT 30",
          w,
        ).map(({ body, ...r }) => ({ ...r, text: read(body).slice(0, 280) }));
      if (
        typeof query !== "string" ||
        !query.trim() ||
        query.length > 300 ||
        clean(query) === "[omitted]"
      )
        throw Error("Invalid search");
      const key = model ? "ollama:" + model : "words-v1";
      const embed = model
        ? await localModel(model, request, signal)
        : async (texts) => texts.map(lexical);
      const [q] = await embed([query]);
      const terms = model ? null : new Map(q);
      const best = [];
      current();
      if (!model && (!index || index.w !== w || index.stamp !== stamp))
        index = { w, stamp, cursor: 0, terms: new Map(), size: 0 };
      const sparse = model ? null : index;
      const order = new Map();
      const rank = (a, b) => b.score - a.score || order.get(b) - order.get(a);
      function offer(row, id) {
        order.set(row, id);
        best.push(row);
        best.sort(rank);
        if (best.length > 30) order.delete(best.pop());
      }
      let cursor = sparse?.cursor || 0;

      const page =
        db.prepare(`SELECT e.rowid AS cursor,e.chat,e.revision,e.kind,e.created,e.body,v.body AS vector
 FROM events e CROSS JOIN chats c ON c.id=e.chat LEFT JOIN vault_vectors v ON v.chat=e.chat AND v.revision=e.revision AND v.model=?
 WHERE c.workspace=? AND e.kind!='checkpoint' AND e.rowid>? ORDER BY e.rowid LIMIT 32`);
      while (true) {
        current();
        const batch = page.all(key, w, cursor);
        if (!batch.length) break;
        cursor = batch.at(-1).cursor;
        const missing = batch.filter((r) => !r.vector);
        const texts = missing.map((r) => clean(read(r.body)).slice(0, 6000));
        const input = texts.filter((s) => s && s !== "[omitted]");
        const fresh = input.length ? await embed(input) : [];
        current();
        if (missing.length)
          atomic(() => {
            for (const [i, r] of missing.entries()) {
              const v =
                texts[i] && texts[i] !== "[omitted]" ? fresh.shift() : [];
              r.fresh = v;
              r.vector = seal(JSON.stringify(v));
              run(
                "INSERT OR IGNORE INTO vault_vectors VALUES(?,?,?,?)",
                r.chat,
                r.revision,
                key,
                r.vector,
              );
            }
          });
        for (const r of batch) {
          const v = r.fresh || JSON.parse(read(r.vector));
          // Retain the indexed prefix. Once full, scan only the suffix on
          // subsequent searches. Concurrent readers may have populated a page.
          if (sparse && r.cursor <= sparse.cursor) continue;
          if (sparse && sparse.size + v.length > 300000) sparse.full = true;
          if (sparse && !sparse.full) {
            for (const [word, x] of v) {
              if (!sparse.terms.has(word)) sparse.terms.set(word, []);
              sparse.terms.get(word).push([r.cursor, x]);
            }
            sparse.size += v.length;
            sparse.cursor = r.cursor;
            continue;
          }
          if (
            !v.length ||
            (r.chat === related?.chat && r.revision === related.revision)
          )
            continue;
          if (model && v.length !== q.length)
            throw Error("Embedding dimensions changed");
          const score = model
            ? v.reduce((s, x, i) => s + x * q[i], 0)
            : v.reduce((s, [word, x]) => s + x * (terms.get(word) || 0), 0);
          if (score <= 0 || (best.length === 30 && score < best.at(-1).score))
            continue;
          offer(
            {
              chat: r.chat,
              revision: r.revision,
              created: r.created,
              kind: r.kind,
              text: read(r.body).slice(0, 280),
              score,
            },
            r.cursor,
          );
        }
        await yieldTurn();
      }
      if (sparse) {
        const scores = new Map();
        for (const [word, qWeight] of q)
          for (const [id, x] of sparse.terms.get(word) || [])
            scores.set(id, (scores.get(id) || 0) + qWeight * x);
        const ranked = [...scores]
          .sort((a, b) => b[1] - a[1] || b[0] - a[0])
          .slice(0, 31);
        for (const [id, score] of ranked) {
          const [r] = all(
            "SELECT e.* FROM events e JOIN chats c ON c.id=e.chat WHERE e.rowid=? AND c.workspace=?",
            id,
            w,
          );
          if (
            !r ||
            (r.chat === related?.chat && r.revision === related.revision)
          )
            continue;
          offer(
            {
              chat: r.chat,
              revision: r.revision,
              created: r.created,
              kind: r.kind,
              text: read(r.body).slice(0, 280),
              score,
            },
            id,
          );
        }
      }
      current();
      if (stamp !== all("PRAGMA data_version")[0].data_version)
        throw Error("Workspace changed");
      return best;
    },
  };
}
module.exports = { vault };
