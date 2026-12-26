// Main process only. Nothing from this journal enters a provider request.
const checkpoint = (text) => ({ kind: "checkpoint", text });

function desktopMemory(options) {
  if (options.enabled !== true) return;
  let db, workspace, chat, revision, active;
  let starting = false;
  function close() {
    const current = db;
    db = active = undefined;
    try {
      current?.close();
    } catch {
      // Never delay shutdown or log private storage errors.
    }
  }
  function unavailable() {
    close();
    console.warn("Opensky workspace memory unavailable for this session.");
  }
  function append(...events) {
    revision = db.append(workspace, chat, revision, events);
  }
  function recent() {
    return db.recent(workspace, chat);
  }
  try {
    db = require("./workspace-memory").openMemory(options);
    ({ workspace, chat, revision } = db.desktop());
    const last = recent()[0];
    if (last?.kind === "checkpoint" && last.text === "pending")
      append(checkpoint("interrupted"));
  } catch {
    unavailable();
  }

  function settle(state, answer) {
    if (!active) return;
    active = undefined;
    try {
      if (typeof answer === "string" && answer.trim())
        append({ kind: "assistant", text: answer }, checkpoint(state));
      else append(checkpoint(state));
    } catch {
      unavailable();
    }
  }
  return {
    browse(action = "list", value) {
      if (!db || active) throw Error("Journal not ready");
      if (action !== "list" && action !== "older") {
        ({ workspace, chat, revision } = db.change(
          { workspace, chat },
          action,
          value,
        ));
      }
      const events = db.page(
        workspace,
        chat,
        action === "older" ? value : undefined,
      );
      return {
        workspace,
        chat,
        workspaces: db.workspaces(),
        chats: db.chats(workspace),
        events,
      };
    },
    ask(client, input) {
      settle("interrupted");
      const turn = { client };
      if (db) {
        try {
          append({ kind: "user", text: input }, checkpoint("pending"));
          active = turn;
        } catch {
          unavailable();
        }
      }
      // Some realtime clients synchronously interrupt during ask().
      starting = true;
      try {
        const result = client.ask(input);
        return Promise.resolve(result).catch((error) => {
          if (active === turn) settle("interrupted");
          throw error;
        });
      } catch (error) {
        settle("interrupted");
        throw error;
      } finally {
        starting = false;
      }
    },
    cancel() {
      if (!starting) settle("interrupted");
    },
    reply(client, answer, uncertain) {
      if (active && active.client === client)
        settle(uncertain ? "unverified" : "replied", answer);
    },
    recall() {
      if (db) {
        try {
          const rows = recent();
          const index = rows.findIndex((row) => row.kind === "user");
          if (index < 0) return "No saved request.";
          const reply = rows
            .slice(0, index)
            .find((row) => row.kind === "assistant");
          return [rows[0].text, rows[index].text, reply?.text]
            .filter(Boolean)
            .join("\n\n");
        } catch {
          unavailable();
        }
      }
      return "Workspace memory unavailable.";
    },
    close() {
      settle("interrupted");
      close();
    },
  };
}

exports.desktopMemory = desktopMemory;
