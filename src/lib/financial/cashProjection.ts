import type {PositionAccount,PositionEntry} from './strategicPosition';

export type ProjectionEntry=PositionEntry & {description?:string;order_id?:string|null;purchase_order_id?:string|null;contact_id?:string|null;production_origin?:{closing_id:string}|null};
const decimal=(v:number|string)=>{
  if(typeof v!=='number'&&typeof v!=='string')throw Error('Valor ausente na projeção.');
  const s=String(v);
  if(!/^-?\d+(\.\d+)?$/.test(s))throw Error('Valor inválido na projeção.');
  return s;
};
function day(value:string){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(value))throw Error('Data inválida na projeção.');
  const d=new Date(value+'T00:00:00Z');
  if(!Number.isFinite(d.getTime())||d.toISOString().slice(0,10)!==value)throw Error('Data inválida na projeção.');
  return d;
}
const addDays=(value:string,n:number)=>{const d=day(value);d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);};

// Forecast of registered open obligations, not revenue, bank confirmation or accounting NCG.
export function projectCash(accounts:PositionAccount[],entries:ProjectionEntry[],today:string,horizon:30|60|90){
  day(today);
  if(![30,60,90].includes(horizon))throw Error('Horizonte inválido.');
  const end=addDays(today,horizon);
  const active=accounts.filter(a=>a.is_active);
  const raw=[...active.map(a=>decimal(a.current_balance)),...entries.flatMap(e=>[decimal(e.value),decimal(e.value_paid),decimal(e.value_supplier_credit??0),decimal(e.value_historical_settlement??0)])];
  const scale=Math.max(2,...raw.map(v=>(v.split('.')[1]||'').length));
  const factor=10n**BigInt(scale);
  const units=(value:number|string)=>{
    const s=decimal(value),negative=s.startsWith('-');
    const [w,f='']=(negative?s.slice(1):s).split('.');
    return (negative?-1n:1n)*(BigInt(w)*factor+BigInt(f.padEnd(scale,'0')));
  };
  const amount=(v:bigint)=>Number(v)/Number(factor);
  const ids=new Set<string>();
  let opening=0n;
  for(const a of active){
    if(ids.has(a.id))throw Error('Conta duplicada.');ids.add(a.id);
    if(a.type==='caixa'||a.type==='banco')opening+=units(a.current_balance);
    else if(a.type!=='cartao')throw Error('Tipo de conta desconhecido.');
  }
  ids.clear();
  type Event={id:string;description?:string;type:string;originalDue:string;amount:number};
  const byDay=new Map<string,{incoming:bigint;outgoing:bigint;events:Event[]}>();
  let overdueReceivables=0n,overduePayables=0n,beyondIncoming=0n,beyondOutgoing=0n,overdueReceiptCount=0;
  const overdueReceiptEvents:Event[]=[];
  const activeById=new Map(active.map(a=>[a.id,a]));
  const accountEvidence=new Map<string,{direction:'pagar'|'receber';kind:'unassigned'|'unavailable'|'card'|'cash';count:number;value:bigint}>();
  for(const e of entries){
    if(ids.has(e.id))throw Error('Obrigação duplicada.');ids.add(e.id);
    if(!['pagar','receber'].includes(e.type))throw Error('Tipo de obrigação inválido.');
    const v=units(e.value),p=units(e.value_paid)+units(e.value_supplier_credit??0)+units(e.value_historical_settlement??0);
    if(v<0n||p<0n)throw Error('Obrigação inválida.');
    const remaining=v-p;
    if(remaining<=0n)continue;
    day(e.due_date);
    const event={id:e.id,description:e.description,type:e.type,originalDue:e.due_date,amount:amount(remaining)};
    if(e.due_date<today&&e.type==='receber'){overdueReceivables+=remaining;overdueReceiptCount++;overdueReceiptEvents.push(event);continue;}
    if(e.due_date>end){if(e.type==='receber')beyondIncoming+=remaining;else beyondOutgoing+=remaining;continue;}
    const account=e.account_id?activeById.get(e.account_id):undefined;
    const kind=!e.account_id?'unassigned':!account?'unavailable':account.type==='cartao'?'card':'cash';
    const direction=e.type as 'pagar'|'receber';
    const evidenceKey=direction+':'+kind;
    const evidence=accountEvidence.get(evidenceKey)??{direction,kind,count:0,value:0n};evidence.count++;evidence.value+=remaining;accountEvidence.set(evidenceKey,evidence);
    if(e.due_date<today)overduePayables+=remaining;
    const date=e.due_date<today?today:e.due_date;
    const group=byDay.get(date)??{incoming:0n,outgoing:0n,events:[]};
    if(e.type==='receber')group.incoming+=remaining;else group.outgoing+=remaining;
    group.events.push(event);byDay.set(date,group);
  }
  let balance=opening,min=opening,firstShortfall:string|null=opening<0n?today:null,totalIn=0n,totalOut=0n;
  const days=[];
  for(let i=0;i<=horizon;i++){
    const date=addDays(today,i),group=byDay.get(date)??{incoming:0n,outgoing:0n,events:[]};
    totalIn+=group.incoming;totalOut+=group.outgoing;balance+=group.incoming-group.outgoing;
    if(balance<min)min=balance;
    if(balance<0n&&!firstShortfall)firstShortfall=date;
    days.push({date,incoming:amount(group.incoming),outgoing:amount(group.outgoing),balance:amount(balance),events:group.events});
  }
  const accountCoverage=[...accountEvidence.values()].map(e=>({...e,value:amount(e.value)}));
  return {accountCoverage,today,end,opening:amount(opening),closing:amount(balance),incoming:amount(totalIn),outgoing:amount(totalOut),minimum:amount(min),peakFundingGap:amount(min<0n?-min:0n),firstShortfall,overdueReceivables:amount(overdueReceivables),overdueReceiptCount,overdueReceiptEvents,overduePayables:amount(overduePayables),beyondIncoming:amount(beyondIncoming),beyondOutgoing:amount(beyondOutgoing),cashAccountCount:active.filter(a=>a.type==='caixa'||a.type==='banco').length,days};
}

// Stress test: no future receipts collected in the selected horizon.
// Keep every registered payable; no obligation is changed or rescheduled.
export function projectCashResilience(accounts:PositionAccount[],entries:ProjectionEntry[],today:string){
 return ([30,60,90] as const).map(horizon=>{
  const base=projectCash(accounts,entries,today,horizon);
  const stress=projectCash(accounts,entries.filter(e=>e.type==='pagar'),today,horizon);
  return {horizon,base,stress};
 });
}
