import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { supabase } from '@/integrations/supabase/client';
import type { CrmPrivateReviewScope } from '@/lib/crm/privateDocumentPilot';
import { recognizeVideoFrame, projectVideoEvidence, formatVideoTime, CRM_VIDEO_MAX_BYTES, CRM_VIDEO_MAX_FRAMES, CRM_VIDEO_MAX_SECONDS } from '@/lib/crm/videoReview';
import type { CrmVideoFrameEvidence } from '@/lib/crm/audioReview';
import { audioAttachmentReference, verifyHistoricalScope, sameAudioReference, readAudioBytes, localAudioAvailability, prepareLocalAudioLanguage, recognizeLocalAudio, projectAudioEvidence, audioReviewErrorMessage, type AudioReviewStage, CRM_AUDIO_MAX_TEXT, CRM_AUDIO_MAX_SECONDS, type AudioReference, type CrmAudioEvidence } from '@/lib/crm/audioReview';

async function resolveAudio(scope:CrmPrivateReviewScope,signal:AbortSignal,mode:'audio'|'video'):Promise<AudioReference|null>{
 const row=await verifyHistoricalScope(scope,signal,{
  getActor:async()=>{const {data,error}=await supabase.auth.getUser();return error?null:data.user?.id??null},
  readConversation:async(s,signal)=>{const {data,error}=await supabase.from('service_conversations').select('id').eq('id',s.conversationId).eq('contact_id',s.contactId).eq('channel','whatsapp').abortSignal(signal).maybeSingle();return !error&&!!data},
  readMessage:async(s,signal)=>{const {data,error}=await supabase.from('service_messages').select('sender,message_type,media_url,media_mime_type').eq('id',s.messageId).eq('conversation_id',s.conversationId).eq('sender','customer').abortSignal(signal).maybeSingle();return error?null:data},
  getSessionActor:async()=>{const {data,error}=await supabase.auth.getSession();return error?null:data.session?.user.id??null}
 });
 if(!row||signal.aborted)return null;
 const ref=audioAttachmentReference(import.meta.env.VITE_SUPABASE_URL,row,mode);
 return ref?{...ref,actorId:row.actorId}:null;
}
export function CrmAudioReview({scope,onEvidence,active,mode='audio',getVideoTime}:{scope:CrmPrivateReviewScope;onEvidence:(scope:CrmPrivateReviewScope,e:CrmAudioEvidence|null)=>void;active:boolean;mode?:'audio'|'video';getVideoTime?:()=>number|null}){
 const isVideo=mode==='video';
 const [frames,setFrames]=useState<CrmVideoFrameEvidence[]>([]),[frameTime,setFrameTime]=useState('0');
 const [open,setOpen]=useState(false),[busy,setBusy]=useState(false),[text,setText]=useState(''),[automatic,setAutomatic]=useState(''),[checked,setChecked]=useState(false),[notice,setNotice]=useState(''),[languageNeeded,setLanguageNeeded]=useState(false),[elapsed,setElapsed]=useState<number|null>(null);
 const [progress,setProgress]=useState('');
 const [provisional,setProvisional]=useState(false);
 const hasEvidence=!!text.trim()||frames.length>0;
 const pending=useRef<AbortController|null>(null),reference=useRef<AudioReference|null>(null),callback=useRef(onEvidence);
 callback.current=onEvidence;
 const clear=()=>{pending.current?.abort();pending.current=null;reference.current=null;setBusy(false);setProgress('');setProvisional(false);setText('');setAutomatic('');setChecked(false);setNotice('');setElapsed(null);setLanguageNeeded(false);setFrames([]);setFrameTime('0')};
 // No per-message auth listener until the operator opens or analyzes this audio.
 useEffect(()=>()=>{pending.current?.abort();reference.current=null},[scope.contactId,scope.conversationId,scope.messageId]);
 const engaged=open||busy;
 useEffect(()=>{
  if(!engaged)return;
  const {data:{subscription}}=supabase.auth.onAuthStateChange((event,session)=>{
   if(event==='SIGNED_OUT'||(reference.current&&session?.user.id!==reference.current.actorId)){clear();setOpen(false);callback.current(scope,null)}
  });
  return ()=>subscription.unsubscribe();
 },[engaged,scope.contactId,scope.conversationId,scope.messageId]);
 const run=async(operation:'open'|'transcribe'|'confirm'|'frame')=>{
  if(pending.current)return;
  const ctl=new AbortController();pending.current=ctl;setBusy(true);setNotice('');setLanguageNeeded(false);
  const started=performance.now();
  let ctx:AudioContext|undefined;
  let stage:AudioReviewStage='access';
  const advance=(next:AudioReviewStage,label:string)=>{stage=next;setProgress(label)};
  advance('access','Conferindo acesso à mídia…');
  const current=()=>pending.current===ctl&&!ctl.signal.aborted;
  try{
   // Resume from the operator's gesture before any network awaits.
   if(operation==='transcribe'){advance('device','Iniciando áudio local…');ctx=new AudioContext();const localContext=ctx;ctl.signal.addEventListener('abort',()=>{void localContext.close().catch(()=>{})},{once:true});await ctx.resume()}
   advance('access','Conferindo acesso à mídia…');
   const verified=await resolveAudio(scope,ctl.signal,mode);
   if(!current())return;
   if(!verified||(reference.current&&!sameAudioReference(reference.current,verified)))throw new Error('scope');
   reference.current=verified;
   if(operation==='open'){setOpen(true);return}
   if(operation==='confirm'){
    advance('confirm','Confirmando evidência…');
    const origin=automatic?(!provisional&&text.trim()===automatic.trim()?'local_recognition':'local_reviewed'):'operator_transcription';
    const evidence=isVideo?projectVideoEvidence(scope,text,origin,frames):projectAudioEvidence(scope,text,origin);
    if(!checked||!evidence)throw new Error('review');
    callback.current(scope,evidence);setNotice(isVideo?'Evidências do vídeo disponíveis no Assistente CRM.':'Transcrição conferida disponível no Assistente CRM.');return;
   }
   setChecked(false);callback.current(scope,null);setElapsed(null);
   if(operation==='frame'){
    const seconds=Number(frameTime);
    if(!isVideo||!frameTime.trim()||!Number.isFinite(seconds)||seconds<0||seconds>CRM_VIDEO_MAX_SECONDS||frames.length>=CRM_VIDEO_MAX_FRAMES)throw new Error('video_limit');
    advance('download','Lendo o vídeo original…');
    const bytes=await readAudioBytes(verified,ctl.signal,fetch,CRM_VIDEO_MAX_BYTES);
    if(!current())return;
    const before=await resolveAudio(scope,ctl.signal,mode);if(!current())return;
    if(!sameAudioReference(verified,before))throw new Error('scope');
    advance('frame','Reconhecendo texto do quadro…');
    const frame=await recognizeVideoFrame(bytes,verified.mime,seconds,ctl.signal);
    if(!current())return;
    const after=await resolveAudio(scope,ctl.signal,mode);if(!current())return;
    if(!sameAudioReference(verified,after))throw new Error('scope');
    if(!frame){setNotice('Nenhum texto legível suficiente neste quadro. Não foi criada evidência.');return}
    setFrames(previous=>[...previous.filter(f=>f.seconds!==frame.seconds),frame].slice(0,CRM_VIDEO_MAX_FRAMES));
    setElapsed((performance.now()-started)/1000);setNotice('Confira o texto reconhecido com o quadro original.');return;
   }
   advance('language','Verificando português local…');
   const availability=await localAudioAvailability();
   if(!current())return;
   if(availability==='downloadable'||availability==='downloading'){setLanguageNeeded(true);setNotice('Prepare o idioma local do navegador e tente novamente.');return}
   if(availability!=='available'){setNotice('Reconhecimento local em português indisponível neste navegador. Ouça o original e registre a transcrição manualmente.');return}
   advance('download','Lendo o arquivo original…');
   const bytes=await readAudioBytes(verified,ctl.signal,fetch,isVideo?CRM_VIDEO_MAX_BYTES:undefined);
   if(!current())return;
   advance('decode','Decodificando a faixa de áudio…');
   const decoded=await ctx!.decodeAudioData(bytes);
   if(!current())return;
   const before=await resolveAudio(scope,ctl.signal,mode);
   if(!current())return;
   if(!sameAudioReference(verified,before))throw new Error('scope');
   advance('recognition','Transcrevendo a fala localmente…');
   let draftProvisional=false;
   const transcript=await recognizeLocalAudio(ctx!,decoded,ctl.signal,undefined,()=>{if(current())advance('retry','Repetindo o reconhecimento local uma vez…')},()=>{draftProvisional=true});
   if(!current())return;
   const after=await resolveAudio(scope,ctl.signal,mode);
   if(!current())return;
   if(!sameAudioReference(verified,after))throw new Error('scope');
   setAutomatic(transcript);setText(transcript);setProvisional(draftProvisional);setElapsed((performance.now()-started)/1000);setNotice(draftProvisional?'O navegador retornou um rascunho parcial. Confira e complete todo o conteúdo ouvindo o original antes de encaminhar.':'Confira o texto ouvindo o áudio original.');
  }catch(error){
   if(!current())return;
   if(error instanceof Error&&error.message==='scope'){reference.current=null;setOpen(false);setText('');setAutomatic('');setProvisional(false);setFrames([]);setChecked(false);callback.current(scope,null);setNotice('Acesso à mídia não confirmado.')}
   else setNotice(audioReviewErrorMessage(stage,error));
  }finally{if(ctx)await ctx.close().catch(()=>{});if(current()){pending.current=null;setBusy(false);setProgress('')}}
 };
 const prepare=async()=>{
  if(pending.current)return;
  const ctl=new AbortController();pending.current=ctl;setBusy(true);setNotice('');setProgress('Preparando idioma português local…');
  try{const ok=await prepareLocalAudioLanguage();if(!ctl.signal.aborted)setNotice(ok?'Idioma preparado. Clique em Transcrever localmente.':'Idioma local não preparado. Utilize a conferência manual.')}
  catch{if(!ctl.signal.aborted)setNotice('Não foi possível preparar o idioma local.')}
  finally{if(pending.current===ctl){pending.current=null;setBusy(false);setProgress('')}}
 };
 return <div className="space-y-1.5 rounded border bg-background p-2 text-xs whitespace-normal">
  <div className="flex flex-wrap items-center gap-2">
   <Button type="button" size="sm" variant="outline" disabled={busy} onClick={()=>open?(clear(),setOpen(false)):void run('open')}>{open?'Fechar análise':busy?'Conferindo acesso…':isVideo?'Analisar vídeo':'Analisar áudio'}</Button>
   {active&&<span className="text-emerald-700 dark:text-emerald-300">No Assistente</span>}
   {busy&&<Button type="button" size="sm" variant="ghost" onClick={()=>{clear();callback.current(scope,null)}}>Cancelar</Button>}
  </div>
  {open&&<>
   <p className="text-muted-foreground">Somente nesta sessão. Reconhecimento no dispositivo, sem enviar o áudio a IA externa. Limite automático: {CRM_AUDIO_MAX_SECONDS} segundos; disponibilidade depende do navegador, formato e idioma. {isVideo&&'O vídeo é analisado por fala e texto dos quadros selecionados; não há interpretação visual geral.'}</p>
   <Button type="button" variant="outline" size="sm" disabled={busy} onClick={()=>void run('transcribe')}>{busy?'Processando…':isVideo?'Transcrever fala do vídeo':'Transcrever localmente'}</Button>
   {languageNeeded&&<Button type="button" variant="outline" size="sm" disabled={busy} onClick={()=>void prepare()}>Preparar idioma local</Button>}
   {(progress||notice)&&<p role="status" aria-live="polite" className="rounded border bg-muted/50 p-2 font-medium">{progress||notice}</p>}
   {isVideo&&<div className="space-y-2 rounded border p-2"><p className="font-medium">Texto de quadro do vídeo</p><p className="text-muted-foreground">Selecione um instante no vídeo original (0 a 120 s). Até três quadros; arquivo até 20 MiB.</p><div className="flex flex-wrap items-end gap-2"><label>Instante (segundos)<input type="number" min="0" max={CRM_VIDEO_MAX_SECONDS} step="0.1" value={frameTime} disabled={busy} onChange={e=>setFrameTime(e.target.value)} className="block w-24 rounded border bg-background px-2 py-1"/></label>{getVideoTime&&<Button type="button" size="sm" variant="ghost" disabled={busy} onClick={()=>{const time=getVideoTime();if(time===null||!Number.isFinite(time)||time<0||time>CRM_VIDEO_MAX_SECONDS){setNotice('Posicione o vídeo entre 0 e 120 segundos e tente novamente.');return}setFrameTime(String(Math.floor(time*1000)/1000));setNotice('Posição do vídeo selecionada.')}}>Usar posição do vídeo</Button>}<Button type="button" size="sm" variant="outline" disabled={busy||frames.length>=CRM_VIDEO_MAX_FRAMES||!frameTime.trim()||!Number.isFinite(Number(frameTime))||Number(frameTime)<0||Number(frameTime)>CRM_VIDEO_MAX_SECONDS} onClick={()=>void run('frame')}>Ler texto do quadro</Button></div>{frames.map(frame=><div key={frame.seconds} className="border-t pt-1"><p className="font-medium">{formatVideoTime(frame.seconds)} · OCR {frame.confidence}/100</p><p className="whitespace-pre-wrap break-words">{frame.text}</p><button type="button" className="underline" disabled={busy} onClick={()=>{setFrames(previous=>previous.filter(f=>f.seconds!==frame.seconds));setChecked(false);callback.current(scope,null)}}>Remover quadro</button></div>)}</div>}
   {elapsed!==null&&<p>Tempo desta operação: {elapsed.toLocaleString('pt-BR',{maximumFractionDigits:1})} s.</p>}
   {provisional&&<p className="font-medium text-amber-700 dark:text-amber-300">Rascunho parcial: complete e confira com o original.</p>}
   <label className="block font-medium">Transcrição para conferência
    <Textarea className="mt-1 min-h-24" maxLength={CRM_AUDIO_MAX_TEXT} value={text} disabled={busy} placeholder="Ouça o original e confira ou registre o que foi efetivamente falado." onChange={e=>{setText(e.target.value);setChecked(false);callback.current(scope,null)}}/>
   </label>
   <label className="flex items-start gap-2"><input type="checkbox" checked={checked} disabled={busy||!hasEvidence} onChange={e=>{setChecked(e.target.checked);if(!e.target.checked)callback.current(scope,null)}}/>{isVideo?'Conferi a fala e/ou os quadros com o vídeo original.':'Conferi a transcrição com o áudio original.'}</label>
   <Button type="button" size="sm" disabled={busy||!checked||!hasEvidence} onClick={()=>void run('confirm')}>Usar informações no Assistente CRM</Button>
  </>}
  {!open&&(progress||notice)&&<p role="status" className="text-muted-foreground">{progress||notice}</p>}
 </div>
}
