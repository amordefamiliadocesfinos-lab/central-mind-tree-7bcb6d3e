import {moneyCents} from './manualMoney.ts';
type Entry={id:string;order_id:string|null;value_paid:number|string;type:string;lifecycle_status:string};
type Movement={id:string;entry_id:string;account_id:string|null;value:number|string;movement_date:string};
type Link={financial_entry_id:string;order_id:string};
// A direct order link is not exclusive if allocations also exist.
// Legacy cash is a recorded subtotal, not principal or an attributed net payout.
export function directOrderCash(orderId:string,entries:Entry[],movements:Movement[],links:Link[]){
 const eligible=new Set(entries.filter(e=>e.order_id===orderId&&e.type==='receber'&&e.lifecycle_status==='active'&&!links.some(l=>l.financial_entry_id===e.id)).map(e=>e.id));
 if(!eligible.size||new Set(entries.map(e=>e.id)).size!==entries.length||new Set(movements.map(m=>m.id)).size!==movements.length)return null;
 let total=0n;const ids:string[]=[];const entryAmounts:Record<string,number>={};
 for(const e of entries.filter(e=>eligible.has(e.id))){
  let sum=0n;const rows=movements.filter(m=>m.entry_id===e.id);
  const paid=moneyCents(e.value_paid);
  if(paid===null||rows.some(m=>!m.id||!m.account_id||!m.movement_date||moneyCents(m.value)===null||moneyCents(m.value)===0))return null;
  for(const m of rows){sum+=BigInt(moneyCents(m.value)!);ids.push(m.id);}
  if(sum!==BigInt(paid))return null;
  total+=sum;entryAmounts[e.id]=Number(sum)/100;
 }
 if(!ids.length||total>BigInt(Number.MAX_SAFE_INTEGER))return null;
 return {amount:Number(total)/100,movementIds:ids,entryAmounts,complete:eligible.size===entries.length,source:'legacy_direct_movements' as const};
}
// The caller must already have explicit net-payout attribution of these
// effective movements, including any linked fee outflows. This does not infer
// attribution from settlement, principal, account/date or amount coincidences.
export function attributedNetCash(rows:{id:string;direction:'receber'|'pagar';value:number|string}[]){
 if(!rows.length||new Set(rows.map(r=>r.id)).size!==rows.length)return null;
 let net=0n;
 for(const r of rows){const c=moneyCents(r.value);if(!r.id||c===null||c===0||!['receber','pagar'].includes(r.direction))return null;net+=BigInt(c)*(r.direction==='receber'?1n:-1n);}
 if(net<0n||net>BigInt(Number.MAX_SAFE_INTEGER))return null;
 return {amount:Number(net)/100,movementIds:rows.map(r=>r.id)};
}
