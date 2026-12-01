import {useEffect,useState} from 'react';
import {supabase} from '@/integrations/supabase/client';
import {formatCurrency} from '@/lib/utils';
import {productionEvidence,consumptionCostEvidence,type Acquisition,type ConsumptionCostLine} from '@/lib/financial/industrialEvidence';
import {readFinancialPages} from '@/lib/financial/readFinancialPages';
import {Button} from '@/components/ui/button';

type Fact={id:string;quantity:number;status:string;occurred_at:string;product:{name:string}|null;variant:{variant_name:string}|null};
type Consumption=ConsumptionCostLine&{production_fact_id:string};
type Process={id:string;production_fact_id:string;total_value:number};
type Review=Fact&{evidence:ReturnType<typeof productionEvidence>;costs:ReturnType<typeof consumptionCostEvidence>};
const reasons={identity:'Identidade ou unidade não comprovada',pending_or_inconsistent:'Consumo pendente ou divergente',internal_cost_pending:'Custo do intermediário não atribuído',classification_pending:'Classificação do componente pendente',purchase_reference_missing:'Sem referência de compra compatível na data'};
export function IndustrialEvidencePanel(){
 const [rows,setRows]=useState<Review[]>([]);const [error,setError]=useState('');const [loading,setLoading]=useState(true);
 const [revision,setRevision]=useState(0);
 useEffect(()=>{
  const controller=new AbortController();setLoading(true);setError('');setRows([]);
  async function load(){
   const response=await supabase.from('production_facts').select('id,quantity,status,occurred_at,product:products!production_facts_product_id_fkey(name),variant:product_variants!production_facts_variant_id_fkey(variant_name)').eq('status','confirmed').order('occurred_at',{ascending:false}).order('id').limit(25).abortSignal(controller.signal);
   if(response.error)throw response.error;
   const facts=(response.data||[]) as unknown as Fact[];
   if(!facts.length)return [];
   const ids=facts.map(f=>f.id);
   const [consumptions,processes,purchases]=await Promise.all([
    readFinancialPages<Consumption>(async(from,to)=>{
     const result=await supabase.from('production_fact_consumptions').select('id,production_fact_id,component_id,variant_id,quantity_consumed,quantity_applied,adjustment_status,unit_snapshot,component:products!production_fact_consumptions_component_id_fkey(name,category,is_manufactured,is_intermediate),variant:product_variants!production_fact_consumptions_variant_id_fkey(product_id,variant_name)',{count:'exact'}).in('production_fact_id',ids).order('id').range(from,to).abortSignal(controller.signal);
     return {...result,data:result.data as unknown as Consumption[]|null};
    },controller.signal),
    readFinancialPages<Process>(async(from,to)=>{
     const result=await supabase.from('production_fact_process_entries').select('id,production_fact_id,total_value',{count:'exact'}).in('production_fact_id',ids).order('id').range(from,to).abortSignal(controller.signal);
     return {...result,data:result.data as unknown as Process[]|null};
    },controller.signal),
    readFinancialPages<Acquisition>(async(from,to)=>{
     const result=await supabase.from('purchase_order_items').select('id,product_id,variant_id,unit_price,conversion_factor,stock_unit_label,order:purchase_orders!purchase_order_items_purchase_order_id_fkey!inner(status,billing_status,billed_at)',{count:'exact'}).eq('order.status','recebido').eq('order.billing_status','invoiced').order('id').range(from,to).abortSignal(controller.signal);
     return {...result,data:result.data as unknown as Acquisition[]|null};
    },controller.signal)
   ]);
   return facts.map(f=>{
    const lines=consumptions.filter(c=>c.production_fact_id===f.id);
    return {...f,evidence:productionEvidence(f,lines.map(c=>({...c,quantity_consumed:Number(c.quantity_consumed),quantity_applied:c.quantity_applied===null?null:Number(c.quantity_applied)})),processes.filter(p=>p.production_fact_id===f.id)),costs:consumptionCostEvidence(f,lines,purchases)};
   });
  }
  load().then(result=>{if(!controller.signal.aborted)setRows(result);}).catch(()=>{if(!controller.signal.aborted)setError('Não foi possível consultar todas as fontes industriais visíveis. Confira as permissões de Compras e Produção e tente novamente.');}).finally(()=>{if(!controller.signal.aborted)setLoading(false);});
  return()=>controller.abort();
 },[revision]);
 return <section className="rounded border p-3 space-y-2"><h3 className="font-semibold">Evidências industriais — últimos 25 fatos confirmados</h3>
 <p className="text-xs text-muted-foreground">Mão de obra apontada por fato não é pagamento nem custo completo. Materiais e embalagens: quantidade aplicada × referência de aquisição compatível disponível até a fabricação, sem atribuição ao lote. Classificação pelo cadastro atual do componente. Não soma fechamentos novamente, não incorpora valores à margem realizada.</p>
 <Button size="sm" variant="outline" disabled={loading} onClick={()=>setRevision(v=>v+1)}>Atualizar</Button>{loading&&<p role="status">Consultando…</p>}{error&&<p role="alert">{error}</p>}
 {!loading&&!error&&!rows.length&&<p className="text-sm text-muted-foreground">Nenhum fato confirmado visível.</p>}
 <div className="max-h-[32rem] overflow-auto space-y-2">{rows.map(r=><details key={r.id} className="rounded border p-2 text-sm"><summary className="cursor-pointer"><strong>{r.product?.name||r.id}{r.variant?' · '+r.variant.variant_name:''}</strong> · {r.quantity} unidades</summary>
 <p className="text-xs">{r.occurred_at}</p>
 <p>Mão de obra apontada: {r.evidence?.labor==null?'Não apurada':formatCurrency(r.evidence.labor)} · por unidade: {r.evidence?.laborPerUnit==null?'—':r.evidence.laborPerUnit.toFixed(4)}</p>
 <p>Consumos: {r.evidence?.consumptions??'—'} · pendentes ou divergentes: {r.costs?.pending??'—'} · sem estimativa: {r.costs?.unvalued??'—'}</p>
 {r.costs&&<>
 <div className="grid grid-cols-2 gap-2 py-2">{([{label:'Materiais',value:r.costs.material},{label:'Embalagens',value:r.costs.packaging}]).map(x=><div key={x.label} className="rounded border p-2"><p>{x.label} — subtotal referencial</p><strong>{x.value.referenceAmount===null?'Não apurado':formatCurrency(x.value.referenceAmount)}</strong><p className="text-xs">{x.value.covered}/{x.value.lines} consumos com referência</p></div>)}</div>
 <div className="space-y-1">{r.costs.lines.map(c=><div key={c.id} className="border-t pt-1"><strong>{c.component?.name||'Componente não identificado'}{c.variant?' · '+c.variant.variant_name:''}</strong><p>Consumo registrado: {c.quantity_consumed} · aplicado: {c.quantity_applied??'Não apurado'} {c.unit_snapshot||'(unidade ausente)'}</p>{c.estimate!==null?<><p>Referência unitária: R$ {c.reference?.cost.toLocaleString('pt-BR',{maximumFractionDigits:8})} · subtotal: {formatCurrency(c.estimate)}</p><p className="text-xs break-all">Item de compra: {c.reference?.sourceId}</p></>:<p className="text-xs text-muted-foreground">{c.reason?reasons[c.reason as keyof typeof reasons]:'Referência indisponível'}</p>}</div>)}</div>
 </>}
 <p className="text-xs break-all text-muted-foreground">Fato: {r.id}</p></details>)}</div>
 <p className="text-xs">Subtotais referenciais não são custo real de fabricação. Não tratam consumo sem referência como zero nem atribuem custo de intermediário por outro produto. Custo efetivo por lote, frete de aquisição e apropriação dos intermediários continuam pendentes.</p></section>;
}
