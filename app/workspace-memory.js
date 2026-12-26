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
      if (version === 1) return;
      if (version !== 0) throw Error("Unsupported memory schema");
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
        PRAGMA user_version=1;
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
  return {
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
        return { workspace, chat, revision: head(workspace, chat) };
      });
    },
    recent(workspace, chat) {
      head(workspace, chat);
      return all(
        "SELECT * FROM events WHERE chat=? ORDER BY revision DESC LIMIT 4",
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
    deleteChat: (workspace, chat) =>
      run("DELETE FROM chats WHERE workspace=? AND id=?", workspace, chat)
        .changes,
    deleteWorkspace: (workspace) =>
      run("DELETE FROM workspaces WHERE id=?", workspace).changes,
    close: () => db.close(),
  };
}

exports.openMemory = openMemory;
