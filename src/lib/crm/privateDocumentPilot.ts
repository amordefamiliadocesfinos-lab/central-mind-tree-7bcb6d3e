// Owner-authorized real use, #1037/7324409851. Server authorization remains mandatory.
export const CRM_PRIVATE_DOCUMENT_PILOT_ENABLED: boolean = true;
export type CrmPrivateReviewScope = {contactId:string;conversationId:string;messageId:string};
export type CrmPrivateReviewContext = CrmPrivateReviewScope & {assetId:string};
export type CrmPrivateReviewMode = 'authorize'|'read';
const uuid = (s:unknown):s is string => typeof s==='string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
export function createCrmPrivateReviewTransport(options:{enabled:boolean;projectUrl:string;publishableKey:string;getToken:()=>Promise<string|null>;request?:typeof fetch}){
  const fetcher=options.request??fetch;
  async function send(action:'resolve'|CrmPrivateReviewMode,scope:CrmPrivateReviewScope|CrmPrivateReviewContext,signal:AbortSignal,observeRead?:(name:string,ms:number)=>void){
    if(!options.enabled||signal.aborted||![scope.contactId,scope.conversationId,scope.messageId].every(uuid))throw Error('Análise indisponível');
    const asset='assetId' in scope?scope.assetId:null;
    if(action!=='resolve'&&!uuid(asset))throw Error('Documento indisponível');
    const project=new URL(options.projectUrl);
    if(project.protocol!=='https:'||project.username||project.password||project.search||project.hash||project.pathname!=='/'||!project.hostname.endsWith('.supabase.co'))throw Error('Projeto inválido');
    const sessionStart=performance.now();const token=await options.getToken();
    if(action==='read'||action==='authorize')observeRead?.('Sessão local',performance.now()-sessionStart);
    if(signal.aborted||typeof token!=='string'||!token||token.length>8192||!options.publishableKey)throw Error('Sessão indisponível');
    const requestStart=performance.now();const response=await fetcher(new URL('/functions/v1/crm-private-document-review',project),{method:'POST',credentials:'omit',redirect:'error',cache:'no-store',signal,headers:{Authorization:'Bearer '+token,apikey:options.publishableKey,'Content-Type':'application/json'},body:JSON.stringify({action,contact_id:scope.contactId,conversation_id:scope.conversationId,message_id:scope.messageId,purpose:'ocr',...(action==='resolve'?{}:{asset_id:asset})})});
    if(action==='read'||action==='authorize'){
      observeRead?.('Resposta do serviço privado',performance.now()-requestStart);
      if((action==='read'&&response.ok)||(action==='authorize'&&response.status===204)){const labels:Record<string,string>={crm_auth:'Serviço: autenticação',crm_scope:'Serviço: validação de escopo',crm_asset:'Serviço: autorização do ativo',crm_storage:'Serviço: resposta do armazenamento'};const seen=new Set<string>();
        for(const part of (response.headers.get('Server-Timing')??'').split(',')){const m=part.trim().match(/^(crm_auth|crm_scope|crm_asset|crm_storage);dur=(\d{1,5}(?:\.\d{1,2})?)$/);if(m&&(action==='read'||m[1]==='crm_auth'||m[1]==='crm_scope')&&!seen.has(m[1])&&Number(m[2])<=15000){seen.add(m[1]);observeRead?.(labels[m[1]],Number(m[2]));}}
      }
    }return response;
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
    request(mode:CrmPrivateReviewMode,scope:CrmPrivateReviewContext,signal:AbortSignal,observeRead?:(name:string,ms:number)=>void){return send(mode,scope,signal,observeRead)},
  };
}

/** ID04: only inbound customer documents/images without a legacy public reference.
 * Eligibility is not proof of availability; the server resolver decides that. */
export function canReviewPrivateConversationAttachment(message: {
  sender: string; message_type: string; media_url?: string | null; media_mime_type?: string | null;
}) {
  if(message.sender!=='customer'||message.media_url)return false;
  const mime=message.media_mime_type?.split(';')[0].trim().toLowerCase();
  if(message.message_type==='document')return !mime||mime==='application/pdf';
  if(message.message_type==='image')return !mime||mime==='image/jpeg'||mime==='image/png';
  return false;
}
