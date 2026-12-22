import { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { useEconomicB1 } from '@/hooks/useEconomicB1';
import { supabase } from '@/integrations/supabase/client';
import { formatCurrency } from '@/lib/utils';
import { buildOrderForecastPreview, type ForecastB1Input } from '@/lib/economic-engine/orderForecastPreview';
import { readMatchingOrderForecastRevision, forecastReceiptId, type PilotOrder } from '@/lib/economic-engine/orderForecastPilot';
import type { EconomicComponent } from '@/lib/economic-engine/domain';

const rpc = supabase as unknown as { rpc: (name:string, args:Record<string,unknown>) => PromiseLike<{
  data:unknown; error:{message?:string}|null;
}> };

type Loaded = { status:'loading'|'unavailable' } | { status:'ready'; value:ForecastB1Input };
type Line = NonNullable<PilotOrder['items']>[number];
type Ready = Extract<ReturnType<typeof buildOrderForecastPreview>,{ready:true}>;

function PilotB1Line({item,date,report}:{
  item:Line; date:string; report:(id:string,value:Loaded)=>void;
}) {
  const { loading,error,result } = useEconomicB1(item.product_id,item.variant_id??null,'unknown',date);
  const components=result?.components;
  useEffect(()=>{
    const unit=item.physical_unit_label;
    report(item.id,loading ? {status:'loading'} : error || !components?.length || !unit
      ? {status:components || error ? 'unavailable' : 'loading'}
      : {status:'ready',value:{lineId:item.id,physicalUnit:unit,components}});
  },[item.id,item.physical_unit_label,loading,error,components,report]);
  return null;
}

const money = (amount:number|null) => amount===null?'Pendente':formatCurrency(amount);

export function OrderForecastPilot({order,orderComponents}:{
  order:PilotOrder; orderComponents:readonly EconomicComponent[];
}) {
  const lines=order.items??[];
  const [loadingB1,setLoadingB1]=useState<Record<string,Loaded>>({});
  const [preview,setPreview]=useState<Ready|null>(null);
  const [busy,setBusy]=useState<'read'|'save'|null>(null);
  const [error,setError]=useState<string|null>(null);
  const [receipt,setReceipt]=useState<string|null>(null);
  const locked=useRef(false);
  const alive=useRef(true);
  useEffect(()=>{ alive.current=true;return ()=>{alive.current=false;}; },[]);
  const report=useCallback((id:string,value:Loaded)=>{
    setLoadingB1(old=>{
      const before=old[id];
      if (before?.status===value.status
        && (before.status!=='ready' || (value.status==='ready' && before.value.components===value.value.components))) return old;
      return {...old,[id]:value};
    });
  },[]);
  const readyB1=lines.length>0 && lines.every(i=>loadingB1[i.id]?.status==='ready');
  const unavailable=lines.some(i=>loadingB1[i.id]?.status==='unavailable');

  async function prepare() {
    if (locked.current||!readyB1) return;
    locked.current=true;setBusy('read');setError(null);setReceipt(null);setPreview(null);
    try {
      const reply=await rpc.rpc('get_ope_order_forecast_revision',{p_order_id:order.id});
      if (!alive.current) return;
      if (reply.error) {
        setError('Não foi possível conferir a revisão. Nenhuma previsão foi gravada.');
        return;
      }
      const revision=readMatchingOrderForecastRevision(reply.data,order);
      if (!revision) {
        setError('Pedido fora do piloto, cancelado ou alterado. Reabra a consulta antes de tentar novamente.');
        return;
      }
      const result=buildOrderForecastPreview({
        orderId:order.id,orderRevision:revision,
        lines:lines.map(l=>({id:l.id,productId:l.product_id,variantId:l.variant_id??null,physicalQuantity:l.quantity,physicalUnit:l.physical_unit_label??''})),
        b1ByLine:lines.flatMap(l=>{
          const row=loadingB1[l.id];
          return row?.status==='ready'?[row.value]:[];
        }),
        orderComponents,
        pendingBlocks:{
          B2:'Configuração de embalagem não comprovada para esta apresentação.',
          B3:'Preparação não informada ou não comprovada.',
          B4:'Logística fora da gravação piloto.',
          B5:'Não inclui taxas ou evidência de liquidação.',
          B6:'Não inclui valores financeiros ou tributos.',
          B7:'Ocorrências não compõem esta prévia.',
          B8:'Custo estrutural não apurado neste piloto.',
          B9:'Custo de capital não apurado neste piloto.',
        },
      });
      if (result.ready!==true) {
        setError('O B1 não confere com as linhas do pedido. Nenhuma previsão foi gravada.');
        return;
      }
      setPreview(result);
    } catch {
      if (alive.current) setError('Não foi possível conferir a revisão. Nenhuma previsão foi gravada.');
    } finally { locked.current=false;if (alive.current) setBusy(null); }
  }

  async function save() {
    if (locked.current||!preview) return;
    locked.current=true;setBusy('save');setError(null);
    try {
      const reply=await rpc.rpc('freeze_ope_order_forecast',{
        p_order_id:preview.identity.orderId,p_expected_revision:preview.identity.orderRevision,
        p_economic:preview.snapshot,p_evidence:{b1Sources:preview.b1Sources},
        p_pending:[...preview.snapshot.pendingComponentIds,...preview.snapshot.blockedComponentIds],
      });
      if (!alive.current) return;
      const id=forecastReceiptId(reply.data);
      if (reply.error||!id) {
        const message=reply.error?.message??'';
        if (/OPE_FORECAST_STALE_REVISION|OPE_FORECAST_ORDER_UNAVAILABLE/.test(message)) {
          setPreview(null);setReceipt(null);
          setError('Pedido alterado ou indisponível. Atualize a Separação e confira novamente.');
        } else if (/OPE_FORECAST_REVISION_ALREADY_FROZEN/.test(message)) {
          setPreview(null);setReceipt(null);
          setError('Esta revisão já tem outra previsão registrada. Nada foi sobrescrito.');
        } else {
          setError('O servidor não confirmou o salvamento. Tente a mesma revisão novamente.');
        }
        return;
      }
      setReceipt(id);
    } catch {
      if (alive.current) setError('O servidor não confirmou o salvamento. Tente a mesma revisão novamente.');
    } finally { locked.current=false;if (alive.current) setBusy(null); }
  }

  return <section aria-label="Piloto de previsão por pedido" className="space-y-2 rounded border p-3 text-sm">
    {lines.map(item=><PilotB1Line key={item.id} item={item} date={order.order_date} report={report}/>)}
    <h4 className="font-semibold">Piloto de previsão por pedido</h4>
    <p className="text-xs text-muted-foreground">Somente previsão. Não registra preparo real, não movimenta estoque e não lança valores no Financeiro.</p>
    {unavailable && <p role="status">B1 indisponível para este pedido. Nenhuma previsão pode ser salva.</p>}
    {!readyB1&&!unavailable&&<p role="status">Conferindo referências do B1…</p>}
    <Button type="button" size="sm" variant="outline" disabled={!readyB1||!!busy} onClick={prepare}>
      {busy==='read'?'Conferindo revisão…':'Preparar prévia'}
    </Button>
    {preview&&<div className="space-y-2">
      <p>B1: {money(preview.snapshot.blocks.B1.amount)} · B2: {money(preview.snapshot.blocks.B2.amount)} · B3: {money(preview.snapshot.blocks.B3.amount)}</p>
      <p className="text-xs text-muted-foreground">Campos pendentes não são zero. Esta previsão está ligada à revisão conferida.</p>
      <Button type="button" size="sm" disabled={!!busy} onClick={save}>
        {busy==='save'?'Salvando…':receipt?'Repetir salvamento da mesma revisão':'Salvar previsão desta revisão'}
      </Button>
    </div>}
    {error&&<p role="alert" className="text-destructive">{error}</p>}
    {receipt&&<p role="status">Registro confirmado: <code>{receipt}</code></p>}
  </section>;
}

// Only the private server allowlist enables the pilot; do not embed a real order
// identifier in the build or infer eligibility from client-side configuration.
export function OrderForecastPilotGate({order,orderComponents}:{
  order:PilotOrder; orderComponents:readonly EconomicComponent[];
}) {
  const [allowed,setAllowed]=useState<PilotOrder|null>(null);
  useEffect(()=>{
    let active=true;
    void (async ()=>{
      try {
        const reply=await rpc.rpc('get_ope_order_forecast_revision',{p_order_id:order.id});
        if (active) setAllowed(!reply.error&&readMatchingOrderForecastRevision(reply.data,order)?order:null);
      } catch { if (active) setAllowed(null); }
    })();
    return ()=>{active=false;};
  },[order]);
  return allowed===order ? <OrderForecastPilot key={JSON.stringify(orderComponents)} order={order} orderComponents={orderComponents}/> : null;
}
