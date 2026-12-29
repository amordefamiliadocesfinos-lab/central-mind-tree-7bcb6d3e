// Private signed Hub-to-Core actions; no general ledger writer or arbitrary query.
export const FIN_RC01_AUTO_ACTIONS=Object.freeze(['shopee.finance.auto.scope','shopee.finance.auto.apply','shopee.finance.auto.report']);
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const day=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v));
const obj=v=>v&&typeof v==='object'&&!Array.isArray(v);
const keys=(v,k)=>obj(v)&&Object.keys(v).length===k.length&&k.every(x=>Object.hasOwn(v,x));
const shops=new Set(['f81cb160-badf-4382-863e-b8fd78bdfe7a','8a8ad166-0317-4597-8be6-e43fb46b4d1b','b4027369-5abf-4ac1-ab24-862334fae892','d26c7a30-aa4a-4441-8012-600d70453689']);
const sn=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{6,64}$/.test(x);
const cents=x=>Number.isSafeInteger(x)&&x>0;
export function validateFinanceAutoPayload(p){
 if(p.action==='shopee.finance.auto.scope')return keys(p,['action','channel_account_id','from','to'])&&shops.has(p.channel_account_id)&&day(p.from)&&day(p.to);
 if(p.action==='shopee.finance.auto.report')return keys(p,['action','channel_account_id','status','summary'])&&shops.has(p.channel_account_id)&&['ok','requires_review','unavailable','idle'].includes(p.status)&&obj(p.summary)&&JSON.stringify(p.summary).length<=3000;
 if(p.action!=='shopee.finance.auto.apply'||!keys(p,['action','p_shop','p_source','p_payout','p_created','p_completed','p_composition','p_items','p_evidence'])||
 !shops.has(p.p_shop)||!uuid(p.p_source)||typeof p.p_payout!=='string'||!/^\d{8,40}$/.test(p.p_payout)||!day(p.p_created)||!day(p.p_completed)||
 !Array.isArray(p.p_composition)||!Array.isArray(p.p_items)||p.p_composition.length!==p.p_items.length||p.p_items.length<1||p.p_items.length>100||
 !obj(p.p_evidence)||p.p_evidence.method!=='server_verified_live_wallet_escrow')return false;
 return p.p_composition.every(x=>keys(x,['order_sn','net_cents'])&&sn(x.order_sn)&&cents(x.net_cents))&&
 p.p_items.every(x=>keys(x,['entry_id','order_sn','forecast_cents','net_cents','escrow_cents','gross_basis_cents','escrow_observed_at'])&&uuid(x.entry_id)&&sn(x.order_sn)&&cents(x.forecast_cents)&&cents(x.net_cents)&&x.escrow_cents===x.net_cents&&x.gross_basis_cents===x.forecast_cents&&typeof x.escrow_observed_at==='string'&&Number.isFinite(Date.parse(x.escrow_observed_at)));
}
export async function executeFinanceAutoAction(core,p){
 if(!validateFinanceAutoPayload(p))return {status:400,body:{error:'invalid_finance_scope'}};
 if(p.action==='shopee.finance.auto.scope'){
  const {data,error}=await core.rpc('fin_rc01_auto_scope_v1',{p_shop:p.channel_account_id,p_from:p.from,p_to:p.to});
  return error?{status:503,body:{error:'finance_scope_unavailable'}}:{status:200,body:{scope:data}};
 }
 if(p.action==='shopee.finance.auto.report'){
  const {data,error}=await core.rpc('fin_rc01_auto_report_v1',{p_shop:p.channel_account_id,p_status:p.status,p_summary:p.summary});
  return error?{status:503,body:{error:'finance_report_unavailable'}}:{status:200,body:{recorded:data===true}};
 }
 const {action,...args}=p;
 const {data,error}=await core.rpc('fin_rc01_auto_apply_v1',args);
 // Never return balances, snapshots or raw database errors to the worker.
 return error||!data?.group_id?{status:409,body:{error:'finance_allocation_requires_review'}}:{status:200,body:{group_id:data.group_id,allocated:data.allocated,residual:data.residual,replayed:data.replayed}};
}
