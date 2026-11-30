type Direction='pagar'|'receber';
type TemplateSource={id:string;type:Direction;description:string;category_id?:string|null;order_id?:string|null;purchase_order_id?:string|null;production_origin?:unknown;marketplace_account?:string|null;sales_channel?:string|null;parent_entry_id?:string|null;recurrence_type?:string|null;recurrence_series_id?:string|null;lifecycle_status?:string|null;notes?:string|null};
type Category={id:string;type:Direction|'ambos';is_active:boolean};
export type EntryTemplate={id:string;description:string;category_id:string};
// Reuse only form defaults from visible ordinary entries. Never clone financial facts.
export function entryTemplates(entries:TemplateSource[],categories:Category[],type:Direction):EntryTemplate[]{
 const active=new Set(categories.filter(c=>c.is_active&&(c.type===type||c.type==='ambos')).map(c=>c.id));
 const seen=new Set<string>();const result:EntryTemplate[]=[];
 for(const e of entries){
  if(e.type!==type||!e.description.trim()||(e.lifecycle_status&&e.lifecycle_status!=='active')||e.order_id||e.purchase_order_id||(Array.isArray(e.production_origin)?e.production_origin.length>0:Boolean(e.production_origin))||e.marketplace_account||e.sales_channel||e.parent_entry_id||e.recurrence_type||e.recurrence_series_id||/transfer[eê]ncia|ajuste de saldo|FIN-F17/i.test(e.description+' '+(e.notes??'')))continue;
  const description=e.description.trim(),category_id=e.category_id&&active.has(e.category_id)?e.category_id:'';
  const key=JSON.stringify([description,category_id]);if(seen.has(key))continue;seen.add(key);
  result.push({id:e.id,description,category_id});
 }
 return result;
}
