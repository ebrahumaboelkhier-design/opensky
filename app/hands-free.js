// Host supplies local recognition, cancellation, transport and UI. No Electron,
// files or provider audio here. One input frame is 20 ms mono PCM16 at 16 kHz.
const { prefix, EchoGuard } = require("./wake-word");
function parse(text, armed, stop, label) {
  const line = text.trim().normalize("NFC");
  const hit = prefix(line, label);
  const rest = line.slice(hit?.length ?? 0);
  const control = rest
    .replace(/[\u064b-\u0652ـ]/gu, "")
    .replace(/[.!?؟،]+$/u, "")
    .trim();
  if (
    stop(control) ||
    /^(وقف|توقف|اقفل المايك|stop listening)$/iu.test(control)
  )
    return { kind: "stop" };
  if (armed && !hit) return;
  if (!control) return hit ? { kind: "wake" } : undefined;
  if (/^(standby|go to sleep|ارجع لوضع الانتظار|وضع الانتظار)$/iu.test(control))
    return { kind: "standby" };
  if (
    /^(pause|wait|cancel|cancel task|استنى|استني|انتظر|الغي المهمة|ألغي المهمة|إلغاء المهمة)$/iu.test(
      control,
    )
  )
    return { kind: "pause" };
  const correction = rest.replace(
    /^(?:لا[،,]?\s+قصدي|no[،,]?\s+i mean)(?:[،, ]+|$)/iu,
    "",
  );
  return {
    kind: "command",
    text: correction.trim(),
    named: !!hit,
    correct: correction !== rest,
  };
}
function transient(message) {
  return (
    typeof message === "string" &&
    !/key|auth|permission|forbidden|quota|certificate|credential|401|403|429|billing|denied|paused/i.test(
      message,
    ) &&
    /disconnected|lost the connection|connection (?:was )?(?:reset|closed|failed|lost|refused|timed out)|network error|could not reach|couldn.t reach|fetch failed|ECONNRESET|ECONNREFUSED|ETIMEDOUT|upload stalled|could not resolve|ended early|check your local server|timed out\. try again/i.test(
      message,
    )
  );
}
class HandsFree {
  queue = [];
  parts = [];
  loud = 0;
  quiet = 0;
  revision = 0;
  constructor(host, mode) {
    this.host = host;
    this.echo = new EchoGuard(host.now);
    this.label = host.label;
    this.once = mode === "once";
    this.armed = mode !== "continuous";
  }
  mark(source, event) {
    this.host.mark?.(source, event);
  }
  clear() {
    this.audioEligible = false;
    this.overflow = false;
    this.parts = [];
    this.loud = this.quiet = 0;
    this.revision++;
    this.queue.length = 0;
    this.pending?.abort();
    this.pending = null;
  }
  close() {
    this.closed = true;
    this.echo.reset();
    this.probe = null;
    this.retryAbort?.abort();
    this.clear();
    clearTimeout(this.timer);
  }
  // Keep only 200 ms of onset. Drop overlong clips through the next gap,
  // never execute a fragment of a long sentence.
  push(bytes) {
    if (
      this.closed ||
      !(bytes instanceof ArrayBuffer) ||
      bytes.byteLength !== 640
    )
      return;
    if (this.recovering === "speech") return;
    const loud = this.host.loud(bytes);
    this.quiet = loud ? 0 : this.quiet + 1;
    if (this.overflow) {
      if (this.quiet >= 22) this.overflow = false;
      return;
    }
    if (!this.parts.length)
      this.audioEligible = !this.armed && !this.recovering && !this.editing;
    this.parts.push(bytes);
    if (loud) this.loud++;
    if (!this.loud && this.parts.length > 10) this.parts.shift();
    if (this.parts.length > 1500) {
      this.parts = [];
      this.loud = 0;
      this.overflow = true;
      return;
    }
    if (!this.loud || this.quiet < 22) return;
    const clip = { parts: this.parts, eligible: this.audioEligible },
      count = this.loud;
    this.parts = [];
    this.loud = 0;
    if (count < 4) return;
    // Keep chronological order across a slow wake and the following phrase.
    if (this.pending) {
      // Never replace a waiting interruption with a later utterance.
      if (this.queue.length >= 2) return this.sleep();
      this.queue.push(clip);
      return;
    }
    void this.hear(clip);
  }
  async hear(clip) {
    if (this.closed) return;
    this.mark("mic", "clip");
    const rev = this.revision;
    const controller = (this.pending = new AbortController());
    try {
      const text = await this.host.recognize(clip.parts, controller.signal);
      if (this.closed || rev !== this.revision)
        return this.mark("recognizer", "discard");
      this.mark("recognizer", "recognized");
      this.accept(text, clip.eligible ? clip.parts : null);
    } catch (error) {
      if (!this.closed && rev === this.revision) {
        if (
          this.host.localReady &&
          (error.cause?.name === "TimeoutError" ||
            /local whisper disconnected|voice stopped unexpectedly|local whisper took more/i.test(
              error.message,
            ))
        ) {
          this.sleep();
          this.retry("speech");
        } else this.host.fail(error);
      }
    } finally {
      if (this.pending === controller) {
        this.pending = null;
        const next = this.queue.shift();
        if (next && !this.closed) void this.hear(next);
      }
    }
  }
  activate() {
    if (
      this.closed ||
      this.recovering ||
      this.host.testing ||
      !this.armed ||
      this.host.blocked()
    )
      return;
    this.armed = false;
    this.mark("controls", "wake");
    // An overlapping utterance may still be transcribed locally, never uploaded.
    if (!this.loud) this.parts = [];
    this.audioEligible = false;
    this.host.indicate(false);
  }
  accept(text, parts) {
    if (this.closed) return;
    if (this.host.current && !this.host.current()) return this.host.stop();
    const action = parse(text, this.armed, this.host.stopWord, this.label);
    if (action?.kind === "stop") {
      this.mark("recognizer", "stop");
      return this.host.stop();
    }
    if (this.host.testing) {
      return this.host.testResult(action?.kind === "wake");
    }
    if (!action) return;

    if (this.editing || this.host.blocked()) return;
    if (
      (action.kind === "command" || action.kind === "wake") &&
      this.echo.matches(text)
    )
      return this.mark("recognizer", "echo");
    if (action.kind === "standby") return this.sleep();
    if (this.recovering) return;
    if (action.kind === "pause" || action.correct) {
      this.clear();
      this.mark("recognizer", "interrupt");
      this.host.interrupt();
      if (!action.text) return;
    }
    if (this.armed) this.activate();
    if (!this.closed && !this.armed && action.kind === "command") {
      this.mark("recognizer", "command");
      this.host.command(
        action.text,
        action.named || action.correct ? null : parts,
      );
    }
  }
  sleep() {
    this.probe = null;
    this.retryAbort?.abort();
    this.clear();
    clearTimeout(this.timer);
    this.recovering = false;
    this.armed = true;
    this.host.detach();
    this.host.indicate(true);
  }
  recover(message) {
    if (this.closed || this.armed || !transient(message)) return false;
    if (this.recovering) return true;
    this.retry("provider");
    return true;
  }
  online() {
    this.probe?.();
  }
  retry(kind) {
    const speech = kind === "speech";
    this.recovering = kind;
    this.clear();
    if (!speech) this.host.detach();
    this.mark(speech ? "recognizer" : "provider", "offline");
    this.host.offline(kind);
    const attempt = async (n) => {
      if (this.closed || !this.recovering || token !== this.recovery) return;
      if (this.host.current && !this.host.current()) return this.host.stop();
      this.probe = null;
      const controller = (this.retryAbort = new AbortController());
      try {
        if (speech) await this.host.localReady(controller.signal);
        else await this.host.reconnect(controller.signal);
        if (this.closed || token !== this.recovery || !this.recovering) return;
        if (this.host.current && !this.host.current()) return this.host.stop();
        this.recovering = false;
        this.clear();
        this.mark(speech ? "recognizer" : "provider", "ready");
        this.host.indicate(this.armed);
      } catch (e) {
        if (this.closed || token !== this.recovery || !this.recovering) return;
        if (!speech) this.host.detach();
        if (
          !transient(e.message) &&
          !(
            speech &&
            /cannot reach whisper|timed out|voice couldn.t start/i.test(
              e.message,
            )
          )
        )
          return this.host.fail(e);
        // After six consecutive failures probe only once every two minutes.
        const delay =
          n >= 6
            ? 120000
            : Math.min(
                30000,
                Math.round(500 * 2 ** n * (1 + Math.random() * 0.4)),
              );
        schedule(n + 1, delay);
      }
    };
    const token = (this.recovery = {});
    const schedule = (n, ms) => {
      const once = () => {
        if (this.probe !== once || this.recovery !== token || this.closed)
          return;
        this.probe = null;
        clearTimeout(this.timer);
        void attempt(n);
      };
      this.probe = once;
      this.timer = setTimeout(once, ms);
    };
    schedule(1, 500);
  }
}
module.exports = { HandsFree, parse, transient };
