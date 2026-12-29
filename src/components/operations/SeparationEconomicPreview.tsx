import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import type { Order } from '@/hooks/useOrders';
import type { OrderSeparation } from '@/hooks/useOrderSeparation';
import { useEconomicB2B3 } from '@/hooks/useEconomicB2B3';
import { separationEconomicScope, separationEconomicKitId, type EconomicKitPresentation } from '@/lib/economic-engine/separationScope';
import { createSeparationDisplayEntries, type SeparationSourceItem } from '@/lib/orders/separationDisplay';
import {singleShopeeOfferKey,resolveShopeeOfferPresentation,partitionEconomicOffers,summarizeOfferB2,type EconomicOfferGroup,type OfferB2Summary,type CanonicalPresentation} from '@/lib/economic-engine/channelOfferPresentation';
import { Input } from '@/components/ui/input';
import { formatCurrency } from '@/lib/utils';
import { OrderChannelEconomicPreview } from './OrderChannelEconomicPreview';
import { OrderLogisticsEconomicPreview } from './OrderLogisticsEconomicPreview';
import { PreparationObservationPanel } from './PreparationObservationPanel';
import { PreparationEstimateInputs } from './PreparationEstimateInputs';
import { PREPARATION_ESTIMATE_ID, EMPTY_PREPARATION_ESTIMATE } from '@/lib/economic-engine/preparationEstimate';

