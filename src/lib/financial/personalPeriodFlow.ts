// Cash movement totals are distinct from nominal obligations by competence.
export type CashMovement = {id:string;context_id:string;movement_date:string;value:string|number;entry:{context_id:string;type:string;description:string}|null;account:{context_id:string;type:string;name:string}|null};
export function summarizePersonalCash(rows:readonly CashMovement[],contextId:string,from:string,to:string){
 let incoming=0n,outgoing=0n;const seen=new Set<string>();
 const movements: {id:string;date:string;description:string;account:string;signed:number}[]=[];
 for(const r of rows){
  if(!r.id||seen.has(r.id)||r.context_id!==contextId||r.entry?.context_id!==contextId||r.account?.context_id!==contextId||!/^\d{4}-\d{2}-\d{2}$/.test(r.movement_date)||r.movement_date<from||r.movement_date>to)throw Error('Movimento financeiro não confirmado.');
  seen.add(r.id);
  if(!['banco','caixa','cartao'].includes(r.account.type)||!['receber','pagar'].includes(r.entry.type))throw Error('Tipo financeiro desconhecido.');
  if(r.account.type==='cartao')continue;
  const value=String(r.value);
  if(!/^\d+(\.\d+)?$/.test(value))throw Error('Valor financeiro inválido.');
  const [whole,fraction='']=value.split('.');
  if(/[^0]/.test(fraction.slice(2)))throw Error('Movimento sem precisão em centavos.');
  const cents=BigInt(whole)*100n+BigInt(fraction.slice(0,2).padEnd(2,'0'));
  if(cents<=0n||cents>BigInt(Number.MAX_SAFE_INTEGER))throw Error('Valor financeiro inválido.');
  const credit=r.entry.type==='receber';
  if(credit)incoming+=cents;else outgoing+=cents;
  movements.push({id:r.id,date:r.movement_date,description:r.entry.description,account:r.account.name,signed:Number(credit?cents:-cents)});
 }
 if(incoming>BigInt(Number.MAX_SAFE_INTEGER)||outgoing>BigInt(Number.MAX_SAFE_INTEGER))throw Error('Total financeiro fora da precisão.');
 return {incoming:Number(incoming),outgoing:Number(outgoing),net:Number(incoming-outgoing),movements:movements.sort((a,b)=>b.date.localeCompare(a.date)||a.id.localeCompare(b.id))};
}
export function validatePersonalEconomicTotals(data:unknown,contextId:string,from:string,to:string){
 const d=data as {contract?:string;context_id?:string;from?:string;to?:string;income?:string;expense?:string;count?:number}|null;
 if(!d||d.contract!=='fin-mc-economic-competence-v1'||d.context_id!==contextId||d.from!==from||d.to!==to||!Number.isSafeInteger(d.count)||d.count!<0)throw Error('Totais nominais não confirmados.');
 const amount=(v:unknown)=>{if(typeof v!=='string'||!/^\d+(\.\d+)?$/.test(v)||!Number.isFinite(Number(v)))throw Error('Total nominal inválido.');return Number(v);};
 return {income:amount(d.income),expense:amount(d.expense),count:d.count!};
}

/** Display aggregation only, over the already validated realized cash rows. */
export function groupPersonalCash(rows:ReadonlyArray<{id:string;date:string;signed:number}>,grain:'day'|'month'){
 const groups=new Map<string,{incoming:number;outgoing:number;net:number;count:number}>();
 const seen=new Set<string>();
 for(const row of rows){
  if(seen.has(row.id)||!Number.isSafeInteger(row.signed)||!/^\d{4}-\d{2}-\d{2}$/.test(row.date))throw Error('Movimento inválido para análise.');
  seen.add(row.id);
  const key=grain==='month'?row.date.slice(0,7):row.date;
  const g=groups.get(key)??{incoming:0,outgoing:0,net:0,count:0};
  if(row.signed>0)g.incoming+=row.signed;else g.outgoing-=row.signed;
  g.net=g.incoming-g.outgoing;g.count++;
  if(![g.incoming,g.outgoing,g.net].every(Number.isSafeInteger))throw Error('Total fora da precisão.');
  groups.set(key,g);
 }
 return [...groups.entries()].sort(([a],[b])=>a.localeCompare(b)).map(([key,g])=>({key,...g,incoming:g.incoming/100,outgoing:g.outgoing/100,net:g.net/100}));
}
