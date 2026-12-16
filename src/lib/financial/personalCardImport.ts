import {parseOfxRows,signedCents,type BankFact,type BankReview} from './personalBankImport.ts';
export type CardReview=BankReview&{kind:'purchase'|'payment'|'credit'|'review'};
export function parseCardPreview(text:string):CardReview[]{
 if((text.match(/<CCSTMTRS\b/gi)||[]).length!==1||/<STMTRS\b/i.test(text)||!/<CURDEF>\s*BRL(?:\s|<|$)/i.test(text))throw Error('Selecione um único extrato OFX de cartão em BRL.');
 const rows=parseOfxRows(text);
 if(!rows.length||rows.length>300||new Set(rows.map(r=>r.fact.external_id)).size!==rows.length||!Number.isSafeInteger(rows.reduce((a,r)=>a+r.cents,0)))throw Error('Lote de cartão inválido ou identidades repetidas.');
 return classifyCardRows(rows);
}
export function classifyCardRows(rows:readonly BankReview[]):CardReview[]{
 return rows.map(r=>{const d=r.fact.description.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();const payment=/\b(?:pagamento|pagto|pgto|quitacao)\b/.test(d);const review=/\b(?:estorno|reembolso|credito|ajuste|transferencia|resgate)\b/.test(d);return {...r,kind:payment?'payment':r.fact.type==='receber'?'credit':review?'review':'purchase'};});
}
export function cardPurchasePayload(rows:readonly CardReview[],due:string,categories:Readonly<Record<string,string>>):BankFact[]{
 if(!/^\d{4}-\d{2}-\d{2}$/.test(due)||!Number.isFinite(Date.parse(due+'T00:00:00Z'))||new Date(due+'T00:00:00Z').toISOString().slice(0,10)!==due||!rows.length||rows.some(r=>r.kind!=='purchase'||r.fact.type!=='pagar'||r.fact.movement_date>due||!categories[r.fact.external_id]))throw Error('Selecione compras, categoria e vencimento compatível.');
 return rows.map(r=>({...r.fact,due_date:due,category_id:categories[r.fact.external_id]}));
}
export type CardReceiptRow={entry_id:string;movement_id:null;hash:string;replayed:boolean};
export function validateCardReceipt(raw:unknown,context:string,account:string,count:number){
 const r=raw as {contract:string;context_id:string;account_id:string;kind:string;count:number;new_count:number;balance_before:unknown;balance_after:unknown;rows:CardReceiptRow[]};
 if(!r||r.contract!=='fin-mc-new-facts-v1'||r.context_id!==context||r.account_id!==account||r.kind!=='card'||r.count!==count||!Number.isInteger(r.new_count)||r.new_count<0||r.new_count>count||!Array.isArray(r.rows)||r.rows.length!==count||r.rows.some(x=>!x.entry_id||x.movement_id!==null||!/^[a-f0-9]{64}$/.test(x.hash)||typeof x.replayed!=='boolean')||new Set(r.rows.map(x=>x.entry_id)).size!==count||new Set(r.rows.map(x=>x.hash)).size!==count||r.rows.filter(x=>!x.replayed).length!==r.new_count||signedCents(r.balance_before)!==signedCents(r.balance_after))throw Error('Recibo de cartão inválido ou alteração indevida de saldo. Confira antes de repetir.');
 return {newCount:r.new_count,balance:signedCents(r.balance_after),rows:r.rows};
}
type Entry={id:string;context_id:string;account_id:string;type:string;description:string;value:unknown;due_date:string;import_transaction_date:string;category_id:string;import_hash:string;import_source:string;lifecycle_status:string};
export function verifyCardEntries(entries:readonly Entry[],receipt:ReturnType<typeof validateCardReceipt>,payload:readonly BankFact[],context:string,account:string){
 const byId=new Map(receipt.rows.map(r=>[r.entry_id,r.hash]));
 const key=(description:string,value:unknown,date:string,due:string,category:string)=>JSON.stringify([description,signedCents(value),date,due,category]);
 if(entries.length!==payload.length||new Set(entries.map(e=>e.id)).size!==entries.length||entries.some(e=>e.context_id!==context||e.account_id!==account||e.type!=='pagar'||e.lifecycle_status!=='active'||e.import_source!=='extrato_cartao'||byId.get(e.id)!==e.import_hash))throw Error('Compras gravadas não confirmadas no contexto.');
 const expected=payload.map(e=>key(e.description,e.value,e.movement_date,e.due_date,e.category_id!)).sort();
 const observed=entries.map(e=>key(e.description,e.value,e.import_transaction_date,e.due_date,e.category_id)).sort();
 if(expected.some((k,i)=>k!==observed[i]))throw Error('Compra registrada diverge da prévia. Confira antes de repetir.');
}
export function reviewOwnTransferPairs(from:string,to:string,outgoing:readonly BankReview[],incoming:readonly BankReview[]){
 if(!from||!to||from===to)throw Error('Selecione duas contas bancárias distintas do contexto.');
 const groups=new Map<string,{date:string;cents:number;out:BankReview[];in:BankReview[]}>();
 const add=(r:BankReview,side:'out'|'in')=>{if(r.review!=='transfer'||r.fact.type!==(side==='out'?'pagar':'receber'))return;const k=r.fact.movement_date+':'+r.cents;const g=groups.get(k)??{date:r.fact.movement_date,cents:r.cents,out:[],in:[]};g[side].push(r);groups.set(k,g);};
 outgoing.forEach(r=>add(r,'out'));incoming.forEach(r=>add(r,'in'));
 return [...groups.values()].filter(g=>g.out.length&&g.in.length).map(g=>({...g,unique:g.out.length===1&&g.in.length===1})).sort((a,b)=>a.date.localeCompare(b.date)||a.cents-b.cents);
}
