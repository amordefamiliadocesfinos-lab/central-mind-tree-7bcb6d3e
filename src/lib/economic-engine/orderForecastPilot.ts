export type PilotOrder = {
  id:string; channel:string; channel_account_id?:string|null; order_date:string; delivery_date?:string|null;
  total_value:number|null; shipping_amount?:number|null; discount_amount?:number|null;
  operational_destination?:string|null; logistics_mode?:string|null; status:string; operational_status?:string|null;
  items?: readonly {
    id:string; order_id:string; product_id:string; variant_id?:string|null; quantity:number;
    physical_unit_label?:string|null; unit_price:number|null; commercial_presentation_id?:string|null;
    commercial_quantity?:number|null; commercial_conversion_factor?:number|null; commercial_unit_label?:string|null;
    commercial_group_id?:string|null;
  }[];
};

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const canceled = new Set(['cancelado','cancelada','cancelled','canceled']);
const object = (v:unknown):v is Record<string,unknown> => !!v && typeof v==='object' && !Array.isArray(v);
const nullish = (v:unknown) => v??null;
const numberEqual = (a:unknown,b:unknown) => a==null && b==null
  || typeof a==='number' && typeof b==='number' && Number.isFinite(a) && a===b;

export function orderForecastPilotEnabled(order:Pick<PilotOrder,'id'|'status'|'operational_status'>, configuredId:unknown) {
  return typeof configuredId==='string' && uuid.test(configuredId) && order.id===configuredId
    && !canceled.has(order.status.trim().toLowerCase()) && !canceled.has(order.operational_status?.trim().toLowerCase()??'');
}

export function readMatchingOrderForecastRevision(raw:unknown,order:PilotOrder):string|null {
  if (!Array.isArray(raw) || raw.length!==1 || !object(raw[0])) return null;
  const {revision,order_basis:b}=raw[0];
  if (typeof revision!=='string' || !/^[0-9a-f]{64}$/.test(revision) || !object(b)
    || !Array.isArray(b.lines) || !order.items?.length || b.lines.length!==order.items.length) return null;
  const fields = [[b.orderId,order.id],[b.channel,order.channel],[b.channelAccountId,order.channel_account_id],
    [b.orderDate,order.order_date],[b.deliveryDate,order.delivery_date],[b.destination,order.operational_destination],
    [b.logisticsMode,order.logistics_mode]];
  if (fields.some(([r,l])=>nullish(r)!==nullish(l))
    || !numberEqual(b.total,order.total_value) || !numberEqual(b.discount,order.discount_amount)
    || !numberEqual(b.shipping,order.shipping_amount)) return null;
  const server = new Map<string,Record<string,unknown>>();
  for (const line of b.lines) {
    if (!object(line) || typeof line.id!=='string' || server.has(line.id)) return null;
    server.set(line.id,line);
  }
  const ids=new Set<string>();
  for (const i of order.items) {
    const s=server.get(i.id);
    if (!s || ids.has(i.id) || i.order_id!==order.id || s.productId!==i.product_id
      || nullish(s.variantId)!==nullish(i.variant_id) || !numberEqual(s.physicalQuantity,i.quantity)
      || nullish(s.physicalUnit)!==nullish(i.physical_unit_label) || !numberEqual(s.unitPrice,i.unit_price)
      || nullish(s.presentationId)!==nullish(i.commercial_presentation_id)
      || !numberEqual(s.commercialQuantity,i.commercial_quantity)
      || !numberEqual(s.conversionFactor,i.commercial_conversion_factor)
      || nullish(s.commercialUnit)!==nullish(i.commercial_unit_label)
      || nullish(s.groupId)!==nullish(i.commercial_group_id)) return null;
    ids.add(i.id);
  }
  return revision;
}

export function forecastReceiptId(raw:unknown) {
  return typeof raw==='string' && uuid.test(raw) ? raw : null;
}
