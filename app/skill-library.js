const { randomUUID } = require("node:crypto");
const { skill } = require("./local-skill");
const plans = require("./local-plan");
const fold = (s) =>
  s
    .normalize("NFC")
    .replace(/[\u064b-\u065fـ]/gu, "")
    .replace(/[أإآ]/gu, "ا")
    .replace(/\s+/gu, " ")
    .trim()
    .toLowerCase();
function change(db, w, { name, source, id, remove }) {
  const rows = db.skills(w);
  const old = rows.find((s) => s.id === id);
  if (id && !old) throw Error("Unknown skill");
  if (remove && old) {
    db.saveSkill(w, id, null);
    return old;
  }
  if (
    typeof name !== "string" ||
    typeof source !== "string" ||
    source.length > 500 ||
    !fold(name)
  )
    throw Error("Invalid skill");
  const draft = skill("/skill-learn " + name + " = " + source)?.save;
  if (
    !draft ||
    draft.name !== name.trim().normalize("NFC") ||
    rows.some((s) => s.id !== id && fold(s.name) === fold(name))
  )
    throw Error("Invalid or duplicate skill");
  const next = { ...draft, updated: Date.now() };
  const key = old?.id || randomUUID();
  db.saveSkill(w, key, next);
  return { ...next, id: key };
}
function resolve(rows, op, name, old) {
  const item = rows.find((s) => fold(s.name) === fold(name));
  if (!item) throw Error("Unknown skill");
  const source = skill("/skill-run " + item.name, item)?.source;
  if (!source) throw Error("Invalid skill");
  if (op === "run") {
    if (old && !["completed", "cancelled"].includes(old.state))
      throw Error("Pending plan");
    return { ...plans.createPlan(source), skillId: item.id, name: item.name };
  }
  if (!old || old.skillId !== item.id || old.commands.join(" then ") !== source)
    throw Error("Different plan");
  const uncertain = ["running", "uncertain"].includes(old.state);
  if (uncertain !== (op === "verified"))
    throw Error("Verify the interrupted step first");
  const remaining = old.commands
    .slice(old.next + Number(uncertain))
    .join(" then ");
  const next = plans.resume(
    old,
    ((uncertain ? "verified " : "") + remaining).trim(),
  );
  if (!next) throw Error("Cannot resume");
  return next;
}
function spoken(text) {
  const s = text
    .normalize("NFC")
    .replace(/[.!?؟،]+$/u, "")
    .trim();
  const teach =
    /^(?:تعلم مهارة|اتعلم مهارة|learn skill)\s+(.+?)\s+(?:خطواتها|عبارة عن|steps)\s+(.+)$/iu.exec(
      s,
    );
  if (teach) return { op: "learn", name: teach[1], source: teach[2] };
  const match =
    /^(شغل|شغّل|كمل|استكمل|run|resume)\s+(?:مهارة|skill)\s+(.+)$/iu.exec(s);
  if (match)
    return {
      op: /^(شغل|run)$/iu.test(fold(match[1])) ? "run" : "resume",
      name: match[2],
    };
  if (
    /^(?:تعلم مهارة|اتعلم مهارة|learn skill|شغّل مهارة|شغل مهارة|كمل مهارة|run skill|resume skill)(?:\s|$)/iu.test(
      s,
    )
  )
    return { op: "invalid" };
}
module.exports = { change, resolve, spoken, fold };
