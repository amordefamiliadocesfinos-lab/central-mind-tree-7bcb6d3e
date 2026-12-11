import { isPendingOperationalDemand } from './operationalDemand';
import { validatePhysicalIdentity, type ProductIdentityRecord, type ProductVariantIdentityRecord } from '../products/physicalIdentity';

export type AvailabilityProduct = ProductIdentityRecord & {
  name: string; sku: string; unit: string; is_active: boolean; deleted_at: string | null;
  category: string | null; is_manufactured: boolean; is_intermediate: boolean;
};
export type AvailabilityVariant = ProductVariantIdentityRecord & {variant_name: string; sku: string; unit: string | null};
export type BalanceRow = {id:string; product_id:string; variant_id:string|null; quantity:number|string|null; updated_at:string|null};
export type DemandRow = {id:string; product_id:string; variant_id:string|null; quantity:number|string|null; order:{status:string|null;operational_status:string|null;deleted_at:string|null}|null};
export type IncidentRow = {id:string;product_id:string;variant_id:string|null};
export type AvailabilitySnapshot = {balances:BalanceRow[]; demand:DemandRow[]; incidents:IncidentRow[]; readAt:string};
export type RegisteredAvailability =
  | {kind:'unknown';reason:string}
  | {kind:'observed';physical:number;committed:number;planningBalance:number;openIncidents:number;readAt:string;latestMovementAt:string|null};
const plain=(s:string)=>s.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().trim();
const pieces=(s:string)=>['un','und','unidade','unidades','pc','peca','pecas'].includes(plain(s));
function count(value:number|string|null):number|null {
  if(value===null||String(value).trim()==='')return null;
  const n=Number(value);return Number.isSafeInteger(n)&&n>=0?n:null;
}
export function isFinishedAvailabilityProduct(p:AvailabilityProduct):boolean {
  return p.is_active&&!p.deleted_at&&p.category==='Doces'&&p.is_manufactured&&!p.is_intermediate;
}
/** Pure projection of existing facts. Absence is unknown, never an invented zero.
 * Neither this projection nor MRP reserves merchandise or proves a physical count.
 */
export function projectRegisteredAvailability(product:AvailabilityProduct,variant:AvailabilityVariant|null,snapshot:AvailabilitySnapshot):RegisteredAvailability {
  if(!isFinishedAvailabilityProduct(product)||!pieces(variant?.unit??product.unit))return {kind:'unknown',reason:'Produto ou unidade física fora do escopo da consulta de doces acabados.'};
  try{validatePhysicalIdentity(product,variant?.id??null,variant,{requireActiveVariant:true})}catch{return {kind:'unknown',reason:'Identidade física não reconciliada.'}}
  const identity=(r:{product_id:string;variant_id:string|null})=>r.product_id===product.id&&r.variant_id===(variant?.id??null);
  const balances=snapshot.balances.filter(identity);
  const demand=snapshot.demand.filter(identity);
  if(!balances.length)return {kind:'unknown',reason:'Sem registro de saldo para esta identidade.'};
  if(new Set(balances.map(r=>r.id)).size!==balances.length||new Set(demand.map(r=>r.id)).size!==demand.length)return {kind:'unknown',reason:'Leitura duplicada ou inconsistente.'};
  if(balances.some(r=>count(r.quantity)===null)||demand.some(r=>!r.order||count(r.quantity)===null))return {kind:'unknown',reason:'Saldo ou demanda não reconciliados.'};
  const physical=balances.reduce((n,r)=>n+count(r.quantity)!,0);
  const committed=demand.filter(r=>r.order&&!r.order.deleted_at&&isPendingOperationalDemand(r.order)).reduce((n,r)=>n+count(r.quantity)!,0);
  if(!Number.isSafeInteger(physical)||!Number.isSafeInteger(committed))return {kind:'unknown',reason:'Quantidade fora do contrato físico.'};
  const openIncidents=snapshot.incidents.filter(r=>r.product_id===product.id&&(r.variant_id===null||r.variant_id===(variant?.id??null))).length;
  return {kind:'observed',physical,committed,planningBalance:physical-committed,openIncidents,readAt:snapshot.readAt,latestMovementAt:balances.map(r=>r.updated_at).filter((x):x is string=>Boolean(x)).sort().at(-1)??null};
}
