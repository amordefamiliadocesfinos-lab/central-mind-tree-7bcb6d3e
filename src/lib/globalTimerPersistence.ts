export type GlobalTimerStatus = "stopped" | "running" | "paused";

export type GlobalTimerSnapshot = {
  status: GlobalTimerStatus;
  remaining_seconds: number;
  last_update: string;
};

export function remainingAt(endsAt: number, now: number): number {
  return Math.max(0, Math.ceil((endsAt - now) / 1000));
}

// Persist the same deadline even if the displayed seconds were rounded.
export function buildGlobalTimerSnapshot(
  status: GlobalTimerStatus,
  remaining: number,
  endsAt: number | null,
  now: number,
): GlobalTimerSnapshot {
  if (status === "running" && endsAt !== null) {
    const seconds = remainingAt(endsAt, now);
    return {
      status: seconds > 0 ? "running" : "stopped",
      remaining_seconds: seconds,
      last_update: new Date(seconds > 0 ? endsAt - seconds * 1000 : now).toISOString(),
    };
  }
  return {
    status,
    remaining_seconds: Math.max(0, remaining),
    last_update: new Date(now).toISOString(),
  };
}

export function restoreGlobalTimerSnapshot(
  snapshot: { status: string; remaining_seconds: number; last_update?: string | null },
  now: number,
): { status: GlobalTimerStatus; remaining: number; endsAt: number | null; expired: boolean } {
  const seconds = Math.max(0, snapshot.remaining_seconds ?? 0);
  const savedAt = snapshot.last_update ? Date.parse(snapshot.last_update) : NaN;
  if (snapshot.status === "running" && Number.isFinite(savedAt)) {
    const endsAt = savedAt + seconds * 1000;
    const remaining = remainingAt(endsAt, now);
    return { status: remaining > 0 ? "running" : "stopped", remaining, endsAt: remaining > 0 ? endsAt : null, expired: remaining === 0 };
  }
  const status = snapshot.status === "paused" ? "paused" : snapshot.status === "running" && seconds > 0 ? "running" : "stopped";
  return { status, remaining: seconds, endsAt: status === "running" ? now + seconds * 1000 : null, expired: false };
}

// A slow write must never overwrite a later local transition.
export function createGlobalTimerWriter<T>(write: (value: T) => Promise<void>) {
  let tail = Promise.resolve();
  let stopped = false;
  return {
    enqueue(value: T) {
      const result = tail.then(() => { if (!stopped) return write(value); });
      tail = result.catch(() => {});
      return result;
    },
    stop() { stopped = true; },
  };
}
