import { useMemo, useState } from 'react';
import { ChannelReceivablesSection } from './MultichannelReceivables';
import { format, parseISO, isValid, differenceInCalendarDays, startOfDay } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis, Pie, PieChart, Cell } from 'recharts';
import { ArrowDownRight, ArrowRight, ArrowUpRight, CalendarClock, CircleCheck, ClipboardList, Landmark, ShieldCheck, TrendingUp, Wallet, Zap, Upload, Filter, AlertCircle, CreditCard, ListChecks, ChevronDown, ChevronUp } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { formatCurrency } from '@/lib/utils';
import type { FinancialAccount, FinancialEntry, FinancialFilters } from '@/hooks/useFinancial';
import { remainingPrincipal } from '@/lib/financial/supplierCredit';
import {activeCarryCents,type CardInvoiceLink} from '@/lib/financial/cardInvoiceReconciliation';

type Summary = {
  previstoEntradas: number;
  previstoSaidas: number;
  abertoEntradas: number;
  abertoSaidas: number;
  totalAccountsBalance: number;
};
interface Props {
  entries: FinancialEntry[];
  cardInvoiceLinks?: CardInvoiceLink[];
  accounts: FinancialAccount[];
  summary: Summary;
  filters: FinancialFilters;
  loading: boolean;
  readError?: string | null;
  onReceive: () => void;
  onPay: () => void;
  onTransfer: () => void;
  onImport: () => void;
  onAccounts: () => void;
  onIntegrity: () => void;
  onEntries: (type: 'receber' | 'pagar') => void;
  onInspectEntry: (entry: FinancialEntry) => void;
  onBankManagement: () => void;
  onNominalAnalysis: () => void;
  onCardManagement: () => void;
  onReviewUncategorized: () => void;
  showNominalCharts: boolean;
}

const money = (value: number) => formatCurrency(value);
const compact = (value: number) => new Intl.NumberFormat('pt-BR', { notation: 'compact', maximumFractionDigits: 1 }).format(value);
const colors = ['#25c777', '#ffb463'];

type Commitment = {
  id: string;
  type: FinancialEntry['type'];
  due_date: string;
  description: string;
  remaining: number;
  entries: FinancialEntry[];
  isCard: boolean;
};

// Presentation only: a card invoice is one commitment per account and due date.
// The source entries remain intact and are individually inspectable.
function groupCommitments(entries: FinancialEntry[], accounts: FinancialAccount[]): Commitment[] {
  const byAccount = new Map(accounts.map(account => [account.id, account]));
  const invoices = new Map<string, Commitment>();
  const rows: Commitment[] = [];
  for (const entry of entries) {
    const account = entry.account_id
      ? byAccount.get(entry.account_id) ?? (entry.account?.id === entry.account_id ? entry.account : undefined)
      : undefined;
    const remaining = remainingPrincipal(entry);
    if (entry.type === 'pagar' && account?.type === 'cartao') {
      const key = `card:${account.id}:${entry.due_date}`;
      const invoice = invoices.get(key);
      if (invoice) {
        invoice.entries.push(entry);
        invoice.remaining += remaining;
      } else {
        const row: Commitment = { id: key, type: entry.type, due_date: entry.due_date, description: account.name, remaining, entries: [entry], isCard: true };
        invoices.set(key, row);
        rows.push(row);
      }
    } else {
      rows.push({ id: `entry:${entry.id}`, type: entry.type, due_date: entry.due_date, description: entry.description || (entry.type === 'pagar' ? 'Conta a pagar' : 'Conta a receber'), remaining, entries: [entry], isCard: false });
    }
  }
  return rows;
}

function CommitmentDetails({ item, onInspectEntry }: { item: Commitment; onInspectEntry: Props['onInspectEntry'] }) {
  return (
    <ul className="mt-1 space-y-1 border-l border-[#dbe5f4] pl-2" aria-label={`Lançamentos de ${item.description}`}>
      {item.entries.map(entry => (
        <li key={entry.id}>
          <button type="button" className="finux09-priority-row" onClick={() => onInspectEntry(entry)}>
            <span className="finux09-priority-row-main">
              <strong>{entry.description || 'Conta a pagar'}</strong>
              {entry.category?.name && <small>{entry.category.name}</small>}
            </span>
            <span className="finux09-priority-row-value">{money(remainingPrincipal(entry))} <ArrowRight size={14} aria-hidden="true"/></span>
          </button>
        </li>
      ))}
    </ul>
  );
}

