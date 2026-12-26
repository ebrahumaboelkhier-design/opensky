// One queue per desktop. An aborted driver keeps its slot and lock until it
// actually settles, even if its caller has already seen the cancellation.
class TaskEngine {
  queue = [];
  locks = new Set();
  active = 0;
  constructor(limit = 4, capacity = 32) {
    if (
      !Number.isInteger(limit) ||
      limit < 1 ||
      !Number.isInteger(capacity) ||
      capacity < limit
    )
      throw Error("Invalid queue bounds");
    this.limit = limit;
    this.capacity = capacity;
  }
  schedule(
    run,
    {
      signal,
      resource,
      priority = 0,
      timeout = 30000,
      retries = 0,
      readOnly = false,
    } = {},
  ) {
    if (this.active + this.queue.length >= this.capacity)
      return Promise.reject(Error("Queue full"));
    if (
      !Number.isInteger(timeout) ||
      timeout < 1 ||
      timeout > 120000 ||
      !Number.isInteger(retries) ||
      retries < 0 ||
      retries > 2 ||
      (retries && (!readOnly || resource))
    )
      return Promise.reject(Error("Invalid task policy"));
    const expiry = new AbortController();
    const token = signal
      ? AbortSignal.any([signal, expiry.signal])
      : expiry.signal;
    const timer = setTimeout(
      () => expiry.abort(new DOMException("Timed out", "TimeoutError")),
      timeout,
    );
    const { promise, resolve, reject } = Promise.withResolvers();
    const abort = () => {
      this.queue = this.queue.filter((x) => x !== item);
      reject(token.reason);
    };
    const item = {
      resource,
      priority,
      start: async () => {
        try {
          for (let attempt = 0; ; attempt++) {
            token.throwIfAborted();
            try {
              const result = await run(token);
              token.throwIfAborted();
              resolve(result);
              break;
            } catch (e) {
              if (attempt >= retries || e?.transient !== true) throw e;
            }
          }
        } catch (error) {
          reject(error);
        } finally {
          this.active--;
          if (resource) this.locks.delete(resource);
          this.drain();
        }
      },
    };
    if (token.aborted) abort();
    else {
      token.addEventListener("abort", abort, { once: true });
      this.queue.push(item);
      this.queue.sort((a, b) => b.priority - a.priority);
      this.drain();
    }
    return promise.finally(() => {
      clearTimeout(timer);
      token.removeEventListener("abort", abort);
    });
  }
  drain() {
    while (this.active < this.limit) {
      const i = this.queue.findIndex((x) => !this.locks.has(x.resource));
      if (i < 0) return;
      const [item] = this.queue.splice(i, 1);
      this.active++;
      if (item.resource) this.locks.add(item.resource);
      item.start();
    }
  }
  async graph(nodes, signal) {
    if (!nodes.length || nodes.length > this.capacity)
      throw Error("Invalid graph size");
    const byId = new Map(nodes.map((n) => [n.id, n]));
    if (byId.size !== nodes.length) throw Error("Duplicate task");
    const order = new Set(),
      path = new Set();
    function visit(id) {
      if (order.has(id)) return;
      const n = byId.get(id);
      if (
        !n ||
        path.has(id) ||
        typeof n.verify !== "function" ||
        typeof n.run !== "function"
      )
        throw Error("Invalid dependency");
      path.add(id);
      for (const key of n.after ?? []) visit(key);
      path.delete(id);
      order.add(id);
    }
    for (const id of byId.keys()) visit(id);
    const jobs = new Map();
    for (const id of order) {
      const n = byId.get(id);
      jobs.set(
        id,
        Promise.all((n.after ?? []).map((key) => jobs.get(key))).then(
          (inputs) =>
            this.schedule(
              async (token) => {
                const value = await n.run(token, inputs);
                token.throwIfAborted();
                if ((await n.verify(value, token)) !== true)
                  throw Error("Needs verification");
                return value;
              },
              { ...n, signal },
            ),
        ),
      );
    }
    const results = await Promise.allSettled(jobs.values());
    const failed = results.find((x) => x.status === "rejected");
    if (failed) throw failed.reason;
    return new Map([...order].map((id, i) => [id, results[i].value]));
  }
}
module.exports = { TaskEngine };
