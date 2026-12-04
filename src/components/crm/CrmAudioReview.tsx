import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { supabase } from '@/integrations/supabase/client';
import type { CrmPrivateReviewScope } from '@/lib/crm/privateDocumentPilot';
import { audioAttachmentReference, verifyHistoricalScope, sameAudioReference, readAudioBytes, localAudioAvailability, prepareLocalAudioLanguage, recognizeLocalAudio, projectAudioEvidence, CRM_AUDIO_MAX_TEXT, CRM_AUDIO_MAX_SECONDS, type AudioReference, type CrmAudioEvidence } from '@/lib/crm/audioReview';

async function resolveAudio(scope:CrmPrivateReviewScope,signal:AbortSignal):Promise<AudioReference|null>{
 const row=await verifyHistoricalScope(scope,signal,{
  getActor:async()=>{const {data,error}=await supabase.auth.getUser();return error?null:data.user?.id??null},
  readConversation:async(s,signal)=>{const {data,error}=await supabase.from('service_conversations').select('id').eq('id',s.conversationId).eq('contact_id',s.contactId).eq('channel','whatsapp').abortSignal(signal).maybeSingle();return !error&&!!data},
  readMessage:async(s,signal)=>{const {data,error}=await supabase.from('service_messages').select('sender,message_type,media_url,media_mime_type').eq('id',s.messageId).eq('conversation_id',s.conversationId).eq('sender','customer').abortSignal(signal).maybeSingle();return error?null:data},
  getSessionActor:async()=>{const {data,error}=await supabase.auth.getSession();return error?null:data.session?.user.id??null}
 });
 if(!row||signal.aborted)return null;
 const ref=audioAttachmentReference(import.meta.env.VITE_SUPABASE_URL,row);
 return ref?{...ref,actorId:row.actorId}:null;
}
export function CrmAudioReview({scope,onEvidence,active}:{scope:CrmPrivateReviewScope;onEvidence:(scope:CrmPrivateReviewScope,e:CrmAudioEvidence|null)=>void;active:boolean}){
 const [open,setOpen]=useState(false),[busy,setBusy]=useState(false),[text,setText]=useState(''),[automatic,setAutomatic]=useState(''),[checked,setChecked]=useState(false),[notice,setNotice]=useState(''),[languageNeeded,setLanguageNeeded]=useState(false),[elapsed,setElapsed]=useState<number|null>(null);
 const pending=useRef<AbortController|null>(null),reference=useRef<AudioReference|null>(null),callback=useRef(onEvidence);
 callback.current=onEvidence;
 const clear=()=>{pending.current?.abort();pending.current=null;reference.current=null;setBusy(false);setText('');setAutomatic('');setChecked(false);setNotice('');setElapsed(null);setLanguageNeeded(false)};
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
 const run=async(mode:'open'|'transcribe'|'confirm')=>{
  if(pending.current)return;
  const ctl=new AbortController();pending.current=ctl;setBusy(true);setNotice('');setLanguageNeeded(false);
  const started=performance.now();
  let ctx:AudioContext|undefined;
  const current=()=>pending.current===ctl&&!ctl.signal.aborted;
  try{
   // Resume from the operator's gesture before any network awaits.
   if(mode==='transcribe'){ctx=new AudioContext();const localContext=ctx;ctl.signal.addEventListener('abort',()=>{void localContext.close().catch(()=>{})},{once:true});await ctx.resume()}
   const verified=await resolveAudio(scope,ctl.signal);
   if(!current())return;
   if(!verified||(reference.current&&!sameAudioReference(reference.current,verified)))throw new Error('scope');
   reference.current=verified;
   if(mode==='open'){setOpen(true);return}
   if(mode==='confirm'){
    const origin=automatic?(text.trim()===automatic.trim()?'local_recognition':'local_reviewed'):'operator_transcription';
    const evidence=projectAudioEvidence(scope,text,origin);
    if(!checked||!evidence)throw new Error('review');
    callback.current(scope,evidence);setNotice('Transcrição conferida disponível no Assistente CRM.');return;
   }
   setChecked(false);callback.current(scope,null);setElapsed(null);
   const availability=await localAudioAvailability();
   if(!current())return;
   if(availability==='downloadable'||availability==='downloading'){setLanguageNeeded(true);setNotice('Prepare o idioma local do navegador e tente novamente.');return}
   if(availability!=='available'){setNotice('Reconhecimento local em português indisponível neste navegador. Ouça o original e registre a transcrição manualmente.');return}
   const bytes=await readAudioBytes(verified,ctl.signal);
   if(!current())return;
   const decoded=await ctx!.decodeAudioData(bytes);
   if(!current())return;
   const before=await resolveAudio(scope,ctl.signal);
   if(!current())return;
   if(!sameAudioReference(verified,before))throw new Error('scope');
   const transcript=await recognizeLocalAudio(ctx!,decoded,ctl.signal);
   if(!current())return;
   const after=await resolveAudio(scope,ctl.signal);
   if(!current())return;
   if(!sameAudioReference(verified,after))throw new Error('scope');
   setAutomatic(transcript);setText(transcript);setElapsed((performance.now()-started)/1000);setNotice('Confira o texto ouvindo o áudio original.');
  }catch(error){
   if(!current())return;
   if(error instanceof Error&&error.message==='scope'){reference.current=null;setOpen(false);setText('');setAutomatic('');setChecked(false);callback.current(scope,null);setNotice('Acesso ao áudio não confirmado.')}
   else setNotice('Não foi possível concluir esta operação. Confira o original; a transcrição manual continua disponível quando o acesso está confirmado.');
  }finally{if(ctx)await ctx.close().catch(()=>{});if(current()){pending.current=null;setBusy(false)}}
 };
 const prepare=async()=>{
  if(pending.current)return;
  const ctl=new AbortController();pending.current=ctl;setBusy(true);
  try{const ok=await prepareLocalAudioLanguage();if(!ctl.signal.aborted)setNotice(ok?'Idioma preparado. Clique em Transcrever localmente.':'Idioma local não preparado. Utilize a conferência manual.')}
  catch{if(!ctl.signal.aborted)setNotice('Não foi possível preparar o idioma local.')}
  finally{if(pending.current===ctl){pending.current=null;setBusy(false)}}
 };
 return <div className="space-y-1.5 rounded border bg-background p-2 text-xs whitespace-normal">
  <div className="flex flex-wrap items-center gap-2">
   <Button type="button" size="sm" variant="outline" disabled={busy} onClick={()=>open?(clear(),setOpen(false)):void run('open')}>{open?'Fechar análise de áudio':busy?'Conferindo acesso…':'Analisar áudio'}</Button>
   {active&&<span className="text-emerald-700 dark:text-emerald-300">No Assistente</span>}
   {busy&&<Button type="button" size="sm" variant="ghost" onClick={()=>{clear();callback.current(scope,null)}}>Cancelar</Button>}
  </div>
  {open&&<>
   <p className="text-muted-foreground">Somente nesta sessão. Reconhecimento no dispositivo, sem enviar o áudio a IA externa. Limite automático: {CRM_AUDIO_MAX_SECONDS} segundos; disponibilidade depende do navegador e idioma.</p>
   <Button type="button" variant="outline" size="sm" disabled={busy} onClick={()=>void run('transcribe')}>{busy?'Processando…':'Transcrever localmente'}</Button>
   {languageNeeded&&<Button type="button" variant="outline" size="sm" disabled={busy} onClick={()=>void prepare()}>Preparar idioma local</Button>}
   {elapsed!==null&&<p>Tempo desta transcrição: {elapsed.toLocaleString('pt-BR',{maximumFractionDigits:1})} s.</p>}
   <label className="block font-medium">Transcrição para conferência
    <Textarea className="mt-1 min-h-24" maxLength={CRM_AUDIO_MAX_TEXT} value={text} disabled={busy} placeholder="Ouça o original e confira ou registre o que foi efetivamente falado." onChange={e=>{setText(e.target.value);setChecked(false);callback.current(scope,null)}}/>
   </label>
   <label className="flex items-start gap-2"><input type="checkbox" checked={checked} disabled={busy||!text.trim()} onChange={e=>{setChecked(e.target.checked);if(!e.target.checked)callback.current(scope,null)}}/>Conferi a transcrição com o áudio original.</label>
   <Button type="button" size="sm" disabled={busy||!checked||!text.trim()} onClick={()=>void run('confirm')}>Usar informações no Assistente CRM</Button>
  </>}
  {notice&&<p role="status" className="text-muted-foreground">{notice}</p>}
 </div>
}
