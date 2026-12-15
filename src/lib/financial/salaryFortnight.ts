/**
 * Calendário salarial aprovado em 10/12/2026 (#1037/7590243846).
 * A competência é civil, distinta da data real do apontamento.
 * Não altera datas históricas, remuneração nem gera obrigações.
 */
export type SalaryFortnight = {
  competenceStart: string;
  competenceEnd: string;
  sourceStart: string;
  sourceEnd: string;
};

function parseCivilDate(value: string): Date {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error('Data civil inválida');
  const date = new Date(value + 'T00:00:00Z');
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new Error('Data civil inválida');
  }
  return date;
}

const iso = (date: Date) => date.toISOString().slice(0, 10);

export function salaryCivilDate(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(now);
  const part = (type: string) => parts.find(p => p.type === type)?.value;
  return part('year') + '-' + part('month') + '-' + part('day');
}

export function salaryFortnightForDate(sourceDate: string): SalaryFortnight {
  const date = parseCivilDate(sourceDate);
  // Dia 31 integra a primeira quinzena seguinte, sem alterar sua data original.
  if (date.getUTCDate() === 31) date.setUTCDate(32);
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth();
  const first = date.getUTCDate() <= 15;
  const start = new Date(Date.UTC(year, month, first ? 1 : 16));
  const monthEnd = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const end = new Date(Date.UTC(year, month, first ? 15 : Math.min(30, monthEnd)));
  const sourceStart = new Date(start);
  if (first) {
    const previousDay = new Date(start);
    previousDay.setUTCDate(0);
    if (previousDay.getUTCDate() === 31) sourceStart.setUTCDate(0);
  }
  return { competenceStart: iso(start), competenceEnd: iso(end),
    sourceStart: iso(sourceStart), sourceEnd: iso(end) };
}

/** A quinzena anterior está encerrada em data civil, sem pressupor apuração ou pagamento. */
export function previousSalaryFortnight(today: string): SalaryFortnight {
  const previousDay = parseCivilDate(salaryFortnightForDate(today).sourceStart);
  previousDay.setUTCDate(previousDay.getUTCDate() - 1);
  return salaryFortnightForDate(iso(previousDay));
}
