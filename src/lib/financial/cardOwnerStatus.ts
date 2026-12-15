// Status flags are informational. Every mutation still revalidates the server policy.
export function decodeCardWriterStatus(data:unknown,accountId:string,error:unknown=null){
 const no={ordinary:false,legacyReview:false,ownerReview:false};
 if(error||!data||typeof data!=='object')return no;
 const s=data as Record<string,unknown>;
 if(s.contract!=='fin-e3-card-v1'||s.account_id!==accountId)return no;
 const legacy=s.ready===true;
 const ordinary=s.ordinary_ready===undefined?legacy:s.ordinary_ready===true;
 return {ordinary,legacyReview:legacy,ownerReview:ordinary&&s.owner_ready===true};
}
