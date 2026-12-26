// Platform boundary: only the microphone adapter can supply 20 ms PCM16.
// A local detector consumes a borrowed block synchronously; it must not keep it.
class VoiceSession {
  state = "off";
  generation = 0;
  constructor({
    detector,
    now = () => performance.now(),
    onEvent = () => {},
  } = {}) {
    this.detector = detector;
    this.now = now;
    this.onEvent = onEvent;
  }
  transition(state) {
    this.state = state;
    this.onEvent({
      state,
      generation: this.generation,
      at: Math.round(this.now()),
    });
  }
  begin() {
    if (this.state !== "off") return;
    this.generation++;
    this.transition("starting");
    return this.generation;
  }
  ready(id, rate, armed = false) {
    if (id !== this.generation || this.state !== "starting") return false;
    if (
      !Number.isInteger(rate) ||
      rate < 8000 ||
      rate > 48000 ||
      rate % 50 ||
      (armed && !this.detector)
    ) {
      this.stop();
      return false;
    }
    this.rate = rate;
    this.transition(armed ? "armed" : "active");
    return true;
  }
  // A wake and a button press compete for the same activation. The host
  // must check permissions and explicitly call ready again before delivery.
  wake(id) {
    if (this.state !== "armed" || id !== this.generation) return;
    this.generation++;
    this.transition("starting");
    return this.generation;
  }
  accept(id, source, bytes) {
    if (
      id !== this.generation ||
      source !== "mic" ||
      !(bytes instanceof ArrayBuffer) ||
      bytes.byteLength !== this.rate / 25
    )
      return false;
    if (this.state === "armed") {
      try {
        const hit = this.detector.detect(new Int16Array(bytes), this.rate);
        if (hit === true) this.wake(id);
        else if (hit instanceof Promise) hit.catch(() => {});
      } catch {
        this.stop();
      }
      return false;
    }
    return this.state === "active";
  }
  stop() {
    if (this.state === "off") return;
    this.generation++;
    this.rate = 0;
    this.transition("off");
    this.detector?.reset?.();
  }
}
module.exports = { VoiceSession };
