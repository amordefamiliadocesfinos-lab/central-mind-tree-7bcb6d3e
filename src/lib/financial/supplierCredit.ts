// FIN-01.1: cash and supplier-credit principal are distinct.
import {moneyCents,remainingCents} from './manualMoney.ts';
export type CreditBalance={value:number|string;value_paid:number|string;value_supplier_credit?:number|string|null;value_historical_settlement?:number|string|null};
export function supplierCredit(e:CreditBalance){return Number(e.value_supplier_credit??0);}
export function historicalSettlement(e:CreditBalance){return Number(e.value_historical_settlement??0);}
export function settledPrincipal(e:CreditBalance){
 if(historicalSettlement(e)>0){const h=moneyCents(e.value_historical_settlement??0),v=moneyCents(e.value);if(h===null||v===null||h!==v||Number(e.value_paid)!==0||supplierCredit(e)!==0)throw Error('Quitação histórica inconsistente.');return h/100;}
 const credit=supplierCredit(e);
 if(credit===0)return Number(e.value_paid);
 const paid=moneyCents(e.value_paid),c=moneyCents(e.value_supplier_credit??0);
 if(paid===null||c===null)throw Error('Crédito ou pagamento inconsistente.');
 return (paid+c)/100;
}
export function remainingPrincipal(e:CreditBalance){
 if(historicalSettlement(e)>0){settledPrincipal(e);return 0;}
 if(supplierCredit(e)===0){
  const cents=remainingCents(e.value,e.value_paid);
  // Preserve legacy sub-cent balances without rounding historical values.
  return cents===null?Math.max(0,Number(e.value)-Number(e.value_paid)):cents/100;
 }
 const total=moneyCents(e.value),paid=moneyCents(e.value_paid),c=moneyCents(e.value_supplier_credit??0);
 if(total===null||paid===null||c===null||paid+c>total)throw Error('Saldo com crédito inconsistente.');
 return (total-paid-c)/100;
}
