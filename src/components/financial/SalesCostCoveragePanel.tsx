import {useEffect,useState} from 'react';
import {Link} from 'react-router-dom';
import {supabase} from '@/integrations/supabase/client';
import {Button} from '@/components/ui/button';
import {formatCurrency} from '@/lib/utils';
import {readFinancialPages} from '@/lib/financial/readFinancialPages';
import {salesCostCoverage,type SalesCostOrder,type SalesFreight,type SalesCostLink} from '@/lib/financial/commercialEvidence';
import {ORDER_LOGISTICS_EXPENSE_MARKER} from '@/lib/financial/orderLogisticsExpense';

export function SalesCostCoveragePanel(){
 const [open,setOpen]=useState(false),[loading,setLoading]=useState(false),[error,setError]=useState('');
 const [report,setReport]=useState<ReturnType<typeof salesCostCoverage>|null>(null);
 const [revision,setRevision]=useState(0),[page,setPage]=useState(0),[channel,setChannel]=useState<string|null>(null);
 const [checked,setChecked]=useState('');
 useEffect(()=>{
  if(!open)return;
  const controller=new AbortController();setLoading(true);setError('');setReport(null);setPage(0);
  Promise.all([
   readFinancialPages<SalesCostOrder>(async(from,to)=>{
    const r=await supabase.from('orders').select('id,order_number,channel,status,deleted_at',{count:'exact'}).is('deleted_at',null).neq('status','cancelado').order('id').range(from,to).abortSignal(controller.signal);
    return {...r,data:r.data as unknown as SalesCostOrder[]|null};
   },controller.signal),
   readFinancialPages<SalesFreight>(async(from,to)=>{
    const r=await supabase.from('financial_entries').select('id,order_id,value,value_paid,is_conciliated',{count:'exact'}).eq('type','pagar').eq('lifecycle_status','active').ilike('notes','%'+ORDER_LOGISTICS_EXPENSE_MARKER+'%').order('id').range(from,to).abortSignal(controller.signal);
    return {...r,data:r.data as unknown as SalesFreight[]|null};
   },controller.signal),
   readFinancialPages<SalesCostLink>(async(from,to)=>{
    const r=await supabase.from('marketplace_settlement_orders').select('id,order_id',{count:'exact'}).order('id').range(from,to).abortSignal(controller.signal);
    return {...r,data:r.data as unknown as SalesCostLink[]|null};
   },controller.signal),
   readFinancialPages<SalesCostLink>(async(from,to)=>{
    const r=await supabase.from('economic_financial_attributions').select('id,order_id',{count:'exact'}).eq('block','B6').in('subcategory',['B6.1','B6.2','B6.3']).order('id').range(from,to).abortSignal(controller.signal);
    return {...r,data:r.data as unknown as SalesCostLink[]|null};
   },controller.signal)
  ]).then(([orders,freight,settlement,financial])=>{
   if(!controller.signal.aborted){setReport(salesCostCoverage(orders,freight,settlement,financial));setChecked(new Date().toLocaleString('pt-BR'));setChannel(null);}
  }).catch(()=>{if(!controller.signal.aborted)setError('Consulta incompleta ou fontes inacessíveis. Nenhuma cobertura foi presumida.');}).finally(()=>{if(!controller.signal.aborted)setLoading(false);});
  return()=>controller.abort();
 },[open,revision]);
 const rows=(report?.rows||[]).filter(r=>(channel===null||channel===(r.order.channel||'Sem canal informado'))&&(r.freightCount>0||r.settlementCount>0||r.financialCount>0)).sort((a,b)=>(a.order.order_number||a.order.id).localeCompare(b.order.order_number||b.order.id));
 const size=20;
 const money=(v:number|null)=>v===null?'Não apurado':formatCurrency(v);
 return <section className="border-t pt-3 space-y-2">
 <h4 className="font-semibold">Custos das vendas — fontes atuais por canal</h4>
 <p className="text-xs text-muted-foreground">Todos os pedidos não excluídos e não cancelados visíveis, sem recorte de período. B4: obrigações FIN-F17 ativas diretamente vinculadas; baixa acumulada legada não confirma movimento bancário. B5: presença de vínculo de repasse, sem presumir taxa. B6: presença de atribuição explícita não tributária, sem validar rateio. Não apura margem, nem soma blocos ou interpreta falta de fonte como custo zero.</p>
 <div className="flex gap-2"><Button size="sm" variant="outline" onClick={()=>setOpen(v=>!v)}>{open?'Recolher':'Conferir custos das vendas'}</Button>{open&&<Button size="sm" variant="outline" disabled={loading} onClick={()=>setRevision(v=>v+1)}>Atualizar</Button>}</div>
 {open&&loading&&<p role="status">Consultando fontes...</p>}{open&&error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
 {open&&!loading&&report&&<>
 <p className="text-xs">Consulta: {checked}. Fontes visíveis, não fotografia transacional.</p>
 <div className="overflow-x-auto"><table className="w-full text-sm text-left"><thead><tr>{['Canal','Pedidos','Com frete válido','Frete registrado','Baixa registrada','Com repasse vinculado','Com atribuição B6'].map(h=><th key={h} className="p-1">{h}</th>)}</tr></thead><tbody>{report.channels.map(g=><tr key={g.channel} className="border-t"><td className="p-1"><button type="button" className="underline" aria-pressed={channel===g.channel} onClick={()=>{setChannel(g.channel);setPage(0);}}>{g.channel}</button></td><td className="p-1">{g.orders}</td><td className="p-1">{g.withFreight}{g.invalidFreight>0?' · '+g.invalidFreight+' a revisar':''}</td><td className="p-1">{money(g.registeredFreight)}</td><td className="p-1">{money(g.paidFreight)}</td><td className="p-1">{g.withSettlement}</td><td className="p-1">{g.withFinancial}</td></tr>)}</tbody></table></div>
 <p className="text-xs">Fretes sem pedido incluído na leitura: {report.excludedFreight}. Subtotais incluem somente valores válidos segundo a regra existente; não comprovam custo integral.</p>
 <div className="flex items-center justify-between"><strong>Pedidos com fontes registradas{channel?' · '+channel:''}</strong><Button variant="outline" size="sm" onClick={()=>{setChannel(null);setPage(0);}}>Todos os canais</Button></div>
 {!rows.length&&<p className="text-sm">Nenhum pedido com essas fontes no recorte visível.</p>}
 {rows.slice(page*size,(page+1)*size).map(r=><div key={r.order.id} className="rounded border p-2 text-sm space-y-1"><Link className="underline font-medium" to={'/operacoes?tab=orders&orderId='+encodeURIComponent(r.order.id)}>{r.order.order_number||r.order.id}</Link><p>{r.order.channel||'Sem canal'} · {r.order.status}</p><p>Frete registrado: {money(r.freight?.cost??null)} · baixa: {money(r.freight?.paid??null)} · sem marca de conciliação: {r.unconfirmed}</p>{r.freightCount>0&&!r.freight&&<p className="text-destructive">Valores de frete inconsistentes — revisar origem.</p>}<p>Vínculos de repasse: {r.settlementCount} · atribuições B6: {r.financialCount}</p><p className="text-xs break-all text-muted-foreground">{r.freightIds.length?'Obrigações FIN-F17: '+r.freightIds.join(', '):'Sem obrigação FIN-F17 vinculada.'}</p></div>)}
 {rows.length>size&&<div className="flex justify-between items-center"><Button size="sm" variant="outline" disabled={!page} onClick={()=>setPage(p=>p-1)}>Anterior</Button><span>{page+1} / {Math.ceil(rows.length/size)}</span><Button size="sm" variant="outline" disabled={(page+1)*size>=rows.length} onClick={()=>setPage(p=>p+1)}>Próxima</Button></div>}
 </>}
 </section>;
}
