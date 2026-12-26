// A transcript may be revised. Only fixed desktop commands before an explicit
// boundary are eligible. Never parse model output or arbitrary app names here.
const boundary =
  /\s+(?:and then|then|وبعد كده|وبعد كدا|بعد كده|بعد كدا|وبعدين|بعدين|ثم)(?:\s+|$)/iu;
const halt =
  /(?:^|\s)(?:stop|cancel|never mind|ستوب|وقف|وقّف|توقف|استنى|استني|الغي|ألغي|خلاص وقف)(?=\s|$)/iu;
const revise =
  /(?:^|\s)(?:no i mean|i mean|actually|لا قصدي|قصدي|لا بدل كده|لا بدل كدا)(?:\s+|$)/iu;
const commands = new Map([
  ["open chrome", "chrome"],
  ["open google chrome", "chrome"],
  ["افتح كروم", "chrome"],
  ["افتح جوجل كروم", "chrome"],
  ["افتح chrome", "chrome"],
  ["open calculator", "calculator"],
  ["افتح الحاسبة", "calculator"],
  ["افتح الآلة الحاسبة", "calculator"],
  ["scroll down", 600],
  ["scroll up", -600],
  ["انزل تحت", 600],
  ["اطلع فوق", -600],
  ["انزل شوية", 200],
  ["اطلع شوية", -200],
]);
function clean(text) {
  return text
    .replace(/[.,،!?؟؛]+(?=\s|$)/gu, "")
    .replace(/\s+/g, " ")
    .trim();
}
function parse(text) {
  const s = clean(text);
  const key = s.toLowerCase().replace(/^إ/, "ا");
  const v = commands.get(key);
  return v == null
    ? null
    : {
        key,
        step:
          typeof v === "string"
            ? { action: "open", text: v }
            : { action: "scroll", dy: v },
      };
}
function remainder(text, keys) {
  let tail = clean(text);
  for (const key of keys) {
    const split = boundary.exec(tail);
    if (parse(split ? tail.slice(0, split.index) : tail)?.key !== key)
      return null;
    tail = split ? tail.slice(split.index + split[0].length) : "";
  }
  return tail;
}
function localSteps(input) {
  if (typeof input !== "string" || input.length > 500) return;
  const steps = clean(input).split(boundary).map(parse);
  if (steps.length <= 8 && steps.every(Boolean)) return steps;
}
const pauseEnd = /(?:^|\s)(?:pause|استنى|استني|لحظة)$/iu;
const resumeVoice = /^(?:resume|كمل|كمل من آخر نقطة)$/iu;
const stopRest = /(?:^|\s)(?:خلاص|سيبك من ده|غيرها|ارجع|pause|لحظة)(?=\s|$)/iu;
const control =
  /^(?:pause|stop|cancel|never mind|استنى|استني|لحظة|خلاص|وقف|الغي|ألغي|سيبك من ده|ارجع|غيرها|resume|كمل|كمل من آخر نقطة)$/iu;
