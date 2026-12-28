import {useQuery} from '@tanstack/react-query';
import {supabase} from '@/integrations/supabase/client';
import {scopeBusinessQuery} from '@/lib/financial/businessContext';
import {readFinancialPages} from '@/lib/financial/readFinancialPages';
import {financialMonth} from '@/lib/economic-engine/b4Dispatch';
import {allocateMonthlyStructure,classifyStructuralLoss,directRevenue,moneyCents,structuralExpensePool,salaryCostReference,includeSalaryInStructure,validateStructuralPolicy,B8_SALARY_CATEGORY,type MonthlyExpense,type StructuralCategory,type StructuralPolicy,type SalaryLink,type SalaryCostReference,type SalaryTerm,type RevenueOrder} from '@/lib/economic-engine/b8Monthly';
import {orderChannelEvidence,type ChannelEvidenceOrder,type ChannelSettlement} from '@/lib/financial/orderChannelEvidence';
const db=supabase as any;
type Rule={id:string;rule_version:string;parameters:unknown};
type Order=ChannelEvidenceOrder&{order_number:string|null;internal_order_number:string|null;sale_origin:string|null;payment_status:string|null;operational_status:string;status:string;deleted_at:string|null;marketplace_account:string|null};
type Item={id:string;order_id:string;quantity:unknown;commercial_quantity:unknown;unit_price:unknown};
type Linked={id:string;financial_entry_id:string};
type ExternalValue={id:string;merchandise_value:unknown;source_id:string|null};
const group=<T,>(rows:T[],get:(r:T)=>string)=>{const map=new Map<string,T[]>();for(const r of rows){const k=get(r);map.set(k,[...(map.get(k)??[]),r]);}return map;};
const distinct=(rows:(string|null|undefined)[])=>[...new Set(rows.filter((x):x is string=>!!x))];
export async function readStructuralMonthly(month:string,signal?:AbortSignal){
 const period=financialMonth(month+'-01');if(!period)throw Error('Mês inválido.');
 const all=<T extends {id:string}>(q:()=>any)=>readFinancialPages<T>((from,to)=>q().order('id').range(from,to).abortSignal(signal),signal);
 const byIds=async<T extends {id:string}>(ids:string[],q:(c:string[])=>any)=>{const result:T[]=[];for(let i=0;i<ids.length;i+=50)result.push(...await all<T>(()=>q(ids.slice(i,i+50))));return result;};
 const [rules,categories,orders]=await Promise.all([
  all<Rule>(()=>db.from('economic_rule_versions').select('id,rule_version,parameters',{count:'exact'}).eq('engine_key','ope-structural-allocation').eq('rule_key','monthly').eq('marketplace','all').eq('status','active').lte('effective_from',period.start).or('effective_to.is.null,effective_to.gte.'+period.start)),
  all<StructuralCategory>(()=>scopeBusinessQuery(db.from('financial_categories').select('id,name,is_active',{count:'exact'})).eq('type','pagar')),
  all<Order>(()=>db.from('orders').select('id,order_number,internal_order_number,channel,channel_account_id,marketplace_account,total_value,discount_amount,shipping_amount,sale_origin,payment_status,operational_status,status,deleted_at,marketplace_metadata',{count:'exact'}).is('deleted_at',null).neq('status','cancelado').gte('order_date',period.start).lt('order_date',period.end)),
 ]);
 const rule=rules.length===1&&validateStructuralPolicy(rules[0].parameters)?{...rules[0],parameters:rules[0].parameters}:null;
 if(!rule)return {rule:null,categories,report:null,pool:null,openOrders:0,excludedLoss:0};
 // Use explicit competence, plus entries with missing competence due this month
 // solely for review. A due date is never substituted for competence.
 const categoryIds=distinct([...rule.parameters.categoryIds,B8_SALARY_CATEGORY]);
 const expenses=await all<MonthlyExpense>(()=>scopeBusinessQuery(db.from('financial_entries').select('id,category_id,value:value::text,competence_date,due_date,order_id,purchase_order_id,external_freight_purchase_order_id,notes',{count:'exact'})).eq('type','pagar').eq('lifecycle_status','active').in('category_id',categoryIds).or('and(competence_date.gte.'+period.start+',competence_date.lt.'+period.end+'),and(competence_date.is.null,due_date.gte.'+period.start+',due_date.lt.'+period.end+')'));
 const entryIds=expenses.map(e=>e.id);
 const completed=orders.filter(o=>o.operational_status==='finalized');
 const completedIds=completed.map(o=>o.id);
 const receivables=await byIds<{id:string;order_id:string;value_paid:unknown;lifecycle_status:string;cancelled_reason:string|null}>(completedIds,c=>scopeBusinessQuery(db.from('financial_entries').select('id,order_id,value_paid:value_paid::text,lifecycle_status,cancelled_reason',{count:'exact'})).eq('type','receber').in('order_id',c));
 const receivableGroups=group(receivables,r=>r.order_id);
 const withLoss=distinct(receivables.filter(r=>r.lifecycle_status==='cancelled'&&/avaria/i.test(r.cancelled_reason??'')).map(r=>r.order_id));
 const linkedLoss=await byIds<{id:string;order_id:string}>(withLoss,c=>db.from('financial_order_links').select('id,order_id',{count:'exact'}).in('order_id',c));
 const linkedLossIds=new Set(linkedLoss.map(r=>r.order_id));
 const lossById=new Map(completed.map(o=>[o.id,classifyStructuralLoss(o.payment_status,receivableGroups.get(o.id)??[],linkedLossIds.has(o.id))]));
 const finalized=completed.filter(o=>lossById.get(o.id)!=='no_charge');
 const mlOrders=finalized.filter(o=>o.channel==='mercado_livre');
 const shopeeIds=finalized.filter(o=>o.channel==='shopee').map(o=>o.id);
 const [orderLinks,attributions,routeLinks,salaryLinks,items,accounts,mlLinks]=await Promise.all([
  byIds<Linked>(entryIds,c=>db.from('financial_order_links').select('id,financial_entry_id',{count:'exact'}).in('financial_entry_id',c)),
  byIds<Linked>(entryIds,c=>db.from('economic_financial_attributions').select('id,financial_entry_id',{count:'exact'}).in('financial_entry_id',c)),
  byIds<Linked>(entryIds,c=>db.from('economic_dispatch_route_sources').select('id,financial_entry_id',{count:'exact'}).in('financial_entry_id',c)),
  byIds<SalaryLink>(entryIds,c=>db.from('production_closing_financial_entries').select('id,financial_entry_id,salary_attributed_value:salary_attributed_value::text',{count:'exact'}).in('financial_entry_id',c)),
  byIds<Item>(finalized.filter(o=>['direto','whatsapp'].includes(o.channel)).map(o=>o.id),c=>db.from('order_items').select('id,order_id,quantity,commercial_quantity,unit_price',{count:'exact'}).in('order_id',c)),
  byIds<{id:string;name:string}>(distinct(finalized.map(o=>o.channel_account_id)),c=>db.from('channel_accounts').select('id,name',{count:'exact'}).in('id',c)),
  byIds<ChannelSettlement>(mlOrders.map(o=>o.id),c=>db.from('marketplace_settlement_orders').select('id,settlement_id,order_id,gross_value,fee_value,net_value,created_at,settlement:marketplace_settlements(id,marketplace,marketplace_account,channel_account_id,settlement_date,gross_value,fee_value,net_value,status)',{count:'exact'}).in('order_id',c)),
 ]);
 const siblings=await byIds<{id:string;settlement_id:string;order_id:string}>(distinct(mlLinks.map(l=>l.settlement_id)),c=>db.from('marketplace_settlement_orders').select('id,settlement_id,order_id',{count:'exact'}).in('settlement_id',c));
 const siblingGroups=group(siblings,l=>l.settlement_id),mlGroup=group(mlLinks,l=>l.order_id),itemGroups=group(items,i=>i.order_id);
 const external:ExternalValue[]=[];
 for(let i=0;i<shopeeIds.length;i+=50){const result=await db.rpc('ope_b8_shopee_merchandise',{p_order_ids:shopeeIds.slice(i,i+50)}).abortSignal(signal);if(result.error||!Array.isArray(result.data))throw Error('Fonte Shopee indisponível.');external.push(...result.data);}
 if(external.length!==shopeeIds.length||new Set(external.map(x=>x.id)).size!==external.length||external.some(x=>!shopeeIds.includes(x.id)))throw Error('Evidência Shopee incompleta.');
 const externalById=new Map(external.map(x=>[x.id,x])),accountById=new Map(accounts.map(a=>[a.id,a.name]));
 const mlKeys=new Map<string,number>();
 const mlKey=(o:Order)=>{const d=(o.marketplace_metadata as any)?.fin_op_marketplace_v1;const id=d?.sale_report_order_id;return o.channel_account_id&&id!=null&&String(id).trim()?o.channel_account_id+'|'+String(id):null;};
 for(const o of mlOrders){const k=mlKey(o);if(k)mlKeys.set(k,(mlKeys.get(k)??0)+1);}
 const [salaryResult,termsResult]=await Promise.all([
  db.rpc('ope_b8_salary_cost_reference',{p_month:period.start}).abortSignal(signal),
  db.rpc('list_financial_salary_terms').abortSignal(signal),
 ]);
 if(salaryResult.error||termsResult.error||!Array.isArray(salaryResult.data)||!Array.isArray(termsResult.data))throw Error('Fonte salarial indisponível.');
 const salary=salaryCostReference(salaryResult.data as SalaryCostReference[],termsResult.data as SalaryTerm[],period);
 const pool=includeSalaryInStructure(structuralExpensePool(expenses,categories,rule.parameters,new Set([...orderLinks,...attributions,...routeLinks].map(l=>l.financial_entry_id)),salaryLinks,period),salary);
 const rows:RevenueOrder[]=finalized.map(o=>{
  let revenueCents:number|null=null,source='Base comercial sem comprovação';
  if(lossById.get(o.id)==='pending')source='Avaria com evidência financeira conflitante';
  else if(o.channel==='shopee'){
   const ext=externalById.get(o.id);if(ext?.source_id){revenueCents=moneyCents(ext.merchandise_value);if(revenueCents!==null&&revenueCents>0)source='Shopee: itens oficiais conferidos com Core';else revenueCents=null;}
  }else if(o.channel==='mercado_livre'){
   const links=mlGroup.get(o.id)??[];const sib=links.length===1?siblingGroups.get(links[0].settlement_id)??[]:[];const key=mlKey(o);
   if(key&&mlKeys.get(key)===1&&(links.length!==1||sib.some(s=>s.id===links[0].id&&s.order_id===o.id))){
    const e=orderChannelEvidence(o,links,links.length===1?sib.length:null);
    if(e.documentary){revenueCents=moneyCents(e.documentary.gross);if(revenueCents!==null&&revenueCents>0)source='Mercado Livre: relatório de vendas comprovado';else revenueCents=null;}
   }
  }else if(['direto','whatsapp'].includes(o.channel)){
   revenueCents=directRevenue(o,itemGroups.get(o.id)??[]);if(revenueCents!==null)source='Venda CRM: mercadoria sem frete, líquida de desconto registrado';
  }
  return {id:o.id,reference:o.internal_order_number??o.order_number??o.id,channel:o.channel,account:o.channel_account_id?accountById.get(o.channel_account_id)??'Conta não identificada':'Sem conta',revenueCents,source};
 });
 return {rule,categories,pool,report:allocateMonthlyStructure(pool.total,rows),openOrders:orders.filter(o=>o.operational_status!=='cancelled').length-completed.length,excludedLoss:completed.length-finalized.length};
}
export function useStructuralMonthly(month:string,enabled=true){
 return useQuery({queryKey:['structural-monthly',month],queryFn:({signal})=>readStructuralMonthly(month,signal),enabled:enabled&&/^\d{4}-(0[1-9]|1[0-2])$/.test(month),staleTime:60_000});
}
export async function setStructuralMonthlyPolicy(policy:StructuralPolicy){
 if(!validateStructuralPolicy(policy))throw Error('Escolha categorias estruturais válidas.');
 const {error}=await db.rpc('ope_b8_set_structural_policy',{p_category_ids:policy.categoryIds});if(error)throw Error(error.message);
}
