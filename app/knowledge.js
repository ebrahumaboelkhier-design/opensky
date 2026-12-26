// Only explicit, edited copies can enter workspace retrieval. The source
// stays immutable, even when a card is corrected or removed.
const { randomUUID } = require("node:crypto");
const { clean } = require("./chat-context");
function knowledge({ db, all, run, read, seal, atomic, lexical }) {
  db.exec(`CREATE TABLE IF NOT EXISTS knowledge_cards(
 id TEXT PRIMARY KEY,chat TEXT NOT NULL,revision INTEGER NOT NULL,
 version INTEGER NOT NULL, body BLOB NOT NULL,
 FOREIGN KEY(chat,revision) REFERENCES events(chat,revision) ON DELETE CASCADE) STRICT;
 CREATE INDEX IF NOT EXISTS card_sources ON knowledge_cards(chat,revision)`);
  function cards(w) {
    return all(
      "SELECT k.* FROM knowledge_cards k JOIN chats c ON c.id=k.chat WHERE c.workspace=? ORDER BY k.rowid DESC",
      w,
    )
      .map(({ body, ...r }) => ({ ...r, ...JSON.parse(read(body)) }))
      .sort((a, b) => Number(b.pin) - Number(a.pin));
  }
  function changeCard(w, chat, v) {
    return atomic(() => {
      const previous =
        v.id &&
        all(
          "SELECT k.* FROM knowledge_cards k JOIN chats c ON c.id=k.chat WHERE c.workspace=? AND k.id=?",
          w,
          v.id,
        )[0];
      if (v.id && (!previous || v.version !== previous.version))
        throw Error("Stale card");
      if (v.remove === true && previous)
        return run("DELETE FROM knowledge_cards WHERE id=?", previous.id);
      if (
        !Number.isSafeInteger(v.revision) ||
        !all(
          "SELECT 1 FROM events e JOIN chats c ON c.id=e.chat WHERE c.workspace=? AND e.chat=? AND e.revision=? AND e.kind!='checkpoint'",
          w,
          previous?.chat || chat,
          v.revision,
        ).length ||
        (previous && v.revision !== previous.revision)
      )
        throw Error("Invalid source");
      const { text, topic, skillId, pin, share } = v;
      if (
        typeof text !== "string" ||
        !text.trim() ||
        text.length > 600 ||
        typeof topic !== "string" ||
        topic.length > 80 ||
        typeof share !== "boolean" ||
        typeof pin !== "boolean" ||
        typeof skillId !== "string" ||
        (skillId &&
          !all(
            "SELECT 1 FROM workspace_skills WHERE workspace=? AND id=?",
            w,
            skillId,
          ).length)
      )
        throw Error("Invalid card");
      if (share && clean(text) === "[omitted]") throw Error("Private content");
      const body = seal(
        JSON.stringify({
          text: text.trim(),
          topic: topic.trim(),
          skillId,
          pin,
          share,
        }),
      );
      if (previous)
        return run(
          "UPDATE knowledge_cards SET version=version+1,body=? WHERE id=?",
          body,
          previous.id,
        );
      run(
        "INSERT INTO knowledge_cards VALUES(?,?,?,1,?)",
        randomUUID(),
        chat,
        v.revision,
        body,
      );
    });
  }
  // Keep a single active workspace index in RAM. Rebuild on modification.
  let cache;
  function retrieve(w, input) {
    if (!input || clean(input) === "[omitted]") return [];
    const stamp = all("PRAGMA data_version")[0].data_version;
    if (!cache || cache.w !== w || cache.stamp !== stamp) {
      const postings = new Map(),
        pinned = [];
      for (const card of cards(w)) {
        if (!card.share || clean(card.text) === "[omitted]") continue;
        if (card.pin) pinned.push(card);
        for (const [token, weight] of lexical(
          card.text + " " + clean(card.topic),
        )) {
          if (!postings.has(token)) postings.set(token, []);
          postings.get(token).push([card, weight]);
        }
      }
      cache = { w, stamp, postings, pinned };
    }
    const scores = new Map(cache.pinned.map((card) => [card, 1]));
    for (const [token, q] of lexical(input.slice(0, 1200))) {
      for (const [card, x] of cache.postings.get(token) || [])
        scores.set(card, (scores.get(card) || 0) + q * x);
    }
    return [...scores]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([card]) => card.text);
  }
  return {
    cards,
    retrieve,
    clearKnowledge: () => {
      cache = undefined;
    },
    changeCard(...args) {
      cache = undefined;
      return changeCard(...args);
    },
  };
}
module.exports = { knowledge };
