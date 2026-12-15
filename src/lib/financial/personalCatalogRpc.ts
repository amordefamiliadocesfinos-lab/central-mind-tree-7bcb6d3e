// Keep the SDK receiver: SupabaseClient.rpc uses this.rest.
type CatalogRpcClient={rpc:(name:string,args:Record<string,unknown>)=>PromiseLike<{data:any,error:unknown}>};
export async function submitPersonalCatalogRpc(client:CatalogRpcClient,operation:'account'|'category',contextId:string,id:string,args:Record<string,unknown>){
 const {data,error}=await client.rpc(operation==='account'?'fin_mc_personal_create_account_v1':'fin_mc_personal_create_category_v1',{...args,p_context:contextId,p_id:id});
 if(error)throw error;
 if(data?.id!==id||data?.context_id!==contextId||typeof data?.replayed!=='boolean')throw Error('Cadastro não confirmado.');
 return data;
}