class EarlyActions {
  constructor(client, allowed, engine) {
    this.engine = engine;
    this.client = client;
    this.allowed = allowed;
    this.reset();
  }
  reset() {
    this.turn?.controller.abort();
    this.turn = { controller: new AbortController(), keys: [] };
  }
  pause(turn) {
    if (turn.blocked) return;
    turn.blocked = true;
    this.client.stopPreview?.();
    if (turn.running) {
      if (this.engine) turn.failed = true;
      this.client.cancel();
    }
  }
  dispatch(t, command) {
    const run = async (signal) => {
      signal.throwIfAborted();
      if (t !== this.turn || t.failed || !this.allowed() || this.client.closed)
        throw Error("Cancelled");
      const cancel = () => {
        if (t === this.turn) this.client.cancel();
      };
      signal.addEventListener("abort", cancel, { once: true });
      try {
        await this.client.act([command.step], true);
        signal.throwIfAborted();
      } finally {
        signal.removeEventListener("abort", cancel);
      }
    };
    return this.engine
      ? this.engine.schedule(run, {
          resource: "desktop",
          signal: t.controller.signal,
          priority: 10,
        })
      : this.client.act([command.step], true);
  }
  partial(text) {
    const t = this.turn;
    if (this.engine && (this.client.systemAudio || this.client.omniReadOnly))
      return;
    if (t.blocked || t.finishing || !this.allowed()) return;
    const words = clean(text);
    if (
      (this.engine &&
        (control.test(words) ||
          pauseEnd.test(words) ||
          stopRest.test(words))) ||
      halt.test(words) ||
      revise.test(words) ||
      /(?:^|\s)(?:no|لا|مش|don't|not)(?:\s|$)/i.test(words)
    ) {
      this.pause(t);
      return;
    }
    const tail = remainder(words, t.keys);
    if (tail === null) {
      this.pause(t);
      return;
    }
    if (t.failed || t.running || t.keys.length >= 3) return;
    const split = boundary.exec(tail);
    const command = split && parse(tail.slice(0, split.index));
    const threshold = this.engine && this.client.speech?.took > 400 ? 3 : 2;
    t.readings = command && t.candidate === command.key ? t.readings + 1 : 1;
    const stable = command && t.readings >= threshold;
    t.candidate = command?.key;
    if (!stable) return;
    t.candidate = null;
    t.keys.push(command.key);
    t.running = Promise.resolve()
      .then(async () => {
        if (t !== this.turn || t.blocked || !this.allowed()) {
          t.blocked = true;
          return;
        }
        await this.dispatch(t, command);
        if (
          t === this.turn &&
          !t.blocked &&
          this.client.earlyFeedback?.(command.key, command.step) === false
        )
          t.failed = true;
      })
      .catch(() => {
        t.failed = true;
      })
      .finally(() => {
        t.running = null;
      });
  }
  async deliver(audio, pending, submit) {
    const t = this.turn;
    if (
      this.engine &&
      (this.client.systemAudio || this.client.omniReadOnly || t.finishing)
    )
      return;
    t.finishing = true;
    this.client.stopPreview?.();
    const client = this.client;
    const speech = client.speech;
    const current = () => this.turn === t && !client.closed && this.allowed();
    try {
      if (
        !this.engine &&
        !t.keys.length &&
        !t.blocked &&
        !halt.test(clean(pending?.text || "")) &&
        !revise.test(clean(pending?.text || ""))
      ) {
        this.reset();
        return submit(audio, pending);
      }
      const transcribe = (signal) => speech.transcript(audio, signal, pending);
      const final = this.engine
        ? await this.engine.schedule(transcribe, {
            signal: t.controller.signal,
            priority: 20,
          })
        : await transcribe(t.controller.signal);
      if (!current()) return;
      const words = clean(final || "");
      if (this.engine) {
        const saved = this.paused;
        this.paused = null;
        const pause = pauseEnd.exec(words);
        if (pause || control.test(words) || stopRest.test(words)) {
          const inFlight = !!t.running;
          this.pause(t);
          await t.running;
          if (!current()) return;
          if (
            resumeVoice.test(words) &&
            saved &&
            saved.until > Date.now() &&
            !t.keys.length &&
            !inFlight
          ) {
            const local = saved.command;
            await this.dispatch(t, local);
            if (current())
              client.done(
                client.earlyFeedback?.(local.key, local.step) === false
                  ? "Paused · Check the screen before continuing."
                  : "Done",
              );
            return;
          }
          if (pause && !inFlight && !t.failed) {
            const tail = remainder(words.slice(0, pause.index), t.keys);
            const command = tail && parse(tail);
            if (
              command &&
              command.step.action === "open" &&
              !t.keys.includes(command.key)
            ) {
              this.paused = { command, until: Date.now() + 30000 };
              return client.done("Paused");
            }
          }
          client.done("Paused · Check the screen before continuing.");
          return;
        }
      }
      if (halt.test(words) || (this.engine && revise.test(words) && t.running))
        this.pause(t);
      if (this.engine && !words)
        return client.done("Paused · Check the screen before continuing.");
      if (
        this.engine &&
        !t.keys.length &&
        !t.blocked &&
        !halt.test(words) &&
        !revise.test(words)
      ) {
        this.reset();
        return submit(audio, {
          ...pending,
          text: final,
          last: true,
          result: Promise.resolve(final),
          controller: pending?.controller ?? new AbortController(),
        });
      }
      await t.running;
      if (!current()) return;
      const correction = revise.exec(words);
      let rest = correction
        ? words.slice(correction.index + correction[0].length)
        : remainder(words, t.keys);
      if (
        !words ||
        halt.test(words) ||
        t.failed ||
        rest === null ||
        (t.blocked && !correction)
      ) {
        return client.done("Paused · Check the screen before continuing.");
      }
      if (this.engine && correction && t.keys.length) {
        // A speaker may repeat the completed prefix in the replacement.
        const suffix = remainder(rest, t.keys);
        if (suffix !== null) rest = suffix;
        else if (
          t.keys.some(
            (k) =>
              JSON.stringify(parse(k).step) ===
              JSON.stringify(parse(rest.split(boundary)[0])?.step),
          )
        )
          rest = "";
      }
      if (!rest)
        return client.done(
          correction ? "Paused · Say the correction." : "Done",
        );
      const local = parse(rest);
      if (local) {
        await this.dispatch(t, local);
        if (
          this.engine &&
          current() &&
          client.earlyFeedback?.(local.key, local.step) === false
        )
          return client.done("Paused · Check the screen before continuing.");
        if (current()) client.done("Done");
      } else {
        // The completed prefix and the unedited audio must never be replayed.
        await client.ask(rest);
      }
    } catch (error) {
      if (current()) client.error(error.message);
    } finally {
      if (t === this.turn) this.reset();
    }
  }
}
module.exports = { EarlyActions, localSteps };
