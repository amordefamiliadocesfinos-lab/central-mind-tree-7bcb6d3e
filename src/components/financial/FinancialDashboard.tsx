import { cashPosition } from '@/lib/financial/bankingWorkspace';
import { Link } from 'react-router-dom';
import { COST_MANAGEMENT_PATH } from '@/lib/financial/costManagementNavigation';
import {StrategicAnalysisPanel} from './StrategicAnalysisPanel';
import { useEffect, useMemo, useState } from 'react';
import { useRealizedCash } from '@/hooks/useRealizedCash';
import type { CashMovementRow } from '@/lib/financial/realizedCash';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { formatCurrency } from '@/lib/utils';
import {
  TrendingUp, TrendingDown, AlertTriangle, Clock, CheckCircle, Wallet,
  BarChart3, PieChart as PieIcon, Search, CheckSquare, Square,
} from 'lucide-react';
import { useFinancial, FinancialSummary, FinancialEntry, getEntryStatus } from '@/hooks/useFinancial';
import { salesChannelLabel } from '@/lib/salesChannels';
import { supabase } from '@/integrations/supabase/client';
import { format, parseISO } from 'date-fns';
import {
  ResponsiveContainer, PieChart, Pie, Cell, Tooltip, Legend,
  BarChart, Bar, XAxis, YAxis, CartesianGrid,
} from 'recharts';

interface SummaryCardProps {
  title: string;
  value: number;
  count?: number;
  subtitle?: string;
  icon: React.ReactNode;
  variant?: 'default' | 'success' | 'warning' | 'danger';
}


function SummaryCard({ title, value, count, subtitle, icon, variant = 'default' }: SummaryCardProps) {
  const variants = {
    default: 'bg-card',
    success: 'bg-emerald-500/10 border-emerald-500/20',
    warning: 'bg-amber-500/10 border-amber-500/20',
    danger: 'bg-red-500/10 border-red-500/20',
  };
  const iconVariants = {
    default: 'text-muted-foreground',
    success: 'text-emerald-500',
    warning: 'text-amber-500',
    danger: 'text-red-500',
  };
  return (
    <Card className={variants[variant]}>
      <CardContent className="p-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[11px] text-muted-foreground truncate">{title}</p>
            <p className="text-lg font-bold leading-tight">{formatCurrency(value)}</p>
            {subtitle && <p className="text-[10px] text-muted-foreground truncate">{subtitle}</p>}
            {count !== undefined && <p className="text-[10px] text-muted-foreground">{count} lançamento(s)</p>}
          </div>
          <div className={`${iconVariants[variant]} [&_svg]:h-4 [&_svg]:w-4`}>{icon}</div>

        </div>
      </CardContent>
    </Card>
  );
}


function TypeSummary({ title, summary, type }: { title: string; summary: FinancialSummary; type: 'pagar' | 'receber' }) {
  const Icon = type === 'receber' ? TrendingUp : TrendingDown;
  const iconColor = type === 'receber' ? 'text-emerald-500' : 'text-red-500';
  return (
    <Card>
      <CardHeader className="p-3 pb-1.5">
        <CardTitle className="flex items-center gap-2 text-sm">
          <Icon className={`h-4 w-4 ${iconColor}`} />
          {title}
        </CardTitle>
      </CardHeader>
      <CardContent className="p-3 pt-0 space-y-2">
        <div className="grid grid-cols-3 gap-2">
          <div className="rounded-md bg-muted/50 p-2">
            <div className="flex items-center gap-1 text-[11px] text-muted-foreground">
              <Clock className="h-3 w-3" />Em Aberto
            </div>
            <p className="text-sm font-semibold">{formatCurrency(summary.total_open, { compact: true })}</p>
            <p className="text-[10px] text-muted-foreground">{summary.count_open}</p>
          </div>
          <div className="rounded-md bg-red-500/10 p-2">
            <div className="flex items-center gap-1 text-[11px] text-red-500">
              <AlertTriangle className="h-3 w-3" />Atrasadas
            </div>
            <p className="text-sm font-semibold text-red-500">{formatCurrency(summary.total_overdue, { compact: true })}</p>
            <p className="text-[10px] text-muted-foreground">{summary.count_overdue}</p>
          </div>
          <div className="rounded-md bg-emerald-500/10 p-2">
            <div className="flex items-center gap-1 text-[11px] text-emerald-500">
              <CheckCircle className="h-3 w-3" />{type === 'receber' ? 'Recebido acum.' : 'Pago acum.'}
            </div>
            <p className="text-sm font-semibold text-emerald-500">{formatCurrency(summary.total_paid, { compact: true })}</p>
            <p className="text-[10px] text-muted-foreground">{summary.count_paid}</p>
          </div>
        </div>
        {summary.count_partial > 0 && (
          <p className="text-[10px] text-amber-500">{summary.count_partial} com pagamento parcial</p>
        )}
      </CardContent>
    </Card>
  );
}


