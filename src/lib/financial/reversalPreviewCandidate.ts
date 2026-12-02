import {moneyCents} from './manualMoney.ts';
// E3.9 / D1: consultive preview only. No accounting entry, movement or historical rewrite.
// A commercial refund is deliberately not treated as reopening a settled obligation.
export type ReversalFact={movementId:string;entryId:string;accountId:string;direction:'pagar'|'receber';movementDate:string;principal:string;cash:string;reversedPrincipal:string;reversedCash:string;principalKnown:boolean;conciliated:boolean;active:boolean;hasAdjustments:boolean;sharedAllocation:boolean};
export type ReversalInput={kind:'settlement_reversal'|'commercial_refund';amount:string;date:string;reason:string;evidenceRef:string;cashConfirmed:boolean};
function validDate(s:string){return /^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s+'T00:00:00Z'))&&new Date(s+'T00:00:00Z').toISOString().slice(0,10)===s;}
export function previewReversal(f:ReversalFact,i:ReversalInput){
 const blocked=(reason:string)=>({state:'review' as const,reason,canPost:false as const});
 if(!f.movementId||!f.entryId||!f.accountId||!['pagar','receber'].includes(f.direction)||!f.active||!f.principalKnown||f.conciliated||f.sharedAllocation)return blocked('Origem, principal, conciliação ou vínculo exige revisão.');
 if(!['settlement_reversal','commercial_refund'].includes(i.kind)||!validDate(f.movementDate)||!validDate(i.date)||i.date<f.movementDate||!i.reason.trim()||!i.evidenceRef.trim()||!i.cashConfirmed)return blocked('Informe fato de caixa comprovado, data, motivo e evidência.');
 const principal=moneyCents(f.principal),cash=moneyCents(f.cash),rp=moneyCents(f.reversedPrincipal),rc=moneyCents(f.reversedCash),amount=moneyCents(i.amount);
 if(principal===null||cash===null||rp===null||rc===null||amount===null||amount===0||rp>principal||rc>cash||amount>cash-rc)return blocked('Valor ou saldo reversível inválido.');
 if(f.hasAdjustments||principal!==cash||rp!==rc)return blocked('Liquidação ajustada exige atribuição explícita de principal e caixa.');
 if(i.kind==='settlement_reversal'&&amount>principal-rp)return blocked('Estorno superior ao principal disponível.');
 return {state:'preview' as const,canPost:false as const,kind:i.kind,originalMovementId:f.movementId,originalEntryId:f.entryId,accountId:f.accountId,date:i.date,reason:i.reason.trim(),evidenceRef:i.evidenceRef.trim(),cashDirection:f.direction==='pagar'?'receber' as const:'pagar' as const,cashCents:amount,principalReopenedCents:i.kind==='settlement_reversal'?amount:0,remainingReversibleCashCents:cash-rc-amount,requiresCommercialDecision:i.kind==='commercial_refund'};
}
