import {useMemo,useState} from 'react';
import {ResponsiveContainer,BarChart,Bar,XAxis,YAxis,Tooltip,Legend,LineChart,Line,CartesianGrid,ReferenceLine} from 'recharts';
import {Button} from '@/components/ui/button';
import {formatCurrency} from '@/lib/utils';
import {groupPersonalCash} from '@/lib/financial/personalPeriodFlow';
import type {projectCashResilience} from '@/lib/financial/cashProjection';
export function PersonalRealizedChart({rows}:{rows:ReadonlyArray<{id:string;date:string;signed:number}>}){
 const [grain,setGrain]=useState<'day'|'month'>('month');
 const groups=useMemo(()=>groupPersonalCash(rows,grain),[rows,grain]);
 return <section className="space-y-2 rounded-xl border p-3">
  <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold text-sm">Evolução das entradas e saídas</h3><div className="flex gap-1"><Button type="button" size="sm" variant={grain==='month'?'default':'outline'} aria-pressed={grain==='month'} onClick={()=>setGrain('month')}>Mensal</Button><Button type="button" size="sm" variant={grain==='day'?'default':'outline'} aria-pressed={grain==='day'} onClick={()=>setGrain('day')}>Diário</Button></div></div>
  <p className="text-xs text-muted-foreground">Mesmo recorte das movimentações realizadas, incluindo transferências próprias. Não representa lucro.</p>
  {groups.length===0?<p className="text-sm text-muted-foreground">Sem movimentos registrados no recorte.</p>:<>
   <div className="h-56"><ResponsiveContainer width="100%" height="100%"><BarChart data={groups}><XAxis dataKey="key" minTickGap={24}/><YAxis tickFormatter={v=>formatCurrency(v,{compact:true})}/><Tooltip formatter={(v:number)=>formatCurrency(v)}/><Legend/><Bar dataKey="incoming" name="Entradas" fill="#10b981"/><Bar dataKey="outgoing" name="Saídas" fill="#ef4444"/></BarChart></ResponsiveContainer></div>
   <details><summary className="cursor-pointer text-sm">Valores por período</summary><div className="max-h-64 overflow-auto text-sm">{groups.map(g=><div key={g.key} className="border-t py-2">{g.key} · Entradas {formatCurrency(g.incoming)} · Saídas {formatCurrency(g.outgoing)} · Variação {formatCurrency(g.net)}</div>)}</div></details>
  </>}
 </section>;
}
export function PersonalCashProjection({reports}:{reports:ReturnType<typeof projectCashResilience>}){
 const [horizon,setHorizon]=useState<30|60|90>(30);
 const p=reports.find(r=>r.horizon===horizon)?.base;
 return <section className="space-y-3 rounded-xl border p-3">
  <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-semibold">Fluxo de caixa futuro</h3><div className="flex gap-1">{([30,60,90] as const).map(n=><Button key={n} type="button" size="sm" variant={n===horizon?'default':'outline'} aria-pressed={n===horizon} onClick={()=>setHorizon(n)}>{n} dias</Button>)}</div></div>
  <p className="text-xs text-muted-foreground">Projeção do motor existente, por vencimento de compromissos ativos. Considera o saldo registrado, não confirmado por extrato. Pagamentos vencidos entram hoje; recebíveis vencidos ficam separados. Não inclui compromissos ainda não registrados.</p>
  {!p||p.cashAccountCount===0?<p className="text-sm">Cadastre uma conta bancária ou caixa para consultar a projeção.</p>:<>
   <dl className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">{[{label:'Saldo inicial registrado',value:p.opening},{label:'Entradas previstas',value:p.incoming},{label:'Saídas previstas',value:p.outgoing},{label:'Saldo final projetado',value:p.closing}].map(x=><div key={x.label} className="rounded-lg border p-3"><dt className="text-xs text-muted-foreground">{x.label}</dt><dd className="font-semibold tabular-nums">{formatCurrency(x.value)}</dd></div>)}</dl>
   <div className="h-56"><ResponsiveContainer width="100%" height="100%"><LineChart data={p.days}><CartesianGrid strokeDasharray="3 3"/><XAxis dataKey="date" tickFormatter={v=>String(v).slice(5).split('-').reverse().join('/')} minTickGap={24}/><YAxis tickFormatter={v=>formatCurrency(v,{compact:true})}/><Tooltip formatter={(v:number)=>formatCurrency(v)}/><ReferenceLine y={0} stroke="#ef4444" strokeDasharray="4 4"/><Line type="linear" dataKey="balance" name="Saldo projetado" stroke="#2563eb" dot={false}/></LineChart></ResponsiveContainer></div>
   <p className="text-sm">Menor saldo: {formatCurrency(p.minimum)} · Recebíveis vencidos fora da projeção: {formatCurrency(p.overdueReceivables)}</p>
   <details><summary className="cursor-pointer text-sm">Agenda de compromissos previstos</summary><div className="max-h-72 overflow-auto text-sm">{p.days.filter(d=>d.events.length).map(d=><div key={d.date} className="border-t py-2">{d.date.split('-').reverse().join('/')} · Entradas {formatCurrency(d.incoming)} · Saídas {formatCurrency(d.outgoing)} · Saldo {formatCurrency(d.balance)}</div>)}{!p.days.some(d=>d.events.length)&&<p>Nenhum compromisso registrado no horizonte.</p>}</div></details>
  </>}
 </section>;
}
