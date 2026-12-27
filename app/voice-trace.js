// Main process only. Never record text, device IDs, destination or raw audio.
const sources = new Set([
  "mic",
  "system",
  "recognizer",
  "provider",
  "controls",
]);
const events = new Set([
  "starting",
  "active",
  "armed",
  "off",
  "clip",
  "recognized",
  "discard",
  "stop",
  "blocked",
  "interrupt",
  "stall",
  "suspend",
  "offline",
  "ready",
  "wake",
  "echo",
  "command",
  "ended",
]);
class VoiceTrace {
  #rows = [];
  constructor(now = () => performance.now()) {
    this.now = now;
  }
  record(session, source, event) {
    if (
      !Number.isSafeInteger(session) ||
      !sources.has(source) ||
      !events.has(event)
    )
      return;
    if (this.#rows.length === 128) this.#rows.shift();
    this.#rows.push({ session, source, event, at: this.now() });
  }
  snapshot() {
    return this.#rows.map((row) => ({ ...row }));
  }
}
function metrics(times, missed, attempts, falseWakes, hours) {
  if (
    !Array.isArray(times) ||
    !times.length ||
    times.some((n) => !Number.isFinite(n) || n < 0) ||
    ![missed, attempts, falseWakes].every(
      (n) => Number.isSafeInteger(n) && n >= 0,
    ) ||
    !attempts ||
    missed > attempts ||
    !Number.isFinite(hours) ||
    hours <= 0
  )
    throw RangeError("Missing voice sample");
  const sorted = times.slice().sort((a, b) => a - b);
  const percentile = (p) => sorted[Math.ceil(p * sorted.length) - 1];
  return {
    p50: percentile(0.5),
    p95: percentile(0.95),
    max: sorted.at(-1),
    missRatio: missed / attempts,
    falsePerHour: falseWakes / hours,
  };
}
module.exports = { VoiceTrace, metrics };
function watchVoicePower(power, active, stop) {
  const suspend = () => {
    if (active()) stop();
  };
  power.on("lock-screen", suspend);
  power.on("suspend", suspend);
}
module.exports.watchVoicePower = watchVoicePower;
