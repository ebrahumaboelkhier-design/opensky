// Main process only. Local storage does not imply consent to send history.
const { contextFor, clean } = require("./chat-context");
const checkpoint = (text) => ({ kind: "checkpoint", text });

function desktopMemory(options) {
  if (options.enabled !== true) return;
  let db, workspace, chat, revision, active;
  let starting = false,
    search;
  function close() {
    search?.abort();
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
    const last = recent().find((row) => row.kind !== "note");
    if (last?.kind === "checkpoint" && last.text === "pending")
      append(checkpoint("interrupted"));
  } catch {
    unavailable();
  }

  function track(state) {
    if (!active?.progress || !db) return;
    try {
      db.localPlan(
        workspace,
        chat,
        { ...active.progress, state, updated: Date.now() },
        "model",
      );
    } catch {
      // A failed optional checkpoint must never cause an action retry.
      active.progress = null;
    }
  }
  function settle(state, answer) {
    if (!active) return;
    track(state);
    active = undefined;
    try {
      if (typeof answer === "string" && answer.trim())
        append({ kind: "assistant", text: answer }, checkpoint(state));
      else append(checkpoint(state));
    } catch {
      unavailable();
    }
  }
  function note(text) {
    if (!db) return;
    try {
      append({ kind: "note", text });
    } catch {}
  }
  function changeSkill(value) {
    if (!db || active) throw Error("Memory unavailable");
    if (value.id && db.pendingSkills(workspace).some((p) => p.id === value.id))
      throw Error("Pending run");
    const item = require("./skill-library").change(db, workspace, value);
    note(
      (value.remove ? "Removed" : value.id ? "Edited" : "Learned") +
        " · " +
        item.name +
        " · " +
        item.commands.join(" → "),
    );
    return item;
  }
  return {
    note,
    changeSkill,
    skills: () => db.skills(workspace),
    cancelSearch: () => search?.abort(),
    browse(action = "list", value, target) {
      if (!db || active) throw Error("Journal not ready");
      search?.abort();
      let focus;
      if (["vault", "skill", "jump", "card"].includes(action)) {
        if (value?.workspace !== workspace || value?.chat !== chat)
          throw Error("Stale view");
        if (action === "vault") {
          search = new AbortController();
          return db.search(workspace, value.query, {
            model: value.semantic ? options.embeddingModel : null,
            request: options.embeddingRequest,
            signal: search.signal,
            related: value.related
              ? { chat, revision: value.related }
              : undefined,
          });
        }
        if (action === "card") db.changeCard(workspace, chat, value);
        else if (action === "skill") changeSkill(value);
        else {
          const limit = db.page(workspace, value.target).at(-1)?.revision;
          if (
            !Number.isSafeInteger(value.revision) ||
            value.revision < 1 ||
            value.revision > limit ||
            !limit
          )
            throw Error("Unknown event");
          focus = value.revision;
          ({ workspace, chat, revision } = db.change(
            { workspace, chat },
            "openChat",
            value.target,
          ));
        }
        action = "list";
      }
      if (action === "context") {
        if (
          !target ||
          value?.chat !== chat ||
          value?.scope !== target.id ||
          typeof value.enabled !== "boolean" ||
          typeof value.pin !== "string" ||
          value.pin.length > 600
        )
          throw Error("Invalid context settings");
        db.savePreferences(workspace, chat, {
          scope: value.enabled ? target.id : null,
          ...(value.enabled && value.retrieve === true
            ? { retrieve: true }
            : {}),
          pin: value.pin.trim(),
        });
        action = "list";
      }
      if (action !== "list" && action !== "older") {
        if (["workspace", "openWorkspace"].includes(action)) db.clearIndex();
        ({ workspace, chat, revision } = db.change(
          { workspace, chat },
          action,
          value,
        ));
      }
      const events = db.page(
        workspace,
        chat,
        action === "older"
          ? value
          : focus
            ? Math.min(focus + 12, revision + 1)
            : undefined,
      );
      const settings = db.preferences(workspace, chat);
      return {
        focus,
        cards: db.cards(workspace),
        demonstration: options.tasks
          ? db.localPlan(workspace, chat, undefined, "demo")?.commands
          : undefined,
        recovery: options.tasks
          ? db.localPlan(workspace, chat, undefined, "model")
          : null,
        skills: db.skills(workspace),
        pendingSkills: db.pendingSkills(workspace),
        plan: db.localPlan(workspace, chat),
        semantic: !!options.embeddingModel,
        context: target
          ? {
              scope: target.id,
              label: target.label,
              limit: target.limit,
              enabled: settings.scope === target.id,
              ...(settings.retrieve && settings.scope === target.id
                ? { retrieve: true }
                : {}),
              pin: settings.pin,
            }
          : null,
        workspace,
        chat,
        workspaces: db.workspaces(),
        chats: db.chats(workspace),
        events,
      };
    },
    ask(client, input, target, audio, spoken = !!audio) {
      settle("interrupted");
      const turn = { client };
      let context = "";
      if (db && target) {
        try {
          const settings = db.preferences(workspace, chat);
          if (settings.scope === target.id)
            context = contextFor(
              db.excerpts(workspace, chat),
              input,
              target.limit,
              settings.pin,
              settings.retrieve ? db.retrieve(workspace, input) : [],
            );
        } catch {
          // A failed read must not leak another chat or block the request.
          context = "";
        }
      }
      if (db) {
        try {
          append({ kind: "user", text: input }, checkpoint("pending"));
          active = turn;
          if (options.tasks && !spoken) {
            // Link to the encrypted user event. Never copy prompts, custom
            // roots, credentials or tool arguments into a progress record.
            const label = (value) =>
              typeof value === "string" &&
              /^[\w./:-]{1,80}$/.test(value) &&
              !value.includes("://") &&
              !/^sk-/i.test(value)
                ? value
                : "";
            turn.progress = {
              revision: revision - 1,
              provider: label(client.provider),
              model: label(client.model),
              steps: [],
              batch: 0,
              index: 0,
              total: 0,
            };
            track("pending");
          }
        } catch {
          unavailable();
        }
      }
      // Some realtime clients synchronously interrupt during ask().
      starting = true;
      try {
        const result = audio
          ? client.ask(input, audio, undefined, context)
          : context
            ? client.ask(input, undefined, undefined, context)
            : client.ask(input);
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
    progress(client, index, total) {
      if (!active?.progress || client !== active.client) return;
      const p = active.progress;
      if (index === 0) p.batch++;
      p.index = index + 1;
      p.total = total;
      p.steps.push({ batch: p.batch, index: p.index, result: "attempted" });
      if (p.steps.length > 64) p.steps.shift();
      track("started");
    },
    checked(client, index, uncertain) {
      const p = active?.progress;
      const step = p?.steps.at(-1);
      if (
        !step ||
        active.client !== client ||
        step.index !== index + 1 ||
        step.batch !== p.batch
      )
        return;
      step.result = uncertain ? "uncertain" : "guard checked";
      track("started");
    },
    reviewSource(number, target) {
      if (
        !options.tasks ||
        !db ||
        active ||
        !target?.id ||
        !Number.isSafeInteger(number) ||
        number < 1
      )
        return;
      const w = workspace,
        c = chat,
        head = revision;
      const load = () => {
        if (
          !db ||
          active ||
          workspace !== w ||
          chat !== c ||
          revision !== head ||
          db.preferences(w, c).scope !== target.id
        )
          return;
        const p = db.localPlan(w, c, undefined, "model");
        if (!p || p.revision !== number) return;
        const event = db.latestRequest(w, c, head);
        if (event?.revision !== number || event.kind !== "user") return;
        const goal = clean(event.text);
        if (!goal || goal === "[omitted]") return;
        const data = {
          goal,
          lastBatch: p.batch,
          lastAttempt: p.index,
          batchSize: p.total,
        };
        const fits = () =>
          Buffer.byteLength(JSON.stringify(data)) <=
          Math.min(4800, target.limit);
        if (!fits()) return;
        data.recent = [];
        for (const step of (p.steps ?? []).slice().reverse()) {
          data.recent.unshift([step.batch, step.index, step.result]);
          if (!fits()) {
            data.recent.shift();
            break;
          }
        }
        return fits() ? JSON.stringify(data) : undefined;
      };
      if (load()) return load;
    },
    report() {
      const p = db?.localPlan(workspace, chat, undefined, "model");
      if (!p) return "No saved request.";
      const state = ["pending", "started"].includes(p.state)
        ? "interrupted"
        : p.state;
      return [
        state + " · #" + p.revision,
        [p.provider, p.model].filter(Boolean).join(" · "),
        p.batch
          ? "Batch " + p.batch + " · last attempted " + p.index + "/" + p.total
          : "",
        ...(p.steps ?? [])
          .slice(-8)
          .map((s) => "  " + s.batch + "." + s.index + " · " + s.result),
        "Check the result before continuing.",
      ]
        .filter(Boolean)
        .join("\n");
    },
    clearDemo() {
      if (!db || active || !options.tasks) throw Error("Unavailable");
      db.localPlan(workspace, chat, { commands: [] }, "demo");
    },
    demoPlan(input) {
      if (!db || active || !options.tasks) throw Error("Unavailable");
      const old = db.localPlan(workspace, chat);
      const prior =
        db.localPlan(workspace, chat, undefined, "demo")?.commands || [];
      const plan = require("./local-plan").createPlan(input);
      if (
        !plan ||
        plan.commands.length !== 1 ||
        prior.length >= 8 ||
        (old && !["completed", "cancelled"].includes(old.state))
      )
        throw Error("Pending or invalid demonstration");
      return { ...plan, demo: true };
    },
    planStore() {
      if (!db) throw Error("Journal not ready");
      const w = workspace,
        c = chat;
      return {
        read: () => db.localPlan(w, c),
        save: (plan) => {
          if (w !== workspace || c !== chat) throw Error("Changed chat");
          if (
            plan.skillId &&
            !plan.updated &&
            db
              .pendingSkills(w)
              .some((p) => p.id === plan.skillId && p.chat !== c)
          )
            throw Error("Skill pending in another chat");
          if (db.localPlan(w, c, plan) === true)
            note("Demo · " + plan.commands[0]);
          if (plan.skillId)
            note(
              "Skill · " +
                plan.name +
                " · " +
                plan.state +
                " · " +
                plan.next +
                "/" +
                plan.commands.length +
                " · " +
                plan.id,
            );
        },
      };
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
