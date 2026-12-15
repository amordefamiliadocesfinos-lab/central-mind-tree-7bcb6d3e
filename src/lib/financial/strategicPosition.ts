// Current registered position, not bank-confirmed or historical balance.
export type PositionAccount={id:string;name?:string;type:string;current_balance:number|string;is_active:boolean};
export type PositionEntry={id:string;type:string;value:number|string;value_paid:number|string;value_supplier_credit?:number|string|null;value_historical_settlement?:number|string|null;due_date:string;account_id?:string|null};
type Bucket='overdue'|'today'|'future';
type Direction='pagar'|'receber';
type OpenDetail={id:string;type:Direction;bucket:Bucket;dueDate:string;accountKey:string;remaining:number;exactRemaining:string};
export function strategicPosition(accounts:PositionAccount[],entries:PositionEntry[],today:string){
 const active=accounts.filter(a=>a.is_active);
 const decimal=(v:number|string)=>{
  if(typeof v!=='number'&&typeof v!=='string')throw Error('Valor ausente.');
  const s=String(v);
  if(!/^-?\d+(\.\d+)?$/.test(s))throw Error('Valor inválido.');
  return s;
 };
 const raw=[...active.map(a=>decimal(a.current_balance)),...entries.flatMap(e=>[decimal(e.value),decimal(e.value_paid),decimal(e.value_supplier_credit??0),decimal(e.value_historical_settlement??0)])];
 const scale=raw.reduce((n,s)=>Math.max(n,(s.split('.')[1]||'').length),2),factor=10n**BigInt(scale);
 const units=(v:number|string)=>{
  const s=decimal(v),negative=s.startsWith('-'),[w,f='']=(negative?s.slice(1):s).split('.');
  return (negative?-1n:1n)*(BigInt(w)*factor+BigInt(f.padEnd(scale,'0')));
 };
 const amount=(n:bigint)=>{const v=Number(n)/Number(factor);if(!Number.isFinite(v))throw Error('Valor fora da faixa de exibição.');return v;};
 const ids=new Set<string>();let cash=0n,card=0n,positiveCash=0n,negativeCash=0n;
 const accountDetails:{id:string;name:string;type:string;balance:number}[]=[];
 for(const a of accounts){
  if(!a.id||ids.has(a.id))throw Error('Conta duplicada ou inválida.');ids.add(a.id);if(!a.is_active)continue;
  const v=units(a.current_balance);
  if(a.type==='banco'||a.type==='caixa'){cash+=v;if(v>=0n)positiveCash+=v;else negativeCash-=v;}
  else if(a.type==='cartao')card+=v;else throw Error('Tipo de conta desconhecido.');
  accountDetails.push({id:a.id,name:a.name||'Conta sem nome',type:a.type,balance:amount(v)});
 }
 const accountById=new Map(accountDetails.map(a=>[a.id,a]));
 const openDetails:OpenDetail[]=[];
 const groups=new Map<string,{key:string;name:string;kind:string;payable:bigint;receivable:bigint;duePayable:bigint;dueReceivable:bigint;count:number}>();
 const exact=(n:bigint)=>{const digits=n.toString().padStart(scale+1,'0');return digits.slice(0,-scale)+'.'+digits.slice(-scale);};
 ids.clear();
 const empty=()=>({count:0,value:0n});
 const buckets={pagar:{overdue:empty(),today:empty(),future:empty()},receber:{overdue:empty(),today:empty(),future:empty()}};
 for(const e of entries){
  if(!e.id||ids.has(e.id))throw Error('Obrigação duplicada ou inválida.');ids.add(e.id);
  if((e.type!=='pagar'&&e.type!=='receber')||!/^\d{4}-\d{2}-\d{2}$/.test(e.due_date))throw Error('Obrigação inválida.');
  const v=units(e.value),p=units(e.value_paid)+units(e.value_supplier_credit??0)+units(e.value_historical_settlement??0);if(v<0n||p<0n)throw Error('Obrigação inválida.');
  const r=v-p;if(r<=0n)continue;
  const key:Bucket=e.due_date<today?'overdue':e.due_date===today?'today':'future';
  const group=buckets[e.type][key];group.count++;group.value+=r;
  const account=e.account_id?accountById.get(e.account_id):undefined;
  const accountKey=e.account_id?'account:'+e.account_id:'unassigned';
  const g=groups.get(accountKey)??{key:accountKey,name:account?.name??(e.account_id?'Conta vinculada não ativa/visível':'Sem conta financeira vinculada'),kind:account?.type??(e.account_id?'unknown':'unassigned'),payable:0n,receivable:0n,duePayable:0n,dueReceivable:0n,count:0};
  g.count++;if(e.type==='pagar'){g.payable+=r;if(key!=='future')g.duePayable+=r;}else{g.receivable+=r;if(key!=='future')g.dueReceivable+=r;}groups.set(accountKey,g);
  openDetails.push({id:e.id,type:e.type,bucket:key,dueDate:e.due_date,accountKey,remaining:amount(r),exactRemaining:exact(r)});
 }
 const summarize=(g:typeof buckets.pagar)=>({overdue:{count:g.overdue.count,value:amount(g.overdue.value)},today:{count:g.today.count,value:amount(g.today.value)},future:{count:g.future.count,value:amount(g.future.value)}});
 const duePayable=buckets.pagar.overdue.value+buckets.pagar.today.value,dueReceivable=buckets.receber.overdue.value+buckets.receber.today.value;
 const payable=duePayable+buckets.pagar.future.value,receivable=dueReceivable+buckets.receber.future.value;
 const identifiedResources=positiveCash+receivable,partialNet=cash+receivable-payable;
 const cashAccountCount=accountDetails.filter(a=>a.type!=='cartao').length;
 const obligationGroups=[...groups.values()].map(g=>({...g,payable:amount(g.payable),receivable:amount(g.receivable),duePayable:amount(g.duePayable),dueReceivable:amount(g.dueReceivable)})).sort((a,b)=>b.payable-a.payable||b.receivable-a.receivable||a.key.localeCompare(b.key));
 openDetails.sort((a,b)=>a.dueDate.localeCompare(b.dueDate)||a.id.localeCompare(b.id));
 return {openDetails,obligationGroups,cash:amount(cash),card:amount(card),payable:amount(payable),receivable:amount(receivable),duePayable:amount(duePayable),dueReceivable:amount(dueReceivable),coverage:duePayable>0n&&cashAccountCount>0?amount(cash)/amount(duePayable):null,afterDue:amount(cash-duePayable),positiveCash:amount(positiveCash),negativeCash:amount(negativeCash),overduePayable:amount(buckets.pagar.overdue.value),todayPayable:amount(buckets.pagar.today.value),futurePayable:amount(buckets.pagar.future.value),identifiedResources:amount(identifiedResources),partialNet:amount(partialNet),commitment:identifiedResources>0n?amount(payable)/amount(identifiedResources):null,accountDetails,cashAccountCount,aging:{pagar:summarize(buckets.pagar),receber:summarize(buckets.receber)}};
}
