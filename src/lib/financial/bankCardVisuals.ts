/** FIN-UX14.1: chart data is presentation-only. Never infers bank reconciliation. */
export type BankPositionVisual={id:string;observed_on:string;observed_balance:string;recorded_at?:string|null};
export const finiteBankNumber=(raw:string|null|undefined):number|null=>{
 if(raw===null||raw===undefined||raw.trim()==='')return null;
 const value=Number(raw);
 return Number.isFinite(value)?value:null;
};
export function bankHistoryVisual(history:readonly BankPositionVisual[]|null|undefined){
 return (history??[])
  .filter(point=>/^\d{4}-\d{2}-\d{2}$/.test(point.observed_on)&&finiteBankNumber(point.observed_balance)!==null)
  .sort((a,b)=>a.observed_on.localeCompare(b.observed_on)||(a.recorded_at??'').localeCompare(b.recorded_at??'')||a.id.localeCompare(b.id))
  .slice(-6).map(point=>({id:point.id,day:point.observed_on,value:finiteBankNumber(point.observed_balance)!}));
}
/** Evenly spaced observations, NOT a time-scaled series. Returns null for insufficient history. */
export function bankSparkline(history:readonly BankPositionVisual[]|null|undefined){
 const observations=bankHistoryVisual(history);
 if(observations.length<2)return null;
 const values=observations.map(p=>p.value);
 const min=Math.min(...values),max=Math.max(...values),span=max-min;
 const points=observations.map((p,i)=>({
   ...p,
   x:8+i*144/(observations.length-1),
   y:span===0?25:5+(max-p.value)/span*40
 }));
 return {points,line:points.map(p=>p.x.toFixed(2)+','+p.y.toFixed(2)).join(' '),min,max};
}
export function bankMagnitudeBars(
 current:string|null,bank:string|null,internalAtDate:string|null,isComparable:boolean
){
 const first=isComparable?bank:current;
 const second=isComparable?internalAtDate:bank;
 const a=finiteBankNumber(first),b=finiteBankNumber(second);
 const scale=Math.max(Math.abs(a??0),Math.abs(b??0),0);
 const pct=(v:number|null)=>v===null||scale===0?0:Math.abs(v)/scale*100;
 return {
  mode:isComparable?'same-day' as const:'illustrative' as const,
  bars:[
   {key:'first',label:isComparable?'Banco · mesma data':'Registrado atual',raw:first,value:a,width:pct(a)},
   {key:'second',label:isComparable?'Core · mesma data':'Banco · última posição',raw:second,value:b,width:pct(b)}
  ]
 };
}
