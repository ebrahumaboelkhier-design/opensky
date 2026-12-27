// Only generated fixtures in a new temporary directory. No user profile.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const { openMemory } = require("../app/workspace-memory");
const { desktopMemory } = require("../app/desktop-memory");
const { change } = require("../app/skill-library");
const { destination } = require("../app/chat-context");
const target = destination("custom", "demo", "http://127.0.0.1:1234");
const source = "تجربة ترحيل محادثة";
const fact = "بطاقة تجريبية مستقلة";
function seed(root, safeStorage) {
  for (const version of ["p01", "r7"]) {
    const directory = path.join(root, version);
    fs.mkdirSync(directory);
    const db = openMemory({ directory, safeStorage, enabled: true });
    const { workspace: w, chat: c } = db.desktop();
    db.append(w, c, 0, [
      { kind: "user", text: source },
      { kind: "assistant", text: "رد تجريبي" },
      { kind: "checkpoint", text: "replied" },
    ]);
    if (version === "r7") {
      change(db, w, {
        name: "صباح",
        source: "open calculator then open chrome",
      });
      db.localPlan(w, c, {
        state: "uncertain",
        next: 1,
        commands: ["open calculator", "open chrome"],
      });
    }
    db.close();
    const file = path.join(directory, "memory", "workspaces.sqlite");
    const legacy = new DatabaseSync(file);
    legacy.exec("DROP TABLE knowledge_cards;");
    if (version === "p01")
      legacy.exec(
        "DROP TABLE local_plans; DROP TABLE workspace_skills; DROP TABLE vault_vectors; DROP TABLE context_settings; DROP TABLE selections; PRAGMA user_version=1;",
      );
    legacy.close();
    assert.ok(!fs.readFileSync(file).includes(Buffer.from(source)));
  }
}
function upgrade(root, safeStorage) {
  for (const version of ["p01", "r7"]) {
    const directory = path.join(root, version);
    const db = openMemory({ directory, enabled: true, safeStorage });
    const { workspace: w, chat: c, revision } = db.desktop();
    assert.equal(revision, 3);
    assert.equal(db.page(w, c)[0].text, source);
    assert.equal(db.skills(w).length, version === "p01" ? 0 : 1);
    if (version === "r7") {
      assert.equal(db.skills(w)[0].name, "صباح");
      assert.deepEqual(db.skills(w)[0].commands, [
        "open calculator",
        "open chrome",
      ]);
      assert.equal(db.localPlan(w, c).state, "uncertain");
    }
    db.changeCard(w, c, {
      text: fact,
      topic: "",
      skillId: "",
      share: true,
      pin: true,
      revision: 1,
    });
    const receive = db.change({ workspace: w, chat: c }, "chat", "استقبال");
    db.savePreferences(w, receive.chat, {
      pin: "",
      scope: target.id,
      retrieve: true,
    });
    db.close();
  }
}
async function verify(root, safeStorage, revoked) {
  for (const version of ["p01", "r7"]) {
    const directory = path.join(root, version);
    const journal = desktopMemory({ directory, enabled: true, safeStorage });
    const ask = async (provider, expected, audio) => {
      let sent;
      const client = {
        ask: (...args) => {
          sent = args;
        },
      };
      await journal.ask(client, "تجربة", provider, audio);
      assert.equal((sent[3] || "").includes(fact), expected);
      journal.reply(client, "تم");
    };
    await ask(target, !revoked);
    await ask(target, !revoked, Buffer.from([0]));
    await ask(destination("custom", "demo", "http://127.0.0.1:4321"), false);
    await ask(destination("custom", "other", "http://127.0.0.1:1234"), false);
    const page = journal.browse();
    const card = page.cards[0];
    const current = { chat: page.chat, workspace: page.workspace };
    if (!revoked) {
      if (version === "r7")
        journal.browse("card", { ...card, ...current, share: false });
      else
        journal.browse(
          "context",
          {
            ...current,
            scope: target.id,
            pin: "",
            enabled: true,
            retrieve: false,
          },
          target,
        );
      await ask(target, false);
    } else {
      journal.browse("card", { ...card, ...current, remove: true });
      const sourcePage = journal.browse("openChat", card.chat);
      assert.equal(sourcePage.events[0].text, source);
      assert.equal(sourcePage.cards.length, 0);
      const other = journal.browse("workspace", "مساحة منفصلة");
      assert.equal(other.skills.length, 0);
      assert.equal(other.events.length, 0);
      assert.deepEqual(
        await journal.browse("vault", {
          workspace: other.workspace,
          chat: other.chat,
          query: "ترحيل",
        }),
        [],
      );
    }
    journal.close();
  }
}
module.exports = { seed, upgrade, verify };
