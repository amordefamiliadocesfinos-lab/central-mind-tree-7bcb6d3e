import {useEffect,useState} from 'react';
import {supabase} from '@/integrations/supabase/client';
import {formatCurrency} from '@/lib/utils';
import {productionEvidence,consumptionCostEvidence,industrialCostGaps,intermediateProductionCandidates,batchMaterialReference,batchUsesEstimatedVolumeConversion,downstreamIntermediateReference,type Acquisition,type MassVariant,type IntermediateFactSource,type ConsumptionCostLine} from '@/lib/financial/industrialEvidence';
import {readFinancialPages} from '@/lib/financial/readFinancialPages';
import {packConversionReference,type PackCatalogPresentation} from '@/lib/economic-engine/b1PackConversion';
import {batchAppliedCostProjection,type AppliedCostCatalogLine} from '@/lib/economic-engine/batchCostProjection';
import {BatchCostProjectionPanel} from './BatchCostProjectionPanel';
import {Button} from '@/components/ui/button';
import {useAuth} from '@/contexts/AuthContext';
import {useCapitalMonthly} from '@/hooks/useCapitalMonthly';
import {Link} from 'react-router-dom';

type Fact=IntermediateFactSource&{quantity:number;batch_recipe_id:string|null;output_unit_snapshot:string|null;material_selection_snapshot?:unknown;integrated_consumption_snapshot?:{intermediates:Array<{reason:string;componentName?:string;variantName?:string;readyQuantity?:number;outputQty?:number;unit?:string;yieldBasis?:string}>}|null;product:{name:string;unit:string|null}|null;variant:{variant_name:string;product_id:string;unit:string|null}|null};
type Consumption=AppliedCostCatalogLine&{production_fact_id:string};
type Process={id:string;production_fact_id:string;total_value:number};
type Review=Fact&{catalogProjection:ReturnType<typeof batchAppliedCostProjection>;approximateReferences:Record<string,ReturnType<typeof packConversionReference>>;evidence:ReturnType<typeof productionEvidence>;costs:ReturnType<typeof consumptionCostEvidence>;intermediates:Record<string,ReturnType<typeof intermediateProductionCandidates>>;batchReference:ReturnType<typeof batchMaterialReference>;internalReferences:Record<string,ReturnType<typeof downstreamIntermediateReference>>};
const reasons={identity:'Identidade ou unidade não comprovada',pending_or_inconsistent:'Consumo pendente ou divergente',internal_cost_pending:'Custo do intermediário não atribuído',classification_pending:'Classificação do componente pendente',purchase_reference_missing:'Sem referência de compra compatível na data'};
function IntegratedIntermediateEvidence(){
 const {appUser}=useAuth(); const manager=appUser?.role?.trim().toLocaleUpperCase('pt-BR')==='ADMINISTRADOR';
 const [open,setOpen]=useState(false); const month=new Date().toLocaleDateString('sv-SE',{timeZone:'America/Sao_Paulo'}).slice(0,7);
 const q=useCapitalMonthly(month,manager&&open), latest=q.data?.report.latest;
 const linked=(q.data?.latestDetail??[]).filter(r=>Boolean(r.productionIntermediateReferences?.length));
 const priced=linked.filter(r=>r.source==='production_estimate');
 if(!manager)return null;
 return <div className="rounded border p-2 space-y-2"><strong className="text-sm">B1 · Referências integradas ao estoque (B9)</strong><p className="text-xs">A mesma referência usa lotes prontos ou expansão proporcional pela receita vigente; rendimento estimado e remuneração não medida ficam visíveis. Não altera os subtotais históricos abaixo.</p><Button size="sm" variant="outline" onClick={()=>setOpen(v=>!v)} aria-expanded={open}>{open?'Ocultar referências integradas':'Conferir referências integradas'}</Button>{open&&(q.isFetching?<p role="status">Consultando…</p>:q.isError?<p role="alert">Não foi possível consultar a referência integrada.</p>:<><p className="text-xs">{latest?'Posição '+latest.date+': ':''}{priced.length} posições referenciadas por lote intermediário · {linked.length-priced.length} pendentes. Remuneração não registrada permanece parcial.</p>{priced.slice(0,8).map(r=><div key={r.key} className="border-t pt-1 text-xs">{r.name}{r.variant?' · '+r.variant:''}: R$ {Number(r.unitCost).toLocaleString('pt-BR',{maximumFractionDigits:6,minimumFractionDigits:4})}/{r.unit}{(r.productionLaborUnmeasuredBatches??0)>0?' · remuneração de intermediários não apurada':''}</div>)}<Link className="text-xs underline" to="/financeiro?custos=1&area=capital">Abrir rastreabilidade em Capital e estoque</Link></>)}</div>;
}
export function IndustrialEvidencePanel(){
 const [rows,setRows]=useState<Review[]>([]);const [error,setError]=useState('');const [loading,setLoading]=useState(true);
 const [revision,setRevision]=useState(0),[page,setPage]=useState(0),[filter,setFilter]=useState<'all'|'pending'|'cost'>('all');
 useEffect(()=>{
  const controller=new AbortController();setLoading(true);setError('');setRows([]);setPage(0);setGapPage(0);setGapFacts(null);
  async function load(){
   const facts=await readFinancialPages<Fact>(async(from,to)=>{
    const response=await (supabase as any).from('production_facts').select('id,product_id,variant_id,quantity,status,occurred_at,batch_recipe_id,output_unit_snapshot,material_selection_snapshot,integrated_consumption_snapshot,product:products!production_facts_product_id_fkey(name,unit),variant:product_variants!production_facts_variant_id_fkey(variant_name,product_id,unit)',{count:'exact'}).eq('status','confirmed').order('id').range(from,to).abortSignal(controller.signal);
    return {...response,data:response.data as unknown as Fact[]|null};
   },controller.signal);
   facts.sort((a,b)=>Date.parse(b.occurred_at)-Date.parse(a.occurred_at)||a.id.localeCompare(b.id));
   if(!facts.length)return [];
   const ids=facts.map(f=>f.id);
   const batches:Array<string[]> = [];
   for(let i=0;i<ids.length;i+=50)batches.push(ids.slice(i,i+50));
   const inBatches=async<T extends {id:string},>(load:(batch:string[])=>Promise<T[]>)=>{const all:T[]=[];for(const batch of batches){if(controller.signal.aborted)throw Error('Consulta cancelada.');all.push(...await load(batch));}if(new Set(all.map(x=>x.id)).size!==all.length)throw Error('Fonte duplicada.');return all;};
   const [consumptions,processes,purchases,variants,presentations]=await Promise.all([
    inBatches<Consumption>(batch=>readFinancialPages<Consumption>(async(from,to)=>{
     const result=await supabase.from('production_fact_consumptions').select('id,production_fact_id,component_id,variant_id,quantity_consumed,quantity_applied,adjustment_status,unit_snapshot,component:products!production_fact_consumptions_component_id_fkey(id,name,category,is_manufactured,is_intermediate,unit,cost,is_active,deleted_at),variant:product_variants!production_fact_consumptions_variant_id_fkey(id,product_id,variant_name,unit,cost_override,is_active)',{count:'exact'}).in('production_fact_id',batch).order('id').range(from,to).abortSignal(controller.signal);
     return {...result,data:result.data as unknown as Consumption[]|null};
    },controller.signal)),
    inBatches<Process>(batch=>readFinancialPages<Process>(async(from,to)=>{
     const result=await supabase.from('production_fact_process_entries').select('id,production_fact_id,total_value',{count:'exact'}).in('production_fact_id',batch).order('id').range(from,to).abortSignal(controller.signal);
     return {...result,data:result.data as unknown as Process[]|null};
    },controller.signal)),
    readFinancialPages<Acquisition>(async(from,to)=>{
     const result=await supabase.from('purchase_order_items').select('id,product_id,variant_id,unit_price,conversion_factor,stock_unit_label,presentation_snapshot,ordered_purchase_qty,order:purchase_orders!purchase_order_items_purchase_order_id_fkey!inner(id,status,billing_status,billed_at,conversion_receipts:purchase_receipts(id,status,confirmed_at,items:purchase_receipt_items(id,purchase_order_item_id,received_purchase_qty)))',{count:'exact'}).eq('order.status','recebido').eq('order.billing_status','invoiced').order('id').range(from,to).abortSignal(controller.signal);
     return {...result,data:result.data as unknown as Acquisition[]|null};
    },controller.signal),
    readFinancialPages<MassVariant>(async(from,to)=>{
     const result=await supabase.from('product_variants').select('id,product_id,unit,is_active,attributes',{count:'exact'}).order('id').range(from,to).abortSignal(controller.signal);
     return {...result,data:result.data as unknown as MassVariant[]|null};
    },controller.signal),
    readFinancialPages<PackCatalogPresentation>(async(from,to)=>{
     const result=await (supabase as any).from('purchase_presentations').select('id,product_id,variant_id,conversion_factor,stock_unit_label,purchase_unit_label,is_active',{count:'exact'}).order('id').range(from,to).abortSignal(controller.signal);
     return {...result,data:result.data as unknown as PackCatalogPresentation[]|null};
    },controller.signal)
   ]);
   const reviews=facts.map(f=>{
    const lines=consumptions.filter(c=>c.production_fact_id===f.id);
    const intermediates=Object.fromEntries(lines.filter(c=>c.component?.is_manufactured||c.component?.is_intermediate).map(c=>[c.id,intermediateProductionCandidates(f,c,facts)]));
    const costs=consumptionCostEvidence(f,lines,purchases,variants);
    const approximateReferences=Object.fromEntries((costs?.lines??[]).filter(c=>c.validApplied&&c.estimate===null&&c.unit_snapshot&&c.variant_id&&c.kind==='material').map(c=>[c.id,packConversionReference({purchases,catalog:{variants,presentations},componentId:c.component_id,unitVariantId:c.variant_id,unit:c.unit_snapshot!,cutoff:f.occurred_at})]));
    return {...f,approximateReferences,intermediates,evidence:productionEvidence(f,lines.map(c=>({...c,quantity_consumed:Number(c.quantity_consumed),quantity_applied:c.quantity_applied===null?null:Number(c.quantity_applied)})),processes.filter(p=>p.production_fact_id===f.id)),costs};
   });
   return reviews.map(r=>({...r,batchReference:batchMaterialReference(r),catalogProjection:batchAppliedCostProjection(r,consumptions.filter(c=>c.production_fact_id===r.id)),internalReferences:Object.fromEntries((r.costs?.lines??[]).filter(c=>c.component?.is_intermediate).map(c=>[c.id,downstreamIntermediateReference(r,c,reviews)]))}));
  }
  load().then(result=>{if(!controller.signal.aborted)setRows(result);}).catch(()=>{if(!controller.signal.aborted)setError('Não foi possível consultar todas as fontes industriais visíveis. Confira as permissões de Compras e Produção e tente novamente.');}).finally(()=>{if(!controller.signal.aborted)setLoading(false);});
  return()=>controller.abort();
 },[revision]);
 const visible=rows.filter(r=>filter==='all'||(filter==='pending'?r.costs==null||r.costs.pending>0||!r.costs.lines.length:r.costs==null||r.costs.unvalued>0||!r.costs.lines.length||r.evidence?.labor==null));
 const size=25;
 const [gapPage,setGapPage]=useState(0);
 const [gapFacts,setGapFacts]=useState<string[]|null>(null);
 const gaps=industrialCostGaps(rows);
 const intermediateRows=rows.flatMap(r=>Object.values(r.intermediates));
 const intermediateLabels={identity_review:'Identidade/unidade do consumo a revisar',unit_review:'Unidade cadastral não coincide',no_prior_fact:'Sem produção anterior correspondente',prior_candidate:'Produção anterior candidata — lote não comprovado'};
 const filtered=gapFacts?visible.filter(r=>gapFacts.includes(r.id)):visible;
 return <section className="rounded border p-3 space-y-2"><h3 className="font-semibold">Evidências industriais — fatos confirmados visíveis</h3>
 <BatchCostProjectionPanel/>
 <IntegratedIntermediateEvidence/>
 <p className="text-xs text-muted-foreground">Mão de obra apontada por fato não é pagamento nem custo completo. Materiais e embalagens: quantidade aplicada × referência de aquisição compatível disponível até a fabricação, sem atribuição ao lote. Classificação pelo cadastro atual do componente. Não soma fechamentos novamente, não incorpora valores à margem realizada.</p>
 <Button size="sm" variant="outline" disabled={loading} onClick={()=>setRevision(v=>v+1)}>Atualizar</Button>{loading&&<p role="status">Consultando…</p>}{error&&<p role="alert">{error}</p>}
 {!loading&&!error&&!rows.length&&<p className="text-sm text-muted-foreground">Nenhum fato confirmado visível.</p>}
 {!loading&&!error&&<><p className="text-sm">{rows.length} fatos · {rows.filter(r=>r.costs&&r.costs.lines.length>0&&r.costs.pending===0).length} com consumos integralmente aplicados · {rows.filter(r=>r.costs&&r.costs.lines.length>0&&r.costs.unvalued===0).length} com referências em todas as linhas (não equivalem a custo efetivo).</p><div className="flex flex-wrap gap-1">{([{id:'all',label:'Todos'},{id:'pending',label:'Consumo a conferir'},{id:'cost',label:'Custo a conferir'}] as const).map(f=><Button key={f.id} variant={filter===f.id?'default':'outline'} size="sm" aria-pressed={filter===f.id} onClick={()=>{setFilter(f.id);setPage(0);}}>{f.label}</Button>)}</div><p className="text-xs">{visible.length} fatos no filtro · leitura paginada, não fotografia transacional.</p></>}
 {!loading&&!error&&<div className="rounded border p-2 space-y-1"><strong className="text-sm">Intermediários — rastreabilidade</strong><p className="text-xs">{intermediateRows.length} linhas de consumo. Referências anteriores por produto, variante e unidade cadastral atual, sem apropriação de lote ou custo.</p>{(Object.keys(intermediateLabels) as (keyof typeof intermediateLabels)[]).map(k=><p key={k} className="text-xs">{intermediateLabels[k]}: {intermediateRows.filter(x=>x.state===k).length}</p>)}</div>}
 {!loading&&!error&&<details className="rounded border p-2 space-y-2"><summary className="font-medium cursor-pointer">Prioridades de custo por componente ({gaps.length})</summary><p className="text-xs text-muted-foreground">Agrupadas por identidade, variante, unidade e motivo. Contagem de linhas, não valor de perda nem quantidade consolidada. Selecione para conferir os fatos afetados.</p>{gaps.slice(gapPage*10,(gapPage+1)*10).map(g=><div key={g.key} className="border-t pt-2 text-sm"><p><strong>{g.name}{g.variantName?' · '+g.variantName:''}</strong> · {g.unit||'Unidade não confirmada'}</p><p className="text-xs">{reasons[g.reason as keyof typeof reasons]??g.reason} · {g.lines} linhas em {g.factCount} fatos</p><Button size="sm" variant="outline" onClick={()=>{setGapFacts(g.factIds);setFilter('all');setPage(0);}}>Conferir fatos</Button></div>)}{gaps.length>10&&<div className="flex justify-between"><Button size="sm" variant="outline" disabled={!gapPage} onClick={()=>setGapPage(p=>p-1)}>Anterior</Button><span className="text-xs">{gapPage+1} / {Math.ceil(gaps.length/10)}</span><Button size="sm" variant="outline" disabled={(gapPage+1)*10>=gaps.length} onClick={()=>setGapPage(p=>p+1)}>Próxima</Button></div>}</details>}
 {gapFacts&&<div className="flex justify-between items-center gap-2"><p className="text-xs">{filtered.length} fatos da prioridade selecionada</p><Button size="sm" variant="ghost" onClick={()=>{setGapFacts(null);setPage(0);}}>Limpar prioridade</Button></div>}
 <div className="max-h-[32rem] overflow-auto space-y-2">{filtered.slice(page*size,(page+1)*size).map(r=><details key={r.id} className="rounded border p-2 text-sm"><summary className="cursor-pointer"><strong>{r.product?.name||r.id}{r.variant?' · '+r.variant.variant_name:''}</strong> · {r.quantity} {r.output_unit_snapshot??'unidades'}</summary>
 <p className="text-xs">{r.occurred_at}</p>{r.integrated_consumption_snapshot&&<div className="rounded border p-2 text-xs space-y-1"><strong>Fabricação integrada — rastreabilidade da composição</strong>{r.integrated_consumption_snapshot.intermediates.map((x,j)=><p key={j}>{x.componentName}{x.variantName?' · '+x.variantName:''}: {x.readyQuantity??0} {x.unit} do saldo pronto, {x.outputQty??0} {x.unit} {x.reason==='integrated_intermediate_estimate'?'por receita de referência':'a conferir'}.</p>)}<p>As baixas proporcionais são uma referência aplicada ao estoque, não uma pesagem dos ingredientes ou um lote intermediário medido.</p></div>}
 <p>Mão de obra apontada: {r.evidence?.labor==null?'Não apurada':formatCurrency(r.evidence.labor)} · por unidade: {r.evidence?.laborPerUnit==null?'—':r.evidence.laborPerUnit.toFixed(4)}</p>
 {r.batch_recipe_id&&<div className="rounded border p-2 text-xs space-y-1"><strong>Rendimento do lote: {r.quantity} {r.output_unit_snapshot??'unidade não comprovada'}</strong><p>{batchUsesEstimatedVolumeConversion(r)?'Referência estimada de ingredientes por grama':'Referência de ingredientes por grama'}: {r.batchReference?'R$ '+r.batchReference.referencePerGram.toLocaleString('pt-BR',{maximumFractionDigits:8}):'Não apurada'}. Sem mão de obra, frete, estrutura ou apropriação de lote.</p>{batchUsesEstimatedVolumeConversion(r)&&<p className="text-amber-700">Consumo registrado com conversão estimada de litros para gramas; o fator usado está preservado no fato de produção. Não é pesagem direta do insumo.</p>}</div>}
 {r.catalogProjection&&<div className="rounded border p-2 text-xs space-y-1"><strong>Projeção do lote com estimativas cadastrais (não é custo efetivo)</strong>
 <p>Referências de compra: {r.catalogProjection.documentedSubtotal===null?'Não apurado':formatCurrency(r.catalogProjection.documentedSubtotal)} · estimativas atuais: {formatCurrency(r.catalogProjection.estimateSubtotal)}</p>
 <p>Total de ingredientes projetado: {r.catalogProjection.projectedTotal===null?'Incompleto':formatCurrency(r.catalogProjection.projectedTotal)} · {r.catalogProjection.missingCount} sem referência.</p>
 <p>Projeção por grama de rendimento medido: {r.catalogProjection.perGram===null?'Não apurada':'R$ '+r.catalogProjection.perGram.toLocaleString('pt-BR',{maximumFractionDigits:8})}. Não entra no subtotal de compra nem na margem realizada.</p>
 {r.catalogProjection.estimates.map(l=><p key={l.id}>{l.label}: {l.qty} {l.unit} × R$ {l.unitCost?.toLocaleString('pt-BR',{maximumFractionDigits:8})} = {formatCurrency(l.amount!)}</p>)}
 </div>}
 <p>Consumos: {r.evidence?.consumptions??'—'} · pendentes ou divergentes: {r.costs?.pending??'—'} · sem estimativa: {r.costs?.unvalued??'—'}</p>
 {r.costs&&<>
 <div className="grid grid-cols-2 gap-2 py-2">{([{label:'Materiais',value:r.costs.material},{label:'Embalagens',value:r.costs.packaging}]).map(x=><div key={x.label} className="rounded border p-2"><p>{x.label} — subtotal referencial</p><strong>{x.value.referenceAmount===null?'Não apurado':formatCurrency(x.value.referenceAmount)}</strong><p className="text-xs">{x.value.covered}/{x.value.lines} consumos com referência</p></div>)}</div>
 <div className="space-y-1">{r.costs.lines.map(c=><div key={c.id} className="border-t pt-1"><strong>{c.component?.name||'Componente não identificado'}{c.variant?' · '+c.variant.variant_name:''}</strong><p>Consumo registrado: {c.quantity_consumed} · aplicado: {c.quantity_applied??'Não apurado'} {c.unit_snapshot||'(unidade ausente)'}</p>{r.intermediates[c.id]&&<div className="text-xs"><p>{intermediateLabels[r.intermediates[c.id].state]}</p>{r.intermediates[c.id].ids.length>0&&<details><summary>{r.intermediates[c.id].ids.length} fato(s) candidato(s)</summary>{r.intermediates[c.id].ids.map(id=><p key={id} className="break-all">{id}</p>)}</details>}</div>}{r.internalReferences[c.id]&&<div className="rounded border p-2 text-xs"><strong>{r.internalReferences[c.id]!.estimatedQuantity?'Referência consultiva estimada (conversão de volume)':'Referência consultiva de ingredientes do intermediário'}: {formatCurrency(r.internalReferences[c.id]!.referenceAmount)}</strong><p>{r.internalReferences[c.id]!.consumedGrams} g × R$ {r.internalReferences[c.id]!.referencePerGram.toLocaleString('pt-BR',{maximumFractionDigits:8})}/g · última fabricação anterior com rendimento e insumos conferidos.</p><p>Não indica o lote efetivamente consumido nem integra o subtotal da trufa/margem realizada.</p></div>}{c.estimate!==null?<><p>Referência unitária: R$ {c.reference?.cost.toLocaleString('pt-BR',{maximumFractionDigits:8})} · subtotal: {formatCurrency(c.estimate)}</p><p className="text-xs break-all">Item(ns) de compra: {c.massReference?c.massReference.sourceIds.join(', '):c.reference?.sourceId}</p>{c.massReference&&<p className="text-xs">Referência ponderada por conteúdo nominal das embalagens: {formatCurrency(c.massReference.amount)} / {c.massReference.grams} g, não custo do lote.</p>}</>:<p className="text-xs text-muted-foreground">{c.reason?reasons[c.reason as keyof typeof reasons]:'Referência indisponível'}</p>}{(()=>{const ref=r.approximateReferences[c.id];return ref?.state==='converted'?<div className="text-xs rounded border p-2"><strong>Estimativa pela caixa: {formatCurrency(Number(c.quantity_applied)*ref.cost)}</strong><p>{ref.unitsPerPack} {c.unit_snapshot}/caixa · item {ref.sourceId}. Conversão de cadastro; não integra o subtotal referencial nem comprova quantidade adquirida.</p></div>:null;})()}</div>)}</div>
 </>}
 <p className="text-xs break-all text-muted-foreground">Fato: {r.id}</p></details>)}</div>
 {filtered.length>size&&<div className="flex justify-between items-center"><Button size="sm" variant="outline" disabled={!page} onClick={()=>setPage(p=>p-1)}>Anterior</Button><span className="text-xs">{page+1} / {Math.ceil(filtered.length/size)}</span><Button size="sm" variant="outline" disabled={(page+1)*size>=filtered.length} onClick={()=>setPage(p=>p+1)}>Próxima</Button></div>}
 <p className="text-xs">Subtotais referenciais não são custo real de fabricação. Não tratam consumo sem referência como zero nem atribuem custo de intermediário por outro produto. Custo efetivo por lote, frete de aquisição e apropriação dos intermediários continuam pendentes.</p></section>;
}

