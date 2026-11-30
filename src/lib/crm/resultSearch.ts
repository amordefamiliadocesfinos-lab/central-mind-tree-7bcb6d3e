/** CRM C2 — busca consultiva nos Resultados existentes. Nenhum código é criado/ocultado sem filtro. */
export function filterCrmResults<T extends { code: string; label: string; description: string }>(
  results: readonly T[],
  search: string,
): T[] {
  const normalize = (value: string) =>
    value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR').trim();
  const q = normalize(search);
  if (!q) return [...results];
  return results.filter(result =>
    [result.code, result.code.replace('CRM-RES-', ''), result.label, result.description]
      .some(value => normalize(value).includes(q)));
}
