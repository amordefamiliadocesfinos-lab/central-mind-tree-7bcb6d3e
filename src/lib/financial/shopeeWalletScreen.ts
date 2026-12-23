import {SHOPEE_ESCROW_GATEWAY} from './shopeeEscrowScreen';
export type WalletEvent={transactionId:string|null;kind:string;transactionType:string;status:string;createdAt:string;orderSn:string|null;withdrawalId:string|null;amountCents:number;balanceCents:number|null;walletType?:string|null};
export type Withdrawal={withdrawalId:string;status:string;createdAt:string|null;completedAt:string|null;amountCents:number|null;bankDestinationVerified:false;membershipVerified:false};
export type WalletObservation={status:'wallet_observed_readonly';channelAccountId:string;from:string;to:string;observedAt:string;transactions:WalletEvent[];withdrawals:Withdrawal[];eligibleForBankWrite:false};
export type SelectedWalletWithdrawal={code:string;created:string;completed:string;amount:string;observation:WalletObservation;withdrawal:Withdrawal};

const goodDate=(v:unknown)=>typeof v==='string'&&Number.isFinite(Date.parse(v));
const goodCents=(v:unknown)=>typeof v==='number'&&Number.isSafeInteger(v);
const goodId=(v:unknown)=>typeof v==='string'&&/^\d{1,40}$/.test(v);
export async function fetchWalletObservation(shop:string,from:string,to:string,jwt:string,signal:AbortSignal,request=globalThis.fetch):Promise<WalletObservation>{
 if(!shop||!jwt||!/^\d{4}-\d{2}-\d{2}$/.test(from)||!/^\d{4}-\d{2}-\d{2}$/.test(to)||from>to||(Date.parse(to)-Date.parse(from))/86400000>=15)throw Error('Escopo da carteira inválido.');
 const url=new URL('/finance/shopee/wallet',SHOPEE_ESCROW_GATEWAY);
 url.search=new URLSearchParams({channel_account_id:shop,date_from:from,date_to:to}).toString();
 const response=await request(url,{method:'GET',headers:{Authorization:'Bearer '+jwt},cache:'no-store',credentials:'omit',redirect:'error',signal});
 if(!response.ok)throw Error('Consulta da carteira indisponível nesta loja.');
 const r=await response.json() as WalletObservation;
 if(r?.status!=='wallet_observed_readonly'||r.channelAccountId!==shop||r.from!==from||r.to!==to||r.eligibleForBankWrite!==false||!goodDate(r.observedAt)||
   !Array.isArray(r.transactions)||!Array.isArray(r.withdrawals)||
   !r.transactions.every(t=>goodDate(t.createdAt)&&goodCents(t.amountCents)&&(t.balanceCents===null||goodCents(t.balanceCents)))||
   !r.withdrawals.every(w=>goodId(w.withdrawalId)&&(w.createdAt===null||goodDate(w.createdAt))&&(w.completedAt===null||goodDate(w.completedAt))&&(w.amountCents===null||goodCents(w.amountCents))&&w.bankDestinationVerified===false&&w.membershipVerified===false))throw Error('A Shopee não apresentou evidência completa para o período.');
 return r;
}
