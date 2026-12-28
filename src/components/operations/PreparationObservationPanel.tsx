import {useEffect,useRef,useState} from 'react';
import {supabase} from '@/integrations/supabase/client';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {formatCurrency} from '@/lib/utils';
import {preparationEvidence,type PreparationObservation,type PreparationMaterial} from '@/lib/economic-engine/preparationEvidence';
import type {Acquisition} from '@/lib/financial/industrialEvidence';
import {preferredPresentationConfiguration,materialDraftFromConfiguration,matrixShippingFamily,matrixProductLabelCode,matrixChoiceFromRow,confirmedTapeRollLength,tapeQuantityForDisplay,tapeQuantityFromDisplay} from '@/lib/economic-engine/presentationDefaults';
import type {separationEconomicScope} from '@/lib/economic-engine/separationScope';

const db=supabase as any;
type Choice={key:string;product_id:string;variant_id:string|null;unit:string;label:string;category:string;metresPerRoll?:number|null};
type Line={key:string;block:'B2'|'B3';quantity:string};
function eligible(c:Choice,block:Line['block']){return c.category==='Embalagens'||(block==='B3'&&c.category==='Insumos');}
function localNow(){const d=new Date();return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,19);}
type VerifiedScope=Extract<ReturnType<typeof separationEconomicScope>,{ready:true}>;
export function PreparationObservationPanel({orderId,canRecord,suggestionScope,suggestionDelivery}:{
 orderId:string;canRecord:boolean;suggestionScope?:VerifiedScope|null;
 suggestionDelivery?:{channel:string|null|undefined;destination:string|null|undefined};
}){
 const [latest,setLatest]=useState<PreparationObservation|null>(null),[choices,setChoices]=useState<Choice[]>([]),[purchases,setPurchases]=useState<Acquisition[]>([]);
 const [loading,setLoading]=useState(true),[error,setError]=useState(''),[editing,setEditing]=useState(false),[saving,setSaving]=useState(false),[refresh,setRefresh]=useState(0);
 const [lines,setLines]=useState<Line[]>([]),[volumes,setVolumes]=useState(''),[seconds,setSeconds]=useState(''),[at,setAt]=useState(''),[notes,setNotes]=useState('');
 const pending=useRef<{fingerprint:string;key:string}|null>(null);
 const [suggestion,setSuggestion]=useState<{lines:Line[];codes:string[];partial:boolean}|null>(null);
 useEffect(()=>{let alive=true;setLoading(true);setError('');setLatest(null);setPurchases([]);
  (async()=>{try{
   const [a,b]=await Promise.all([db.from('order_preparation_observations').select('id,order_id,revision,observed_at,volume_count,preparation_seconds,materials,notes').eq('order_id',orderId).order('revision',{ascending:false}).limit(1),db.from('products').select('id,name,unit,category,attributes,variation_mode,variants:product_variants(id,variant_name,unit,is_active)').in('category',['Embalagens','Insumos']).eq('is_active',true).is('deleted_at',null)]);
   if(a.error||b.error)throw a.error??b.error;
   if(!alive)return;
   const c:Choice[]=[];
   for(const p of b.data??[]){
    if(['c5cd604c-f7aa-45b8-8886-504e2012270e','af7fe3c4-863c-4d1f-9fcd-b4ecb92e5322'].includes(p.id))continue;
    if(p.variation_mode==='sem_variacao'&&p.unit)c.push({key:p.id,product_id:p.id,variant_id:null,unit:p.unit,label:p.name,category:p.category,metresPerRoll:confirmedTapeRollLength(p.id,p.unit,p.attributes)});
    if(p.variation_mode==='variacoes_fisicas')for(const v of p.variants??[])if(v.is_active&&(v.unit??p.unit))c.push({key:v.id,product_id:p.id,variant_id:v.id,unit:v.unit??p.unit,label:p.name+' · '+v.variant_name,category:p.category});
   }
   const obs=(a.data?.[0]??null) as PreparationObservation|null;
   setLatest(obs);setChoices(c.sort((x,y)=>x.label.localeCompare(y.label)));
   if(obs?.materials.length){const ids=[...new Set(obs.materials.map(m=>m.product_id))];const q=await db.from('purchase_order_items').select('id,product_id,variant_id,unit_price,conversion_factor,stock_unit_label,presentation_snapshot,order:purchase_orders!purchase_order_items_purchase_order_id_fkey(status,billing_status,billed_at)').in('product_id',ids);if(q.error)throw q.error;if(alive)setPurchases(q.data??[]);}
  }catch(e:any){if(alive)setError(e?.message??'Falha na consulta');}finally{if(alive)setLoading(false);}})();
  return()=>{alive=false};
 },[orderId,refresh]);

 // Reuse only configurations verified for the same commercial presentation.
 // Never creates a preparation observation; the operator must confirm real use.
 const suggestedPresentationId=suggestionScope?.presentationId??null;
 const suggestedProductId=suggestionScope?.productId??null;
 const suggestedVariantId=suggestionScope?.variantId??null;
 const suggestedQuantity=suggestionScope?.commercialQuantity??0;
 const suggestedFactor=suggestionScope&&suggestedQuantity>0?suggestionScope.physicalQuantity/suggestedQuantity:null;
 useEffect(()=>{let alive=true;setSuggestion(null);
  if(!suggestedProductId||!suggestedPresentationId||!suggestionDelivery)return()=>{alive=false;};
  void (async()=>{try{
   const a=await db.from('economic_cost_configurations')
    .select('id,code,name,block,commercial_presentation_id,variant_id,is_zero_confirmed,notes')
    .eq('product_id',suggestedProductId)
    .eq('is_active',true).in('block',['B2','B3']);
   if(!alive||a.error)return;
   const family=matrixShippingFamily({productId:suggestedProductId,physicalPerPresentation:suggestedFactor},suggestedPresentationId);
   const labelFamily=matrixProductLabelCode({productId:suggestedProductId,physicalPerPresentation:suggestedFactor},suggestedPresentationId);
   const configs=(a.data??[]).filter((v:any)=>v.block==='B2'
     ? ((v.commercial_presentation_id===suggestedPresentationId && v.variant_id===suggestedVariantId) ||
        (v.commercial_presentation_id===null&&v.variant_id===null&&v.code===labelFamily))
     : (v.commercial_presentation_id===null && v.variant_id===null && !!family
        && v.code==='B3-MATRIZ-V11-'+family));
   const verified={productId:suggestedProductId,physicalPerPresentation:suggestedFactor};
   const normalized=configs.map(matrixChoiceFromRow);
   const b2=preferredPresentationConfiguration(normalized,'B2',suggestedPresentationId,suggestedQuantity,suggestionDelivery,verified);
   const b3=preferredPresentationConfiguration(normalized,'B3',suggestedPresentationId,suggestedQuantity,suggestionDelivery,verified);
   const ids=[b2,b3].filter((id):id is string=>!!id);
   if(!ids.length)return;
   const b=await db.from('economic_cost_configuration_components')
    .select('configuration_id,component_product_id,component_variant_id,quantity,incidence')
    .in('configuration_id',ids).order('sort_order');
   if(!alive||b.error)return;
   const lines=materialDraftFromConfiguration(b.data??[],{b2,b3},suggestedQuantity);
   if(!lines?.length)return;
   const selected=configs.filter((v:any)=>ids.includes(v.id));
   setSuggestion({lines,codes:selected.map((v:any)=>String(v.code)),partial:selected.some((v:any)=>String(v.notes??'').includes('[B3-PARCIAL]'))});
  }catch{/* A failed consultative read must not prevent manual observation. */}
  })();
  return()=>{alive=false;};
 },[orderId,suggestedPresentationId,suggestedProductId,suggestedVariantId,suggestedQuantity,suggestedFactor,suggestionDelivery?.channel,suggestionDelivery?.destination]);
 function start(){setLines(latest?.materials.map(m=>({key:m.variant_id??m.product_id,block:m.block,quantity:String(m.quantity)}))??suggestion?.lines??[]);setVolumes(latest?.volume_count==null?'':String(latest.volume_count));setSeconds(latest?.preparation_seconds==null?'':String(latest.preparation_seconds));setAt(latest?new Date(new Date(latest.observed_at).getTime()-new Date(latest.observed_at).getTimezoneOffset()*60000).toISOString().slice(0,19):localNow());setNotes('');pending.current=null;setEditing(true);}
 function tapeLength(key:string){return choices.find(c=>c.key===key)?.metresPerRoll??null;}
 function edit(i:number,patch:Partial<Line>){setLines(rows=>rows.map((r,j)=>i===j?{...r,...patch}:r));}
 async function save(){if(saving||!canRecord)return;setError('');
  const materials:PreparationMaterial[]=[];for(const l of lines){const c=choices.find(x=>x.key===l.key),qty=Number(l.quantity);if(!c||!eligible(c,l.block)||!Number.isFinite(qty)||qty<=0){setError('Confira a identidade e quantidade de cada material.');return;}materials.push({block:l.block,product_id:c.product_id,variant_id:c.variant_id,quantity:qty,unit:c.unit});}
  const volume=volumes.trim()===''?null:Number(volumes),time=seconds.trim()===''?null:Number(seconds);const date=new Date(at);
  if(!Number.isFinite(date.getTime())||[volume,time].some(n=>n!==null&&(!Number.isSafeInteger(n)||n<0))||!notes.trim()||(!materials.length&&volume===null&&time===null)){setError('Informe evidência real, data e observação de origem.');return;}
  const args={p_order_id:orderId,p_previous_id:latest?.id??null,p_observed_at:date.toISOString(),p_volume_count:volume,p_preparation_seconds:time,p_materials:materials,p_notes:notes.trim()};
  const fingerprint=JSON.stringify(args);if(pending.current&&pending.current.fingerprint!==fingerprint){setError('Resultado anterior não confirmado. Recarregue antes de alterar o registro.');return;}if(!pending.current)pending.current={fingerprint,key:crypto.randomUUID()};
  setSaving(true);try{const r=await db.rpc('record_order_preparation_observation',{...args,p_request_key:pending.current.key});if(r.error||!r.data)throw r.error??Error('Sem confirmação do registro');pending.current=null;setEditing(false);setRefresh(x=>x+1);}catch(e:any){setError(e?.message??'Falha ao registrar. Confira antes de repetir.');}finally{setSaving(false);}
 }
 const composition=latest&&!loading&&!error?preparationEvidence(latest,purchases):null;
 return <section className="rounded border p-3 space-y-3 text-sm">
 <h4 className="font-semibold">Preparação física observada</h4>
 <p className="text-xs text-muted-foreground">Registre somente o que foi realmente utilizado. Em B3, inclua também insumos usados diretamente no pedido (ex.: folha A4, tinta e fita). Não registre limpeza geral ou consumo não medido como custo do pedido. Esta declaração não executa baixa, não comprova apropriação de lote nem substitui a previsão.</p>
 {loading&&<p>Consultando evidências…</p>}{error&&<p role="alert" className="text-destructive">{error}</p>}
 {!loading&&!error&&!latest&&<p>Sem observação registrada. Quantidades e trabalho permanecem desconhecidos.</p>}
 {latest&&<div className="space-y-1"><p>Revisão {latest.revision} · {new Date(latest.observed_at).toLocaleString('pt-BR')}</p><p>Volumes: {latest.volume_count??'Não informado'} · Preparação: {latest.preparation_seconds==null?'Não informada':latest.preparation_seconds+' s'}</p><p>{latest.notes}</p>{latest.materials.map((m,i)=><p key={i}>{m.block} · {m.name} {m.variant_name??''} · {m.quantity} {m.unit}</p>)}</div>}
 {composition&&(['B2','B3'] as const).map(b=><p key={b}>{b} · referência parcial dos materiais: {composition.blocks[b].countedComponentIds.length?formatCurrency(composition.blocks[b].knownNetAmount):'Pendente'}</p>)}
 {composition&&composition.components.filter(c=>c.evidenceIds?.length).map(c=><p key={c.id} className="text-xs text-muted-foreground">{c.itemName} · referência {formatCurrency(c.amount!)} · item de compra {c.evidenceIds?.join(', ')}</p>)}
 {suggestion&&<p className="text-xs text-muted-foreground">Padrão consultivo da apresentação: {suggestion.codes.join(' + ')}. Materiais e quantidades podem ser ajustados. Não é consumo realizado.{suggestion.partial?' Valores sem referência de aquisição e materiais não medidos permanecem pendentes.':''}</p>}
 {!editing&&!loading&&!error&&canRecord&&<Button variant="outline" size="sm" onClick={start}>{latest?'Corrigir observação (nova revisão)':'Registrar preparação observada'}</Button>}
 {editing&&<div className="space-y-2">
 {suggestion&&<Button type="button" variant="outline" size="sm" disabled={saving} onClick={()=>setLines(suggestion.lines.map(x=>({...x})))}>Carregar padrão no rascunho (não grava)</Button>}
 <label className="block">Data e hora efetivas<Input type="datetime-local" step={1} value={at} onChange={e=>setAt(e.target.value)} disabled={saving}/></label>
 <label className="block">Volumes efetivos (opcional)<Input type="number" min={0} step={1} value={volumes} onChange={e=>setVolumes(e.target.value)} disabled={saving}/></label>
 <label className="block">Tempo de preparação em segundos (opcional)<Input type="number" min={0} step={1} value={seconds} onChange={e=>setSeconds(e.target.value)} disabled={saving}/></label>
 {lines.map((l,i)=><div key={i} className="space-y-1 border rounded p-2"><select aria-label="Bloco" className="w-full bg-background border rounded p-1" value={l.block} onChange={e=>{const block=e.target.value as Line['block'];const c=choices.find(x=>x.key===l.key);edit(i,{block,key:c&&eligible(c,block)?l.key:''});}} disabled={saving}><option value="B2">B2 — Apresentação</option><option value="B3">B3 — Expedição</option></select><select aria-label="Material" className="w-full bg-background border rounded p-1" value={l.key} onChange={e=>edit(i,{key:e.target.value,...(tapeLength(l.key)!==tapeLength(e.target.value)?{quantity:''}:{})})} disabled={saving}><option value="">Selecione material existente</option>{choices.filter(c=>eligible(c,l.block)).map(c=><option key={c.key} value={c.key}>{c.label} ({c.unit}){c.category==='Insumos'?' · Insumo':''}</option>)}</select><Input aria-label={tapeLength(l.key)?'Quantidade de fita em metros':'Quantidade total utilizada'} type="number" min={0} step="any" value={tapeQuantityForDisplay(l.quantity,tapeLength(l.key))} onChange={e=>edit(i,{quantity:tapeQuantityFromDisplay(e.target.value,tapeLength(l.key))})} disabled={saving}/>{tapeLength(l.key)&&<p className="text-xs text-muted-foreground">Metros utilizados · rolo de {tapeLength(l.key)} m. Conversão automática.</p>}<Button type="button" variant="ghost" size="sm" onClick={()=>setLines(a=>a.filter((_,j)=>j!==i))} disabled={saving}>Remover linha</Button></div>)}
 <Button type="button" size="sm" variant="outline" disabled={saving} onClick={()=>setLines(a=>[...a,{key:'',block:'B3',quantity:''}])}>Adicionar material</Button>
 <label className="block">Origem da observação / motivo da correção<Input value={notes} maxLength={1000} onChange={e=>setNotes(e.target.value)} disabled={saving}/></label>
 <div className="flex gap-2"><Button onClick={save} disabled={saving}>{saving?'Registrando…':'Confirmar observação'}</Button><Button variant="outline" disabled={saving} onClick={()=>{setEditing(false);setRefresh(x=>x+1);}}>Recarregar / cancelar</Button></div></div>}
 </section>;
}
