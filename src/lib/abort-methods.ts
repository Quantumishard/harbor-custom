// webOS 22 has native fetch cancellation, but lacks the newer signal APIs.
// Preserve the original event dispatch: redispatching abort to add a reason
// consumes once listeners before they see the event that carries the reason.
export function installAbortMethods(
  Signal: typeof AbortSignal,
  Controller: typeof AbortController,
) {
  if (!("reason" in Signal.prototype)) {
    const reasons = new WeakMap<AbortSignal, unknown>();
    const abort = Controller.prototype.abort;
    Object.defineProperty(Signal.prototype, "reason", {
      configurable: true,
      get(this: AbortSignal) {
        if (this.aborted && !reasons.has(this))
          reasons.set(this, new DOMException("Aborted", "AbortError"));
        return reasons.get(this);
      },
    });
    Controller.prototype.abort = function (reason?: unknown) {
      if (this.signal.aborted) return;
      if (reason !== undefined) reasons.set(this.signal, reason);
      abort.call(this);
    };
  }
  Signal.prototype.throwIfAborted ??= function () {
    if (this.aborted) throw this.reason;
  };
  Signal.abort ??= (reason?: unknown) => {
    const controller = new Controller();
    controller.abort(reason);
    return controller.signal;
  };
  Signal.timeout ??= (ms: number) => {
    const controller = new Controller();
    setTimeout(() => controller.abort(new DOMException("Timed out", "TimeoutError")), ms);
    return controller.signal;
  };
  Signal.any ??= (sources) => {
    const signals = Array.from(sources);
    const controller = new Controller();
    const cancelled = signals.find((signal) => signal.aborted);
    if (cancelled) return Signal.abort(cancelled.reason);
    function cancel(this: AbortSignal) {
      for (const signal of signals) signal.removeEventListener("abort", cancel);
      controller.abort(this.reason);
    }
    for (const signal of signals) signal.addEventListener("abort", cancel);
    return controller.signal;
  };
}
