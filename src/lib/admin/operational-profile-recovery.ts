export type OperationalProfileResult<T> =
  | { state: 'active'; profile: T }
  | { state: 'missing'; profile: null }
  | { state: 'unavailable'; profile: null; retryable: boolean };

type Profile = { is_active: boolean; auth_user_id: string | null };
type Lookup<T> = { data: T | null; error: unknown; status?: number };

export function classifyOperationalProfile<T extends Profile>(result: Lookup<T>, expectedUserId: string): OperationalProfileResult<T> {
  if (result.error || (result.status !== undefined && (result.status < 200 || result.status >= 300))) {
    const status = result.status;
    return { state: 'unavailable', profile: null, retryable: status === undefined || status === 0 || status === 408 || status === 429 || status >= 500 };
  }
  if (!result.data) return { state: 'missing', profile: null };
  if (result.data.auth_user_id !== expectedUserId || result.data.is_active !== true) {
    return { state: 'unavailable', profile: null, retryable: false };
  }
  return { state: 'active', profile: result.data };
}

export async function loadOperationalProfile<T extends Profile>(
  lookup: (signal: AbortSignal) => PromiseLike<Lookup<T>>,
  expectedUserId: string,
  signal: AbortSignal,
  options: { timeoutMs?: number; retryDelayMs?: number; attempts?: number } = {},
): Promise<OperationalProfileResult<T>> {
  const timeoutMs = options.timeoutMs ?? 10000;
  const attempts = options.attempts ?? 3;
  const retryDelayMs = options.retryDelayMs ?? 1500;
  const unavailable = { state: 'unavailable', profile: null, retryable: true } as const;
  for (let attempt = 0; attempt < attempts; attempt++) {
    if (signal.aborted) return unavailable;
    const controller = new AbortController();
    let cancel: (() => void) | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let result: OperationalProfileResult<T> = unavailable;
    try {
      const interrupted = new Promise<never>((_, reject) => {
        cancel = () => { controller.abort(); reject(new Error('Profile lookup interrupted')); };
        signal.addEventListener('abort', cancel, { once: true });
        timer = setTimeout(cancel, timeoutMs);
      });
      const response = await Promise.race([Promise.resolve().then(() => lookup(controller.signal)), interrupted]);
      if (signal.aborted) return unavailable;
      result = classifyOperationalProfile(response, expectedUserId);
    } catch {
      result = unavailable;
    } finally {
      if (timer !== undefined) clearTimeout(timer);
      if (cancel) signal.removeEventListener('abort', cancel);
    }
    if (result.state !== 'unavailable' || !result.retryable || attempt + 1 >= attempts || signal.aborted) return result;
    await new Promise<void>(resolve => {
      const done = () => { clearTimeout(delay); signal.removeEventListener('abort', done); resolve(); };
      const delay = setTimeout(done, retryDelayMs * (attempt + 1));
      signal.addEventListener('abort', done, { once: true });
      if (signal.aborted) done();
    });
  }
  return unavailable;
}
