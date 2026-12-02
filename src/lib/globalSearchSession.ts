// A search session exists only while the results panel is actually in use.
export function isGlobalSearchActive(isMobile: boolean, isOpen: boolean, query: string) {
  return !isMobile && isOpen && query.length >= 2;
}

export type SearchSessionState<T> =
  | { status: "loading" }
  | { status: "ready"; data: T }
  | { status: "error" };

export function startGlobalSearchSession<T>({
  load,
  subscribe,
  onState,
  timeoutMs = 15_000,
}: {
  load: (signal: AbortSignal) => Promise<T>;
  subscribe: (refresh: () => void) => () => void;
  onState: (state: SearchSessionState<T>) => void;
  timeoutMs?: number;
}) {
  let stopped = false;
  let running = false;
  let queued = false;
  let controller: AbortController | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const refresh = () => {
    if (stopped) return;
    if (running) {
      queued = true;
      return;
    }
    running = true;
    const request = new AbortController();
    controller = request;

    void (async () => {
      try {
        const timeout = new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            reject(new Error("Global search timed out"));
            request.abort();
          }, timeoutMs);
        });
        const data = await Promise.race([load(request.signal), timeout]);
        if (!stopped) onState({ status: "ready", data });
      } catch {
        request.abort();
        if (!stopped) onState({ status: "error" });
      } finally {
        clearTimeout(timer);
        timer = undefined;
        controller = undefined;
        running = false;
        if (!stopped && queued) {
          queued = false;
          refresh();
        }
      }
    })();
  };

  onState({ status: "loading" });
  const unsubscribe = subscribe(refresh);
  refresh();

  return () => {
    stopped = true;
    queued = false;
    clearTimeout(timer);
    controller?.abort();
    unsubscribe();
  };
}
