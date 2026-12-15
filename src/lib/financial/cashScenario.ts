import type {ProjectionEntry} from './cashProjection';

export type ScenarioEvent={id:string;type:'receber'|'pagar';description:string;amount:string;date:string};
export type ReceiptRecovery={entryId:string;date:string};
export type Scenario={receiptDelay:number;events:ScenarioEvent[];recoveries?:ReceiptRecovery[]};

function date(value:string){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(value))throw Error('Data inválida no cenário.');
 const d=new Date(value+'T00:00:00Z');
 if(!Number.isFinite(d.getTime())||d.toISOString().slice(0,10)!==value)throw Error('Data inválida no cenário.');
 return d;
}
function shifted(value:string,days:number){
 const d=date(value);d.setUTCDate(d.getUTCDate()+days);return d.toISOString().slice(0,10);
}

// Pure transform of inputs to the existing projection; no financial writer or persistence.
export function scenarioEntries(entries:ProjectionEntry[],today:string,scenario:Scenario):ProjectionEntry[]{
 date(today);
 if(!Number.isInteger(scenario.receiptDelay)||scenario.receiptDelay<0||scenario.receiptDelay>90)throw Error('Atraso deve ser de 0 a 90 dias inteiros.');
 const ids=new Set(entries.map(e=>e.id));
 if(ids.size!==entries.length)throw Error('Obrigação duplicada na base.');
 const recoveryDates=new Map<string,string>();
 const byId=new Map(entries.map(e=>[e.id,e]));
 for(const recovery of scenario.recoveries??[]){
   const e=byId.get(recovery.entryId);
   date(recovery.date);
   if(!e||e.type!=='receber'||e.due_date>=today||recovery.date<today||recoveryDates.has(recovery.entryId))throw Error('Recuperação exige um recebível vencido identificado, uma data futura ou atual e uma única hipótese por obrigação.');
   recoveryDates.set(recovery.entryId,recovery.date);
 }
 const result=entries.map(e=>{
   const recovery=recoveryDates.get(e.id);
   // A recovery replaces the assumed date of this existing receivable only.
   // It must not also pass through the generic delay or create a second entry.
   if(recovery)return {...e,due_date:recovery};
   if(e.type!=='receber'||e.due_date<today||scenario.receiptDelay===0)return {...e};
   // Existing overdue receipts remain excluded; never assume collection.
   return {...e,due_date:shifted(e.due_date,scenario.receiptDelay)};
 });
 for(const event of scenario.events){
   const id='scenario:'+event.id;
   if(!event.id||ids.has(id))throw Error('Evento de cenário duplicado.');
   ids.add(id);
   date(event.date);
   if(event.date<today)throw Error('Evento hipotético não pode anteceder a data-base.');
   if(!['receber','pagar'].includes(event.type)||!/^\d{1,12}(\.\d{1,2})?$/.test(event.amount)||Number(event.amount)<=0)throw Error('Informe valor positivo com até duas casas decimais.');
   if(!event.description.trim())throw Error('Identifique o evento hipotético.');
   result.push({id,type:event.type,description:'Hipótese: '+event.description.trim(),value:event.amount,value_paid:0,due_date:event.date});
 }
 return result;
}
