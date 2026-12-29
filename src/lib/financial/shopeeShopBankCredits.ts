// FIN-RC01: recorded bank credits by shop, independent of the order cohort.
// These are existing ledger movements, not a payout-to-order allocation or a bank-write authorization.
import {storedMoneyCents as moneyCents} from './manualMoney.ts';
export type ShopBankMovement={
 id:string;entry_id:string;account_id:string;value:string|number;movement_date:string;
 import_hash:string|null;import_external_id:string|null;import_source:string|null;imported_at:string|null;
 entry:{channel_account_id:string;type:string;lifecycle_status:string;sales_channel:string;order_id:string|null;value:string|number;value_paid:string|number;value_supplier_credit:string|number|null;value_historical_settlement:string|number|null}|null;
 account:{name:string;type:string}|null;
};
export type BankIdentity={id:string;entry_id:string;account_id:string;import_hash:string|null;import_external_id:string|null};
export type ShopBankCredit={id:string;date:string;account:string;cents:number};
export type ShopBankSummary={credits:ShopBankCredit[];cents:number;review:number};
const present=(value:unknown):value is string=>typeof value==='string'&&value.trim()!==''&&value.trim()===value;
const validDay=(day:string)=>/^\d{4}-\d{2}-\d{2}$/.test(day)&&Number.isFinite(Date.parse(day))&&new Date(day+'T00:00:00Z').toISOString().slice(0,10)===day;
export function summarizeShopBankCredits(shopIds:string[],movements:ShopBankMovement[],identities:BankIdentity[],from:string,to:string):Record<string,ShopBankSummary>{
 if(!validDay(from)||!validDay(to)||from>to)throw Error('Período inválido.');
 const result:Record<string,ShopBankSummary>=Object.fromEntries(shopIds.map(id=>[id,{credits:[],cents:0,review:0}]));
 const distinct=new Map<string,BankIdentity>();
 const uniqueIds=new Map<string,number>(),entries=new Map<string,number>(),hashes=new Map<string,number>(),external=new Map<string,number>();
 const add=(m:Map<string,number>,key:string)=>m.set(key,(m.get(key)??0)+1);
 const key=(account:string,value:string)=>JSON.stringify([account,value]);
 for(const i of identities){
  const old=distinct.get(i.id);
  if(old){if(old.entry_id!==i.entry_id||old.account_id!==i.account_id||old.import_hash!==i.import_hash||old.import_external_id!==i.import_external_id)throw Error('Identidade bancária alterada durante consulta.');continue;}
  distinct.set(i.id,i);
  add(uniqueIds,i.id);add(entries,i.entry_id);
  if(present(i.import_hash))add(hashes,key(i.account_id,i.import_hash));
  if(present(i.import_external_id))add(external,key(i.account_id,i.import_external_id));
 }
 const inputCounts=new Map<string,number>();
 for(const m of movements)add(inputCounts,m.id);
 const processed=new Set<string>();
 for(const m of movements){
  const e=m.entry,a=m.account;
  if(!e||!Object.prototype.hasOwnProperty.call(result,e.channel_account_id)||processed.has(m.id))continue;
  processed.add(m.id);
  const group=result[e.channel_account_id],cents=moneyCents(m.value),identity=distinct.get(m.id);
  const hashOk=m.import_hash===null||(/^[a-f0-9]{64}$/i.test(m.import_hash)&&hashes.get(key(m.account_id,m.import_hash))===1);
  const externalOk=m.import_external_id===null||(present(m.import_external_id)&&external.get(key(m.account_id,m.import_external_id))===1);
  // Full, positive, active stand-alone receiving entry and its only movement.
  // Import identity already on that movement is sufficient; no file/hash reimport.
  if(!present(m.id)||!present(m.entry_id)||!present(m.account_id)||inputCounts.get(m.id)!==1||uniqueIds.get(m.id)!==1||entries.get(m.entry_id)!==1||!identity||identity.entry_id!==m.entry_id||identity.account_id!==m.account_id||identity.import_hash!==m.import_hash||identity.import_external_id!==m.import_external_id||
    e.type!=='receber'||e.lifecycle_status!=='active'||e.sales_channel!=='shopee'||e.order_id!==null||a?.type!=='banco'||!present(a?.name)||
    cents===null||cents<=0||moneyCents(e.value)!==cents||moneyCents(e.value_paid)!==cents||moneyCents(e.value_supplier_credit??0)!==0||moneyCents(e.value_historical_settlement??0)!==0||
    !validDay(m.movement_date)||m.movement_date<from||m.movement_date>to||m.import_source!=='extrato_arquivo'||!present(m.imported_at)||!Number.isFinite(Date.parse(m.imported_at))||
    (m.import_hash===null&&m.import_external_id===null)||!hashOk||!externalOk){
   group.review++;continue;
  }
  if(!Number.isSafeInteger(group.cents+cents))throw Error('Créditos fora da precisão suportada.');
  group.cents+=cents;group.credits.push({id:m.id,date:m.movement_date,account:a.name,cents});
 }
 for(const group of Object.values(result))group.credits.sort((a,b)=>b.date.localeCompare(a.date)||a.id.localeCompare(b.id));
 return result;
}