export function FinancialIllustratedOverview({
  entries, cardInvoiceLinks=[], accounts, summary, filters, loading, readError, onReceive, onPay, onTransfer, onImport, onAccounts, onIntegrity, onEntries, onInspectEntry, onBankManagement, onNominalAnalysis, onCardManagement, onReviewUncategorized, showNominalCharts,
}: Props) {
  const canShow = !loading && !readError;
  const [selectedBucket, setSelectedBucket] = useState<'overdue' | 'today' | 'next' | null>(null);
  const [selectedType, setSelectedType] = useState<'all' | 'receber' | 'pagar'>('all');
  const [visibleCount, setVisibleCount] = useState(12);
  const [expandedPriority, setExpandedPriority] = useState<string | null>(null);
  const [expandedQueue, setExpandedQueue] = useState<string | null>(null);
  // Registered account balances are distinct from realized cash and exclude credit cards.
  // Their sum is NOT a verified cash availability or historical bank balance.
  const accountBalances = accounts.filter(a => a.is_active && a.type !== 'cartao');
  const registeredBalance = accountBalances.reduce((total, a) => total + Number(a.current_balance || 0), 0);

  const grouped = useMemo(() => {
    const months = new Map<string, { key: string; label: string; receber: number; pagar: number }>();
    for (const entry of entries) {
      if (entry.card_statement_consolidated || !entry.due_date) continue;
      const parsed = parseISO(entry.due_date);
      if (!isValid(parsed)) continue;
      const key = format(parsed, 'yyyy-MM');
      const item = months.get(key) ?? { key, label: format(parsed, 'MMM/yy', { locale: ptBR }), receber: 0, pagar: 0 };
      item[entry.type] += Number(entry.value || 0);
      months.set(key, item);
    }
    if(!filters.dateBasis||filters.dateBasis==='due_date')for(const link of cardInvoiceLinks){
      const due=parseISO(link.nextDueDate);
      if(!isValid(due)||filters.startDate&&due<filters.startDate||filters.endDate&&due>filters.endDate)continue;
      const key=link.nextDueDate.slice(0,7);
      const row=months.get(key)??{key,label:format(due,'MMM/yy',{locale:ptBR}),receber:0,pagar:0};
      row.pagar+=Math.max(0,link.carriedCents-link.creditCents)/100;
      months.set(key,row);
    }
    return [...months.values()].sort((a, b) => a.key.localeCompare(b.key)).slice(-8);
  }, [entries,cardInvoiceLinks,filters.startDate,filters.endDate,filters.dateBasis]);

  // Com um unico mes, uma serie temporal mensal conteria apenas dois pontos isolados.
  // Exibir faixas semanais reais do mes; 0 significa ausência de vencimentos no recorte.
  const singleMonth = grouped.length === 1;
  const weeklyGroups = useMemo(() => {
    if (!singleMonth) return [];
    const monthKey = grouped[0].key;
    const monthDate = parseISO(monthKey + '-01');
    const daysInMonth = new Date(monthDate.getFullYear(), monthDate.getMonth() + 1, 0).getDate();
    const boundaries = [1, 8, 15, 22, 29].filter(start => start <= daysInMonth);
    const buckets = boundaries.map(start => ({
      key: monthKey + '-' + String(start).padStart(2, '0'),
      label: String(start).padStart(2, '0') + '–' + String(Math.min(start + 6, daysInMonth)).padStart(2, '0'),
      receber: 0, pagar: 0,
    }));
    for (const entry of entries) {
      if (entry.card_statement_consolidated || !entry.due_date || !entry.due_date.startsWith(monthKey + '-')) continue;
      const parsed = parseISO(entry.due_date);
      if (!isValid(parsed)) continue;
      const bucketIndex = Math.min(Math.floor((parsed.getDate() - 1) / 7), buckets.length - 1);
      const bucket = buckets[bucketIndex];
      if (bucket) bucket[entry.type] += Number(entry.value || 0);
    }
    if(!filters.dateBasis||filters.dateBasis==='due_date')for(const link of cardInvoiceLinks){
      if(link.nextDueDate.slice(0,7)!==monthKey)continue;
      const day=Number(link.nextDueDate.slice(8,10));
      const bucket=buckets[Math.min(Math.floor((day-1)/7),buckets.length-1)];
      if(bucket)bucket.pagar+=Math.max(0,link.carriedCents-link.creditCents)/100;
    }
    return buckets;
  }, [entries, grouped, singleMonth,cardInvoiceLinks,filters.dateBasis]);
  const chartData = singleMonth ? weeklyGroups : grouped;

  // Lista de trabalho baseada SOMENTE nos lançamentos retornados pelo filtro global.
  // Não extrapolar vencimentos para meses que não foram consultados.
  const workQueue = useMemo(() => {
    const today = startOfDay(new Date());
    const groups = { overdue: [] as FinancialEntry[], today: [] as FinancialEntry[], next: [] as FinancialEntry[], later: [] as FinancialEntry[] };
    let unreliable = 0;
    for (const entry of entries) {
      if (entry.card_statement_consolidated || !entry.due_date || entry.lifecycle_status === 'cancelled') continue;
      const due = parseISO(entry.due_date);
      if (!isValid(due)) { unreliable += 1; continue; }
      try {
        const remaining = remainingPrincipal(entry);
        if (!Number.isFinite(remaining)) { unreliable += 1; continue; }
        if (remaining <= 0) continue;
      } catch {
        unreliable += 1;
        continue;
      }
      const days = differenceInCalendarDays(due, today);
      if (days < 0) groups.overdue.push(entry);
      else if (days === 0) groups.today.push(entry);
      else if (days <= 7) groups.next.push(entry);
      else groups.later.push(entry);
    }
    for (const list of Object.values(groups)) list.sort((a,b) => a.due_date.localeCompare(b.due_date));
    const commitments = {
      overdue: groupCommitments(groups.overdue, accounts),
      today: groupCommitments(groups.today, accounts),
      next: groupCommitments(groups.next, accounts),
      later: groupCommitments(groups.later, accounts),
    };
    return { ...commitments, unreliable, queue: [...commitments.overdue, ...commitments.today, ...commitments.next, ...commitments.later].slice(0, 6) };
  }, [entries, accounts]);
  const activeBucket = selectedBucket ? workQueue[selectedBucket] : [];
  const typedBucket = selectedType === 'all' ? activeBucket : activeBucket.filter(entry => entry.type === selectedType);
  const visibleBucket = typedBucket.slice(0, visibleCount);
  const bucketLabel = selectedBucket === 'overdue' ? 'Vencidos' : selectedBucket === 'today' ? 'Vencem hoje' : 'Próximos 7 dias';
  const toggleBucket = (bucket: 'overdue' | 'today' | 'next') => {
    setSelectedBucket(current => current === bucket ? null : bucket);
    setSelectedType('all');
    setVisibleCount(12);
    setExpandedPriority(null);
  };
  const statusFor = (entry: Commitment) => {
    const days = differenceInCalendarDays(parseISO(entry.due_date), startOfDay(new Date()));
    return days < 0 ? 'Vencido' : days === 0 ? 'Hoje' : days <= 7 ? 'Próx. 7 dias' : 'Posterior';
  };

  const carriedVisible=activeCarryCents(cardInvoiceLinks,
    filters.startDate?format(filters.startDate,'yyyy-MM-dd'):undefined,
    filters.endDate?format(filters.endDate,'yyyy-MM-dd'):undefined,
    filters.dateBasis,filters.accountId);
  const chartTotal = summary.previstoEntradas + summary.previstoSaidas;
  const donut = [
    { name: 'A receber (nominal)', value: summary.previstoEntradas },
    { name: 'A pagar (nominal)', value: summary.previstoSaidas },
  ];
  const dateLabel = filters.startDate && filters.endDate
    ? `${format(filters.startDate, 'dd/MM/yyyy')} a ${format(filters.endDate, 'dd/MM/yyyy')}`
    : 'Período consultado';

  return (
    <div className="finux05 space-y-4">
      <section className="finux05-kpis" aria-label="Indicadores financeiros ilustrados">
        <button type="button" className="finux05-kpi finux05-kpi-blue finux14-kpi-clickable" onClick={onBankManagement} aria-label="Saldo registrado de caixas e bancos. Abrir gestão bancária">
          <span className="finux05-kpi-icon"><Wallet size={21} /></span>
          <span className="finux05-kpi-label">Saldo registrado · caixas e bancos</span>
          <strong>{money(registeredBalance)}</strong>
          <small>{accountBalances.length} conta(s) ativa(s) · não é disponibilidade conciliada</small>
          <span className="finux14-kpi-cta">Abrir gestão bancária <ArrowRight size={13}/></span>
        </button>
        <button type="button" className="finux05-kpi finux05-kpi-green finux14-kpi-clickable" onClick={() => onEntries('receber')} aria-label="Consultar lançamentos a receber">
          <span className="finux05-kpi-icon"><ArrowUpRight size={21} /></span>
          <span className="finux05-kpi-label">A receber · principal restante</span>
          <strong>{canShow ? money(summary.abertoEntradas) : '—'}</strong>
          <span className="finux14-kpi-cta">Consultar recebíveis <ArrowRight size={13}/></span>
        </button>
        <button type="button" className="finux05-kpi finux05-kpi-orange finux14-kpi-clickable" onClick={() => onEntries('pagar')} aria-label="Consultar lançamentos a pagar">
          <span className="finux05-kpi-icon"><ArrowDownRight size={21} /></span>
          <span className="finux05-kpi-label">A pagar · principal restante</span>
          <strong>{canShow ? money(summary.abertoSaidas) : '—'}</strong>
          <span className="finux14-kpi-cta">Consultar pagamentos <ArrowRight size={13}/></span>
        </button>
        <button type="button" className="finux05-kpi finux05-kpi-purple finux14-kpi-clickable" onClick={onNominalAnalysis} aria-label="Ver gráficos e composição nominal do período">
          <span className="finux05-kpi-icon"><TrendingUp size={21} /></span>
          <span className="finux05-kpi-label">Diferença nominal do período</span>
          <strong>{canShow ? money(summary.previstoEntradas - summary.previstoSaidas) : '—'}</strong>
          <small>Previsto a receber menos previsto a pagar · não é lucro</small>
          <span className="finux14-kpi-cta">Ver análise nominal <ArrowRight size={13}/></span>
        </button>
      </section>
      {!canShow && (
        <div role={readError ? 'alert' : 'status'} className="finux05-notice">
          <AlertCircle size={17} /> {readError ? 'Indicadores de lançamentos indisponíveis. Confira a leitura antes de interpretar resultados.' : 'Carregando lançamentos financeiros…'}
        </div>
      )}

      <ChannelReceivablesSection />
      {carriedVisible.cents>0&&<div className="finux05-notice" role="status">
        <CreditCard size={16}/> Saldo de fatura de cartão transportado: {money(carriedVisible.cents/100)}. O valor integra os indicadores do próximo vencimento; consulte a Gestão dos Cartões para detalhes.
        <Button type="button" variant="outline" size="sm" onClick={onCardManagement}>Ver fatura</Button>
      </div>}
      <section className="finux09-priority finux05-surface" aria-label="Prioridades operacionais no período consultado">
        <div className="finux05-card-heading">
          <span className="finux05-card-symbol"><ListChecks size={19}/></span>
          <div><h3>O que precisa de atenção</h3><p>Compromissos com saldo principal restante, por vencimento · cartões agrupados por fatura — somente no recorte carregado</p></div>
        </div>
        {canShow ? (
          <div className="finux09-priority-cards">
            {([
              { key: 'overdue', label: 'Vencidos', count: workQueue.overdue.length },
              { key: 'today', label: 'Vencem hoje', count: workQueue.today.length },
              { key: 'next', label: 'Próximos 7 dias', count: workQueue.next.length },
            ] as const).map(item => (
              <button
                key={item.key}
                type="button"
                className="finux09-priority-action"
                aria-expanded={selectedBucket === item.key}
                aria-controls="finux09-priority-results"
                onClick={() => toggleBucket(item.key)}
              >
                <span className={`finux09-priority-dot ${item.key}`} aria-hidden="true" />
                <span>{item.label}</span>
                <strong>{item.count}</strong>
                {selectedBucket === item.key ? <ChevronUp size={15} aria-hidden="true"/> : <ChevronDown size={15} aria-hidden="true"/>}
              </button>
            ))}
          </div>
        ) : <p className="finux05-empty">Conferência indisponível enquanto os lançamentos não forem carregados.</p>}
        {canShow && selectedBucket && (
          <div id="finux09-priority-results" className="finux09-priority-results" aria-live="polite">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="text-sm font-semibold text-[#183d70]">{bucketLabel} — {activeBucket.length} compromisso(s)</h4>
                <p className="text-xs text-[#687a93]">Abra um compromisso para consultar os detalhes; faturas agrupam os lançamentos do recorte.</p>
              </div>
              <Button type="button" size="sm" variant="ghost" onClick={() => { setSelectedBucket(null); setExpandedPriority(null); }}>Fechar relação</Button>
            </div>
            <div className="finux09-priority-type-controls" role="group" aria-label="Filtrar por tipo de compromisso">
              {([
                { key: 'all', label: 'Todos' },
                { key: 'pagar', label: 'A pagar' },
                { key: 'receber', label: 'A receber' },
              ] as const).map(item => (
                <Button key={item.key} type="button" size="sm" variant={selectedType === item.key ? 'default' : 'outline'}
                  aria-pressed={selectedType === item.key}
                  onClick={() => { setSelectedType(item.key); setVisibleCount(12); setExpandedPriority(null); }}>{item.label}</Button>
              ))}
            </div>
            {visibleBucket.length ? <ol className="finux09-priority-results-list">
              {visibleBucket.map(entry => (
                <li key={entry.id}>
                  <button type="button" className="finux09-priority-row"
                    aria-expanded={entry.isCard ? expandedPriority === entry.id : undefined}
                    onClick={() => entry.isCard ? setExpandedPriority(current => current === entry.id ? null : entry.id) : onInspectEntry(entry.entries[0])}>
                    <span className="finux09-priority-row-main">
                      <strong>{entry.isCard ? 'Fatura · ' : ''}{entry.description}</strong>
                      <small>{entry.isCard ? `${entry.entries.length} lançamento(s)` : entry.type === 'pagar' ? 'A pagar' : 'A receber'} · vencimento {format(parseISO(entry.due_date), 'dd/MM/yyyy')}</small>
                    </span>
                    <span className="finux09-priority-row-value">{money(entry.remaining)} {entry.isCard ? (expandedPriority === entry.id ? <ChevronUp size={14} aria-hidden="true"/> : <ChevronDown size={14} aria-hidden="true"/>) : <ArrowRight size={14} aria-hidden="true"/>}</span>
                  </button>
                  {entry.isCard && expandedPriority === entry.id && <CommitmentDetails item={entry} onInspectEntry={onInspectEntry}/>}
                </li>
              ))}
            </ol> : <p className="py-3 text-xs text-[#687a93]">Nenhum compromisso desse tipo no grupo selecionado.</p>}
            {typedBucket.length > visibleCount && <Button type="button" variant="outline" size="sm" onClick={() => setVisibleCount(v => v + 12)}>
              Mostrar mais 12 ({typedBucket.length - visibleCount} restantes)
            </Button>}
            <p className="mt-2 text-xs text-[#687a93]">Exibindo {visibleBucket.length} de {typedBucket.length} compromissos desta categoria, somente no período carregado.</p>
          </div>
        )}
        {canShow && workQueue.unreliable > 0 && <p role="status" className="mt-2 text-xs text-amber-700">{workQueue.unreliable} registro(s) exigem conferência de data ou saldo e não foram classificados nesta fila.</p>}
        <p className="mt-2 text-xs text-[#64788e]">A fila não representa todas as dívidas da empresa fora do período ou da base temporal selecionada. Nenhuma baixa é executada por esta tela.</p>
      </section>

      <section className="finux05-bottom-grid">
        <article className="finux05-surface">
          <div className="finux05-card-heading">
            <span className="finux05-card-symbol"><CalendarClock size={19}/></span>
            <div><h3>Fila de compromissos</h3><p>Abra o compromisso para consultar; nenhuma alteração automática</p></div>
          </div>
          {canShow && workQueue.queue.length ? <ol className="finux05-timeline finux09-timeline">
            {workQueue.queue.map(entry => <li key={entry.id}>
              <span className={entry.type==='receber'?'finux05-dot green':'finux05-dot orange'} aria-hidden="true"/>
              <div className="min-w-0 flex-1">
                <button type="button" className="finux09-entry-link"
                  aria-expanded={entry.isCard ? expandedQueue === entry.id : undefined}
                  onClick={() => entry.isCard ? setExpandedQueue(current => current === entry.id ? null : entry.id) : onInspectEntry(entry.entries[0])}
                  aria-label={`Consultar ${entry.isCard ? 'fatura' : entry.type === 'receber' ? 'recebível' : 'pagamento'}: ${entry.description}`}>
                  <strong>{entry.isCard ? 'Fatura · ' : ''}{entry.description} {entry.isCard && (expandedQueue === entry.id ? <ChevronUp className="inline" size={12} aria-hidden="true"/> : <ChevronDown className="inline" size={12} aria-hidden="true"/>)}</strong>
                  <small>{statusFor(entry)} · {entry.isCard ? `${entry.entries.length} lançamento(s)` : entry.type === 'receber' ? 'Receber' : 'Pagar'} · {money(entry.remaining)} restante · {format(parseISO(entry.due_date),'dd/MM/yyyy')}</small>
                </button>
                {entry.isCard && expandedQueue === entry.id && <CommitmentDetails item={entry} onInspectEntry={onInspectEntry}/>}
              </div>
            </li>)}
          </ol> : <p className="finux05-empty">{canShow ? 'Nenhum compromisso em aberto encontrado no recorte consultado.' : 'Fila indisponível.'}</p>}
          <p className="mt-3 text-xs text-[#64788e]">Mostrando até 6 compromissos. Para a lista completa, utilize as áreas Receber e Pagar.</p>
        </article>
        <article className="finux05-surface">
          <div className="finux05-card-heading">
            <span className="finux05-card-symbol"><Zap size={19}/></span>
            <div><h3>Operações rápidas</h3><p>Mesmas ações financeiras já existentes</p></div>
          </div>
          <div className="finux05-quick-grid">
            <Button type="button" onClick={onReceive} className="finux05-quick green"><ArrowUpRight/> Nova conta a receber</Button>
            <Button type="button" onClick={onPay} className="finux05-quick orange"><ArrowDownRight/> Nova conta a pagar</Button>
            <Button type="button" onClick={onTransfer} className="finux05-quick blue"><Landmark/> Transferir entre contas</Button>
            <Button type="button" onClick={onImport} className="finux05-quick purple"><Upload/> Importar extrato</Button>
          </div>
        </article>
        <article className="finux05-surface">
          <div className="finux05-card-heading">
            <span className="finux05-card-symbol"><Filter size={19}/></span>
            <div><h3>Conferência e gestão</h3><p>Abrir as ferramentas já existentes, sem ajustes automáticos</p></div>
          </div>
          <div className="finux05-context"><small>Recorte da consulta</small><strong>{dateLabel}</strong></div>
          <div className="finux09-manage-grid">
            <Button type="button" variant="outline" onClick={onBankManagement}><Landmark size={16}/> Conferir contas bancárias</Button>
            <Button type="button" variant="outline" onClick={onCardManagement}><CreditCard size={16}/> Consultar cartões e faturas</Button>
            <Button type="button" variant="outline" onClick={onReviewUncategorized}><ListChecks size={16}/> Revisar sem categoria</Button>
            <Button type="button" variant="outline" onClick={onIntegrity}><ShieldCheck size={16}/> Verificar integridade</Button>
          </div>
          <p className="finux05-notice-small"><CircleCheck size={14}/> Sem contagens de pendências presumidas: cada ferramenta faz sua própria consulta.</p>
        </article>
      </section>
      {showNominalCharts && <section id="finux10-charts" className="finux09-charts finux05-surface" aria-label="Gráficos e comparações nominais">
        <h3 className="text-sm font-semibold text-[#174ea6]">Gráficos e comparações nominais</h3>
        <div className="pt-4">
      <section className="finux05-chart-grid" aria-label="Análises visuais das obrigações">
        <article className="finux05-surface finux05-chart-wide">
          <div className="finux05-card-heading">
            <span className="finux05-card-symbol"><TrendingUp size={19}/></span>
            <div><h3>{singleMonth ? "Vencimentos por semana do mês" : "Compromissos por mês"}</h3><p>{singleMonth ? `Faixas de dias de ${grouped[0].label} · valores nominais por vencimento` : "Valores nominais por vencimento no período consultado"} · não é evolução do saldo bancário</p></div>
          </div>
          {canShow && grouped.length ? (
            <div role="img" aria-label={singleMonth ? "Barras de valores nominais a receber e a pagar por faixa de dias no mês" : "Gráfico de obrigações a receber e a pagar por mês"} className="finux05-chart-area">
              <ResponsiveContainer width="100%" height="100%">
                {singleMonth ? (
                  <BarChart data={chartData} margin={{ top: 10, right: 8, left: 0, bottom: 0 }} barGap={4}>
                    <CartesianGrid stroke="#e6edf8" vertical={false}/>
                    <XAxis dataKey="label" tick={{fill:'#65758d',fontSize:11}} tickLine={false} axisLine={false}/>
                    <YAxis width={60} tickFormatter={compact} tick={{fill:'#65758d',fontSize:11}} tickLine={false} axisLine={false}/>
                    <Tooltip formatter={(value, name) => [money(Number(value)), name === 'receber' ? 'A receber (nominal)' : 'A pagar (nominal)']} labelFormatter={(label) => 'Dias ' + label}/>
                    <Legend formatter={value => value === 'receber' ? 'Receber (nominal)' : 'Pagar (nominal)'}/>
                    <Bar dataKey="receber" fill="#1a73e8" radius={[5,5,0,0]} maxBarSize={35}/>
                    <Bar dataKey="pagar" fill="#ff9b42" radius={[5,5,0,0]} maxBarSize={35}/>
                  </BarChart>
                ) : (
                <AreaChart data={chartData} margin={{ top: 10, right: 8, left: 0, bottom: 0 }}>
                  <defs>
                    <linearGradient id="finux05-in" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#1a73e8" stopOpacity={0.3}/><stop offset="100%" stopColor="#1a73e8" stopOpacity={0.01}/></linearGradient>
                    <linearGradient id="finux05-out" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#ffb463" stopOpacity={0.18}/><stop offset="100%" stopColor="#ffb463" stopOpacity={0}/></linearGradient>
                  </defs>
                  <CartesianGrid stroke="#e6edf8" vertical={false}/>
                  <XAxis dataKey="label" tick={{fill:'#65758d',fontSize:11}} tickLine={false} axisLine={false}/>
                  <YAxis width={60} tickFormatter={compact} tick={{fill:'#65758d',fontSize:11}} tickLine={false} axisLine={false}/>
                  <Tooltip formatter={(value, name) => [money(Number(value)), name === 'receber' ? 'A receber (nominal)' : 'A pagar (nominal)']}/>
                  <Legend formatter={value => value === 'receber' ? 'Receber (nominal)' : 'Pagar (nominal)'}/>
                  <Area type="monotone" dataKey="receber" stroke="#1a73e8" strokeWidth={2.8} fill="url(#finux05-in)" dot={{r:3}}/>
                  <Area type="monotone" dataKey="pagar" stroke="#ff9b42" strokeWidth={2.5} fill="url(#finux05-out)" dot={{r:3}}/>
                </AreaChart>
                )}
              </ResponsiveContainer>
            </div>
          ) : <p className="finux05-empty">{canShow ? 'Não há vencimentos para construir este gráfico.' : 'Gráfico indisponível até confirmar a leitura.'}</p>}
        </article>
        <article className="finux05-surface">
          <div className="finux05-card-heading">
            <span className="finux05-card-symbol"><ClipboardList size={19}/></span>
            <div><h3>Receber × Pagar</h3><p>Composição nominal dos lançamentos no período</p></div>
          </div>
          {canShow && chartTotal > 0 ? (
            <>
              <div className="finux05-donut" role="img" aria-label="Gráfico de composição nominal de contas a receber e pagar">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart><Pie data={donut} dataKey="value" nameKey="name" innerRadius={66} outerRadius={91} paddingAngle={2} stroke="none">
                    {donut.map((it, i) => <Cell key={it.name} fill={colors[i]} />)}
                  </Pie><Tooltip formatter={value => money(Number(value))}/></PieChart>
                </ResponsiveContainer>
                <div className="finux05-donut-center"><strong>{compact(chartTotal)}</strong><small>Total nominal</small></div>
              </div>
              <div className="finux05-legend">
                {donut.map((it, i) => <div key={it.name}><span style={{background:colors[i]}}/><p>{it.name}<strong>{money(it.value)} · {Math.round(it.value / chartTotal * 100)}%</strong></p></div>)}
              </div>
            </>
          ) : <p className="finux05-empty">{canShow ? 'Sem lançamentos no período.' : 'Composição indisponível.'}</p>}
        </article>
      </section>

        </div>
      </section>}
    </div>
  );
}