type GroupBy = 'category' | 'contact' | 'account' | 'channel' | 'channel_account' | 'type' | 'status';
type ChartKind = 'pie' | 'bar';
type ValueMode = 'value_paid';

const PALETTE = [
  '#10b981', '#ef4444', '#f59e0b', '#3b82f6', '#8b5cf6', '#ec4899',
  '#14b8a6', '#f97316', '#6366f1', '#84cc16', '#06b6d4', '#e11d48',
  '#a855f7', '#22c55e', '#eab308', '#0ea5e9',
];

function InteractiveBreakdown({ entries }: { entries: (CashMovementRow & { entry: NonNullable<CashMovementRow['entry']> })[] }) {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'pagar' | 'receber'>('all');
  const [groupBy, setGroupBy] = useState<GroupBy>('category');
  const [chartKind, setChartKind] = useState<ChartKind>('bar');
  const [topLimit, setTopLimit] = useState<'10'|'20'|'all'>('10');
  const [selectedGroup, setSelectedGroup] = useState<string | null>(null);
  const valueMode: ValueMode = 'value_paid';

  const filteredList = useMemo(() => {
    const s = search.trim().toLowerCase();
    return entries.filter((e) => {
      // O dashboard analítico representa resultado realizado, não previsão.
      if (Number(e.value) <= 0) return false;
      if (typeFilter !== 'all' && e.entry.type !== typeFilter) return false;
      if (!s) return true;
      return (
        e.entry.description?.toLowerCase().includes(s) ||
        e.entry.category?.name?.toLowerCase().includes(s) ||
        e.entry.contact?.name?.toLowerCase().includes(s)
        || e.entry.sales_channel?.toLowerCase().includes(s)
        || e.entry.marketplace_account?.toLowerCase().includes(s)
      );
    });
  }, [entries, search, typeFilter]);

  const getValue = (e: CashMovementRow) => Number(e.value);
  const groupKey = (e: CashMovementRow & {entry: NonNullable<CashMovementRow['entry']>}): string => {
    switch (groupBy) {
      case 'category': return e.entry.category?.name || 'Sem categoria';
      case 'contact': return e.entry.contact?.name || 'Sem contato';
      case 'account': return e.account?.name || 'Sem conta';
      case 'channel': return salesChannelLabel(e.entry.sales_channel);
      case 'channel_account': return e.entry.marketplace_account || 'Sem conta do canal';
      case 'type': return e.entry.type === 'pagar' ? 'A Pagar' : 'A Receber';
      case 'status': return getEntryStatus(e.entry as FinancialEntry);
    }
  };
  const aggregate = (rows: typeof filteredList) => {
    const map = new Map<string, { name: string; value: number; count: number }>();
    for (const row of rows) {
      const name = groupKey(row);
      const current = map.get(name) || { name, value: 0, count: 0 };
      current.value += getValue(row);
      current.count++;
      map.set(name, current);
    }
    return Array.from(map.values()).sort((a, b) => b.value - a.value);
  };

  // Universo da consulta: busca + tipo + período da fonte de caixa realizado.
  // Nunca usar seleção parcial para descobrir quais grupos pertencem a "Outros".
  const consultationTotal = filteredList.reduce((sum, row) => sum + getValue(row), 0);
  const consultationGroups = aggregate(filteredList);
  const displayLimit = topLimit === 'all' ? consultationGroups.length : Number(topLimit);
  const hiddenGroupNames = new Set(consultationGroups.slice(displayLimit).map(group => group.name));

  // Grupo é um subconjunto da consulta; marcar checkbox é um terceiro recorte.
  const drilldown = filteredList.filter(row => selectedGroup === null
    || (selectedGroup === '__others__'
      ? hiddenGroupNames.has(groupKey(row))
      : groupKey(row) === selectedGroup));
  const groupTotal = drilldown.reduce((sum, row) => sum + getValue(row), 0);
  const selectedInGroup = drilldown.filter(row => selected.has(row.id));
  const selectionTotal = selectedInGroup.reduce((sum, row) => sum + getValue(row), 0);
  const hasSelection = selectedInGroup.length > 0;

  // Gráfico e ranking usam EXATAMENTE o mesmo recorte em cada estado.
  const chartEntries = hasSelection ? selectedInGroup : drilldown;
  const chartData = aggregate(chartEntries);
  const totalValue = chartData.reduce((sum, group) => sum + group.value, 0);
  const needsOtherGroup = selectedGroup === null && !hasSelection && chartData.length > displayLimit;
  const visibleGroups = needsOtherGroup ? chartData.slice(0, displayLimit) : chartData;
  const otherGroups = needsOtherGroup ? chartData.slice(displayLimit) : [];
  const chartVisible = otherGroups.length ? [
    ...visibleGroups,
    { name: 'Outros (agrupados)', count: otherGroups.reduce((sum, group) => sum + group.count, 0),
      value: otherGroups.reduce((sum, group) => sum + group.value, 0) }
  ] : visibleGroups;

  const selectBar = (name: string) => {
    if (!name) return;
    const key = name === 'Outros (agrupados)' ? '__others__' : name;
    setSelectedGroup(previous => previous === key ? null : key);
    setSelected(new Set());
  };

  const toggle = (id: string) => {
    setSelected((prev) => {
      const n = new Set(prev);
      n.has(id) ? n.delete(id) : n.add(id);
      return n;
    });
  };
  const toggleAll = () => {
    setSelected(previous => {
      const next = new Set(previous);
      for (const movement of drilldown) {
        if (allSelected) next.delete(movement.id);
        else next.add(movement.id);
      }
      return next;
    });
  };
  const allSelected = drilldown.length > 0 && drilldown.every(e => selected.has(e.id));

  return (
    <Card>
      <CardHeader className="p-3 pb-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2 text-sm">
            <BarChart3 className="h-4 w-4 text-primary" />
            Análise interativa de movimentos
          </CardTitle>
          <div className="flex items-center gap-2">
            <Badge variant="secondary" className="text-[10px] h-5">
              {filteredList.length} movimentos na consulta
            </Badge>
            <span className="text-xs font-semibold" title="Soma de entradas e saídas efetivadas no recorte; inclui transferências internas">Volume bruto movimentado: {formatCurrency(consultationTotal)}</span>
          </div>
        </div>
      </CardHeader>
      <CardContent className="p-3 pt-0 space-y-2">

        {/* Controls */}
        <div className="grid gap-2 md:grid-cols-4">
          <div className="relative md:col-span-2">
            <Search className="absolute left-2 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Buscar por descrição, categoria ou contato"
              value={search}
              onChange={(e) => { setSearch(e.target.value); setSelectedGroup(null); setSelected(new Set()); }}
              className="pl-8"
            />
          </div>
          <Select value={typeFilter} onValueChange={(v: 'all' | 'pagar' | 'receber') => { setTypeFilter(v); setSelectedGroup(null); setSelected(new Set()); }}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos os tipos</SelectItem>
              <SelectItem value="pagar">A Pagar</SelectItem>
              <SelectItem value="receber">A Receber</SelectItem>
            </SelectContent>
          </Select>
          <div className="flex items-center rounded-md border bg-muted/20 px-3 text-xs text-muted-foreground">Valor efetivado · caixa realizado</div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <Tabs value={groupBy} onValueChange={(v) => { setGroupBy(v as GroupBy); setSelectedGroup(null); }}>
            <TabsList>
              <TabsTrigger value="category">Categoria</TabsTrigger>
              <TabsTrigger value="contact">Contato</TabsTrigger>
              <TabsTrigger value="account">Conta</TabsTrigger>
              <TabsTrigger value="channel">Canal</TabsTrigger>
              
              
              
            </TabsList>
          </Tabs>
          <Select value={['channel_account','type','status'].includes(groupBy) ? groupBy : 'more'}
            onValueChange={v => { setGroupBy(v as GroupBy); setSelectedGroup(null); }}>
            <SelectTrigger className="h-9 w-[135px]" aria-label="Mais dimensões"><SelectValue placeholder="Mais dimensões"/></SelectTrigger>
            <SelectContent><SelectItem value="more" disabled>Mais dimensões</SelectItem>
              <SelectItem value="channel_account">Loja</SelectItem>
              <SelectItem value="type">Tipo</SelectItem>
              <SelectItem value="status">Status</SelectItem>
            </SelectContent>
          </Select>
          <div className="flex gap-1">
            <Button size="sm" variant={chartKind === 'pie' ? 'default' : 'outline'} onClick={() => setChartKind('pie')}>
              <PieIcon className="h-4 w-4 mr-1" /> Pizza
            </Button>
            <Button size="sm" variant={chartKind === 'bar' ? 'default' : 'outline'} onClick={() => setChartKind('bar')}>
              <BarChart3 className="h-4 w-4 mr-1" /> Barras
            </Button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted/30 p-2">
          <span className="text-xs text-muted-foreground">Valor efetivado · clique na barra para filtrar movimentos</span>
          <Select value={topLimit} onValueChange={(v: '10' | '20' | 'all') => { setTopLimit(v); setSelectedGroup(null); }}>
            <SelectTrigger className="h-8 w-[110px]" aria-label="Quantidade de grupos"><SelectValue/></SelectTrigger>
            <SelectContent><SelectItem value="10">Top 10</SelectItem><SelectItem value="20">Top 20</SelectItem><SelectItem value="all">Todos</SelectItem></SelectContent>
          </Select>
        </div>
        <div className="grid gap-2 sm:grid-cols-3" aria-label="Totais por recorte da análise">
          <div className="rounded-lg border bg-[#f5f9ff] p-3" title="Soma de todos os movimentos efetivados no período, busca e tipo consultados. Inclui transferências internas.">
            <p className="text-xs text-muted-foreground">Total da consulta · {filteredList.length} movimentos</p>
            <strong className="text-sm tabular-nums">{formatCurrency(consultationTotal)}</strong>
          </div>
          <div className="rounded-lg border bg-[#f5f9ff] p-3" title="Soma dos movimentos do grupo escolhido no gráfico; quando não há grupo ativo, coincide com a consulta.">
            <p className="text-xs text-muted-foreground">Total do grupo · {drilldown.length} movimentos</p>
            <strong className="text-sm tabular-nums">{formatCurrency(groupTotal)}</strong>
            <p className="truncate text-[11px] text-muted-foreground" title={selectedGroup === '__others__' ? 'Outros (agrupados)' : selectedGroup || 'Todos os grupos'}>{selectedGroup === '__others__' ? 'Outros (agrupados)' : selectedGroup || 'Todos os grupos'}</p>
          </div>
          <div className="rounded-lg border bg-[#f5f9ff] p-3" title="Soma apenas dos movimentos marcados na lista, dentro do grupo atual. Não altera lançamentos.">
            <p className="text-xs text-muted-foreground">Total selecionado · {selectedInGroup.length} movimentos</p>
            <strong className="text-sm tabular-nums">{formatCurrency(selectionTotal)}</strong>
            <p className="text-[11px] text-muted-foreground">{hasSelection ? 'Gráfico e ranking exibem a seleção' : 'Nenhum movimento marcado'}</p>
          </div>
        </div>
        <p className="text-[11px] text-muted-foreground">Os três valores representam recortes diferentes. Volume bruto de caixa realizado inclui transferências internas; não é lucro, receita líquida nem saldo disponível.</p>
        <div className="grid gap-2 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          {/* Chart */}
          <div className="min-w-0 rounded-lg border bg-muted/20 p-2" style={{height: Math.min(880, Math.max(275, chartVisible.length * 38 + 70))}}>

            {chartVisible.length === 0 ? (
              <div className="h-full flex items-center justify-center text-sm text-muted-foreground">
                Sem dados para o filtro atual
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                {chartKind === 'pie' ? (
                  <PieChart>
                    <Pie
                      onClick={(point: any) => selectBar(String(point?.name || point?.payload?.name || ''))}
                      data={chartVisible}
                      dataKey="value"
                      nameKey="name"
                      innerRadius={50}
                      outerRadius={110}
                      paddingAngle={2}
                      label={(e: { percent?: number }) =>
                        e.percent && e.percent > 0.04 ? `${(e.percent * 100).toFixed(0)}%` : ''
                      }
                    >
                      {chartVisible.map((_, i) => (
                        <Cell key={i} fill={PALETTE[i % PALETTE.length]} />
                      ))}
                    </Pie>
                    <Tooltip
                      formatter={(v: number, n: string) => [formatCurrency(v), n]}
                    />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                  </PieChart>
                ) : (
                  <BarChart data={chartVisible} layout="vertical" margin={{ top: 10, right: 24, left: 0, bottom: 8 }}>
                    <CartesianGrid strokeDasharray="3 3" opacity={0.3} horizontal={false} />
                    <XAxis type="number" tick={{ fontSize: 10 }} tickFormatter={(v) => formatCurrency(v, { compact: true })} />
                    <YAxis type="category" dataKey="name" width={140} tick={{ fontSize: 10 }} tickFormatter={(v: string) => v.length > 21 ? v.slice(0, 20) + "…" : v} />
                    <Tooltip formatter={(v: number) => formatCurrency(v)} />
                    <Bar dataKey="value" radius={[0, 6, 6, 0]} cursor="pointer" onClick={(point: any) => selectBar(String(point?.name || point?.payload?.name || ''))}>
                      {chartVisible.map((_, i) => (
                        <Cell key={i} fill={PALETTE[i % PALETTE.length]} />
                      ))}
                    </Bar>
                  </BarChart>
                )}
              </ResponsiveContainer>
            )}
          </div>

          {/* Selectable list */}
          <div className="min-w-0 rounded-lg border">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b p-2">
              <div className="min-w-0">
                <strong className="block truncate text-xs">{selectedGroup === null ? 'Todos os movimentos' : selectedGroup === '__others__' ? 'Outros (agrupados)' : selectedGroup}</strong>
                <small className="text-[10px] text-muted-foreground">Grupo: {drilldown.length} movimento(s) · {formatCurrency(groupTotal)}</small>
                {hasSelection && <small className="block text-[10px] font-semibold text-[#174ea6]">Selecionados: {selectedInGroup.length} movimento(s) · {formatCurrency(selectionTotal)} — gráfico e ranking</small>}
              </div>
              {selectedGroup !== null && <Button size="sm" variant="outline" onClick={() => setSelectedGroup(null)}>Limpar grupo</Button>}
            </div>
            <div className="flex items-center justify-between border-b p-2">
              <Button size="sm" variant="ghost" onClick={toggleAll} className="gap-2">
                {allSelected ? <CheckSquare className="h-4 w-4" /> : <Square className="h-4 w-4" />}
                {allSelected ? 'Desmarcar todos' : 'Marcar todos'}
              </Button>
              {selected.size > 0 && (
                <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>
                  Limpar seleção
                </Button>
              )}
            </div>
            <ScrollArea className="h-[185px]">
              <div className="divide-y">
                {drilldown.length === 0 ? (
                  <p className="p-4 text-sm text-muted-foreground text-center">Nenhum lançamento</p>
                ) : (
                  drilldown.map((e) => {
                    const status = getEntryStatus(e.entry as FinancialEntry);
                    const isSel = selected.has(e.id);
                    return (
                      <label
                        key={e.id}
                        className={`flex items-center gap-3 p-2 hover:bg-muted/50 cursor-pointer ${isSel ? 'bg-primary/5' : ''}`}
                      >
                        <Checkbox checked={isSel} onCheckedChange={() => toggle(e.id)} />
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-medium truncate" title={e.entry.description || ''}>{e.entry.description}</span>
                            <Badge variant={e.entry.type === 'receber' ? 'default' : 'destructive'} className="text-[10px] h-4">
                              {e.entry.type === 'receber' ? 'R' : 'P'}
                            </Badge>
                          </div>
                          <div className="text-xs text-muted-foreground flex flex-wrap gap-x-2">
                            <span>{format(parseISO(e.movement_date), 'dd/MM/yyyy')}</span>
                            {e.entry.category?.name && <span>· {e.entry.category.name}</span>}
                            {e.entry.contact?.name && <span>· {e.entry.contact.name}</span>}
                            {e.entry.sales_channel && <span>· {salesChannelLabel(e.entry.sales_channel)}</span>}
                            {e.entry.marketplace_account && <span>· {e.entry.marketplace_account}</span>}
                            <span>· {status}</span>
                          </div>
                        </div>
                        <span className={`text-sm font-semibold ${e.entry.type === 'receber' ? 'text-emerald-500' : 'text-red-500'}`}>
                          {formatCurrency(getValue(e))}
                        </span>
                      </label>
                    );
                  })
                )}
              </div>
            </ScrollArea>
          </div>
        </div>

        {/* Tabela detalhada permanece acessível, mas fechada por padrão */}
        {chartData.length > 0 && (
          <details className="rounded-lg border">
            <summary className="cursor-pointer p-3 text-xs font-semibold text-[#174ea6]">Ranking do {hasSelection ? 'recorte selecionado' : selectedGroup !== null ? 'grupo ativo' : 'total da consulta'} · {chartData.length} grupos · {formatCurrency(totalValue)}</summary>
            <div className="max-h-[250px] overflow-y-auto border-t">
            <div className="sticky top-0 grid grid-cols-[1fr_auto_auto_auto] gap-2 border-b bg-muted/60 backdrop-blur p-1.5 text-[10px] font-semibold text-muted-foreground">
              <span>Grupo</span>
              <span className="text-right">Qtd</span>
              <span className="text-right">Valor</span>
              <span className="text-right">%</span>
            </div>

            <div className="divide-y">
              {chartData.map((d, i) => (
                <button type="button" onClick={() => selectBar(d.name)} key={d.name} className="grid w-full grid-cols-[minmax(0,1fr)_auto_auto_auto] gap-2 p-2 text-left text-sm items-center hover:bg-muted/40">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="h-3 w-3 rounded-sm shrink-0" style={{ background: PALETTE[i % PALETTE.length] }} />
                    <span className="truncate" title={d.name}>{d.name}</span>
                  </div>
                  <span className="text-right text-xs text-muted-foreground">{d.count}</span>
                  <span className="text-right font-semibold">{formatCurrency(d.value)}</span>
                  <span className="text-right text-xs text-muted-foreground">
                    {totalValue > 0 ? `${((d.value / totalValue) * 100).toFixed(1)}%` : '—'}
                  </span>
                </button>
              ))}
            </div>
            </div>
          </details>
        )}
      </CardContent>
    </Card>
  );
}

