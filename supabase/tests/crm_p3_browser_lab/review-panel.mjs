// P3.5 candidate: isolated consultive panel. No live CRM route or writer.
import {reviewPrivateOcr} from './contract.mjs';
import {rasterize,createWorker} from './adapter.mjs';
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
function element(tag,text){const e=document.createElement(tag);if(text!==undefined)e.textContent=text;return e}
export function mountDocumentReview(root,config,initialContext,accessToken,pilotTransport){
 let context,active=null,version=0,poll,checked=false,result=null,destroyed=false;
 const pilot=config?.pilotOnly===true&&typeof pilotTransport?.request==='function';
 const enabled=(config?.labOnly===true||pilot)&&config?.enabled===true;
 const section=element('section');section.setAttribute('aria-label','Interpretação documental OCR');
 const title=element('h2','Análise documental — OCR consultivo');const notice=element('p','Fonte documental, não declaração do cliente. Nenhuma informação será salva no cadastro.');
 const label=element('label'),confirm=element('input');confirm.type='checkbox';confirm.id='ocr-confirm';label.append(confirm,document.createTextNode(' Conferi a finalidade e quero analisar este documento.'));
 const start=element('button','Analisar documento'),cancel=element('button','Cancelar análise'),close=element('button','Fechar resultado');
 for(const b of [start,cancel,close])b.type='button';
 const status=element('p','');status.setAttribute('role','status');status.setAttribute('aria-live','polite');
 const findings=element('div');findings.setAttribute('aria-label','Informações reconhecidas');
 section.append(title,notice,label,start,cancel,close,status,findings);root.replaceChildren(section);
 function clear(message){version++;active?.abort();active=null;clearInterval(poll);poll=undefined;result=null;checked=false;confirm.checked=false;findings.replaceChildren();status.textContent=message;refresh()}
 function usable(){return enabled&&!destroyed&&context&&[context.assetId,context.contactId,context.conversationId,context.messageId].every(uuid)}
 function refresh(){confirm.disabled=!usable()||!!active;start.disabled=!usable()||!checked||!!active;cancel.disabled=!active;close.disabled=!result&&!active}
 function setContext(next){clear('Atendimento alterado. Confirme a finalidade novamente.');context=next?Object.freeze({...next}):null;refresh()}
 async function request(path,ctx,signal){
  if(!usable()||context!==ctx||signal?.aborted)throw Error('context changed');
  if(pilot)return pilotTransport.request(path.endsWith('/read')?'read':'authorize',ctx,signal);
  const token=accessToken();if(typeof token!=='string'||!token)throw Error('session');
  return fetch(path,{method:'POST',credentials:'omit',redirect:'error',cache:'no-store',signal,headers:{authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({asset_id:ctx.assetId,contact_id:ctx.contactId,conversation_id:ctx.conversationId,message_id:ctx.messageId,purpose:'ocr'})});
 }
 async function authorize(ctx,signal){return (await request('/lab/ocr/authorize',ctx,signal)).status===204}
 async function readPrivate(ctx,signal){
  const res=await request('/lab/ocr/read',ctx,signal);if(!res.ok||!res.body)throw Error('read denied');
  const mime=(res.headers.get('content-type')||'').split(';')[0],reader=res.body.getReader(),chunks=[];let n=0;
  try{while(true){const {done,value}=await reader.read();if(done)break;n+=value.byteLength;if(n>5242880)throw Error('limit');chunks.push(value)}
   if(n<1)throw Error('empty');const bytes=new Uint8Array(n);let at=0;for(const chunk of chunks){bytes.set(chunk,at);at+=chunk.length}return {bytes,mime}
  }finally{for(const chunk of chunks)chunk.fill(0);await reader.cancel().catch(()=>{});reader.releaseLock()}
 }
 function render(r,ctx){
  findings.replaceChildren();findings.append(element('p','Mensagem: '+ctx.messageId),element('p','Páginas examinadas: '+r.pages+(r.partial?' — leitura parcial':'')+'.'));
  if(!r.hints.length)findings.append(element('p','Nenhum campo reconhecido. Isso não prova ausência de informação.'));
  const values=new Map();for(const h of r.hints){if(!values.has(h.label))values.set(h.label,new Set());values.get(h.label).add(h.value)}
  for(const h of r.hints){const item=element('article');item.append(element('h3',h.label),element('p',h.value),element('p','OCR · página '+h.page+' · linha '+h.line+' · confiança da página: '+(h.confidence===null?'não informada':h.confidence.toFixed(1)+'%')));if(values.get(h.label).size>1)item.append(element('p','Valores divergentes — confira as fontes.'));findings.append(item)}
  const reviewed=element('input');reviewed.type='checkbox';reviewed.id='ocr-reviewed';const reviewLabel=element('label');reviewLabel.append(reviewed,document.createTextNode(' Conferi o resultado (somente nesta sessão).'));findings.append(reviewLabel);
 }
 confirm.addEventListener('change',()=>{checked=confirm.checked;refresh()});
 start.addEventListener('click',async()=>{
  if(!usable()||!checked||active)return;
  clearInterval(poll);result=null;findings.replaceChildren();
  const ctx=context,id=++version,ctl=new AbortController();active=ctl;status.textContent='Analisando documento…';refresh();
  try{
   const r=await reviewPrivateOcr({...ctx,confirmed:true},{labOnly:!pilot,pilotOnly:pilot,enabled:true},{authorize:(_,signal)=>authorize(ctx,signal),readPrivate:(_,__,signal)=>readPrivate(ctx,signal),rasterize,createWorker},ctl.signal);
   if(id!==version||context!==ctx||ctl.signal.aborted)return;
   result=r;render(r,ctx);status.textContent='Análise concluída — revise as informações.';
   let checking=false;
   poll=setInterval(async()=>{if(checking||id!==version)return;checking=true;try{if(!await authorize(ctx,AbortSignal.timeout(3000))&&id===version)clear('Autorização indisponível. Resultado removido.')}catch{if(id===version)clear('Autorização indisponível. Resultado removido.')}finally{checking=false}},1500);
  }catch{if(id===version)clear('Análise indisponível, cancelada ou sem autorização. Nenhum dado foi salvo.')}
  finally{if(id===version){active=null;refresh()}}
 });
 cancel.addEventListener('click',()=>clear('Análise cancelada. Resultado removido.'));
 close.addEventListener('click',()=>clear('Resultado removido.'));
 setContext(initialContext);
 if(!enabled)status.textContent='OCR desativado.';
 return {setContext,destroy(){destroyed=true;clear('');root.replaceChildren()}};
}
