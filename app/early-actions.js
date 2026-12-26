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
class EarlyActions {
  constructor(client, allowed) {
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
    if (turn.running) this.client.cancel();
  }
  partial(text) {
    const t = this.turn;
    if (t.blocked || t.finishing || !this.allowed()) return;
    const words = clean(text);
    if (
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
    const stable = command && t.candidate === command.key;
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
        await this.client.act([command.step], true);
        if (
          t === this.turn &&
          !t.blocked &&
          this.client.earlyFeedback?.(command.key) === false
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
    t.finishing = true;
    this.client.stopPreview?.();
    const client = this.client;
    const speech = client.speech;
    const current = () => this.turn === t && !client.closed && this.allowed();
    try {
      if (
        !t.keys.length &&
        !t.blocked &&
        !halt.test(clean(pending?.text || "")) &&
        !revise.test(clean(pending?.text || ""))
      ) {
        this.reset();
        return submit(audio, pending);
      }
      const final = await speech.transcript(
        audio,
        t.controller.signal,
        pending,
      );
      if (!current()) return;
      const words = clean(final || "");
      if (halt.test(words)) this.pause(t);
      await t.running;
      if (!current()) return;
      const correction = revise.exec(words);
      const rest = correction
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
      if (!rest)
        return client.done(
          correction ? "Paused · Say the correction." : "Done",
        );
      const local = parse(rest);
      if (local) {
        await client.act([local.step], true);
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
module.exports = { EarlyActions };
