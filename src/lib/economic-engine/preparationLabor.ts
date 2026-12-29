// Management reference, never a second payroll expense or individual attribution.
export type LaborPolicy={mode:'unset'}|{mode:'salary';contactId:string;monthlyMinutes:number}|{mode:'service';hourlyCents:number};
export type LaborForecast={id:string;name:string;cents:number|null};
export type LaborObservation={id:string;orderId:string;reference:string;channel:string;observedAt:string;seconds:number|null};
export const validLaborPolicy=(p:unknown):p is LaborPolicy=>{
 if(!p||typeof p!=='object')return false;
 const v=p as LaborPolicy;
 return v.mode==='unset'||(v.mode==='salary'&&typeof v.contactId==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v.contactId)&&Number.isSafeInteger(v.monthlyMinutes)&&v.monthlyMinutes>0&&v.monthlyMinutes<=44640)
 ||(v.mode==='service'&&Number.isSafeInteger(v.hourlyCents)&&v.hourlyCents>0&&v.hourlyCents<=100000000);
};
export function laborReference(policy:LaborPolicy|null,forecast:LaborForecast[],observations:LaborObservation[]){
 if(policy!==null&&!validLaborPolicy(policy))throw Error('Política inválida.');
 if(new Set(observations.map(r=>r.orderId)).size!==observations.length||new Set(observations.map(r=>r.id)).size!==observations.length||observations.some(r=>!r.id||!r.orderId))throw Error('Observações duplicadas.');
 const salary=policy?.mode==='salary'?forecast.filter(f=>f.id===policy.contactId):[];
 const salaryCents=salary.length===1&&salary[0].cents!==null&&Number.isSafeInteger(salary[0].cents)&&salary[0].cents>0?salary[0].cents:null;
 const numerator=policy?.mode==='service'?policy.hourlyCents:salaryCents;
 const denominator=policy?.mode==='salary'?policy.monthlyMinutes*60:3600;
 const rate=numerator!==null?numerator*3600/denominator:null;
 const rows=observations.map(r=>{
  const measured=r.seconds!==null&&Number.isSafeInteger(r.seconds)&&r.seconds>0;
  let cents:number|null=null;
  if(measured&&numerator!==null){
   const d=BigInt(denominator),n=BigInt(numerator)*BigInt(r.seconds!);
   const rounded=(n+d/2n)/d;
   if(rounded<=BigInt(Number.MAX_SAFE_INTEGER))cents=Number(rounded);
  }
  return {...r,measured,cents};
 });
 const measured=rows.filter(r=>r.measured),valued=rows.filter(r=>r.cents!==null);
 const totalSeconds=measured.reduce((s,r)=>s+r.seconds!,0),subtotal=valued.reduce((s,r)=>s+r.cents!,0);
 if(!Number.isSafeInteger(totalSeconds)||!Number.isSafeInteger(subtotal))throw Error('Subtotal inválido.');
 return {rows,salary:salary.length===1?salary[0]:null,rateCents:rate,measured:measured.length,valued:valued.length,totalSeconds,subtotal:valued.length?subtotal:null,
  averageCents:valued.length?subtotal/valued.length:null,aboveCapacity:policy?.mode==='salary'&&totalSeconds>denominator};
}
