import type { BoardEvent } from "./types.ts";

type Listener = (event: BoardEvent) => void;

export class BoardEventBus {
  private listeners = new Set<Listener>();

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  emit(event: BoardEvent): void {
    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch (err) {
        console.error("[event-bus] listener error:", err);
      }
    }
  }

  /**
   * Wait until an event matching `predicate` arrives, the timeout elapses, or `signal` aborts.
   */
  waitFor(
    predicate: (event: BoardEvent) => boolean,
    timeoutMs: number,
    signal?: AbortSignal
  ): Promise<BoardEvent | null> {
    if (signal?.aborted) {
      return Promise.resolve(null);
    }

    return new Promise((resolvePromise) => {
      let settled = false;
      const finish = (val: BoardEvent | null) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        unsubscribe();
        signal?.removeEventListener("abort", onAbort);
        resolvePromise(val);
      };

      const onAbort = () => finish(null);
      signal?.addEventListener("abort", onAbort, { once: true });

      const unsubscribe = this.subscribe((event) => {
        if (predicate(event)) {
          finish(event);
        }
      });

      const timer = setTimeout(() => finish(null), Math.max(100, timeoutMs));
    });
  }
}
