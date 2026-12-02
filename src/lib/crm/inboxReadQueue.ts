/**
 * Scope-local read coordinator. Requests arriving during a read wait for the
 * next fresh read (never join a snapshot started before their request).
 * Writes and operational decisions remain outside this coordinator.
 */
export function createInboxReadQueue<T>(
  read: (signal: AbortSignal) => Promise<T | null>,
  onFailure: () => void,
  timeoutMs = 45_000,
) {
  type Resolve = (value: T | null) => void;
  let stopped = false;
  let pending: Resolve[] = [];
  let active: AbortController | null = null;

  const pump = () => {
    if (stopped || active || pending.length === 0) return;
    const batch = pending;
    pending = [];
    const controller = new AbortController();
    active = controller;
    const signal = controller.signal;

    void (async () => {
      let result: T | null = null;
      let timer: ReturnType<typeof setTimeout> | undefined;
      let abortListener: (() => void) | undefined;
      try {
        const cancellation = new Promise<never>((_, reject) => {
          abortListener = () => reject(new Error("Inbox read cancelled"));
          signal.addEventListener("abort", abortListener, { once: true });
          timer = setTimeout(() => controller.abort(), timeoutMs);
        });
        result = await Promise.race([read(signal), cancellation]);
        if (stopped || signal.aborted) result = null;
      } catch {
        if (!stopped) onFailure();
      } finally {
        clearTimeout(timer);
        if (abortListener) signal.removeEventListener("abort", abortListener);
        active = null;
        for (const resolve of batch) resolve(stopped || signal.aborted ? null : result);
        pump();
      }
    })();
  };

  return {
    request(): Promise<T | null> {
      if (stopped) return Promise.resolve(null);
      return new Promise(resolve => { pending.push(resolve); pump(); });
    },
    stop() {
      stopped = true;
      active?.abort();
      const abandoned = pending;
      pending = [];
      for (const resolve of abandoned) resolve(null);
    },
  };
}
