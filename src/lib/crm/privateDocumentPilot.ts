// P4 preparation: deliberately hard-off until a reviewed server contract and
// deployment decision exist. Client gating is NOT the authorization boundary.
export const CRM_PRIVATE_DOCUMENT_PILOT_ENABLED: boolean = false;
export type CrmPrivateReviewScope = {contactId:string;conversationId:string;messageId:string};
export type CrmPrivateReviewContext = CrmPrivateReviewScope & {assetId:string};
export type CrmPrivateReviewMode = 'authorize'|'read';
const uuid = (s:unknown):s is string => typeof s==='string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
export function createCrmPrivateReviewTransport(options:{enabled:boolean;projectUrl:string;publishableKey:string;getToken:()=>Promise<string|null>;request?:typeof fetch}){
  const fetcher=options.request??fetch;
  async function send(action:'resolve'|CrmPrivateReviewMode,scope:CrmPrivateReviewScope|CrmPrivateReviewContext,signal:AbortSignal){
    if(!options.enabled||signal.aborted||![scope.contactId,scope.conversationId,scope.messageId].every(uuid))throw Error('Análise indisponível');
    const asset='assetId' in scope?scope.assetId:null;
    if(action!=='resolve'&&!uuid(asset))throw Error('Documento indisponível');
    const project=new URL(options.projectUrl);
    if(project.protocol!=='https:'||project.username||project.password||project.search||project.hash||project.pathname!=='/'||!project.hostname.endsWith('.supabase.co'))throw Error('Projeto inválido');
    const token=await options.getToken();
    if(signal.aborted||typeof token!=='string'||!token||token.length>8192||!options.publishableKey)throw Error('Sessão indisponível');
    return fetcher(new URL('/functions/v1/crm-private-document-review',project),{method:'POST',credentials:'omit',redirect:'error',cache:'no-store',signal,headers:{Authorization:'Bearer '+token,apikey:options.publishableKey,'Content-Type':'application/json'},body:JSON.stringify({action,contact_id:scope.contactId,conversation_id:scope.conversationId,message_id:scope.messageId,purpose:'ocr',...(action==='resolve'?{}:{asset_id:asset})})});
  }
  return {
    async resolve(scope:CrmPrivateReviewScope,signal:AbortSignal):Promise<CrmPrivateReviewContext|null>{
      const response=await send('resolve',scope,signal);
      if(!response.ok||!response.body)return null;
      const reader=response.body.getReader();let length=0;const chunks:Uint8Array[]=[];
      try{for(;;){const {done,value}=await reader.read();if(done)break;length+=value.length;if(length>512||signal.aborted)throw Error('Resposta inválida');chunks.push(value)}
        const bytes=new Uint8Array(length);let at=0;for(const chunk of chunks){bytes.set(chunk,at);at+=chunk.length}
        const value=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
        if(!value||Object.keys(value).join(',')!=='asset_id'||!uuid(value.asset_id))return null;
        return {...scope,assetId:value.asset_id};
      }finally{await reader.cancel().catch(()=>{});reader.releaseLock()}
    },
    request(mode:CrmPrivateReviewMode,scope:CrmPrivateReviewContext,signal:AbortSignal){return send(mode,scope,signal)},
  };
}
