// FIN-RC01: reuse a posted credit with a registered external identity.
// This is a review-only candidate, not documentary hash equivalence or a settlement authorization.
export type RegisteredPayout={payoutId:string;channelAccountId:string;financialAccountId:string;netAmountCents:number;withdrawalStatus:string;withdrawalCreatedOn:string;withdrawalCompletedOn:string;officialSource:string};
export type RegisteredCredit={id:string;entryId:string;accountId:string;amountCents:number|null;movementDate:string;entryType:string|null|undefined;entryLifecycleStatus:string|null|undefined;entryChannelAccountId:string|null|undefined;entryOrderId:string|null|undefined;entryValueCents:number|null;entryPaidCents:number|null;importSource:string|null;importHash:string|null;importExternalId:string|null;importedAt:string|null;externalIdentityCount?:number};
const present=(v:unknown):v is string=>typeof v==='string'&&v.trim()!==''&&v.trim()===v;
const day=(v:string)=>/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;
type Review={status:string;movementId?:string;movementIds?:string[];eligibleForBankWrite:boolean;[key:string]:unknown};
function registeredCandidate(p:RegisteredPayout,m:RegisteredCredit,shop:string):boolean{
 return present(shop)&&p.channelAccountId===shop&&present(p.payoutId)&&present(p.officialSource)&&p.withdrawalStatus==='completed'&&day(p.withdrawalCreatedOn)&&day(p.withdrawalCompletedOn)&&p.withdrawalCreatedOn<=p.withdrawalCompletedOn&&Number.isSafeInteger(p.netAmountCents)&&p.netAmountCents>0&&present(p.financialAccountId)&&
  present(m.id)&&present(m.entryId)&&m.accountId===p.financialAccountId&&m.entryChannelAccountId===shop&&m.entryType==='receber'&&m.entryLifecycleStatus==='active'&&m.entryOrderId===null&&
  Number.isSafeInteger(m.amountCents)&&m.amountCents===p.netAmountCents&&m.entryValueCents===m.amountCents&&m.entryPaidCents===m.amountCents&&
  day(m.movementDate)&&m.movementDate>=p.withdrawalCreatedOn&&m.movementDate<=p.withdrawalCompletedOn&&
  m.importSource==='extrato_arquivo'&&m.importHash===null&&present(m.importExternalId)&&m.externalIdentityCount===1&&present(m.importedAt)&&Number.isFinite(Date.parse(m.importedAt));
}
/** Supplement existing canonical hash review; never replace, prefer or promote candidates.
 * The external ID count must be verified in the selected account, not just the date range. */
export function supplementRegisteredBankReview(payout:RegisteredPayout,movements:RegisteredCredit[],shop:string,canonical:Review):Review {
 if(canonical.eligibleForBankWrite!==false)return {status:'unverified_candidate',eligibleForBankWrite:false};
 if(canonical.status==='ambiguous_candidates'||canonical.status==='duplicate_candidate_input')return canonical;
 const eligible=movements.filter(m=>registeredCandidate(payout,m,shop));
 if(new Set(eligible.map(m=>m.id)).size!==eligible.length||new Set(eligible.map(m=>m.importExternalId)).size!==eligible.length)return {status:'duplicate_candidate_input',eligibleForBankWrite:false};
 if(!eligible.length)return canonical;
 // An additional equal canonical credit makes the candidate ambiguous, not preferred.
 if(canonical.status==='candidate_requires_uniqueness_review'){
  return {status:'ambiguous_candidates',movementIds:[canonical.movementId!,...eligible.map(m=>m.id)].sort(),eligibleForBankWrite:false};
 }
 if(canonical.status!=='unverified_candidate')return canonical;
 if(eligible.length!==1)return {status:'ambiguous_candidates',movementIds:eligible.map(m=>m.id).sort(),eligibleForBankWrite:false};
 const m=eligible[0];
 return {status:'registered_credit_candidate',payoutId:payout.payoutId,movementId:m.id,bankPostingOn:m.movementDate,bankDateRelation:'within_withdrawal_window',bankIdentityKind:'registered_external_id_without_hash',eligibleForBankWrite:false,requires:['verified_payout_membership','verified_destination_and_credit','unique_payout_and_bank_use','human_approval']};
}
