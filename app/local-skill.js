// Only explicitly typed examples from the closed local plan vocabulary.
// Keep a single device-local slot. A run always gets a new plan ID.
const { createPlan } = require("./local-plan");
const namePattern = /^[\p{L}\p{M}\p{N} _-]{1,40}$/u;
function skill(input, saved) {
  const match = /^\/skill-(learn|show|run|forget)(?:\s+(.+))?$/u.exec(
    input.trim(),
  );
  if (!match) return;
  const [, op, body = ""] = match;
  if (op === "learn") {
    const [left, right, ...extra] = body.split("=");
    const name = left.trim().normalize("NFC");
    const plan = right && createPlan(right.trim());
    if (extra.length || !namePattern.test(name) || !plan)
      return {
        note: "Use /skill-learn name = open calculator then open chrome",
      };
    if (saved)
      return { note: "Check /skill-show and forget the previous skill first." };
    return {
      save: { name, commands: plan.commands },
      note: "Saved · " + name + " · " + plan.commands.join(" → "),
    };
  }
  if (!saved) return { note: "No saved skill." };
  if (op === "forget" && body === saved.name)
    return { remove: true, note: "Skill removed." };
  const source =
    Array.isArray(saved.commands) &&
    saved.commands.every((x) => typeof x === "string")
      ? saved.commands.join(" then ")
      : "";
  const plan = createPlan(source);
  if (
    typeof saved.name !== "string" ||
    !namePattern.test(saved.name) ||
    !plan ||
    JSON.stringify(plan.commands) !== JSON.stringify(saved.commands)
  )
    return { note: "Invalid skill." };
  if (op === "run" && body.normalize("NFC") === saved.name) return { source };
  return { note: saved.name + " · " + plan.commands.join(" → ") };
}
module.exports = { skill };
