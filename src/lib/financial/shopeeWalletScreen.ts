import {SHOPEE_ESCROW_GATEWAY} from './shopeeEscrowScreen';
export type WalletEvent={transactionId:string|null;kind:string;transactionType:string;status:string;createdAt:string;orderSn:string|null;withdrawalId:string|null;amountCents:number;balanceCents:number|null;walletType?:string|null};
export type Withdrawal={withdrawalId:string;status:string;createdAt:string|null;completedAt:string|null;amountCents:number|null;bankDestinationVerified:false;membershipVerified:false};
export type WalletObservation={status:'wallet_observed_readonly';channelAccountId:string;from:string;to:string;observedAt:string;transactions:WalletEvent[];withdrawals:Withdrawal[];eligibleForBankWrite:false};
export type SelectedWalletWithdrawal={code:string;created:string;completed:string;amount:string;observation:WalletObservation;withdrawal:Withdrawal};

const walletMessages:Record<string,string>={
 permission_denied:'Seu perfil não tem permissão para consulta financeira oficial.',
 session_required:'Sessão expirada ou não autenticada. Entre novamente no Painel.',
 provider_http:'A Shopee respondeu com falha HTTP.',
 provider_rejected:'A Shopee recusou a consulta da carteira.',
 response_invalid:'Formato de resposta oficial não reconhecido.',
 page_invalid:'A Shopee retornou uma página incompleta.',
 row_invalid:'A carteira retornou uma movimentação fora do contrato.',
 duplicate_transaction:'Identidade de movimentação repetida nas páginas.',
 page_limit:'Limite de páginas atingido; período não totalmente observado.',
 account_unavailable:'Vínculo financeiro da loja indisponível.',
 credentials_unavailable:'Conexão Live indisponível ou vencida.',
 identity_mismatch:'Resposta da carteira não confere com a loja ou período.',
 source_unavailable:'Fonte da carteira indisponível.',
 transport_or_timeout:'A consulta não terminou no prazo ou houve falha de comunicação.',
 frontend_contract:'Resposta não reconhecida pelo painel.'
};
class WalletReadError extends Error{
 constructor(reason:string){super(walletMessages[reason]??'Consulta da carteira indisponível nesta loja.');}
}
export const walletReadMessage=(error:unknown)=>error instanceof WalletReadError?error.message:'Consulta indisponível (rede ou sessão).';
const goodDate=(v:unknown)=>typeof v==='string'&&Number.isFinite(Date.parse(v));
const goodCents=(v:unknown)=>typeof v==='number'&&Number.isSafeInteger(v);
const goodId=(v:unknown)=>typeof v==='string'&&/^\d{1,40}$/.test(v);
export async function fetchWalletObservation(shop:string,from:string,to:string,jwt:string,signal:AbortSignal,request=globalThis.fetch):Promise<WalletObservation>{
 if(!shop||!jwt||!/^\d{4}-\d{2}-\d{2}$/.test(from)||!/^\d{4}-\d{2}-\d{2}$/.test(to)||from>to||(Date.parse(to)-Date.parse(from))/86400000>=15)throw Error('Escopo da carteira inválido.');
 const url=new URL('/finance/shopee/wallet',SHOPEE_ESCROW_GATEWAY);
 url.search=new URLSearchParams({channel_account_id:shop,date_from:from,date_to:to}).toString();
 const response=await request(url,{method:'GET',headers:{Authorization:'Bearer '+jwt},cache:'no-store',credentials:'omit',redirect:'error',signal});
 if(response.status===403)throw new WalletReadError('permission_denied');
 if(response.status===401)throw new WalletReadError('session_required');
 let r:WalletObservation&{reason?:unknown};try{r=await response.json();}catch{throw new WalletReadError('frontend_contract');}
 if(!response.ok||r?.status!=='wallet_observed_readonly'){const reason=typeof r?.reason==='string'&&Object.prototype.hasOwnProperty.call(walletMessages,r.reason)?r.reason:'source_unavailable';throw new WalletReadError(reason);}
 if(r?.status!=='wallet_observed_readonly'||r.channelAccountId!==shop||r.from!==from||r.to!==to||r.eligibleForBankWrite!==false||!goodDate(r.observedAt)||
   !Array.isArray(r.transactions)||!Array.isArray(r.withdrawals)||
   !r.transactions.every(t=>goodDate(t.createdAt)&&goodCents(t.amountCents)&&(t.balanceCents===null||goodCents(t.balanceCents)))||
   !r.withdrawals.every(w=>goodId(w.withdrawalId)&&(w.createdAt===null||goodDate(w.createdAt))&&(w.completedAt===null||goodDate(w.completedAt))&&(w.amountCents===null||goodCents(w.amountCents))&&w.bankDestinationVerified===false&&w.membershipVerified===false))throw new WalletReadError('frontend_contract');
 return r;
}
