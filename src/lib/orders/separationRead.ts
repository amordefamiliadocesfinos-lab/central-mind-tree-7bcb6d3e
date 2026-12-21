export type SeparationStatus = 'todo' | 'preparing' | 'finalized';

type ScopedRow = { id: string; order_id: string };
type Page<T> = { data: T[] | null; count: number | null; error: unknown };
const ORDER_BATCH_SIZE = 100;
const PAGE_SIZE = 200;

export async function readSeparationBatches<T extends ScopedRow>(
  orderIds: readonly string[],
  load: (ids: string[], from: number, to: number) => PromiseLike<Page<T>>,
  signal?: AbortSignal,
): Promise<T[]> {
  const ids = [...new Set(orderIds)];
  const rows: T[] = [];
  const seen = new Set<string>();
  for (let start = 0; start < ids.length; start += ORDER_BATCH_SIZE) {
    const batch = ids.slice(start, start + ORDER_BATCH_SIZE);
    const allowed = new Set(batch);
    let expected: number | null = null;
    let processed = 0;
    do {
      if (signal?.aborted) throw Error('Consulta cancelada.');
      const page = await load(batch, processed, processed + PAGE_SIZE - 1);
      if (signal?.aborted) throw Error('Consulta cancelada.');
      if (page.error || !Array.isArray(page.data) || page.count === null ||
          !Number.isSafeInteger(page.count) || page.count < 0 ||
          (expected !== null && page.count !== expected)) {
        throw Error('Leitura de separação incompleta.');
      }
      expected = page.count;
      for (const row of page.data) {
        if (!row.id || seen.has(row.id) || !allowed.has(row.order_id)) {
          throw Error('Leitura de separação inconsistente.');
        }
        seen.add(row.id);
        rows.push(row);
      }
      processed += page.data.length;
      if (processed > expected || page.data.length > PAGE_SIZE || (processed < expected && page.data.length === 0)) {
        throw Error('Leitura de separação incompleta.');
      }
    } while (processed < expected);
  }
  return rows;
}

function knownStatus(value: unknown): value is SeparationStatus {
  return value === 'todo' || value === 'preparing' || value === 'finalized';
}

// The board calls this only after both separation and document reads succeed.
export function confirmedSeparationStatus(orderStatus: unknown, separationStatus: unknown): SeparationStatus | null {
  if (knownStatus(separationStatus)) {
    // A confirmed finalized order must not become actionable on a lower status from another read.
    return orderStatus === 'finalized' && separationStatus !== 'finalized' ? null : separationStatus;
  }
  return separationStatus == null && knownStatus(orderStatus) ? orderStatus : null;
}
