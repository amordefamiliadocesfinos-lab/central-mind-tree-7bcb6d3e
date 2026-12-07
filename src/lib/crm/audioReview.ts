import type { CrmPrivateReviewScope } from './privateDocumentPilot';
import { verifyHistoricalScope } from './historicalDocumentReview';
export { verifyHistoricalScope };

export const CRM_AUDIO_MAX_BYTES = 10 * 1024 * 1024;
export const CRM_AUDIO_MAX_SECONDS = 120;
export const CRM_AUDIO_MAX_TEXT = 8000;
export const CRM_AUDIO_LANGUAGE = 'pt-BR';
export type AudioAttachment = { sender:string; message_type:string; media_url?:string|null; media_mime_type?:string|null };
export type AudioReference = { url:string; mime:string; actorId:string };
export type AudioOrigin = 'local_recognition'|'local_reviewed'|'operator_transcription';
export type CrmVideoFrameEvidence={seconds:number;text:string;confidence:number};
export type CrmAudioEvidence = CrmPrivateReviewScope & { transcript:string; origin:AudioOrigin; topics:{label:string;excerpt:string}[]; modality?:'video'; frames?:CrmVideoFrameEvidence[] };
const uuid=(s:string)=>/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
const mimes=new Set(['audio/ogg','audio/opus','audio/mpeg','audio/mp4','audio/aac','audio/wav','audio/x-wav','audio/webm','audio/flac','audio/x-m4a']);
export const audioMime=(value:string|null|undefined)=>value?.split(';')[0].trim().toLowerCase()??'';
export function audioAttachmentReference(projectUrl:string,m:AudioAttachment,mode:'audio'|'video'='audio'){
 if(m.sender!=='customer'||!(mode==='video'?m.message_type==='video':['audio','ptt','voice'].includes(m.message_type))||!m.media_url)return null;
 const mime=audioMime(m.media_mime_type);
 if(!(mode==='video'?['video/mp4','video/webm','video/quicktime'].includes(mime):mimes.has(mime)))return null;
 try{
  const project=new URL(projectUrl),url=new URL(m.media_url),prefix='/storage/v1/object/public/media/';
  if(project.protocol!=='https:'||! /^[a-z0-9]+\.supabase\.co$/.test(project.hostname)||project.port||project.username||project.password||project.pathname!=='/'||project.search||project.hash)return null;
  const raw=m.media_url.slice(project.origin.length);
  if(url.origin!==project.origin||url.username||url.password||url.search||url.hash||!raw.startsWith(prefix)||raw!==url.pathname)return null;
  const key=raw.slice(prefix.length);
  if(!key||key.length>1024||key.split('/').some(p=>!p||! /^[A-Za-z0-9_.-]+$/.test(p)||p==='.'||p==='..'))return null;
  return {url:url.href,mime};
 }catch{return null}
}
export function sameAudioScope(a:CrmPrivateReviewScope|null|undefined,b:CrmPrivateReviewScope){return !!a&&a.contactId===b.contactId&&a.conversationId===b.conversationId&&a.messageId===b.messageId}
export function sameAudioReference(a:AudioReference|null,b:AudioReference|null){return !!a&&!!b&&a.url===b.url&&a.mime===b.mime&&a.actorId===b.actorId}
export function projectAudioEvidence(scope:CrmPrivateReviewScope,text:string,origin:AudioOrigin):CrmAudioEvidence|null{
 if(![scope.contactId,scope.conversationId,scope.messageId].every(uuid)||!['local_recognition','local_reviewed','operator_transcription'].includes(origin))return null;
 const transcript=text.trim();
 if(!transcript||transcript.length>CRM_AUDIO_MAX_TEXT||/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(transcript))return null;
 const lines=transcript.split(/[\n]+|(?<=[.!?])\s+/).filter(Boolean);
 const categories:[string,RegExp][]=[
  ['Pedido ou produto',/\b(pedido|comprar|produto|trufas?|alfajor(?:es)?|quantidade|caixas?)\b/i],
  ['Valores ou pagamento',/\b(preço|precos?|valor|pagamento|pagar|pix|boleto|parcelas?|reais)\b|R\$/i],
  ['Prazo ou entrega',/\b(entrega|entregar|frete|prazo|amanhã|hoje|semana|retorno|ligar)\b/i],
  ['Dúvida ou dificuldade',/\b(dúvida|problema|reclamação|caro|desconto|troca|avaria)\b/i],
 ];
 const topics=categories.flatMap(([label,rule])=>{const line=lines.find(x=>rule.test(x));return line&&line.length<=320?[{label,excerpt:line}]:[]});
 return {...scope,transcript,origin,topics};
}
export async function readAudioBytes(ref:AudioReference,signal:AbortSignal,request:typeof fetch=fetch,maxBytes=CRM_AUDIO_MAX_BYTES){
 if(signal.aborted)throw new Error('cancelled');
 const response=await request(ref.url,{method:'GET',signal,credentials:'omit',redirect:'error',cache:'no-store',referrerPolicy:'no-referrer'});
 const contentType=audioMime(response.headers.get('content-type')),declaredLength=Number(response.headers.get('content-length'));
 if(!response.ok||!response.body||contentType!==ref.mime||declaredLength>maxBytes||signal.aborted){await response.body?.cancel().catch(()=>{});throw new Error('audio_unavailable')}
 const reader=response.body.getReader();const chunks:Uint8Array[]=[];let size=0;
 try{
  for(;;){const {value,done}=await reader.read();if(signal.aborted)throw new Error('cancelled');if(done)break;
   size+=value.byteLength;if(size>maxBytes)throw new Error('audio_limit');chunks.push(value)}
 }finally{await reader.cancel().catch(()=>{});reader.releaseLock()}
 if(!size)throw new Error('audio_unavailable');
 const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length}
 return bytes.buffer;
}
type SpeechResult={isFinal:boolean;0?:{transcript?:string}};
type LocalSpeech={
 processLocally:boolean;lang:string;continuous:boolean;interimResults:boolean;
 onstart:(()=>void)|null;onend:(()=>void)|null;onerror:((e:unknown)=>void)|null;
 onresult:((event:{resultIndex:number;results:ArrayLike<SpeechResult>})=>void)|null;
 start:(track:MediaStreamTrack)=>void;stop:()=>void;abort:()=>void;
};
type LocalSpeechConstructor={new():LocalSpeech;available:(o:{langs:string[];processLocally:true})=>Promise<string>;install?:(o:{langs:string[];processLocally:true})=>Promise<boolean>};
export function localSpeechConstructor():LocalSpeechConstructor|null{
 if(typeof window==='undefined')return null;
 const host=window as unknown as {SpeechRecognition?:LocalSpeechConstructor;webkitSpeechRecognition?:LocalSpeechConstructor};
 const C=host.SpeechRecognition??host.webkitSpeechRecognition;
 if(!C||typeof C.available!=='function')return null;
 try{const instance=new C();return 'processLocally' in instance?C:null}catch{return null}
}
const languageOptions={langs:[CRM_AUDIO_LANGUAGE],processLocally:true as const};
export async function localAudioAvailability(C=localSpeechConstructor()){
 if(!C)return 'unsupported';
 try{return await C.available(languageOptions)}catch{return 'unsupported'}
}
export async function prepareLocalAudioLanguage(C=localSpeechConstructor()){
 if(!C?.install)return false;
 return C.install(languageOptions);
}
/** Local browser recognition only; no remote or microphone fallback. Audio is
 * played exclusively into an isolated MediaStreamDestination, not speakers. */
