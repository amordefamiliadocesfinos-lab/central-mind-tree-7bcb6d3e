import {useQuery} from '@tanstack/react-query';
import {supabase} from '@/integrations/supabase/client';
import {financialMonth} from '@/lib/economic-engine/b4Dispatch';
import {monthlyCapital,normalizeCapitalPolicy,type CapitalDay,type CapitalPolicy} from '@/lib/economic-engine/b9Monthly';
const db=supabase as any;
export type IntermediateReference={reason:string;factId?:string;occurredAt?:string;outputQty?:number;readyQuantity?:number;referenceYield?:number;yieldBasis?:string;unit?:string;unitCost?:number;materialLines?:number;documentaryLines?:number;laborUnmeasuredBatches?:number;componentId?:string;componentName?:string|null;variantId?:string|null;variantName?:string|null;quantity?:number;dependencies?:IntermediateReference[]};
type Detail={key:string;name:string;variant:string|null;location:string|null;kind:string;quantity:number|null;unit:string|null;source:string;purchaseId:string|null;unitCost:number|null;value:number|null;productionFactId?:string|null;productionOccurredAt?:string|null;productionReason?:string|null;productionDocumentaryLines?:number|null;productionMaterialLines?:number|null;productionLegacyUnit?:boolean;productionLaborUnmeasuredBatches?:number;productionIntermediateReferences?:IntermediateReference[]};
type Result={today:string;scheduled:boolean;rules:{id:string;version:string;parameters:unknown}[];days:CapitalDay[];latestDetail:Detail[]|null};
export async function readCapitalMonthly(month:string,signal?:AbortSignal){
 const period=financialMonth(month+'-01');if(!period)throw Error('Mês inválido.');
 const r=await db.rpc('ope_b9_read_month',{p_month:period.start}).abortSignal(signal);if(r.error||!r.data)throw Error(r.error?.message??'Fonte de capital indisponível.');
 const data=r.data as Result;
 if(!Array.isArray(data.rules)||!Array.isArray(data.days))throw Error('Resposta de capital inválida.');
 const rule=data.rules.length===1?data.rules[0]:null;
 const policy=rule?normalizeCapitalPolicy(rule.parameters):null;
 if(rule&&!policy)throw Error('Política de capital inválida.');
 return {...data,rule,policy,report:monthlyCapital(data.days,policy,period,data.today)};
}
export function useCapitalMonthly(month:string,enabled=true){
 return useQuery({queryKey:['capital-monthly',month],queryFn:({signal})=>readCapitalMonthly(month,signal),enabled:enabled&&/^\d{4}-(0[1-9]|1[0-2])$/.test(month),staleTime:60_000});
}
export async function saveCapitalPolicy(p:CapitalPolicy){
 if(!normalizeCapitalPolicy(p))throw Error('Parâmetros de capital inválidos.');
 const {error}=await db.rpc('ope_b9_set_policy',{p_monthly_rate:p.monthlyRatePercent,p_operating_reserve:p.operatingReserve});if(error)throw Error(error.message);
}
