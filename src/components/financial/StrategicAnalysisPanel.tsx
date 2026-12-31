import {useMemo,useState} from 'react';
import {Link} from 'react-router-dom';
import {Button} from '@/components/ui/button';
import {formatCurrency} from '@/lib/utils';
import {analyzeStrategicMovements} from '@/lib/financial/strategicAnalysis';
import {financialOriginLinks} from '@/lib/financial/originLinks';
import type {useRealizedCash} from '@/hooks/useRealizedCash';
import {ResponsiveContainer,BarChart,Bar,XAxis,YAxis,Tooltip,Legend} from 'recharts';
const chartMoney = new Intl.NumberFormat('pt-BR', {
 style: 'currency', currency: 'BRL', notation: 'compact', maximumFractionDigits: 1,
});
export function StrategicAnalysisPanel({cash}:{cash:ReturnType<typeof useRealizedCash>}){
 const [grain,setGrain]=useState<'day'|'month'>('month');
 const [group,setGroup]=useState<{kind:'period'|'channel';key:string}|null>(null);
 const [page,setPage]=useState(0);
 const analysis=useMemo(()=>cash.report?analyzeStrategicMovements(cash.report.movements,grain):null,[cash.report,grain]);
 const chosen=group?.kind==='period'?analysis?.periods.find(x=>x.label===group.key):analysis?.channels.find(x=>x.key===group?.key);
 if(!analysis)return null;
 return <section className="min-w-0 rounded-xl border bg-card p-3 space-y-3 [overflow-wrap:anywhere]">
 <h3 className="font-semibold">Evolução financeira e canais</h3>
 <p className="text-xs text-muted-foreground">Mesmo recorte do caixa realizado, pela data dos movimentos. Inclui transferências internas; não mede lucro ou desempenho comercial completo. Canal e loja são os rótulos registrados, não identidade canônica comprovada. Dias/meses sem movimentos não aparecem.</p>
 <div className="flex gap-2"><Button size="sm" variant={grain==='month'?'default':'outline'} onClick={()=>{setGrain('month');setGroup(null);setPage(0);}}>Mensal</Button><Button size="sm" variant={grain==='day'?'default':'outline'} onClick={()=>{setGrain('day');setGroup(null);setPage(0);}}>Diário</Button></div>
 <div className="h-56"><ResponsiveContainer width="100%" height="100%"><BarChart data={analysis.periods}><XAxis tick={{fontSize:11}} dataKey="label"/><YAxis width={84} tick={{fontSize:11}} tickFormatter={v=>chartMoney.format(v)}/><Tooltip formatter={(v:number)=>formatCurrency(v)}/><Legend/><Bar dataKey="incoming" name="Entradas" fill="#10b981"/><Bar dataKey="outgoing" name="Saídas" fill="#ef4444"/></BarChart></ResponsiveContainer></div>
 <div className="max-h-64 overflow-auto space-y-1">{analysis.periods.map(x=><button type="button" key={x.label} className="w-full text-left rounded border p-2 text-sm" onClick={()=>{setGroup({kind:'period',key:x.label});setPage(0);}}>{x.label} · Entradas {formatCurrency(x.incoming)} · Saídas {formatCurrency(x.outgoing)} · Variação {formatCurrency(x.net)}</button>)}</div>
 <h4 className="font-medium">Movimentos por canal e conta comercial</h4>
 <div className="max-h-64 overflow-auto space-y-1">{analysis.channels.map(x=><button type="button" key={x.key} className="w-full text-left rounded border p-2 text-sm" onClick={()=>{setGroup({kind:'channel',key:x.key});setPage(0);}}><strong>{x.label}</strong><p>Entradas {formatCurrency(x.incoming)} · Saídas {formatCurrency(x.outgoing)}</p></button>)}</div>
 {chosen&&<div className="rounded border p-2 space-y-2"><div className="flex justify-between"><strong>{chosen.label} — {chosen.rows.length} movimentos</strong><Button variant="ghost" size="sm" onClick={()=>setGroup(null)}>Fechar</Button></div>{chosen.rows.slice(page*20,page*20+20).map(r=><div key={r.id} className="border-t py-2 text-sm"><p>{r.entry.description} · {formatCurrency(Number(r.value))}</p><p>{r.movement_date} · {r.account?.name||'Conta não identificada'}</p><p className="text-xs break-all">Movimento {r.id} · Obrigação {r.entry_id}</p>{financialOriginLinks(r.entry).map(l=><Link key={l.to} className="block text-primary underline" to={l.to}>{l.label}</Link>)}</div>)}<div className="flex gap-2"><Button size="sm" disabled={page===0} onClick={()=>setPage(p=>p-1)}>Anterior</Button><Button size="sm" disabled={(page+1)*20>=chosen.rows.length} onClick={()=>setPage(p=>p+1)}>Próxima</Button></div></div>}
 <h4 className="font-medium">Pontos de atenção no recorte</h4><p className="text-sm">Entradas sem canal: {analysis.missingChannel}. Movimentos sem conta: {analysis.missingAccount}.</p><p className="text-xs text-muted-foreground">Revise classificação e origem antes de avaliar rentabilidade. Ausência de alertas não comprova conciliação bancária.</p>
 </section>;
}
