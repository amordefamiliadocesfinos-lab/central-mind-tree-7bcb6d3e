// Read-only OFX credit card review. Purchases are obligations, never cash movements.
export type CardLine={id:string;date:string;description:string;type:'entrada'|'saida';value:number;externalId?:string};
export type CardEntry={id:string;import_hash:string|null;account_id:string|null;type:string;value:string|number;value_paid:string|number;due_date:string;import_transaction_date?:string|null;payment_date:string|null;lifecycle_status:string;import_source:string|null;is_conciliated:boolean|null};
export type CardPaymentGroup={date:string;accountName:string;count:number;cents:number};
const cents=(n:number|string)=>{const s=String(n);if(!/^-?\d+(?:\.\d{1,2})?$/.test(s))return null;const [a,b='']=s.replace(/^-/,'').split('.');const v=Number(a)*100+Number(b.padEnd(2,'0'));return Number.isSafeInteger(v)?(s.startsWith('-')?-v:v):null;};
export function readCardOfxHeader(text:string){
 const isCard=/<CCSTMTRS>/i.test(text);
 const tag=(name:string)=>text.match(new RegExp('<'+name+'>([^<\\r\\n]+)','i'))?.[1]?.trim();
 const balance=text.match(/<LEDGERBAL>[\s\S]*?<BALAMT>([^<\r\n]+)/i)?.[1]?.trim();
 const date=(s?:string)=>s&&/^\d{8}/.test(s)?s.slice(0,4)+'-'+s.slice(4,6)+'-'+s.slice(6,8):null;
 return {isCard,currency:tag('CURDEF')??null,start:date(tag('DTSTART')),end:date(tag('DTEND')),balanceCents:balance==null?null:cents(balance)};
}
export function reviewCardStatement(lines:readonly (CardLine&{hash:string})[],entries:readonly CardEntry[],accountId:string,header:ReturnType<typeof readCardOfxHeader>,groups:readonly CardPaymentGroup[]){
 const freq=new Map<string,number>();for(const l of lines)freq.set(l.hash,(freq.get(l.hash)||0)+1);
 const rows=lines.map(l=>{
 const amount=cents(l.value);const matched=entries.filter(e=>e.import_hash===l.hash);
 const e=matched.length===1?matched[0]:null;
 const isPayment=l.type==='entrada'&&/pagamento (recebido|de fatura|da fatura)|pagamento fatura/i.test(l.description);
 const group=isPayment?groups.filter(g=>g.date===l.date):[];
 const status=amount===null||amount<=0||!l.date?'invalid':l.type==='entrada'?(isPayment?'payment':'credit'):freq.get(l.hash)!>1?'review':!matched.length?'not_found':e&&e.account_id===accountId&&e.type==='pagar'&&e.lifecycle_status==='active'&&e.import_source==='extrato_cartao'&&cents(e.value)===amount&&(e.import_transaction_date??e.due_date)===l.date?'found':'review';
 return {...l,amount,status,paid:status==='found'&&e?cents(e.value_paid):null,dueDate:status==='found'?e?.due_date:null,paymentDate:status==='found'?e?.payment_date:null,conciliated:status==='found'?e?.is_conciliated:null,groups:group,delta:group.length===1&&amount!==null?group[0].cents-amount:null};
 });
 const debitRows=rows.filter(r=>r.type==='saida');
 const debitCents=debitRows.every(r=>r.amount!==null)?debitRows.reduce((n,r)=>n+(r.amount??0),0):null;
 const found=rows.filter(r=>r.status==='found');
 return {header,rows,debitCents,found:found.length,foundCents:found.reduce((n,r)=>n+(r.amount??0),0),debitCount:debitRows.length,
 paidCount:found.filter(r=>r.paid===r.amount).length,conciliatedCount:found.filter(r=>r.conciliated===true).length,
 balanceDifference:header.balanceCents!==null&&header.balanceCents<=0&&debitCents!==null?Math.abs(header.balanceCents)-debitCents:null};
}

export type CardPurchaseDraft={hash:string;description:string;externalId:string;date:string;cents:number};
export type CardNearbyEntry={purchase_order_id?:string|null;import_hash:string|null;due_date:string;import_transaction_date?:string|null;value:string|number};
export function prepareCardPurchases(review:ReturnType<typeof reviewCardStatement>,nearby:readonly CardNearbyEntry[]){
 const candidates:CardPurchaseDraft[]=[];const needsReview:string[]=[];
 for(const r of review.rows){
  if(r.status!=='not_found')continue;
  const date=Date.parse(r.date+'T00:00:00Z');
  if(r.type!=='saida'||r.amount===null||r.amount<=0||!r.externalId?.trim()||!r.description.trim()||!Number.isFinite(date)||
     nearby.some(e=>e.import_hash!==r.hash&&cents(e.value)===r.amount&&(!!e.purchase_order_id||Math.abs(Date.parse((e.import_transaction_date??e.due_date)+'T00:00:00Z')-date)<=7*86400000))){
   needsReview.push(r.hash);continue;
  }
  candidates.push({hash:r.hash,description:r.description,externalId:r.externalId,date:r.date,cents:r.amount});
 }
 return {candidates,needsReview};
}

export type CardPaymentMovement={account_id:string|null;movement_date:string;value:string};
export type CardHistoricalAccount={id:string;name:string;type:string;is_active:boolean};
// Historical account identity is independent of eligibility for a new payment.
export function groupCardPayments(movements:readonly CardPaymentMovement[],accounts:readonly CardHistoricalAccount[]):CardPaymentGroup[]{
 const groups=new Map<string,CardPaymentGroup>();
 for(const m of movements){
  const a=accounts.find(a=>a.id===m.account_id);
  if(!a||!['caixa','banco'].includes(a.type))throw Error('Conta de pagamento não identificada.');
  const v=String(m.value);if(!/^\d+(?:\.\d{1,2})?$/.test(v))throw Error('Pagamento possui valor fora de centavos.');
  const amount=cents(v);
  if(amount===null||amount<=0)throw Error('Valor de pagamento inválido.');
  const key=JSON.stringify([m.movement_date,a.id]);
  let group=groups.get(key);
  if(!group){group={date:m.movement_date,accountName:a.name+(a.is_active?'':' (histórica/inativa)'),count:0,cents:0};groups.set(key,group);}
  group.count++;group.cents+=amount;
  if(!Number.isSafeInteger(group.cents))throw Error('Total de pagamento fora da precisão segura.');
 }
 return [...groups.values()];
}
