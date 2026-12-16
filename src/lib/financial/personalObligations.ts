import {strategicPosition,type PositionEntry} from './strategicPosition.ts';
export type Direction='pagar'|'receber';
export type ObligationRow=PositionEntry&{context_id:string;description:string;category_id:string|null;lifecycle_status:string};
export type ManualInput={type:Direction;description:string;value:string;due:string;account:string|null;category:string|null};
export function manualObligationArgs(input:ManualInput){
 const description=input.description.trim(),value=input.value.trim().replace(',','.');
 if(!['pagar','receber'].includes(input.type)||!description||description.length>500||!/^\d{1,12}(\.\d{1,2})?$/.test(value)||Number(value)<=0||!/^\d{4}-\d{2}-\d{2}$/.test(input.due))throw Error('Confira descrição, valor e vencimento.');
 return {p_type:input.type,p_description:description,p_value:value,p_due:input.due,p_account:input.account,p_category:input.category};
}
type RpcClient={rpc:(name:string,args:Record<string,unknown>)=>PromiseLike<{data:any;error:unknown}>};
export async function submitManualObligation(client:RpcClient,contextId:string,requestId:string,input:ManualInput){
 const {data,error}=await client.rpc('fin_mc_record_manual_obligation_v1',{...manualObligationArgs(input),p_context:contextId,p_request:requestId});
 if(error)throw error;
 if(data?.context_id!==contextId||typeof data?.entry_id!=='string'||!data.entry_id||typeof data?.replayed!=='boolean')throw Error('Recibo não confirmado. Confira antes de repetir.');
 return {id:data.entry_id as string,replayed:data.replayed as boolean};
}
export function summarizeObligations(rows:readonly ObligationRow[],contextId:string,type:Direction,today:string){
 if(rows.some(r=>r.context_id!==contextId||r.type!==type||r.lifecycle_status!=='active'||typeof r.description!=='string'))throw Error('Lançamentos fora do contexto.');
 const position=strategicPosition([], [...rows],today);
 const open=new Map(position.openDetails.map(r=>[r.id,r]));
 return {remaining:type==='pagar'?position.payable:position.receivable,rows:rows.map(r=>({ ...r,remaining:open.get(r.id)?.remaining??0,status:open.has(r.id)?(r.due_date<today?'Vencido':'Em aberto'):'Liquidado'}))};
}
