export const ROUTINE_CLOCK_MS = 20_000;
export const ROUTINE_RECONCILE_MS = 300_000;

export type RoutineAlertTiming = {
  id: string;
  planned_start: string | null;
  alert_offset_minutes: number | null;
  snooze_until?: string | null;
  assigned_user_id: string | null;
};

export function selectDueRoutineBlocks<T extends RoutineAlertTiming>(
  rows: readonly T[], day: string, now: Date, activeUserId: string | null,
  dismissed: Record<string, string>,
): T[] {
  return rows.filter(b => {
    if (!b.planned_start) return false;
    const time = b.planned_start.length === 5 ? b.planned_start + ':00' : b.planned_start;
    const planned = new Date(day + 'T' + time).getTime();
    if (!Number.isFinite(planned) || now.getTime() < planned - (b.alert_offset_minutes || 0) * 60_000) return false;
    if (b.snooze_until && new Date(b.snooze_until).getTime() > now.getTime()) return false;
    if (b.assigned_user_id && b.assigned_user_id !== activeUserId) return false;
    return !dismissed[b.id + ':' + b.planned_start];
  });
}

/** One per mounted overlay. The clock is local; network reads reconcile the snapshot. */
export function startRoutineAlertSync<T>({
  day, now = Date.now, load, evaluate, subscribe, clockMs = ROUTINE_CLOCK_MS,
  reconcileMs = ROUTINE_RECONCILE_MS, timeoutMs = 15_000,
}: {
  day: () => string;
  now?: () => number;
  load: (day: string, signal: AbortSignal) => Promise<T[]>;
  evaluate: (rows: T[], day: string) => void;
  subscribe: (changed: () => void, health: (healthy: boolean) => void) => () => void;
  clockMs?: number;
  reconcileMs?: number;
  timeoutMs?: number;
}) {
  let stopped = false;
  let healthy = false;
  let fresh = false;
  let snapshotDay = '';
  let rows: T[] = [];
  let lastAttempt = -Infinity;
  let lastWake = -Infinity;
  let running = false;
  let queued = false;
  let revision = 0;
  let controller: AbortController | undefined;
  let timeout: ReturnType<typeof setTimeout> | undefined;

  const evaluateCurrent = () => {
    if (!stopped) evaluate(snapshotDay === day() ? rows : [], day());
  };

  const refresh = () => {
    if (stopped) return;
    if (running) { queued = true; return; }
    running = true;
    lastAttempt = now();
    const requestedDay = day();
    const requestedRevision = revision;
    const request = new AbortController();
    controller = request;
    void (async () => {
      try {
        const deadline = new Promise<never>((_, reject) => {
          timeout = setTimeout(() => {
            reject(new Error('Routine alerts read timed out'));
            request.abort();
          }, timeoutMs);
        });
        const data = await Promise.race([load(requestedDay, request.signal), deadline]);
        if (!stopped && requestedRevision === revision && requestedDay === day()) {
          rows = data;
          snapshotDay = requestedDay;
          fresh = true;
          evaluateCurrent();
        }
      } catch {
        request.abort();
        fresh = false;
      } finally {
        clearTimeout(timeout);
        timeout = undefined;
        controller = undefined;
        running = false;
        if (!stopped && queued) { queued = false; refresh(); }
      }
    })();
  };

  const tick = () => {
    if (stopped) return;
    evaluateCurrent();
    // A new day must never reuse yesterday's alerts. Failed reads retry at the
    // original polling cadence, including when Realtime is unavailable.
    const interval = healthy && fresh && snapshotDay === day() ? reconcileMs : clockMs;
    if (now() - lastAttempt >= interval) refresh();
  };
  const wake = () => {
    if (stopped) return;
    // Focus and visibilitychange commonly arrive together. Reconcile once.
    if (now() - lastWake < 1000) return;
    lastWake = now();
    refresh();
  };
  const unsubscribe = subscribe(refresh, value => {
    if (stopped) return;
    healthy = value;
    if (value) refresh();
  });
  refresh();
  const timer = setInterval(tick, clockMs);

  return {
    wake,
    refresh,
    // A successful local mutation must not be undone by an older read in flight.
    reconcileMutation(transform: (current: T[]) => T[]) {
      if (stopped) return;
      revision++;
      if (snapshotDay === day()) rows = transform(rows);
      evaluateCurrent();
      refresh();
    },
    stop() {
      stopped = true;
      queued = false;
      clearInterval(timer);
      clearTimeout(timeout);
      controller?.abort();
      unsubscribe();
    },
  };
}
