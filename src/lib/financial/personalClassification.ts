type Client={rpc:(name:string,args:Record<string,unknown>)=>PromiseLike<{data:any;error:unknown}>};
export async function classifyPersonalEntry(client:Client,contextId:string,entryId:string,previous:string|null,category:string|null){
 const {data,error}=await client.rpc('fin_mc_personal_classify_entry_v1',{p_context:contextId,p_entry:entryId,p_expected_category:previous,p_category:category});
 if(error)throw error;
 if(data?.context_id!==contextId||data?.entry_id!==entryId||data?.category_id!==category||typeof data?.changed!=='boolean')throw Error('Classificação não confirmada.');
 return {changed:data.changed as boolean};
}
