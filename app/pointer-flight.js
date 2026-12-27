// A renderer may acknowledge only the current journey on its own main frame.
// This promise is a visual barrier, never an approval or a request for input.
class PointerFlight {
  serial = 0;
  cancel() {
    this.pending?.finish(false);
  }
  wait(contents, signal, send, timeout = 1800) {
    this.cancel();
    signal.throwIfAborted();
    const id = ++this.serial;
    return new Promise((resolve, reject) => {
      const abort = () => finish(false);
      const finish = (arrived) => {
        if (this.pending?.id !== id) return;
        this.pending = null;
        clearTimeout(timer);
        signal.removeEventListener("abort", abort);
        contents.off("destroyed", abort);
        contents.off("render-process-gone", abort);
        if (arrived) resolve();
        else
          reject(
            signal.reason ?? Error("Paused · The target changed. Ask again."),
          );
      };
      const timer = setTimeout(abort, timeout);
      this.pending = { id, contents, finish };
      signal.addEventListener("abort", abort, { once: true });
      contents.once("destroyed", abort);
      contents.once("render-process-gone", abort);
      try {
        send(id);
      } catch {
        abort();
      }
    });
  }
  arrive(event, id) {
    const active = this.pending;
    if (
      active &&
      active.id === id &&
      event.sender === active.contents &&
      event.senderFrame &&
      event.senderFrame === active.contents.mainFrame
    )
      active.finish(true);
  }
}
module.exports = { PointerFlight };
