import type {CashMovementRow} from './realizedCash';
type Row=CashMovementRow & {entry:NonNullable<CashMovementRow['entry']>};
export function analyzeStrategicMovements(rows:Row[],grain:'day'|'month'){
 const ids=new Set<string>();const periods=new Map<string,Row[]>();const channels=new Map<string,Row[]>();
 for(const r of rows){
  if(ids.has(r.id))throw Error('Movimento duplicado');ids.add(r.id);
  const key=r.movement_date.slice(0,grain==='month'?7:10);
  periods.set(key,[...(periods.get(key)||[]),r]);
  const channel=r.entry.sales_channel||'Sem canal informado';
  const account=r.entry.marketplace_account||'Sem conta comercial informada';
  const group=JSON.stringify([channel,account]);channels.set(group,[...(channels.get(group)||[]),r]);
 }
 const summarize=(group:Row[])=>{
  let incoming=0,outgoing=0;
  for(const r of group){const n=Number(r.value);if(!Number.isFinite(n)||n<0)throw Error('Valor inválido');if(r.entry.type==='receber')incoming+=n;else outgoing+=n;}
  return {incoming,outgoing,net:incoming-outgoing,rows:group};
 };
 return {periods:[...periods].sort(([a],[b])=>a.localeCompare(b)).map(([label,group])=>({label,...summarize(group)})),channels:[...channels].map(([key,group])=>({key,label:(JSON.parse(key) as string[]).join(' · '),...summarize(group)})).sort((a,b)=>b.incoming-a.incoming),missingChannel:rows.filter(r=>r.entry.type==='receber'&&!r.entry.sales_channel).length,missingAccount:rows.filter(r=>!r.account_id).length};
}
