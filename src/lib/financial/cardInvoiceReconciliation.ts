// FIN-04: Statement-level settlement of an ALREADY EXISTING bank payment.
// No individual purchase allocations and no new financial movements.
export const CARD_INVOICE_REFERENCE_PREFIX = 'FIN04-CARD:' as const;
const REF = /^FIN04-CARD:([a-f0-9-]{36}):(\d{4}-\d{2}-\d{2}):(\d{4}-\d{2}-\d{2}):([1-9]\d{0,11})$/i;
const moneyToCents = (value: number | string): number => {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0 || Math.abs(n * 100 - Math.round(n * 100)) > 1e-6) {
    throw Error('Valor monetário de fatura inválido.');
  }
  return Math.round(n * 100);
};
export type StatementPaymentSource = {
  id:string; document_number:string|null; type:string; account_id:string|null;
  value:number|string; value_paid:number|string; payment_date:string|null; is_conciliated:boolean;
};
export type StatementBankMovement = {entry_id:string;account_id:string|null;value:number|string;movement_date:string};
export type CardCredit = {id:string;account_id:string|null;type:string;value:number|string;value_paid:number|string;payment_date:string|null};
export type CardInvoiceLink = {
  cardId:string;dueDate:string;nextDueDate:string;bankEntryId:string;
  statementCents:number;bankPaidCents:number;carriedCents:number;creditCents:number;
};
export function parseCardInvoiceReference(value:string|null):{cardId:string;dueDate:string;nextDueDate:string;statementCents:number}|null{
  const match=value?.match(REF);
  if(!match)return null;
  if(match[2]>=match[3])throw Error('Vencimento de fatura transportada inválido.');
  return {cardId:match[1].toLowerCase(),dueDate:match[2],nextDueDate:match[3],statementCents:Number(match[4])};
}
export function proveExistingCardInvoiceLinks(
  payments:readonly StatementPaymentSource[],
  movements:readonly StatementBankMovement[],
  credits:readonly CardCredit[],
): CardInvoiceLink[]{
 const unique=new Set<string>();
 return payments.flatMap(p=>{
  const ref=parseCardInvoiceReference(p.document_number);
  if(!ref)return [];
  const key=ref.cardId+'|'+ref.dueDate;
  if(unique.has(key))throw Error('Mais de um pagamento marcado para a mesma fatura; conferir.');
  unique.add(key);
  const bankPaidCents=moneyToCents(p.value_paid);
  if(p.type!=='pagar'||!p.is_conciliated||!p.payment_date||!p.account_id||
    bankPaidCents===0||bankPaidCents!==moneyToCents(p.value)||p.payment_date>ref.dueDate)
    throw Error('Pagamento bancário existente sem comprovação suficiente para fatura.');
  const evidence=movements.filter(m=>m.entry_id===p.id);
  if(evidence.length!==1||evidence[0].account_id!==p.account_id||
      moneyToCents(evidence[0].value)!==bankPaidCents||
      evidence[0].movement_date!==p.payment_date)throw Error('Movimento bancário de fatura não confirmado.');
  // Official statement amount was validated against fin_credit_card_observations
  // by the guarded one-time linkage SQL. That source is not directly readable by
  // authenticated users (existing RLS), so it is encoded as exact cents here.
  const statementCents=ref.statementCents;
  const carriedCents=statementCents-bankPaidCents;
  if(carriedCents<0)throw Error('Pagamento excede a fatura; revisar antes de vincular.');
  const creditCents=credits.filter(c=>c.account_id===ref.cardId&&c.type==='receber'&&c.payment_date!==null&&
    c.payment_date>ref.dueDate&&c.payment_date<=ref.nextDueDate)
    .reduce((n,c)=>{
      const realized=moneyToCents(c.value_paid);
      if(realized>moneyToCents(c.value))throw Error('Crédito de cartão incompatível.');
      return n+realized;
    },0);
  return [{...ref,bankEntryId:p.id,statementCents,bankPaidCents,carriedCents,creditCents}];
 });
}
export type InvoiceEntry={account_id?:string|null;due_date:string;type:string;value:number|string;value_paid:number|string;card_statement_consolidated?:boolean};
export const isConsolidatedCardPurchase=(entry:InvoiceEntry,links:readonly CardInvoiceLink[])=>
 entry.type==='pagar'&&links.some(l=>entry.account_id===l.cardId&&entry.due_date===l.dueDate);

