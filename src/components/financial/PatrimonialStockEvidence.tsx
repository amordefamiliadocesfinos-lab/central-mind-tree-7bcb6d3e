import {useEffect,useState} from 'react';
import {Button} from '@/components/ui/button';
import {supabase} from '@/integrations/supabase/client';
import {readFinancialPages} from '@/lib/financial/readFinancialPages';
import {stockCostEvidence,type StockEvidenceRow,type ProductionReference,type Acquisition} from '@/lib/financial/industrialEvidence';

export function PatrimonialStockEvidence({refreshToken}:{refreshToken:unknown}){
 const [open,setOpen]=useState(false);
 const [report,setReport]=useState<ReturnType<typeof stockCostEvidence>|null>(null);
 const [loading,setLoading]=useState(false),[error,setError]=useState('');
 const [revision,setRevision]=useState(0),[page,setPage]=useState(0);
 const [filter,setFilter]=useState<'all'|'identity_review'|'both'|'purchase'|'production'|'missing'>('all');
 const [checked,setChecked]=useState('');
 useEffect(()=>{
  if(!open)return;
  const controller=new AbortController(),cutoff=new Date().toISOString();
  setReport(null);setError('');setLoading(true);setPage(0);
  Promise.all([
   readFinancialPages<StockEvidenceRow>(async(from,to)=>{
    const response=await supabase.from('inventory').select('id,product_id,variant_id,quantity:quantity::text,location,product:products!inventory_product_id_fkey(name,unit,is_active,is_manufactured,deleted_at),variant:product_variants!inventory_variant_id_fkey(product_id,variant_name,unit,is_active)',{count:'exact'}).order('id').range(from,to).abortSignal(controller.signal);
    return {...response,data:response.data as unknown as StockEvidenceRow[]|null};
   },controller.signal),
   readFinancialPages<Acquisition>(async(from,to)=>{
    const response=await supabase.from('purchase_order_items').select('id,product_id,variant_id,unit_price,conversion_factor,stock_unit_label,presentation_snapshot,order:purchase_orders!purchase_order_items_purchase_order_id_fkey!inner(status,billing_status,billed_at)',{count:'exact'}).eq('order.status','recebido').eq('order.billing_status','invoiced').lte('order.billed_at',cutoff).order('id').range(from,to).abortSignal(controller.signal);
    return {...response,data:response.data as unknown as Acquisition[]|null};
   },controller.signal),
   readFinancialPages<ProductionReference>(async(from,to)=>{
    const response=await supabase.from('production_facts').select('id,product_id,variant_id,quantity:quantity::text,status,occurred_at',{count:'exact'}).eq('status','confirmed').lte('occurred_at',cutoff).order('id').range(from,to).abortSignal(controller.signal);
    return {...response,data:response.data as unknown as ProductionReference[]|null};
   },controller.signal)
  ]).then(([stock,purchases,facts])=>{if(!controller.signal.aborted){setReport(stockCostEvidence(stock,purchases,facts,cutoff));setChecked(new Date().toLocaleString('pt-BR'));}}).catch(()=>{if(!controller.signal.aborted)setError('Não foi possível conferir todas as fontes visíveis. Confira acesso a Estoque, Compras e Produção e tente novamente.');}).finally(()=>{if(!controller.signal.aborted)setLoading(false);});
  return()=>controller.abort();
 },[open,revision,refreshToken]);
 const rows=(report?.rows||[]).filter(r=>filter==='all'||r.coverage===filter).sort((a,b)=>(a.product?.name||a.id).localeCompare(b.product?.name||b.id)||a.id.localeCompare(b.id));
 const size=20;
 const coverageLabels={identity_review:'Identidade/unidade a revisar',both:'Compra e produção',purchase:'Somente compra',production:'Somente produção',missing:'Sem referência'};
 return <section className="rounded border p-3 space-y-2">
 <h4 className="font-semibold">Estoque — cobertura de referências de custo</h4>
 <p className="text-xs text-muted-foreground">Integra as posições atuais de estoque às compras recebidas e faturadas e aos fatos confirmados de produção pela identidade produto/variante. Compra: referência por unidade compatível, com preço e fator positivos, até a consulta. Produção: fatos da mesma identidade, não atribuição ao saldo remanescente. Não calcula valor de estoque, custo de lote ou margem realizada.</p>
 <div className="flex gap-2"><Button variant="outline" size="sm" onClick={()=>setOpen(v=>!v)}>{open?'Recolher':'Conferir fontes de estoque'}</Button>{open&&<Button variant="outline" size="sm" disabled={loading} onClick={()=>setRevision(v=>v+1)}>Atualizar</Button>}</div>
 {open&&loading&&<p role="status">Consultando fontes...</p>}{open&&error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
 {open&&!loading&&report&&<>
 <p className="text-xs">Consulta: {checked}. Leitura paginada das fontes visíveis, não inventário físico nem fotografia transacional.</p>
 <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">{[{label:'Posições positivas',value:report.positive},{label:'Com referência de compra',value:report.withAcquisition},{label:'Com fato de produção',value:report.withProduction},{label:'Sem ambas as referências',value:report.withoutReference},{label:'Identidade ou situação a revisar',value:report.identityOrInactive},{label:'Posições negativas',value:report.negative}].map(x=><div key={x.label} className="rounded border p-2"><p className="text-xs">{x.label}</p><strong>{x.value}</strong></div>)}</div>
 <p className="text-xs text-muted-foreground">Uma posição pode ter referência de compra e produção. Contagens não são somáveis; posições sem referência não têm custo zero. Fatos podem abranger estoque já consumido ou vendido.</p>
 <div className="space-y-1"><p className="text-sm font-medium">Fila patrimonial — posições positivas, sem duplicação</p><p className="text-xs text-muted-foreground">Identidade, unidade ou situação cadastral têm prioridade sobre referências. Cada posição pertence a uma única fila; nenhuma constitui avaliação de estoque.</p><div className="flex flex-wrap gap-1"><Button variant={filter==='all'?'default':'outline'} size="sm" aria-pressed={filter==='all'} onClick={()=>{setFilter('all');setPage(0);}}>Todas ({report.positive})</Button>{report.coverageCounts.map(x=><Button key={x.key} variant={filter===x.key?'default':'outline'} size="sm" aria-pressed={filter===x.key} onClick={()=>{setFilter(x.key);setPage(0);}}>{coverageLabels[x.key]} ({x.count})</Button>)}</div><p className="text-xs">{rows.length} posições na fila selecionada.</p></div>
 {!rows.length&&<p className="text-sm">Nenhuma posição visível neste filtro.</p>}
 {rows.slice(page*size,(page+1)*size).map(r=><div key={r.id} className="rounded border p-2 text-sm space-y-1"><strong>{r.product?.name||'Produto não identificado'}{r.variant_id?' · '+(r.variant?.variant_name||'Variante não identificada'):''}</strong><p>Saldo: {r.quantity} {r.unit||'(unidade não identificada)'} · {r.location||'Local não informado'}</p><p className={r.coverage==='identity_review'?'text-xs text-destructive':'text-xs text-muted-foreground'}>{coverageLabels[r.coverage]}</p><p>Referência de compra: {r.acquisition?'R$ '+r.acquisition.cost.toLocaleString('pt-BR',{maximumFractionDigits:8})+' / '+r.unit:'Não identificada'}</p>{r.acquisition&&<p className="text-xs break-all">Item de compra: {r.acquisition.sourceId}</p>}<p>Fatos de produção confirmados da identidade: {r.productionCount}</p><p className="text-xs break-all text-muted-foreground">Posição: {r.id}</p></div>)}
 {rows.length>size&&<div className="flex items-center justify-between"><Button variant="outline" size="sm" disabled={!page} onClick={()=>setPage(p=>p-1)}>Anterior</Button><span className="text-xs">{page+1} / {Math.ceil(rows.length/size)}</span><Button variant="outline" size="sm" disabled={(page+1)*size>=rows.length} onClick={()=>setPage(p=>p+1)}>Próxima</Button></div>}
 </>}
 </section>;
}
