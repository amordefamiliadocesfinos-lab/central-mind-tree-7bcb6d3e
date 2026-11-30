/** CRM C3 — resumo agregado, sem nomes/IDs nem nova elegibilidade. */
export function summarizeStartBlockedReasons(
  candidates: readonly { state: string; reason: string }[],
): { reason: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const candidate of candidates) {
    if (candidate.state !== 'blocked') continue;
    const reason = candidate.reason.trim() || 'Motivo não informado no recorte.';
    counts.set(reason, (counts.get(reason) ?? 0) + 1);
  }
  return [...counts].map(([reason, count]) => ({ reason, count }))
    .sort((a, b) => b.count - a.count || a.reason.localeCompare(b.reason, 'pt-BR'));
}
