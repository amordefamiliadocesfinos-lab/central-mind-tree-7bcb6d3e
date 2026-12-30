import {supabase} from '@/integrations/supabase/client';
export type MercadoPagoCreditRow={entry_id:string;order_number:string;operation_id:string;net_cents:number;forecast_date:string;bank?:string;credit_date?:string;credit_cents?:number;status:'awaiting'|'review'|'eligible'|'applied';reason:string;token?:string};
type Scope={p_shop:string|null;p_bank:string|null};
export async function readMercadoPagoCredits(scope:Scope,tokens:Record<string,string>|null=null){
 const {data,error}=await (supabase.rpc as any)('fin_rc01_ml_existing_credit_v1',{...scope,p_tokens:tokens});
 if(error||data?.contract!=='fin-rc01-ml-existing-credit-v1'||!Array.isArray(data.rows)||!Number.isSafeInteger(data.applied))throw Error(error?.message??'Conciliação Mercado Pago indisponível.');
 const rows=data.rows as MercadoPagoCreditRow[];
 if(rows.some(r=>!r.entry_id||!['awaiting','review','eligible','applied'].includes(r.status)||!Number.isFinite(r.net_cents)||(r.status==='eligible'&&!r.token)))throw Error('Retorno da conciliação inválido.');
 return {rows,applied:data.applied as number};
}
export function mercadoPagoCreditTokens(rows:MercadoPagoCreditRow[]){
 return Object.fromEntries(rows.filter(r=>r.status==='eligible'&&r.token).map(r=>[r.entry_id,r.token!]));
}
// Called only after the owner commits an existing finance import. Re-read
// bank facts on the server; never treat the report itself as a cash movement.
export async function reconcileMercadoPagoCredits(scope:Scope){
 const preview=await readMercadoPagoCredits(scope);
 const tokens=mercadoPagoCreditTokens(preview.rows);
 if(!Object.keys(tokens).length)return preview;
 return readMercadoPagoCredits(scope,tokens);
}