type Ready = Extract<ReturnType<typeof separationEconomicScope>,{ready:true}>;
function Scenario({scope,order,presentationOnly=false,onB2Summary}: {scope:Ready;order:Order;presentationOnly?:boolean;onB2Summary?:(summary:OfferB2Summary|null)=>void}) {
  const [b2,setB2]=useState<string|null>(null);
  const [b3,setB3]=useState<string|null>(null);
  const [volume,setVolume]=useState('');
  const [estimate,setEstimate]=useState({...EMPTY_PREPARATION_ESTIMATE});
  const volumes=volume.trim() && Number.isSafeInteger(Number(volume)) && Number(volume)>0 ? Number(volume) : null;
  const isKit = scope.kind === 'kit';
  const data=useEconomicB2B3(
    scope.productId,scope.variantId,scope.presentationId,null,b2,presentationOnly?'':b3,
    scope.commercialQuantity,volumes,presentationOnly?undefined:{input:estimate,physicalQty:scope.physicalQuantity},
    isKit ? scope.componentVariantIds : undefined,
    {channel:order.channel,destination:order.operational_destination,
     physicalPerPresentation:scope.physicalQuantity/scope.commercialQuantity},
    presentationOnly,
  );
  const selectedB2=data.selectedB2??'';
  const selectedB3=data.selectedB3??'';
  const recommendedB2=data.recommendedB2;
  const recommendedB3=data.recommendedB3;
  const summary=data.b2?.composition.blocks.B2;
  const amount=!data.loading&&!data.error?summary?.amount??null:null;
  const known=!data.loading&&!data.error&&summary?.countedComponentIds.length?summary.knownNetAmount:null;
  useEffect(()=>{onB2Summary?.({amount,known});},[onB2Summary,amount,known]);
  useEffect(()=>()=>{onB2Summary?.(null);},[onB2Summary]);
  if(data.loading) return <p className="text-xs text-muted-foreground">Consultando configurações existentes…</p>;
  if(data.error) return <p role="alert" className="text-sm text-destructive">{data.error}</p>;
  return <div className="space-y-3 text-sm">
    {isKit && <p className="text-xs text-muted-foreground">Cada kit conta uma vez. As variantes detalham a composição, mas não multiplicam as apresentações.</p>}
    <p>Apresentações verificadas: {scope.commercialQuantity} · Total físico: {scope.physicalQuantity} {scope.physicalUnit}</p>
    <p className="text-xs text-muted-foreground">Referências correntes, não custo histórico do pedido {order.internal_order_number??order.order_number??''}.</p>
    <label className="block">B2 — Apresentação comercial
      <select className="mt-1 w-full rounded border bg-background p-2" value={selectedB2} onChange={e=>setB2(e.target.value)}>
        <option value="">Não confirmada</option>
        {data.b2Configurations.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}
      </select>
    </label>
    {!presentationOnly && <label className="block">B3 — Preparação / expedição
      <select className="mt-1 w-full rounded border bg-background p-2" value={selectedB3} onChange={e=>setB3(e.target.value)}>
        <option value="">Não confirmada</option>
        {data.b3Configurations.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}
      </select>
    </label>}
    {(selectedB2===recommendedB2 && recommendedB2 || selectedB3===recommendedB3 && recommendedB3) && <p className="text-xs text-muted-foreground">Sugestão automática da matriz validada V1.1. Você pode alterar qualquer seleção; não registra consumo, estoque nem custo histórico.</p>}
    {(b2!==null||b3!==null) && <button type="button" className="text-xs underline" onClick={()=>{setB2(null);setB3(null);}}>Voltar às sugestões canônicas</button>}
    {!presentationOnly && selectedB3===PREPARATION_ESTIMATE_ID && <PreparationEstimateInputs value={estimate} onChange={setEstimate} productId={scope.productId} physicalQty={scope.physicalQuantity} resources={data.preparationResources} allowHistoricalPreset={!isKit} />}
    {!presentationOnly && !isKit && <label className="block">Volumes simulados (opcional)
      <Input type="number" min={1} step={1} value={volume} onChange={e=>setVolume(e.target.value)} placeholder="Não informado" />
    </label>}
    {!presentationOnly && isKit && <p className="text-xs text-muted-foreground">Na estimativa do kit, informe o total de materiais do pedido. Use a observação de preparo para registrar volumes reais.</p>}
    {([['B2',data.b2],['B3',data.b3]] as const).filter(([block])=>!presentationOnly||block==='B2').map(([block,result])=>{
      const summary=result?.composition.blocks[block];
      return <section key={block} className="rounded border p-2">
        <strong>{block}: {result?.configuration.notes?.includes('[B3-PARCIAL]') ? 'Parcial — referências ou materiais pendentes' : (summary?.amount!=null ? formatCurrency(summary.amount) : 'Pendente')}</strong>
        {result?.configuration.notes?.includes('[B3-PARCIAL]') && <p className="text-xs text-muted-foreground">Subtotal identificado: {summary?.countedComponentIds.length?formatCurrency(summary.knownNetAmount):'Pendente'}. Materiais e referências ainda não apurados permanecem pendentes. Padrão original: {result.configuration.notes}</p>}
        {summary && summary.amount===null && summary.countedComponentIds.length>0 && <p>Subtotal conhecido: {formatCurrency(summary.knownNetAmount)} (incompleto)</p>}
        {result?.components.map(c=><p className="text-xs text-muted-foreground" key={c.id}>{c.itemName} · {c.incidence} · {c.amount===null?'Pendente':formatCurrency(c.amount)} · {c.notes}</p>)}
        {!result && <p className="text-xs text-muted-foreground">{block==='B2' && isKit && data.b2Configurations.length===0
          ? 'O kit não possui configuração B2 própria ativa. A configuração de uma bandeja simples não é aplicada.'
          : 'Selecione explicitamente uma configuração compatível; não presumir custo zero.'}</p>}
      </section>;
    })}
    <p className="text-xs text-muted-foreground">Simulação local; não registra embalagem utilizada, não cria previsão congelada e não movimenta estoque.</p>
  </div>;
}
function EconomicScopePreview({order,items,onScopeReady,presentationOnly=false,onB2Summary}:{order:Order;items:readonly SeparationSourceItem[];onScopeReady?:(scope:Ready|null)=>void;presentationOnly?:boolean;onB2Summary?:(summary:OfferB2Summary|null)=>void}) {
  const offerKey = order.channel === 'shopee' && items.every(item=>!item.commercial_presentation_id)
    ? singleShopeeOfferKey(items) : null;
  const mappingId = offerKey?.mappingId ?? null;
  const [derived,setDerived] = useState<{
    orderId:string; result:ReturnType<typeof resolveShopeeOfferPresentation>
  }|null>(null);
  // Consultation only: derives the presentation from the official mapping
  // and commercial catalog. No SQL writes and no D11 intake payload changes.
  useEffect(()=>{
    let active=true;
    setDerived(null);
    if(!mappingId)return()=>{active=false;};
    void (async()=>{
      try{
        const mappingRead=await supabase.from('marketplace_product_mappings')
          .select('id,marketplace,marketplace_account,channel_account_id,product_id,variant_id,physical_multiplier')
          .eq('id',mappingId).eq('marketplace','shopee').maybeSingle();
        if(mappingRead.error || !mappingRead.data)return;
        // Account-scope is part of the canonical channel identity, not an
        // optional label inferred from the physical quantity.
        if (mappingRead.data.channel_account_id
          ? mappingRead.data.channel_account_id !== order.channel_account_id
          : !mappingRead.data.marketplace_account || mappingRead.data.marketplace_account !== order.marketplace_account) return;
        const [components,presentations]=await Promise.all([
          supabase.from('marketplace_product_mapping_items')
            .select('product_id,variant_id,physical_multiplier,position').eq('mapping_id',mappingId),
          supabase.from('commercial_presentations')
            .select('id,product_id,variant_id,name,commercial_unit_label,conversion_factor,is_active,composition_mode,components:commercial_presentation_components(product_id,variant_id,quantity)')
            .eq('product_id',items[0].product_id).eq('is_active',true),
        ]);
        if(!active||components.error||presentations.error)return;
        const mapping={...mappingRead.data,components:components.data??[]};
        const catalog=(presentations.data??[]).map(p=>({...p,components:p.components??[]})) as unknown as CanonicalPresentation[];
        setDerived({orderId:order.id,result:resolveShopeeOfferPresentation(items,mapping,catalog)});
      }catch{/* External mapping read may be unavailable; preserve pending, never infer. */}
    })();
    return()=>{active=false;};
  },[order.id,order.channel_account_id,order.marketplace_account,mappingId,items]);
  const evidence=derived?.orderId===order.id ? derived.result : null;
  const scopedItems=evidence?.status==='matched' ? evidence.items : items;
  const kitId = separationEconomicKitId(scopedItems);
  const [lookup,setLookup] = useState<{id:string; kit:EconomicKitPresentation|null; failed:boolean} | null>(null);
  const [retry,setRetry] = useState(0);
  useEffect(() => {
    if (!kitId) return;
    let active = true;
    setLookup(null);
    void (async () => {
      try {
        const { data, error } = await supabase.from('commercial_presentations')
          .select('id,product_id,variant_id,is_active,composition_mode,commercial_unit_label,conversion_factor,components:commercial_presentation_components(product_id,variant_id,quantity)')
          .eq('id',kitId).maybeSingle();
        if (active) setLookup({id:kitId,kit:error ? null : data,failed:!!error});
      } catch {
        if (active) setLookup({id:kitId,kit:null,failed:true});
      }
    })();
    return () => { active = false; };
  },[kitId,retry]);
  const kitAwaiting=Boolean(kitId && lookup?.id !== kitId);
  const kitFailed=Boolean(kitId && lookup?.failed);
  const scope=kitAwaiting||kitFailed?null:separationEconomicScope(scopedItems,kitId ? lookup?.kit : null);
  const scopeSnapshot=JSON.stringify(scope);
  useEffect(()=>{
    onScopeReady?.(scope?.ready===true?scope:null);
    if(scope?.ready!==true)onB2Summary?.(null);
  // The stable snapshot avoids republishing an equivalent presentation every render.
  },[onScopeReady,onB2Summary,scopeSnapshot]);
  if (kitAwaiting) return <p role="status" className="text-sm text-muted-foreground">Conferindo a composição do kit…</p>;
  if (kitFailed) return <p role="alert" className="text-sm text-destructive">Não foi possível conferir a composição do kit. <button type="button" className="underline" onClick={() => { setLookup(null); setRetry(n=>n+1); }}>Tentar novamente</button></p>;
  return <div className="space-y-1">
    {evidence?.status==='matched'&&<p className="text-xs text-muted-foreground">
      Apresentação reconhecida por mapping Shopee e catálogo: {evidence.presentation.name}.
      Consulta econômica, sem modificar o pedido.
    </p>}
    {scope.ready === true
      ? <Scenario key={JSON.stringify(scope)} scope={scope} order={order} presentationOnly={presentationOnly} onB2Summary={onB2Summary}/>
      : <p className="text-sm text-muted-foreground">{scope.reason}</p>}
  </div>;
}

