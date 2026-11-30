import {useMemo,useState} from 'react';
import {Input} from '@/components/ui/input';
import {Button} from '@/components/ui/button';
import {formatCurrency} from '@/lib/utils';
import {compareCashPlan} from '@/lib/financial/cashPlan';
export function CashPlanComparison({actual,start,end}:{actual:{incoming:number;outgoing:number};start:string;end:string}){
 const [incoming,setIncoming]=useState('');
 const [outgoing,setOutgoing]=useState('');
 const result=useMemo(()=>{try{return {comparison:compareCashPlan(incoming,outgoing,actual),error:''};}catch(e){return {comparison:null,error:e instanceof Error?e.message:'Comparação indisponível.'};}},[incoming,outgoing,actual]);
 const c=result.comparison;
 return <section className="rounded border p-3 space-y-3"><h3 className="font-semibold">Planejado × realizado — comparação de caixa</h3>
 <p className="text-xs text-muted-foreground">Informe seu plano para {start} a {end}. É uma referência temporária digitada pelo gestor, não um orçamento aprovado ou histórico. Compare entradas e saídas brutas na mesma base de movimentos (incluindo transferências internas registradas). Não equivale a faturamento, lucro ou regime de competência.</p>
 <div className="grid grid-cols-1 sm:grid-cols-2 gap-2"><label className="text-sm space-y-1">Entradas planejadas (R$)<Input inputMode="decimal" value={incoming} onChange={e=>setIncoming(e.target.value)} placeholder="Informe o plano"/></label><label className="text-sm space-y-1">Saídas planejadas (R$)<Input inputMode="decimal" value={outgoing} onChange={e=>setOutgoing(e.target.value)} placeholder="Informe o plano"/></label></div>
 <Button type="button" size="sm" variant="outline" onClick={()=>{setIncoming('');setOutgoing('');}}>Limpar plano</Button>
 {result.error&&<p role="alert" className="text-sm text-destructive">{result.error}</p>}
 {!c&&!result.error&&<p className="text-xs text-muted-foreground">Informe ambos os valores; zero é um plano válido quando indicado expressamente.</p>}
 {c&&<div className="overflow-x-auto"><table className="w-full text-sm text-left"><thead><tr><th className="p-1">Indicador</th><th className="p-1">Plano</th><th className="p-1">Realizado</th><th className="p-1">Diferença</th></tr></thead><tbody>{([{key:'incoming',label:'Entradas'},{key:'outgoing',label:'Saídas'},{key:'net',label:'Variação líquida'}] as const).map(row=><tr key={row.key} className="border-t"><td className="p-1">{row.label}</td><td className="p-1">{formatCurrency(c.planned[row.key])}</td><td className="p-1">{formatCurrency(c.realized[row.key])}</td><td className={'p-1 '+((row.key==='outgoing'?c.delta[row.key]>0:c.delta[row.key]<0)?'text-destructive':'')}>{formatCurrency(c.delta[row.key])}</td></tr>)}</tbody></table></div>}
 <p className="text-xs text-muted-foreground">Diferença = realizado menos planejado. Não grava plano nem movimentos; trocar o período ou fechar a consulta descarta a hipótese. Valores históricos mantêm a precisão da fonte.</p>
 </section>;
}