export const linkedCardCarryCents=(links:readonly CardInvoiceLink[],onDueDate:string,accountId?:string)=>{
 return links.filter(l=>l.nextDueDate===onDueDate&&(!accountId||accountId===l.cardId))
  .reduce((n,l)=>n+Math.max(0,l.carriedCents-l.creditCents),0);
};
export function activeCarryCents(
 links:readonly CardInvoiceLink[],
 startDate:string|undefined,endDate:string|undefined,
 basis:string|undefined,accountId?:string
):{cents:number;count:number;dueDates:string[]}{
 if(basis&&basis!=='due_date')return {cents:0,count:0,dueDates:[]};
 const active=links.filter(l=>(!startDate||l.nextDueDate>=startDate)&&
   (!endDate||l.nextDueDate<=endDate)&&(!accountId||l.cardId===accountId))
   .filter(l=>l.carriedCents>l.creditCents);
 return {cents:active.reduce((n,l)=>n+l.carriedCents-l.creditCents,0),
         count:active.length,dueDates:active.map(l=>l.nextDueDate)};
}
// A linked purchase is evidence of the expense, NOT an independent bank liability.
// No fabricated per-item value_paid; only the carried balance enters the next cycle.
export function payableStatementProjection<T extends InvoiceEntry>(
 entries:readonly T[],links:readonly CardInvoiceLink[],
 dates:{startDate?:string;endDate?:string;dateBasis?:string;accountId?:string;channelFiltered?:boolean},
){
 const active=entries.filter(e=>!isConsolidatedCardPurchase(e,links));
 // Carry belongs to the whole card, never to a particular sales channel.
 // Keep all links above so consolidated purchases stay excluded.
 const carry=activeCarryCents(dates.channelFiltered?[]:links,dates.startDate,dates.endDate,dates.dateBasis,dates.accountId);
 return {entries:active,carry};
}

export type CardCycleProjection={due_date:string;entries:number;principal:string;paid:string;credit:string;remaining:string;carried?:string;invoiceLinked?:boolean};
const textMoney=(v:number)=>(v/100).toFixed(2);
export function projectCardManagementCycles<T extends CardCycleProjection>(
 cycles:readonly T[],links:readonly CardInvoiceLink[],cardId:string
):CardCycleProjection[]{
 const result:CardCycleProjection[]=cycles.map(c=>{
  const link=links.find(l=>l.cardId===cardId&&l.dueDate===c.due_date);
  if(link){
    return {...c,principal:textMoney(link.statementCents),paid:textMoney(link.bankPaidCents),
      carried:textMoney(link.carriedCents),remaining:'0.00',invoiceLinked:true};
  }
  const incoming=links.filter(l=>l.cardId===cardId&&l.nextDueDate===c.due_date);
  if(!incoming.length)return {...c};
  const principal=moneyToCents(c.principal)+incoming.reduce((n,l)=>n+l.carriedCents,0);
  const credits=moneyToCents(c.credit)+incoming.reduce((n,l)=>n+l.creditCents,0);
  const remaining=moneyToCents(c.remaining)+incoming.reduce((n,l)=>n+l.carriedCents-l.creditCents,0);
  return {...c,principal:textMoney(principal),credit:textMoney(credits),remaining:textMoney(remaining)};
 });
 // A carried balance is still visible when a following cycle has no purchases.
 for(const l of links.filter(l=>l.cardId===cardId&&!cycles.some(c=>c.due_date===l.nextDueDate))){
  result.push({due_date:l.nextDueDate,entries:0,principal:textMoney(l.carriedCents),paid:'0.00',
    credit:textMoney(l.creditCents),remaining:textMoney(l.carriedCents-l.creditCents)});
 }
 return result.sort((a,b)=>a.due_date.localeCompare(b.due_date));
}