function MultiOfferGroup({order,group,onSummary}:{order:Order;group:EconomicOfferGroup;onSummary:(key:string,summary:OfferB2Summary|null)=>void}){
  const report=useCallback((summary:OfferB2Summary|null)=>onSummary(group.key,summary),[group.key,onSummary]);
  return <section className="rounded border p-2 space-y-2">
    <strong className="text-sm">{group.items[0].product?.name??'Oferta'} · {group.items.length===1?group.items[0].variant?.variant_name??'Apresentação': 'Composição'}</strong>
    <EconomicScopePreview order={order} items={group.items} presentationOnly onB2Summary={report}/>
  </section>;
}

function MultiOfferPreview({order,offers}:{order:Order;offers:EconomicOfferGroup[]}){
  const [summaries,setSummaries]=useState<Record<string,OfferB2Summary|null>>({});
  const report=useCallback((key:string,summary:OfferB2Summary|null)=>setSummaries(prev=>{
    if(prev[key]?.amount===summary?.amount&&prev[key]?.known===summary?.known)return prev;
    return {...prev,[key]:summary};
  }),[]);
  const total=summarizeOfferB2(offers.map(g=>summaries[g.key]));
  return <div className="space-y-3">
    <h4 className="font-semibold text-sm">Apresentações independentes do pedido ({offers.length} grupos)</h4>
    <p className="text-xs text-muted-foreground">B2 por oferta comprovada. Quantidades físicas de unidades diferentes não são somadas.</p>
    {offers.map(group=><MultiOfferGroup key={group.key} group={group} order={order} onSummary={report}/>)}
    <section className="rounded border p-2 text-sm">
      <strong>B2 do pedido: {total.amount!=null?formatCurrency(total.amount):'Pendente'}</strong>
      {total.amount===null&&total.known!==null&&<p>Subtotal conhecido: {formatCurrency(total.known)} (incompleto)</p>}
      {total.amount===null&&<p className="text-xs text-muted-foreground">Há apresentações ou configurações ainda não comprovadas; ausência não significa custo zero.</p>}
    </section>
    <section className="rounded border p-2 text-sm">
      <strong>B3 — uma preparação por pedido</strong>
      <p className="text-xs text-muted-foreground">Consulte a preparação física observada acima para os materiais, volumes e tempo do pedido inteiro. O perfil de uma oferta isolada não é replicado: previsão conjunta pendente até haver evidência do acondicionamento.</p>
    </section>
  </div>;
}