export type AudioReviewStage='access'|'device'|'language'|'download'|'decode'|'recognition'|'retry'|'frame'|'confirm';
export function audioReviewErrorMessage(stage:AudioReviewStage,error:unknown):string{
 const code=error instanceof Error?error.message:'';
 const known:Record<string,string>={
  audio_limit:'O arquivo ou a duração excede o limite da análise automática.',
  local_timeout:'O reconhecimento local excedeu o tempo limite.',
  recognition_no_speech:'O reconhecimento local não identificou fala suficiente.',
  recognition_early_end:'O reconhecimento local encerrou antes do fim do áudio.',
  recognition_incomplete:'O reconhecimento terminou sem uma transcrição completa.',
  recognition_empty:'O motor local concluiu a reprodução, mas não retornou nenhum texto, mesmo após nova tentativa. Confira outro áudio ou registre manualmente.',
  recognition_stop:'O motor local não conseguiu finalizar a sessão de reconhecimento.',
  recognition_text_limit:'O texto reconhecido excedeu o limite da revisão.',
  recognition_permission:'O navegador bloqueou o reconhecimento local. Confira as permissões do site.',
  recognition_capture:'O navegador não conseguiu iniciar a faixa de áudio local.',
  recognition_language:'O idioma português não está disponível para reconhecimento local.',
  recognition_failed:'O navegador informou uma falha no reconhecimento local.',
  local_unavailable:'O reconhecimento local não pôde ser iniciado neste navegador.',
  audio_unavailable:'Não foi possível ler ou reproduzir o arquivo de áudio para análise.',
 };
 const fallback:Record<AudioReviewStage,string>={access:'Não foi possível conferir o acesso à mídia.',device:'Não foi possível iniciar o processamento de áudio no navegador.',language:'Não foi possível verificar o idioma local.',download:'Não foi possível ler o arquivo original para análise.',decode:'O navegador não conseguiu decodificar o arquivo para transcrição.',recognition:'Falha no reconhecimento local da fala.',retry:'A segunda tentativa de reconhecimento local falhou.',frame:'Não foi possível ler o quadro selecionado.',confirm:'Não foi possível confirmar a evidência revisada.'};
 return (Object.prototype.hasOwnProperty.call(known,code)?known[code]:fallback[stage])+' Ouça o original; a revisão manual permanece disponível quando o acesso está confirmado.';
}
export function prioritizeLatestAudioReview(projectUrl:string,conversationId:string|null,knownConversationId:string|null|undefined,channel:string|undefined,loading:boolean,messages:readonly (AudioAttachment & {id:string;conversation_id:string})[]){
 const last=messages[messages.length-1];
 return !loading&&channel==='whatsapp'&&!!conversationId&&(!knownConversationId||knownConversationId===conversationId)&&!!last&&last.conversation_id===conversationId&&!!audioAttachmentReference(projectUrl,last)?last.id:null;
}
/** Local recognition preserves provisional browser output only as a draft.
 * Retry once on empty/early/no-speech/finalization failures, never on permission.
 * No microphone, remote fallback, or invented text. */