interface FinancialDashboardProps {
  entries: FinancialEntry[];
  entriesUnavailable: boolean;
  accounts: ReturnType<typeof useFinancial>['accounts'];
  summary: ReturnType<ReturnType<typeof useFinancial>['getDashboardSummary']>;
  filters: ReturnType<typeof useFinancial>['filters'];
}

export function FinancialDashboard(props: FinancialDashboardProps) {
  const { entries, accounts, summary, entriesUnavailable } = props;
  const cash = useRealizedCash(props.filters, entries);
  const available = cashPosition(accounts).total;
  const [settlementTotals, setSettlementTotals] = useState<{ gross: number; fees: number; net: number } | null>(null);
  const [settlementError, setSettlementError] = useState(false);
  const [activeAnalysis, setActiveAnalysis] = useState<string | null>(null);
  const sales = entries.filter(e => e.type === 'receber');
  const withoutChannel = sales.filter(e => !e.sales_channel).length;
  const marketplace = sales.filter(e => ['shopee', 'mercado_livre', 'marketplace', 'ecommerce'].includes(e.sales_channel || ''));
  useEffect(() => {
    setSettlementTotals(null);
    setSettlementError(false);
    if (activeAnalysis !== 'marketplace') return;
    if (props.filters?.salesChannel && !['shopee', 'mercado_livre', 'marketplace', 'ecommerce'].includes(props.filters.salesChannel)) {
      setSettlementTotals({ gross: 0, fees: 0, net: 0 }); return;
    }
    let query = supabase.from('marketplace_settlements').select('gross_value,fee_value,net_value,settlement_date,marketplace,marketplace_account').eq('status', 'conciliado');
    if (props.filters?.startDate) query = query.gte('settlement_date', format(props.filters.startDate, 'yyyy-MM-dd'));
    if (props.filters?.endDate) query = query.lte('settlement_date', format(props.filters.endDate, 'yyyy-MM-dd'));
    if (props.filters?.salesChannel === 'shopee') query = query.ilike('marketplace', '%shopee%');
    if (props.filters?.salesChannel === 'mercado_livre') query = query.ilike('marketplace', '%mercado%');
    if (props.filters?.marketplaceAccount) query = query.eq('marketplace_account', props.filters.marketplaceAccount);
    const controller = new AbortController();
    query.abortSignal(controller.signal).then(({ data, error }) => {
      if (controller.signal.aborted) return;
      if (error || !data) { setSettlementError(true); return; }
      setSettlementTotals(data.reduce((acc, row) => ({
        gross: acc.gross + Number(row.gross_value),
        fees: acc.fees + Number(row.fee_value),
        net: acc.net + Number(row.net_value),
      }), { gross: 0, fees: 0, net: 0 }));
    });
    return () => controller.abort();
  }, [activeAnalysis, props.filters?.startDate, props.filters?.endDate, props.filters?.salesChannel, props.filters?.marketplaceAccount]);


  return (
    <div className="space-y-3">
      <section aria-label="Obrigações do período" className="space-y-2">
        <h2 className="text-base font-semibold">O que exige atenção</h2>
        <p className="text-xs text-muted-foreground">Valores em aberto e atrasados conforme a base temporal selecionada. Não representam saldo disponível.</p>
        {!entriesUnavailable ? <div className="grid gap-2 md:grid-cols-2">
          <TypeSummary title="A pagar — compromissos" summary={summary.pagar} type="pagar" />
          <TypeSummary title="A receber — recebíveis" summary={summary.receber} type="receber" />
        </div> : <p role="status" className="text-sm text-muted-foreground">Obrigações indisponíveis enquanto a leitura não é confirmada.</p>}
      </section>
      <section aria-label="Caixa realizado — não é lucro" className="space-y-2">
        <h2 className="text-base font-semibold">Movimentação de caixa realizada</h2>
        <p className="text-xs text-muted-foreground">Caixa realizado pela data do movimento. Inclui transferências internas; não é lucro. O filtro de estado e a base temporal das obrigações não se aplicam ao caixa.</p>
      {cash.loading && <p role="status">Consultando movimentos financeiros…</p>}
      {cash.error && <p role="alert" className="text-destructive text-sm">Caixa indisponível: {cash.error}</p>}
      {cash.report && <div className="grid gap-2 grid-cols-3">
        <SummaryCard title="Entradas realizadas" value={cash.report.incoming}
          subtitle="Somente valores efetivamente recebidos"
          icon={<TrendingUp />} variant="success" />
        <SummaryCard title="Saídas realizadas" value={cash.report.outgoing}
          subtitle="Somente valores efetivamente pagos"
          icon={<TrendingDown />} variant="danger" />
        <SummaryCard title="Variação líquida de caixa" value={cash.report.net}
          subtitle="Entradas realizadas menos saídas realizadas"
          icon={<Wallet />} variant={cash.report.net >= 0 ? 'success' : 'danger'} />
      </div>}

      </section>
      <StrategicAnalysisPanel cash={cash}/>
      <div className="space-y-2" aria-label="Análises gerenciais por finalidade">
        <details open={activeAnalysis === 'marketplace'} className="rounded-lg border bg-card">
          <summary onClick={event => { event.preventDefault(); setActiveAnalysis(current => current === 'marketplace' ? null : 'marketplace'); }} className="cursor-pointer p-3 text-sm font-semibold text-[#174ea6]">Marketplace e classificação</summary>
          <div className="space-y-3 border-t p-3">
      {settlementTotals ? <div className="grid gap-2 grid-cols-3">
        <SummaryCard title="Marketplace bruto conciliado" value={settlementTotals.gross} icon={<TrendingUp />} />
        <SummaryCard title="Taxas de marketplace" value={settlementTotals.fees} icon={<TrendingDown />} variant="danger" />
        <SummaryCard title="Marketplace líquido" value={settlementTotals.net} icon={<CheckCircle />} variant="success" />
      </div> : <p role={settlementError ? 'alert' : 'status'} className="text-sm">
        {settlementError ? 'Repasses indisponíveis. Reabra a seção para consultar novamente.' : 'Consultando repasses…'}
      </p>}
      {!entriesUnavailable&&<><div className={`rounded-md border px-3 py-2 text-xs ${withoutChannel ? 'border-amber-400 bg-amber-500/10' : 'text-muted-foreground'}`}>{withoutChannel ? `${withoutChannel} venda(s) sem canal precisam de classificação.` : 'Todas as vendas do período possuem canal informado.'}</div>



      </>}
      {entriesUnavailable&&<p role="status" className="text-sm text-muted-foreground">Indicadores de obrigações indisponíveis enquanto a leitura não é confirmada.</p>}
          </div>
        </details>
        <details open={activeAnalysis === 'evidence'} className="rounded-lg border bg-card">
          <summary onClick={event => { event.preventDefault(); setActiveAnalysis(current => current === 'evidence' ? null : 'evidence'); }} className="cursor-pointer p-3 text-sm font-semibold text-[#174ea6]">Custos e evidências industriais</summary>
          <div className="space-y-3 border-t p-3">
      <Button asChild variant="outline"><Link to={COST_MANAGEMENT_PATH}>Abrir Gestão de Custos B1–B9 · evidências industriais, estrutura e resultado econômico</Link></Button>
          </div>
        </details>
        <details open={activeAnalysis === 'cash'} className="rounded-lg border bg-card">
          <summary onClick={event => { event.preventDefault(); setActiveAnalysis(current => current === 'cash' ? null : 'cash'); }} className="cursor-pointer p-3 text-sm font-semibold text-[#174ea6]">Caixa realizado — detalhamento</summary>
          <div className="border-t p-3">
      {activeAnalysis === 'cash' && cash.report && <InteractiveBreakdown key={JSON.stringify([props.filters])} entries={cash.report.movements} />}
          </div>
        </details>
        <details open={activeAnalysis === 'balances'} className="rounded-lg border bg-card">
          <summary onClick={event => { event.preventDefault(); setActiveAnalysis(current => current === 'balances' ? null : 'balances'); }} className="cursor-pointer p-3 text-sm font-semibold text-[#174ea6]">Saldos registrados por conta</summary>
          <div className="border-t p-3">
      <Card>
        <CardHeader className="p-3 pb-1.5">
          <CardTitle className="flex items-center gap-2 text-sm">
            <Wallet className="h-4 w-4" />Saldo registrado por conta (atual)
          </CardTitle>
        </CardHeader>
        <CardContent className="p-3 pt-0">
          {accounts.length === 0 ? (
            <p className="text-xs text-muted-foreground">Nenhuma conta cadastrada</p>
          ) : (
            <div className="space-y-2">
              <div className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-3 max-h-[150px] overflow-y-auto">
                {accounts.map((account) => (
                  <div key={account.id} className="flex items-center justify-between gap-2 rounded-md bg-muted/50 px-2 py-1.5">
                    <div className="min-w-0">
                      <p className="text-xs font-medium truncate">{account.name}</p>
                      <p className="text-[10px] text-muted-foreground capitalize">{account.type}</p>
                    </div>
                    <p className={`text-xs font-semibold shrink-0 ${account.current_balance >= 0 ? 'text-emerald-500' : 'text-red-500'}`}>
                      {formatCurrency(account.current_balance, { compact: true })}
                    </p>
                  </div>
                ))}
              </div>
              <div className="flex items-center justify-between border-t pt-2">
                <p className="text-xs font-medium">Caixas e bancos ativos</p>
                <p className={`text-base font-bold ${available === null || available >= 0 ? 'text-emerald-500' : 'text-red-500'}`}>
                  {available === null ? '—' : formatCurrency(available)}
                </p>
              </div>
            </div>
          )}
        </CardContent>
      </Card>
          </div>
        </details>
      </div>
    </div>
  );

}
