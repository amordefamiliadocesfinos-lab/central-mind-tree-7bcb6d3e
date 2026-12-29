import {classifyStructuralLoss,moneyCents} from '../economic-engine/b8Monthly.ts';
import {reviewCostAttributions,type CostAttribution} from './commercialEvidence.ts';

export type LossOrder={id:string;reference:string;channel:string|null;paymentStatus:string|null;status:string|null;deletedAt:string|null;totalValue:unknown};
export type LossReceipt={id:string;order_id:string|null;value:unknown;value_paid:unknown;value_supplier_credit:unknown;value_historical_settlement:unknown;lifecycle_status:string;cancelled_reason:string|null;cancelled_at:string|null};
export type LossFreight={id:string;order_id:string|null;value:unknown;value_paid:unknown};
export type LossOperationalIncident={id:string;status:string;incident_type:string;area:string};
const unique=(rows:readonly {id:string}[])=>{if(rows.some(r=>!r.id)||new Set(rows.map(r=>r.id)).size!==rows.length)throw Error('Origem duplicada ou ausente.');};
const sum=(values:number[])=>{const n=values.reduce((a,b)=>a+b,0);if(!Number.isSafeInteger(n))throw Error('Subtotal fora do limite.');return n;};
export const damageCandidate=(row:LossReceipt)=>row.lifecycle_status==='cancelled'&&/avaria/i.test(row.cancelled_reason??'');
// Reuse B8's existing no-charge contract. The cancelled receivable is not a cost,
// not recovered cash and not necessarily the merchandise value of a sale.
export function reviewCommercialLosses(orders:LossOrder[],receipts:LossReceipt[],linkedOrders:Set<string>,receiptMovements:Set<string>,freight:LossFreight[]){
 unique(orders);unique(receipts);unique(freight);
 const ordersById=new Map(orders.map(o=>[o.id,o]));
 const groups=new Map<string,LossReceipt[]>(),allByOrder=new Map<string,LossReceipt[]>();
 for(const r of receipts){
  if(r.order_id){const group=allByOrder.get(r.order_id)??[];group.push(r);allByOrder.set(r.order_id,group);}
  if(damageCandidate(r)){const key=r.order_id??'receipt:'+r.id;const group=groups.get(key)??[];group.push(r);groups.set(key,group);}
 }
 const rows=[...groups].map(([key,candidates])=>{
  const orderId=candidates[0].order_id,o=orderId?ordersById.get(orderId):null;
  const full=orderId?allByOrder.get(orderId)??[]:candidates;
  const amounts=candidates.map(r=>moneyCents(r.value)),candidateValue=amounts.every(v=>v!==null)?sum(amounts as number[]):null;
  const expected=o?moneyCents(o.totalValue):null;
  let reason:string|null=null;
  if(!o||o.deletedAt||!o.status||o.status==='cancelado')reason='Pedido ativo de origem não comprovado';
  else if(candidates.some(r=>!/perda comercial por avaria/i.test(r.cancelled_reason??'')||!r.cancelled_at||!Number.isFinite(Date.parse(r.cancelled_at))))reason='Encerramento explícito por perda comercial a revisar';
  else if(classifyStructuralLoss(o.paymentStatus,full,linkedOrders.has(o.id))!=='no_charge')reason='Recebíveis ou vínculos financeiros conflitantes';
  else if(full.some(r=>receiptMovements.has(r.id)||moneyCents(r.value_paid)!==0||moneyCents(r.value_supplier_credit)!==0||moneyCents(r.value_historical_settlement)!==0))reason='Movimento, crédito ou baixa histórica a revisar';
  else if(candidateValue===null||candidateValue<=0||expected!==candidateValue)reason='Valor dispensado não coincide com o total registrado do pedido';
  const freights=freight.filter(r=>r.order_id===orderId&&orderId!==null),fa=freights.map(r=>moneyCents(r.value)),fp=freights.map(r=>moneyCents(r.value_paid));
  const validFreight=freights.length>0&&fa.every((v,i)=>v!==null&&fp[i]!==null&&fp[i]!<=v);
  return {key,order:o??null,orderId,candidates,candidateValue,confirmedValue:reason===null?candidateValue:null,reason,
   freightValue:validFreight?sum(fa as number[]):null,freightPaid:validFreight?sum(fp as number[]):null,freightIds:freights.map(f=>f.id)};
 });
 const confirmed=rows.filter(r=>r.confirmedValue!==null);
 return {rows,confirmed:confirmed.length,pending:rows.length-confirmed.length,waivedReceivables:confirmed.length?sum(confirmed.map(r=>r.confirmedValue!)):null};
}
// Operational record nature is independent from financial effect. No inference
// of physical destruction from a resolved shortage or a customer not charged.
export function summarizeOperationalLosses(incidents:LossOperationalIncident[]){
 unique(incidents);
 const shortages=incidents.filter(i=>['material_shortage','stock_shortage'].includes(i.incident_type));
 const other=incidents.filter(i=>!['material_shortage','stock_shortage'].includes(i.incident_type));
 return {shortages:shortages.length,shortagesOpen:shortages.filter(i=>['open','in_review'].includes(i.status)).length,
 shortagesResolved:shortages.filter(i=>i.status==='resolved').length,
 damageOrLossNotices:other.filter(i=>['damage','avaria','loss','extravio','physical_loss','product_damage','stock_loss'].includes(i.incident_type)).length,
 other:other.filter(i=>!['damage','avaria','loss','extravio','physical_loss','product_damage','stock_loss'].includes(i.incident_type)).length};
}
export function summarizeB7Attributions(all:CostAttribution[],logisticsIds:string[]){
 const reviewed=reviewCostAttributions(all,logisticsIds).filter(x=>x.row.block==='B7');
 const rows=reviewed.map(x=>({...x,cents:x.eligible?moneyCents(x.row.allocated_value):null}));
 const totals=(effect:string)=>{const group=rows.filter(r=>r.cents!==null&&r.row.effect===effect);return group.length?sum(group.map(r=>r.cents!)):null;};
 return {rows,cost:totals('COST'),recovery:totals('RECOVERY'),benefit:totals('BENEFIT'),eligible:rows.filter(r=>r.cents!==null).length,pending:rows.filter(r=>r.cents===null).length};
}
