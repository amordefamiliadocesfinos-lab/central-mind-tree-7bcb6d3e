import { useMemo } from 'react';
import { format, parseISO, isValid } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis, Pie, PieChart, Cell } from 'recharts';
import { ArrowDownRight, ArrowRight, ArrowUpRight, CalendarClock, CircleCheck, ClipboardList, Landmark, ShieldCheck, TrendingUp, Wallet, Zap, Upload, Filter, AlertCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { formatCurrency } from '@/lib/utils';
import type { FinancialAccount, FinancialEntry, FinancialFilters } from '@/hooks/useFinancial';
import { getEntryStatus } from '@/hooks/useFinancial';

type Summary = {
  previstoEntradas: number;
  previstoSaidas: number;
  abertoEntradas: number;
  abertoSaidas: number;
  totalAccountsBalance: number;
};
interface Props {
  entries: FinancialEntry[];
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
}

const money = (value: number) => formatCurrency(value);
const compact = (value: number) => new Intl.NumberFormat('pt-BR', { notation: 'compact', maximumFractionDigits: 1 }).format(value);
const colors = ['#25c777', '#ffb463'];

export function FinancialIllustratedOverview({
  entries, accounts, summary, filters, loading, readError, onReceive, onPay, onTransfer, onImport, onAccounts, onIntegrity, onEntries,
}: Props) {
  const canShow = !loading && !readError;
  // Registered account balances are distinct from realized cash and exclude credit cards.
  // Their sum is NOT a verified cash availability or historical bank balance.
  const accountBalances = accounts.filter(a => a.is_active && a.type !== 'cartao');
  const registeredBalance = accountBalances.reduce((total, a) => total + Number(a.current_balance || 0), 0);

  const grouped = useMemo(() => {
    const months = new Map<string, { key: string; label: string; receber: number; pagar: number }>();
    for (const entry of entries) {
      if (!entry.due_date) continue;
      const parsed = parseISO(entry.due_date);
      if (!isValid(parsed)) continue;
      const key = format(parsed, 'yyyy-MM');
      const item = months.get(key) ?? { key, label: format(parsed, 'MMM/yy', { locale: ptBR }), receber: 0, pagar: 0 };
      item[entry.type] += Number(entry.value || 0);
      months.set(key, item);
    }
    return [...months.values()].sort((a, b) => a.key.localeCompare(b.key)).slice(-8);
  }, [entries]);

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
      if (!entry.due_date || !entry.due_date.startsWith(monthKey + '-')) continue;
      const parsed = parseISO(entry.due_date);
      if (!isValid(parsed)) continue;
      const bucketIndex = Math.min(Math.floor((parsed.getDate() - 1) / 7), buckets.length - 1);
      const bucket = buckets[bucketIndex];
      if (bucket) bucket[entry.type] += Number(entry.value || 0);
    }
    return buckets;
  }, [entries, grouped, singleMonth]);
  const chartData = singleMonth ? weeklyGroups : grouped;

  const upcoming = useMemo(() => [...entries]
    .filter(e => e.due_date && isValid(parseISO(e.due_date)) && getEntryStatus(e) !== 'pago')
    .sort((a, b) => a.due_date.localeCompare(b.due_date))
    .slice(0, 5), [entries]);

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
        <article className="finux05-kpi finux05-kpi-blue">
          <span className="finux05-kpi-icon"><Wallet size={21} /></span>
          <p className="finux05-kpi-label">Saldo registrado · caixas e bancos</p>
          <strong>{money(registeredBalance)}</strong>
          <small>{accountBalances.length} conta(s) ativa(s) · não é disponibilidade conciliada</small>
        </article>
        <article className="finux05-kpi finux05-kpi-green">
          <span className="finux05-kpi-icon"><ArrowUpRight size={21} /></span>
          <p className="finux05-kpi-label">A receber · diferença nominal</p>
          <strong>{canShow ? money(summary.abertoEntradas) : '—'}</strong>
          <button type="button" onClick={() => onEntries('receber')}>Consultar recebíveis <ArrowRight size={13} /></button>
        </article>
        <article className="finux05-kpi finux05-kpi-orange">
          <span className="finux05-kpi-icon"><ArrowDownRight size={21} /></span>
          <p className="finux05-kpi-label">A pagar · principal restante</p>
          <strong>{canShow ? money(summary.abertoSaidas) : '—'}</strong>
          <button type="button" onClick={() => onEntries('pagar')}>Consultar pagamentos <ArrowRight size={13} /></button>
        </article>
        <article className="finux05-kpi finux05-kpi-purple">
          <span className="finux05-kpi-icon"><TrendingUp size={21} /></span>
          <p className="finux05-kpi-label">Diferença nominal do período</p>
          <strong>{canShow ? money(summary.previstoEntradas - summary.previstoSaidas) : '—'}</strong>
          <small>Previsto a receber menos previsto a pagar · não é lucro</small>
        </article>
      </section>

      {!canShow && (
        <div role={readError ? 'alert' : 'status'} className="finux05-notice">
          <AlertCircle size={17} /> {readError ? 'Indicadores de lançamentos indisponíveis. Confira a leitura antes de interpretar resultados.' : 'Carregando lançamentos financeiros…'}
        </div>
      )}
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

      <section className="finux05-bottom-grid">
        <article className="finux05-surface">
          <div className="finux05-card-heading">
            <span className="finux05-card-symbol"><CalendarClock size={19}/></span>
            <div><h3>Próximos compromissos</h3><p>Vencimentos dos lançamentos consultados</p></div>
          </div>
          {canShow && upcoming.length ? <ol className="finux05-timeline">
            {upcoming.map(entry => <li key={entry.id}>
              <span className={entry.type==='receber'?'finux05-dot green':'finux05-dot orange'} aria-hidden="true"/>
              <div><strong>{entry.description || (entry.type === 'receber' ? 'Conta a receber' : 'Conta a pagar')}</strong>
                <small>{entry.type === 'receber' ? 'Receber' : 'Pagar'} · {money(Number(entry.value))} · {format(parseISO(entry.due_date),'dd/MM/yyyy')}</small></div>
            </li>)}
          </ol> : <p className="finux05-empty">{canShow?'Nenhum compromisso não quitado no recorte.':'Agenda indisponível.'}</p>}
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
            <div><h3>Período e conferência</h3><p>O filtro detalhado permanece disponível acima</p></div>
          </div>
          <div className="finux05-context"><small>Período das obrigações</small><strong>{dateLabel}</strong></div>
          <div className="finux05-context"><small>Contas bancárias e caixas</small><strong>{accountBalances.length} conta(s) ativa(s) registradas</strong></div>
          <div className="finux05-context"><small>Canal comercial</small><strong>{filters.salesChannel || 'Todos os canais'}</strong></div>
          <div className="finux05-actions">
            <Button type="button" onClick={onAccounts}><Landmark size={16}/> Caixas e bancos</Button>
            <Button type="button" variant="outline" onClick={onIntegrity}><ShieldCheck size={16}/> Integridade</Button>
          </div>
          <div className="finux05-notice-small"><CircleCheck size={14}/> Indicadores de contas e obrigações usam fontes distintas.</div>
        </article>
      </section>
    </div>
  );
}
