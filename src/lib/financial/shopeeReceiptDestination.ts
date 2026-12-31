// FIN-RC01: destination is an owner-confirmed channel fact, never credit evidence.
// A transit cash account is not a bank and never enables automatic bank clearance.
import type {AutoPayoutStatus} from './readShopeePayoutAllocations';
export type ExternalTransitDestination={kind:'external_personal_transit';transit_account_id:string;confirmed_on:string;confirmation_source:'owner'};
export function confirmedExternalTransit(value:unknown):ExternalTransitDestination|null{
 if(!value||typeof value!=='object')return null;
 const v=value as Record<string,unknown>;
 const date=v.confirmed_on;
 if(v.kind!=='external_personal_transit'||v.confirmation_source!=='owner'||typeof v.transit_account_id!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v.transit_account_id)||
 typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date))||new Date(date+'T00:00:00Z').toISOString().slice(0,10)!==date)return null;
 return {kind:v.kind,transit_account_id:v.transit_account_id,confirmed_on:date,confirmation_source:'owner'};
}
export function shopReceiptMode(destination:unknown,auto:AutoPayoutStatus[]|null|undefined,shopId:string){
 const personal=confirmedExternalTransit(destination),config=auto?.find(s=>s.shopId===shopId);
 if(personal)return {mode:config?.enabled?'conflict' as const:'external' as const,personal,config};
 if(auto===undefined)return {mode:'loading' as const,personal,config};
 if(auto===null)return {mode:'unavailable' as const,personal,config};
 return {mode:config?.enabled?'automatic' as const:config?'disabled' as const:'unmapped' as const,personal,config};
}
