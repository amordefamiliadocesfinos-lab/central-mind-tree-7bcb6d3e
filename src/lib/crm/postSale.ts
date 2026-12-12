import { supabase } from '@/integrations/supabase/client';

const POST_SALE_RESULTS = new Set([
  'CRM-RES-023',
  'CRM-RES-024',
  'CRM-RES-025',
  'CRM-RES-026',
  'CRM-RES-027',
  'CRM-RES-028',
  'CRM-RES-029',
]);

export interface PostSaleOrderFact {
  id: string;
  deliveryDate: string | null;
  operationalStatus: string | null;
  status: string | null;
}

export interface PostSaleHistoryFact {
  interactionDate: string | null;
  resultCode: string | null;
  postSaleOrderId?: string | null;
}

export interface PostSaleEligibilitySignal {
  eligible: boolean;
  orderId: string | null;
  deliveryDate: string | null;
  reason: string;
}

const NONE: PostSaleEligibilitySignal = {
  eligible: false,
  orderId: null,
  deliveryDate: null,
  reason: 'Não há pedido entregue/finalizado com evidência suficiente para abrir pós-venda.',
};

/** Civil date in the business timezone, not the browser timezone or UTC. */
function crmPostSaleDay(value:Date):string|null{
  if(!Number.isFinite(value.getTime()))return null;
  const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(value);
  return ['year','month','day'].map(type=>parts.find(p=>p.type===type)?.value).join('-');
}
function validDate(value:string|null):value is string{
  return Boolean(value&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value+'T12:00:00Z'))&&new Date(value+'T12:00:00Z').toISOString().slice(0,10)===value);
}

/**
 * F3-A — sinal puro de elegibilidade de pós-venda.
 *
 * Regras conservadoras:
 * - só considera pedido operacionalmente finalizado;
 * - exige `delivery_date` válida e já atingida;
 * - usa apenas o pedido elegível mais recente;
 * - identidade explícita de pedido prevalece sobre inferência temporal;
 * - histórico legado sem identidade mantém o fallback temporal anterior.
 *
 * Este cálculo não cria tarefa, não envia mensagem e não altera etapa/estado.
 */
export function calculatePostSaleEligibility(
  orders: PostSaleOrderFact[],
  history: PostSaleHistoryFact[],
  now = new Date(),
  linkedOrderId?:string|null,
): PostSaleEligibilitySignal {
  const today = crmPostSaleDay(now);
  if(!today)return NONE;
  const eligibleOrders = orders
    .filter(order => !linkedOrderId||order.id===linkedOrderId)
    .filter(order => String(order.operationalStatus ?? '').toLowerCase() === 'finalized' && !['cancelado','cancelled'].includes(String(order.status??'').toLowerCase()))
    .filter(order => validDate(order.deliveryDate)&&order.deliveryDate<=today)
    .sort((a, b) => Date.parse(b.deliveryDate!) - Date.parse(a.deliveryDate!));

  const latest = eligibleOrders[0];
  if (!latest?.deliveryDate) return NONE;

  const deliveryDay = latest.deliveryDate;
  const hasPostSaleAfterDelivery = history.some(event => {
    if (!event.interactionDate || !POST_SALE_RESULTS.has(event.resultCode ?? '')) return false;
    const occurredDay = crmPostSaleDay(new Date(event.interactionDate));
    if (!occurredDay || occurredDay < deliveryDay) return false;

    const identifiedOrderId = event.postSaleOrderId?.trim();
    if (identifiedOrderId) return identifiedOrderId === latest.id;

    return true;
  });

  if (hasPostSaleAfterDelivery) {
    return {
      eligible: false,
      orderId: latest.id,
      deliveryDate: latest.deliveryDate,
      reason: 'O pedido mais recente já possui Resultado canônico de pós-venda após a entrega.',
    };
  }

  return {
    eligible: true,
    orderId: latest.id,
    deliveryDate: latest.deliveryDate,
    reason: (linkedOrderId?'Pedido vinculado à conversa: ':'')+'pedido operacionalmente finalizado, com data de entrega atingida e ainda sem Resultado canônico de pós-venda posterior. A data não confirma recebimento pelo cliente.',
  };
}

/**
 * Carrega somente os fatos necessários para o sinal F3-A.
 * Nenhuma escrita é realizada.
 */
export async function loadPostSaleEligibility(contactId: string, now = new Date(), linkedOrderId?:string|null): Promise<PostSaleEligibilitySignal> {
  if (!contactId) return NONE;
  const db = supabase as any;
  const today = crmPostSaleDay(now);
  if(!today)return NONE;

  let orderQuery = db.from('orders')
    .select('id,delivery_date,operational_status,status')
    .eq('contact_id', contactId)
    .is('deleted_at', null)
    .eq('operational_status', 'finalized')
    .not('delivery_date', 'is', null)
    .lte('delivery_date', today)
    .order('delivery_date', { ascending: false })
    .limit(10);
  if(linkedOrderId)orderQuery=orderQuery.eq('id',linkedOrderId);
  const {data:orders,error:ordersError}=await orderQuery;
  if (ordersError) throw ordersError;

  const { data: history, error: historyError } = await db.from('contact_history')
    .select('interaction_date,event_metadata')
    .eq('contact_id', contactId)
    .order('interaction_date', { ascending: false })
    .limit(100);
  if (historyError) throw historyError;

  return calculatePostSaleEligibility(
    (orders ?? []).map((order: any) => ({
      id: order.id,
      deliveryDate: order.delivery_date ?? null,
      operationalStatus: order.operational_status ?? null,
      status: order.status ?? null,
    })),
    (history ?? []).map((event: any) => ({
      interactionDate: event.interaction_date ?? null,
      resultCode: typeof event.event_metadata?.result_code === 'string' ? event.event_metadata.result_code : null,
      postSaleOrderId: typeof event.event_metadata?.post_sale_order_id === 'string'
        ? event.event_metadata.post_sale_order_id
        : null,
    })),
    now,
    linkedOrderId,
  );
}
