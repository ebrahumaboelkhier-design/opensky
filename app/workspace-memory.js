// Main process only. Call after app readiness and explicit user opt-in.
const { DatabaseSync } = require("node:sqlite");
const { randomUUID } = require("node:crypto");
const { mkdirSync, openSync, closeSync, chmodSync } = require("node:fs");
const { join } = require("node:path");

function openMemory({ directory, safeStorage, enabled = false }) {
  if (enabled !== true) return null;
  function checkStorage() {
    if (
      !safeStorage.isEncryptionAvailable() ||
      safeStorage.getSelectedStorageBackend?.() === "basic_text"
    )
      throw Error("Protected storage unavailable");
  }
  checkStorage();
  const folder = join(directory, "memory");
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  const file = join(folder, "workspaces.sqlite");
  closeSync(openSync(file, "a", 0o600));
  if (process.platform !== "win32") chmodSync(file, 0o600);
  const db = new DatabaseSync(file);
  const run = (sql, ...args) => db.prepare(sql).run(...args);
  const all = (sql, ...args) => db.prepare(sql).all(...args);
  function atomic(write) {
    db.exec("BEGIN IMMEDIATE");
    try {
      const result = write();
      db.exec("COMMIT");
      return result;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }
  try {
    db.exec(
      "PRAGMA foreign_keys=ON; PRAGMA busy_timeout=50; PRAGMA synchronous=FULL;",
    );
    atomic(() => {
      const [{ user_version: version }] = all("PRAGMA user_version");
      if (version === 3) return;
      if (![0, 1, 2].includes(version))
        throw Error("Unsupported memory schema");
      if (!version)
        db.exec(`
        CREATE TABLE workspaces (
          id TEXT PRIMARY KEY, title BLOB NOT NULL
        ) STRICT;
        CREATE TABLE chats (
          id TEXT PRIMARY KEY,
          workspace TEXT NOT NULL REFERENCES workspaces ON DELETE CASCADE,
          title BLOB NOT NULL
        ) STRICT;
        CREATE INDEX by_workspace ON chats(workspace);
        CREATE TABLE events (
          chat TEXT NOT NULL REFERENCES chats ON DELETE CASCADE,
          revision INTEGER NOT NULL,
          kind TEXT NOT NULL CHECK(kind IN ('user','assistant','note','checkpoint')),
          body BLOB NOT NULL, created INTEGER NOT NULL,
          PRIMARY KEY(chat,revision)
        ) STRICT;
        CREATE INDEX checkpoints ON events(chat,revision) WHERE kind='checkpoint';
      `);
      if (version < 2)
        db.exec(`
        CREATE TABLE selections (
          workspace TEXT PRIMARY KEY REFERENCES workspaces ON DELETE CASCADE,
          chat TEXT NOT NULL REFERENCES chats ON DELETE CASCADE
        ) STRICT;
      `);
      db.exec(`
        CREATE TABLE context_settings (
          chat TEXT PRIMARY KEY REFERENCES chats ON DELETE CASCADE,
          settings BLOB NOT NULL
        ) STRICT;
        PRAGMA user_version=3;
      `);
    });
  } catch (error) {
    db.close();
    throw error;
  }

  function seal(text) {
    if (typeof text !== "string" || !text.trim() || text.length > 65536)
      throw Error("Invalid memory text");
    checkStorage();
    return safeStorage.encryptString(text);
  }
  function read(blob) {
    checkStorage();
    return safeStorage.decryptString(Buffer.from(blob));
  }
  function titles(rows) {
    return rows.map(({ id, title }) => ({ id, title: read(title) }));
  }
  function head(workspace, chat) {
    const [row] = all(
      `SELECT (SELECT max(revision) FROM events WHERE chat=chats.id) AS revision
       FROM chats WHERE workspace=? AND id=?`,
      workspace,
      chat,
    );
    if (!row) throw Error("Unknown chat");
    return row.revision ?? 0;
  }
  function decode({ revision, kind, body, created }) {
    return { revision, kind, text: read(body), created };
  }
  function select(workspace, chat) {
    const revision = head(workspace, chat);
    run("INSERT OR REPLACE INTO selections VALUES (?,?)", workspace, chat);
    return { workspace, chat, revision };
  }
  function title(value) {
    if (
      typeof value !== "string" ||
      value.length > 80 ||
      /[\u0000-\u001f]/.test(value)
    )
      throw Error("Invalid title");
    return seal(value.trim());
  }
  const vault = require("./vault").vault({
    db,
    run,
    all,
    seal,
    read,
    atomic,
    checkStorage,
  });
  return {
    ...vault,
    preferences(workspace, chat) {
      head(workspace, chat);
      const [row] = all(
        "SELECT settings FROM context_settings WHERE chat=?",
        chat,
      );
      return row ? JSON.parse(read(row.settings)) : { scope: null, pin: "" };
    },
    savePreferences(workspace, chat, settings) {
      head(workspace, chat);
      run(
        "INSERT OR REPLACE INTO context_settings VALUES (?,?)",
        chat,
        seal(JSON.stringify(settings)),
      );
    },
    excerpts(workspace, chat) {
      head(workspace, chat);
      // Select a whole-turn boundary so an old reply cannot attach to the first request.
      const rows = all(
        "SELECT * FROM events WHERE chat=? AND kind!='note' ORDER BY revision DESC LIMIT 96",
        chat,
      ).reverse();
      const start = rows.findIndex((row) => row.kind === "user");
      if (start < 0) return [];
      const recent = rows.slice(start);
      // Sample earlier requests at a fixed cost regardless of the age of the chat.
      // Include only complete turn starts. Never pair a reply with another request.
      const older = [];
      const stop = recent[0].revision;
      const span = Math.ceil((stop - 1) / 12);
      for (let from = 1; from < stop; from += span) {
        const [question] = all(
          "SELECT * FROM events WHERE chat=? AND revision>=? AND revision<? AND kind='user' ORDER BY revision LIMIT 1",
          chat,
          from,
          Math.min(stop, from + span),
        );
        if (!question) continue;
        older.push(question);
        for (const next of all(
          "SELECT * FROM events WHERE chat=? AND revision>? AND revision<? AND kind!='note' ORDER BY revision LIMIT 3",
          chat,
          question.revision,
          stop,
        )) {
          if (next.kind === "user") break;
          older.push(next);
        }
      }
      recent.unshift(...older);
      return recent.map(decode);
    },
    change(current, action, value) {
      return atomic(() => {
        const { workspace, chat } = current;
        head(workspace, chat);
        switch (action) {
          case "workspace": {
            const id = randomUUID(),
              first = randomUUID();
            run("INSERT INTO workspaces VALUES (?,?)", id, title(value));
            run("INSERT INTO chats VALUES (?,?,?)", first, id, seal("General"));
            return select(id, first);
          }
          case "chat": {
            const id = randomUUID();
            run(
              "INSERT INTO chats VALUES (?,?,?)",
              id,
              workspace,
              title(value),
            );
            return select(workspace, id);
          }
          case "openWorkspace": {
            const [row] = all(
              "SELECT chat FROM selections WHERE workspace=?",
              value,
            );
            const id =
              row?.chat ??
              all(
                "SELECT id FROM chats WHERE workspace=? ORDER BY rowid LIMIT 1",
                value,
              )[0]?.id;
            if (!id) throw Error("Unknown workspace");
            return select(value, id);
          }
          case "openChat":
            return select(workspace, value);
          case "renameChat":
            run("UPDATE chats SET title=? WHERE id=?", title(value), chat);
            break;
          case "renameWorkspace":
            run(
              "UPDATE workspaces SET title=? WHERE id=?",
              title(value),
              workspace,
            );
            break;
          default:
            throw Error("Unknown operation");
        }
        return select(workspace, chat);
      });
    },
    page(workspace, chat, before) {
      const limit = head(workspace, chat) + 1;
      if (before === undefined) before = limit;
      if (!Number.isSafeInteger(before) || before < 1 || before > limit)
        throw Error("Invalid cursor");
      return all(
        "SELECT * FROM events WHERE chat=? AND revision<? ORDER BY revision DESC LIMIT 40",
        chat,
        before,
      )
        .reverse()
        .map(decode);
    },
    // Stable IDs keep the desktop journal separate from user-created chats.
    desktop() {
      const workspace = "desktop";
      const chat = "typed";
      return atomic(() => {
        if (!all("SELECT id FROM workspaces WHERE id=?", workspace).length)
          run(
            "INSERT INTO workspaces VALUES (?,?)",
            workspace,
            seal("Desktop"),
          );
        if (!all("SELECT id FROM chats WHERE id=?", chat).length)
          run(
            "INSERT INTO chats VALUES (?,?,?)",
            chat,
            workspace,
            seal("Typed"),
          );
        const [last] = all(
          "SELECT workspace,chat FROM selections ORDER BY rowid DESC LIMIT 1",
        );
        return last
          ? { ...last, revision: head(last.workspace, last.chat) }
          : select(workspace, chat);
      });
    },
    recent(workspace, chat) {
      head(workspace, chat);
      return all(
        "SELECT * FROM events WHERE chat=? AND kind!='note' ORDER BY revision DESC LIMIT 4",
        chat,
      ).map(decode);
    },
    createWorkspace(title) {
      const id = randomUUID();
      run("INSERT INTO workspaces VALUES (?,?)", id, seal(title));
      return id;
    },
    workspaces: () => titles(all("SELECT * FROM workspaces ORDER BY rowid")),
    createChat(workspace, title) {
      const id = randomUUID();
      run("INSERT INTO chats VALUES (?,?,?)", id, workspace, seal(title));
      return id;
    },
    chats: (workspace) =>
      titles(
        all(
          "SELECT id,title FROM chats WHERE workspace=? ORDER BY rowid",
          workspace,
        ),
      ),
    // A stale callback cannot append over another turn. Commit a message
    // and its checkpoint together, or neither. No commands are replayed.
    append(workspace, chat, expected, entries) {
      if (!Array.isArray(entries) || !entries.length || entries.length > 32)
        throw Error("Invalid batch");
      return atomic(() => {
        let revision = head(workspace, chat);
        if (revision !== expected) throw Error("Stale revision");
        for (const { kind, text } of entries) {
          run(
            "INSERT INTO events VALUES (?,?,?,?,?)",
            chat,
            ++revision,
            kind,
            seal(text),
            Date.now(),
          );
        }
        return revision;
      });
    },
    localPlan(workspace, chat, plan, slot = "local") {
      return atomic(() => {
        head(workspace, chat);
        if (plan !== undefined) {
          run(
            "INSERT OR REPLACE INTO local_plans VALUES (?,?,?)",
            chat,
            slot,
            seal(JSON.stringify(plan)),
          );
          // A power loss cannot commit a demonstration without its draft.
          if (
            slot === "local" &&
            plan?.demo &&
            plan.state === "completed" &&
            plan.next === 1
          ) {
            const [saved] = all(
              "SELECT body FROM local_plans WHERE chat=? AND slot='demo'",
              chat,
            );
            const draft = saved
              ? JSON.parse(read(saved.body))
              : { commands: [] };
            if (draft.last === plan.id) return false;
            if (draft.commands.length >= 8 || plan.commands.length !== 1)
              throw Error("Invalid demo");
            const next = {
              last: plan.id,
              commands: [...draft.commands, plan.commands[0]],
            };
            run(
              "INSERT OR REPLACE INTO local_plans VALUES(?,'demo',?)",
              chat,
              seal(JSON.stringify(next)),
            );
            return true;
          }
          return;
        }
        const [row] = all(
          "SELECT body FROM local_plans WHERE chat=? AND slot=?",
          chat,
          slot,
        );
        return row ? JSON.parse(read(row.body)) : null;
      });
    },
    latestRequest(workspace, chat, expected) {
      if (head(workspace, chat) !== expected) return;
      const [row] = all(
        "SELECT * FROM events WHERE chat=? AND kind='user' ORDER BY revision DESC LIMIT 1",
        chat,
      );
      return row ? decode(row) : undefined;
    },
    history(workspace, chat, after = 0) {
      if (!Number.isSafeInteger(after) || after < 0)
        throw Error("Invalid cursor");
      head(workspace, chat);
      return all(
        "SELECT * FROM events WHERE chat=? AND revision>? ORDER BY revision LIMIT 100",
        chat,
        after,
      ).map(decode);
    },
    latest(workspace, chat) {
      head(workspace, chat);
      const [row] = all(
        "SELECT * FROM events WHERE chat=? AND kind='checkpoint' ORDER BY revision DESC LIMIT 1",
        chat,
      );
      return row ? decode(row) : null;
    },
    deleteChat(workspace, chat) {
      vault.clearIndex();
      return run(
        "DELETE FROM chats WHERE workspace=? AND id=?",
        workspace,
        chat,
      ).changes;
    },
    deleteWorkspace(workspace) {
      vault.clearIndex();
      return run("DELETE FROM workspaces WHERE id=?", workspace).changes;
    },
    close() {
      vault.clearIndex();
      db.close();
    },
  };
}

exports.openMemory = openMemory;
