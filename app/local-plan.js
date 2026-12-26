// The only resumable actions are literals from the same closed vocabulary
// used by early voice. A journal entry is data, never permission to run.
const { validate } = require("./commands");
const { randomUUID } = require("node:crypto");
const { localSteps } = require("./early-actions");
function createPlan(input) {
  const commands = localSteps(input);
  if (!commands) return;
  return {
    id: randomUUID(),
    created: Date.now(),
    commands: commands.map((c) => c.key),
    next: 0,
    state: "paused",
  };
}
function readPlan(record) {
  if (
    !record ||
    !Array.isArray(record.commands) ||
    !Number.isInteger(record.next) ||
    record.next < 0 ||
    record.next > record.commands.length
  )
    return;
  const steps = localSteps(record.commands.join(" then "));
  if (
    !steps ||
    steps.length !== record.commands.length ||
    steps.some((x, i) => x.key !== record.commands[i])
  )
    return;
  return steps;
}
function describe(plan) {
  if (!readPlan(plan)) return "No saved request.";
  const { state, commands, next } = plan;
  return [
    (state === "running" ? "uncertain" : state) +
      " · " +
      next +
      "/" +
      commands.length,
    ...commands.map(
      (s, i) =>
        (i < next
          ? "✓ "
          : i === next && ["running", "uncertain"].includes(state)
            ? "? "
            : "· ") + s,
    ),
  ].join("\n");
}
function resume(plan, remaining) {
  if (
    !readPlan(plan) ||
    !["paused", "running", "uncertain"].includes(plan.state)
  )
    return;
  // Require an exact fresh instruction for the unstarted suffix. A crash
  // between input and verification makes the in-flight step ambiguous.
  if (
    plan.next === plan.commands.length - 1 &&
    plan.state !== "paused" &&
    remaining === "verified"
  ) {
    return {
      ...plan,
      next: plan.commands.length,
      state: "completed",
      reviewed: Date.now(),
    };
  }
  const next = plan.next + Number(plan.state !== "paused");
  if (
    next >= plan.commands.length ||
    remaining !==
      (plan.state === "paused" ? "" : "verified ") +
        plan.commands.slice(next).join(" then ")
  )
    return;
  return { ...plan, next, state: "paused", reviewed: Date.now() };
}
async function executePlan(engine, plan, { signal, save, act, current }) {
  const steps = readPlan(plan);
  if (!steps || plan.state !== "paused" || plan.next >= steps.length)
    throw Error("Invalid plan");
  function mark(state) {
    const snapshot = { ...plan, state, updated: Date.now() };
    save(snapshot);
    Object.assign(plan, snapshot);
  }
  validate(steps.map((x) => x.step));
  const start = plan.next;
  const nodes = steps.slice(start).map(({ step }, i) => ({
    id: i,
    after: i ? [i - 1] : [],
    resource: "desktop",
    run: async (token) => {
      token.throwIfAborted();
      if (!current()) throw Error("Cancelled");
      mark("running");
      const verified = await act(step, token);
      token.throwIfAborted();
      if (!current() || verified !== true) return false;
      plan.next++;
      try {
        mark(plan.next === steps.length ? "completed" : "paused");
      } catch (e) {
        plan.next--;
        throw e;
      }
      return true;
    },
    verify: (value) => value === true,
  }));
  try {
    await engine.graph(nodes, signal);
  } catch (e) {
    if (plan.state === "running" && current()) mark("uncertain");
    throw e;
  }
  return plan.state === "completed" && plan.next === steps.length;
}
module.exports = { createPlan, describe, executePlan, resume };