export function SeparationEconomicPreview({order,separation}:{order:Order;separation:OrderSeparation|undefined}) {
  const items=order.items??[];
  const groups=createSeparationDisplayEntries(items);
  const [verification,setVerification]=useState<{orderId:string;scope:Ready|null}|null>(null);
  const verifiedScope=verification?.orderId===order.id?verification.scope:null;
  const onScopeReady=useCallback((scope:Ready|null)=>setVerification({orderId:order.id,scope}),[order.id]);
  const partition=partitionEconomicOffers(items,order.channel);
  const offers=partition&&partition.length>1?partition:null;
  return <div className="space-y-3">
    <p className="text-sm">Separação registrada: {separation?.separation_status??'Sem registro'}{separation?.finalized_at?' · '+new Date(separation.finalized_at).toLocaleString('pt-BR'):''}</p>
    <p className="text-xs text-muted-foreground">Finalização operacional não comprova embalagem, volumes ou horas efetivamente usados. Custo realizado permanece pendente.</p>
    {!offers&&groups.map(g=><div key={g.key} className="border-b pb-1 text-sm"><strong>{g.productName}</strong> · {g.commercialSummary??(verifiedScope&&groups.length===1? `Apresentação reconhecida na consulta: ${verifiedScope.commercialQuantity} · ${verifiedScope.physicalQuantity.toLocaleString('pt-BR')} ${verifiedScope.physicalUnit}`:'Apresentação não confirmada')}{g.composition?' · '+g.composition:''}</div>)}
    <PreparationObservationPanel key={order.id} orderId={order.id} canRecord={separation?.separation_status==='preparing'||separation?.separation_status==='finalized'}
      suggestionScope={offers?null:verifiedScope} suggestionDelivery={{channel:order.channel,destination:order.operational_destination}}/>
    <OrderLogisticsEconomicPreview key={'b4:'+order.id} order={order}/>
    <OrderChannelEconomicPreview key={'b5:'+order.id} order={order}/>
    {offers?<MultiOfferPreview key={JSON.stringify([order.id,offers])} order={order} offers={offers}/>:<EconomicScopePreview key={'b2-b3:'+order.id} order={order} items={items} onScopeReady={onScopeReady} />}
  </div>;
}
