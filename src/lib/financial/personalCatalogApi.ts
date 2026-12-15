import {supabase} from '@/integrations/supabase/client';
export type PersonalCategory={id:string;context_id:string;name:string;type:'pagar'|'receber'|'ambos';is_active:boolean};
export async function readPersonalCategories(contextId:string,signal:AbortSignal):Promise<PersonalCategory[]>{
 const db=supabase as any;
 const {data,count,error}=await db.from('financial_categories').select('id,context_id,name,type,is_active',{count:'exact'}).eq('context_id',contextId).order('name').abortSignal(signal);
 if(error||signal.aborted||!Array.isArray(data)||count!==data.length||data.some((c:PersonalCategory)=>c.context_id!==contextId||!c.id||typeof c.name!=='string'||!['pagar','receber','ambos'].includes(c.type)))throw Error('Categorias pessoais não confirmadas.');
 return data;
}
export async function createPersonalCatalogItem(operation:'account'|'category',contextId:string,id:string,args:Record<string,unknown>){
 const rpc=supabase.rpc as any;
 const {data,error}=await rpc(operation==='account'?'fin_mc_personal_create_account_v1':'fin_mc_personal_create_category_v1',{...args,p_context:contextId,p_id:id});
 if(error)throw error;
 if(data?.id!==id||data?.context_id!==contextId||typeof data?.replayed!=='boolean')throw Error('Cadastro não confirmado.');
 return data;
}
