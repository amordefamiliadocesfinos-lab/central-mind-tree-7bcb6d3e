import { useState } from 'react';
import type { Order } from '@/hooks/useOrders';
import type { OrderSeparation } from '@/hooks/useOrderSeparation';
import { useEconomicB2B3 } from '@/hooks/useEconomicB2B3';
import { separationEconomicScope } from '@/lib/economic-engine/separationScope';
import { createSeparationDisplayEntries } from '@/lib/orders/separationDisplay';
import { Input } from '@/components/ui/input';
import { formatCurrency } from '@/lib/utils';
import { OrderChannelEconomicPreview } from './OrderChannelEconomicPreview';
import { OrderLogisticsEconomicPreview } from './OrderLogisticsEconomicPreview';
import { PreparationObservationPanel } from './PreparationObservationPanel';
import { PreparationEstimateInputs } from './PreparationEstimateInputs';
import { PREPARATION_ESTIMATE_ID, EMPTY_PREPARATION_ESTIMATE } from '@/lib/economic-engine/preparationEstimate';

type Ready = Extract<ReturnType<typeof separationEconomicScope>,{ready:true}>;
function Scenario({scope,order}: {scope:Ready;order:Order}) {
  const [b2,setB2]=useState('');
  const [b3,setB3]=useState('');
  const [volume,setVolume]=useState('');
  const [estimate,setEstimate]=useState({...EMPTY_PREPARATION_ESTIMATE});
  const volumes=volume.trim() && Number.isSafeInteger(Number(volume)) && Number(volume)>0 ? Number(volume) : null;
  const data=useEconomicB2B3(scope.productId,scope.variantId,scope.presentationId,null,b2||null,b3||null,scope.commercialQuantity,volumes,{input:estimate,physicalQty:scope.physicalQuantity});
  if(data.loading) return <p className="text-xs text-muted-foreground">Consultando configurações existentes…</p>;
  if(data.error) return <p role="alert" className="text-sm text-destructive">{data.error}</p>;
  return <div className="space-y-3 text-sm">
    <p>Apresentações registradas: {scope.commercialQuantity} · Total físico: {scope.physicalQuantity} {scope.physicalUnit}</p>
    <p className="text-xs text-muted-foreground">Referências correntes, não custo histórico do pedido {order.internal_order_number??order.order_number??''}.</p>
    <label className="block">B2 — Apresentação comercial
      <select className="mt-1 w-full rounded border bg-background p-2" value={b2} onChange={e=>setB2(e.target.value)}>
        <option value="">Não confirmada</option>
        {data.b2Configurations.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}
      </select>
    </label>
    <label className="block">B3 — Preparação / expedição
      <select className="mt-1 w-full rounded border bg-background p-2" value={b3} onChange={e=>setB3(e.target.value)}>
        <option value="">Não confirmada</option>
        {data.b3Configurations.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}
      </select>
    </label>
    {b3===PREPARATION_ESTIMATE_ID && <PreparationEstimateInputs value={estimate} onChange={setEstimate} productId={scope.productId} physicalQty={scope.physicalQuantity} resources={data.preparationResources} />}
    <label className="block">Volumes simulados (opcional)
      <Input type="number" min={1} step={1} value={volume} onChange={e=>setVolume(e.target.value)} placeholder="Não informado" />
    </label>
    {([['B2',data.b2],['B3',data.b3]] as const).map(([block,result])=>{
      const summary=result?.composition.blocks[block];
      return <section key={block} className="rounded border p-2">
        <strong>{block}: {summary?.amount!=null ? formatCurrency(summary.amount) : 'Pendente'}</strong>
        {summary && summary.amount===null && <p>Subtotal conhecido: {formatCurrency(summary.knownNetAmount)} (incompleto)</p>}
        {result?.components.map(c=><p className="text-xs text-muted-foreground" key={c.id}>{c.itemName} · {c.incidence} · {c.amount===null?'Pendente':formatCurrency(c.amount)} · {c.notes}</p>)}
        {!result && <p className="text-xs text-muted-foreground">Selecione explicitamente uma configuração compatível; não presumir custo zero.</p>}
      </section>;
    })}
    <p className="text-xs text-muted-foreground">Simulação local; não registra embalagem utilizada, não cria previsão congelada e não movimenta estoque.</p>
  </div>;
}
export function SeparationEconomicPreview({order,separation}:{order:Order;separation:OrderSeparation|undefined}) {
  const items=order.items??[];
  const scope=separationEconomicScope(items);
  const groups=createSeparationDisplayEntries(items);
  return <div className="space-y-3">
    <p className="text-sm">Separação registrada: {separation?.separation_status??'Sem registro'}{separation?.finalized_at?' · '+new Date(separation.finalized_at).toLocaleString('pt-BR'):''}</p>
    <p className="text-xs text-muted-foreground">Finalização operacional não comprova embalagem, volumes ou horas efetivamente usados. Custo realizado permanece pendente.</p>
    {groups.map(g=><div key={g.key} className="border-b pb-1 text-sm"><strong>{g.productName}</strong> · {g.commercialSummary??'Apresentação não confirmada'}{g.composition?' · '+g.composition:''}</div>)}
    <PreparationObservationPanel key={order.id} orderId={order.id} canRecord={separation?.separation_status==='preparing'||separation?.separation_status==='finalized'} />
    <OrderLogisticsEconomicPreview key={'b4:'+order.id} order={order}/>
    <OrderChannelEconomicPreview key={'b5:'+order.id} order={order}/>
    {scope.ready?<Scenario key={JSON.stringify(scope)} scope={scope} order={order}/>:<p className="text-sm text-muted-foreground">{scope.reason}</p>}
  </div>;
}
