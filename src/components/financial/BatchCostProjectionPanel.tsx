import {useEffect,useState} from 'react';
import {supabase} from '@/integrations/supabase/client';
import {formatCurrency} from '@/lib/utils';
import {Button} from '@/components/ui/button';
import {readFinancialPages} from '@/lib/financial/readFinancialPages';
import {batchCostProjection,type BatchCostItem} from '@/lib/economic-engine/batchCostProjection';
import type {Acquisition,MassVariant} from '@/lib/financial/industrialEvidence';

type Recipe={id:string;code:string;name:string;status:string;batch_output_qty:number|null;batch_output_unit:string;reference_yield_basis:string|null;output:{id:string;is_active:boolean;is_manufactured:boolean;is_intermediate:boolean;deleted_at:string|null}|null;variant:{id:string;product_id:string;is_active:boolean}|null;output_product_id:string;output_variant_id:string|null};
const sources={purchase:'Compra recebida e faturada',mass_purchase:'Compra convertida por conteúdo nominal',variant_estimate:'Estimativa cadastral da variante',product_estimate:'Estimativa cadastral histórica do produto',missing:'Não apurado'};
const db=supabase as any;

/** Management-only preview. No production input, stock or pricing writer. */
export function BatchCostProjectionPanel(){
 const [open,setOpen]=useState(false);
 return <div className="rounded border p-3 space-y-2">
  <Button variant="outline" size="sm" aria-expanded={open} onClick={()=>setOpen(v=>!v)}>{open?'Ocultar projeção de receita':'Projetar custo de insumos da receita'}</Button>
  {open&&<BatchCostProjectionContent/>}
 </div>;
}
function BatchCostProjectionContent(){
 const [recipes,setRecipes]=useState<Recipe[]>([]);
 const [recipeId,setRecipeId]=useState('');
 const [error,setError]=useState('');
 const [loadingRecipes,setLoadingRecipes]=useState(true);
 const [loading,setLoading]=useState(false);
 const [projection,setProjection]=useState<ReturnType<typeof batchCostProjection>|null>(null);
 const [revision,setRevision]=useState(0);
 useEffect(()=>{
  const controller=new AbortController();
  setLoadingRecipes(true);setError('');
  readFinancialPages<Recipe>(async(from,to)=>db.from('product_batch_recipes').select('id,code,name,status,batch_output_qty,batch_output_unit,reference_yield_basis,output_product_id,output_variant_id,output:products!product_batch_recipes_output_product_id_fkey(id,is_active,is_manufactured,is_intermediate,deleted_at),variant:product_variants!product_batch_recipes_output_variant_id_fkey(id,product_id,is_active)',{count:'exact'}).order('id').range(from,to).abortSignal(controller.signal),controller.signal)
   .then(rows=>{if(!controller.signal.aborted)setRecipes(rows.filter(r=>r.output?.is_active&&r.output.is_manufactured&&r.output.is_intermediate&&!r.output.deleted_at&&r.output.id===r.output_product_id&&(!r.output_variant_id||(r.variant?.is_active&&r.variant.id===r.output_variant_id&&r.variant.product_id===r.output_product_id))).sort((a,b)=>a.name.localeCompare(b.name)));})
   .catch(()=>{if(!controller.signal.aborted)setError('Não foi possível consultar as receitas.');})
   .finally(()=>{if(!controller.signal.aborted)setLoadingRecipes(false);});
  return()=>controller.abort();
 },[]);
 useEffect(()=>{
  const controller=new AbortController();setProjection(null);setLoading(false);
  if(!recipeId)return()=>controller.abort();
  setLoading(true);setError('');
  async function load(){
   const items=await readFinancialPages<BatchCostItem>(async(from,to)=>db.from('product_batch_recipe_items').select('id,component_label,qty,unit,mapping_status,relation,component_product_id,component_variant_id,component:products!product_batch_recipe_items_component_product_id_fkey(id,unit,is_active,variation_mode,attributes,cost,is_manufactured,is_intermediate,deleted_at),variant:product_variants!product_batch_recipe_items_component_variant_id_fkey(id,product_id,unit,is_active,cost_override)',{count:'exact'}).eq('recipe_id',recipeId).order('id').range(from,to).abortSignal(controller.signal),controller.signal);
   const ids=[...new Set(items.map(x=>x.component_product_id).filter((id):id is string=>!!id))];
   const [purchases,variants]=ids.length?await Promise.all([
    readFinancialPages<Acquisition>(async(from,to)=>db.from('purchase_order_items').select('id,product_id,variant_id,unit_price,conversion_factor,stock_unit_label,presentation_snapshot,ordered_purchase_qty,order:purchase_orders!purchase_order_items_purchase_order_id_fkey!inner(id,status,billing_status,billed_at,conversion_receipts:purchase_receipts(id,status,confirmed_at,items:purchase_receipt_items(id,purchase_order_item_id,received_purchase_qty)))',{count:'exact'}).in('product_id',ids).eq('order.status','recebido').eq('order.billing_status','invoiced').order('id').range(from,to).abortSignal(controller.signal),controller.signal),
    readFinancialPages<MassVariant>(async(from,to)=>db.from('product_variants').select('id,product_id,unit,is_active,attributes',{count:'exact'}).in('product_id',ids).order('id').range(from,to).abortSignal(controller.signal),controller.signal)
   ]):[[],[]];
   return batchCostProjection(items,purchases,variants,new Date().toISOString());
  }
  load().then(p=>{if(!controller.signal.aborted)setProjection(p);}).catch(()=>{if(!controller.signal.aborted)setError('Não foi possível consultar todas as fontes da receita.');}).finally(()=>{if(!controller.signal.aborted)setLoading(false);});
  return()=>controller.abort();
 },[recipeId,revision]);
 const recipe=recipes.find(r=>r.id===recipeId);
 return <div className="space-y-3 text-sm">
  <p className="text-xs text-muted-foreground">Projeção dos ingredientes da receita padrão por lote, sem registrar fabricação. A seleção automática de marcas na fabricação real pode alterar os custos; estimativas cadastrais não são compras comprovadas.</p>
  {loadingRecipes?<p role="status">Carregando receitas…</p>:<label className="block space-y-1"><span>Receita intermediária</span><select className="block w-full rounded border bg-background p-2" value={recipeId} onChange={e=>{setProjection(null);setRecipeId(e.target.value);}}><option value="">Selecione</option>{recipes.map(r=><option key={r.id} value={r.id}>{r.name}</option>)}</select></label>}
  {recipe&&<><p>Rendimento de referência: {recipe.batch_output_qty==null?'automático (lote medido elegível ou massa teórica compatível)':recipe.batch_output_qty+' '+recipe.batch_output_unit+' · '+(recipe.reference_yield_basis==='measured'?'medição informada':'estimativa ajustável')}. O rendimento efetivo só é comprovado no lote medido.</p><Button variant="outline" size="sm" disabled={loading} onClick={()=>setRevision(v=>v+1)}>Atualizar referências</Button></>}
  {loading&&<p role="status">Consultando referências…</p>}
  {error&&<p role="alert">{error}</p>}
  {!loading&&!error&&projection&&(!projection.valid?<div className="rounded border p-2"><strong>Projeção pendente de conferência física.</strong>{projection.readiness.issues.map(i=><p key={i.id}>{i.label}: {i.reason}</p>)}</div>:<>
   <div className="grid gap-2 sm:grid-cols-3">
    <div className="rounded border p-2">Referências de compra<strong className="block">{projection.documentedSubtotal===null?'Não apurado':formatCurrency(projection.documentedSubtotal)}</strong><span className="text-xs">{projection.documentedCount} ingredientes</span></div>
    <div className="rounded border p-2">Estimativas cadastrais<strong className="block">{projection.estimateSubtotal===null?'—':formatCurrency(projection.estimateSubtotal)}</strong><span className="text-xs">{projection.estimateCount} ingredientes</span></div>
    <div className="rounded border p-2">Projeção de ingredientes<strong className="block">{projection.projectedTotal===null?'Incompleta':formatCurrency(projection.projectedTotal)}</strong><span className="text-xs">{projection.missingCount} ingredientes sem referência</span></div>
   </div>
   <div className="space-y-1">{projection.lines.map(l=><div key={l.id} className="rounded border p-2"><strong>{l.label} · {l.qty.toLocaleString('pt-BR')} {l.unit}</strong>{l.conversion&&<p className="text-xs text-amber-700">{l.recipeQty} {l.recipeUnit} × {l.conversion.grams_per_litre} g/L · {l.conversion.status==='estimated'?'Conversão estimada':'Conversão medida'} · {l.conversion.source} ({l.conversion.date})</p>}<p>{sources[l.source]} · {l.unitCost===null?'—':'R$ '+l.unitCost.toLocaleString('pt-BR',{maximumFractionDigits:8})+'/'+l.unit} · {l.amount===null?'Não apurado':formatCurrency(l.amount)}</p>{l.sourceIds.length>0&&<details className="text-xs"><summary>Identidade da fonte</summary><p className="break-all">{l.sourceIds.join(', ')}</p></details>}</div>)}</div>
   <p className="text-xs text-muted-foreground">Não inclui mão de obra, frete, estrutura ou perdas. Converte volume apenas com fator cadastrado no insumo; a quantidade estimada não é uma pesagem. Nesta projeção não calcula rendimento nem altera estoque, compra, preço ou margem. A fabricação integrada usa seu próprio registro do rendimento de referência e a receita vigente. Evidências reais permanecem abaixo.</p>
  </>)}
 </div>;
}