type LocalRecognitionDraft={text:string;provisional:boolean};
export async function recognizeLocalAudio(context:AudioContext,buffer:AudioBuffer,signal:AbortSignal,C=localSpeechConstructor(),onRetry?:()=>void,onProvisional?:()=>void):Promise<string>{
 let result:LocalRecognitionDraft;
 try{result=await recognizeLocalAudioOnce(context,buffer,signal,C)}
 catch(error){
  if(signal.aborted||!(error instanceof Error)||!['recognition_early_end','recognition_no_speech','recognition_empty','recognition_stop'].includes(error.message))throw error;
  onRetry?.();
  result=await recognizeLocalAudioOnce(context,buffer,signal,C);
 }
 if(result.provisional)onProvisional?.();
 return result.text;
}
async function recognizeLocalAudioOnce(context:AudioContext,buffer:AudioBuffer,signal:AbortSignal,C:LocalSpeechConstructor|null):Promise<LocalRecognitionDraft>{
 if(!C||signal.aborted||await localAudioAvailability(C)!=='available')throw new Error('local_unavailable');
 if(signal.aborted)throw new Error('cancelled');
 if(!Number.isFinite(buffer.duration)||buffer.duration<=0||buffer.duration>CRM_AUDIO_MAX_SECONDS)throw new Error('audio_limit');
 const recognition=new C();
 if(!('processLocally' in recognition))throw new Error('local_unavailable');
 recognition.processLocally=true;
 if(recognition.processLocally!==true)throw new Error('local_unavailable');
 recognition.lang=CRM_AUDIO_LANGUAGE;recognition.continuous=true;recognition.interimResults=true;
 const source=context.createBufferSource(),destination=context.createMediaStreamDestination();
 // Prefer a mono recognition stream; Web Audio downmixes the original.
 // Older implementations that refuse the channel setting retain their native stream.
 try{destination.channelCount=1}catch{}
 source.buffer=buffer;source.connect(destination);
 const track=destination.stream.getAudioTracks()[0];
 if(!track||track.kind!=='audio'||track.readyState!=='live'){source.disconnect();destination.disconnect();destination.stream.getTracks().forEach(t=>t.stop());throw new Error('local_unavailable')}
 return new Promise<LocalRecognitionDraft>((resolve,reject)=>{
  let settled=false,started=false,played=false;
  let flushTimer:ReturnType<typeof setTimeout>|undefined;
  const parts=new Map<number,{text:string;final:boolean}>();
  const timer=setTimeout(()=>finish(new Error('local_timeout')),Math.ceil(buffer.duration*1000)+25000);
  const abort=()=>finish(new Error('cancelled'));
  function finish(error?:Error){
   if(settled)return;settled=true;clearTimeout(timer);if(flushTimer!==undefined)clearTimeout(flushTimer);signal.removeEventListener('abort',abort);
   recognition.onstart=null;recognition.onend=null;recognition.onerror=null;recognition.onresult=null;source.onended=null;
   try{recognition.abort()}catch{}try{source.stop()}catch{}source.disconnect();destination.disconnect();destination.stream.getTracks().forEach(t=>t.stop());
   const ordered=[...parts.entries()].sort((a,b)=>a[0]-b[0]).map(x=>x[1]);
   const text=ordered.map(x=>x.text).join('\n').trim();
   // A browser may terminate during finalization with useful provisional text.
   // Only allow this after the entire source has played; require human review.
   const finalizationFailure=error?.message==='recognition_stop'||error?.message==='recognition_no_speech';
   if(!played||error&&!finalizationFailure){reject(error??new Error('recognition_early_end'));return}
   if(!text){reject(error??new Error('recognition_empty'));return}
   if(text.length>CRM_AUDIO_MAX_TEXT){reject(new Error('recognition_text_limit'));return}
   resolve({text,provisional:!!error||ordered.some(x=>!x.final)});
  }
  signal.addEventListener('abort',abort,{once:true});
  recognition.onstart=()=>{if(settled||started)return;started=true;try{source.start()}catch{finish(new Error('audio_unavailable'))}};
  // Keep the isolated track alive briefly after the final sample so the
  // recognizer can flush its last phrase before stop() requests final output.
  source.onended=()=>{if(settled||played)return;played=true;flushTimer=setTimeout(()=>{if(!settled){try{recognition.stop()}catch{finish(new Error('recognition_stop'))}}},650)};
  recognition.onresult=e=>{
   if(settled)return;
   // Results are cumulative; discard superseded interim entries, retain finals.
   for(const [i,p] of parts)if(!p.final&&i>=e.resultIndex)parts.delete(i);
   for(let i=e.resultIndex;i<e.results.length;i++){
    const result=e.results[i],text=result[0]?.transcript?.trim();
    if(text&&!parts.get(i)?.final)parts.set(i,{text,final:result.isFinal});
   }
  };
  recognition.onerror=(event)=>{
   const code=(event as {error?:unknown}|null)?.error;
   const mapped=code==='no-speech'?'recognition_no_speech':code==='not-allowed'||code==='service-not-allowed'?'recognition_permission':code==='audio-capture'?'recognition_capture':code==='language-not-supported'?'recognition_language':'recognition_failed';
   finish(new Error(mapped));
  };
  recognition.onend=()=>finish(played?undefined:new Error('recognition_early_end'));
  if(signal.aborted){abort();return}
  try{recognition.start(track)}catch(error){finish(new Error(error instanceof Error&&error.name==='NotAllowedError'?'recognition_permission':'local_unavailable'))}
 });
}
