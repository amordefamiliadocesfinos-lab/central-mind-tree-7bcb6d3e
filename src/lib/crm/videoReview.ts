import type { CrmPrivateReviewScope } from './privateDocumentPilot';
import { projectAudioEvidence, type AudioOrigin, type CrmAudioEvidence, type CrmVideoFrameEvidence } from './audioReview';

export const CRM_VIDEO_MAX_BYTES=20*1024*1024;
export const CRM_VIDEO_MAX_FRAMES=3;
export const CRM_VIDEO_FRAME_MAX_TEXT=1800;
export const CRM_VIDEO_MAX_SECONDS=120;
const uuid=(s:string)=>/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
export function validVideoTime(value:number,duration:number){return Number.isFinite(value)&&Number.isFinite(duration)&&duration>0&&value>=0&&value<duration&&value<=CRM_VIDEO_MAX_SECONDS}
export function formatVideoTime(seconds:number){const t=Math.floor(seconds*1000);return String(Math.floor(t/60000)).padStart(2,'0')+':'+String(Math.floor(t/1000)%60).padStart(2,'0')+'.'+String(t%1000).padStart(3,'0')}
export function projectVideoFrame(seconds:number,text:unknown,confidence:unknown):CrmVideoFrameEvidence|null{
 if(!Number.isFinite(seconds)||seconds<0||seconds>CRM_VIDEO_MAX_SECONDS||typeof text!=='string'||typeof confidence!=='number'||!Number.isFinite(confidence)||confidence<60||confidence>100)return null;
 const normalized=text.trim();
 if(!normalized||normalized.length>CRM_VIDEO_FRAME_MAX_TEXT||/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(normalized)||!/[\p{L}\p{N}]/u.test(normalized))return null;
 return {seconds:Math.floor(seconds*1000)/1000,text:normalized,confidence:Math.round(confidence)};
}
export function projectVideoEvidence(scope:CrmPrivateReviewScope,transcript:string,origin:AudioOrigin,frames:CrmVideoFrameEvidence[]):CrmAudioEvidence|null{
 if(![scope.contactId,scope.conversationId,scope.messageId].every(uuid)||frames.length>CRM_VIDEO_MAX_FRAMES)return null;
 const speech=transcript.trim()?projectAudioEvidence(scope,transcript,origin):null;
 if(transcript.trim()&&!speech)return null;
 const valid=frames.map(f=>projectVideoFrame(f.seconds,f.text,f.confidence));
 if(valid.some(f=>!f)||(!speech&&!valid.length))return null;
 return {...scope,transcript:speech?.transcript??'',origin,topics:speech?.topics??[],modality:'video',frames:valid.filter((f):f is CrmVideoFrameEvidence=>f!==null).sort((a,b)=>a.seconds-b.seconds)};
}
function waitVideo(video:HTMLVideoElement,event:string,signal:AbortSignal,action:()=>void,ready:()=>boolean=()=>false){
 return new Promise<void>((resolve,reject)=>{
  let done=false;
  const finish=(err?:Error)=>{if(done)return;done=true;clearTimeout(timer);video.removeEventListener(event,onEvent);video.removeEventListener('error',onError);signal.removeEventListener('abort',onAbort);err?reject(err):resolve()};
  const onEvent=()=>finish(),onError=()=>finish(new Error('video_decode')),onAbort=()=>finish(new Error('cancelled'));
  const timer=setTimeout(()=>finish(new Error('video_timeout')),15000);
  video.addEventListener(event,onEvent,{once:true});video.addEventListener('error',onError,{once:true});signal.addEventListener('abort',onAbort,{once:true});
  if(signal.aborted){onAbort();return}
  try{action();if(ready())finish()}catch{onError()}
 });
}
type Worker={recognize:(image:HTMLCanvasElement,signal:AbortSignal)=>Promise<{text:unknown;confidence:unknown}>;terminate:()=>void};
type WorkerLoader=(signal:AbortSignal)=>Promise<Worker>;
async function loadExistingOcr(signal:AbortSignal):Promise<Worker>{
 // Fixed same-origin asset already distributed by crmOcrDistribution. No new OCR engine.
 const path='/crm-ocr-v1/adapter.mjs';
 const module=await import(/* @vite-ignore */ path);
 if(signal.aborted||typeof module.createWorker!=='function')throw new Error('ocr_unavailable');
 return module.createWorker(signal);
}
/** Operator-selected frame only; no sampling beyond the requested instant.
 * Timestamp is the decoded player's reported position, not a speech timestamp. */
export async function recognizeVideoFrame(bytes:ArrayBuffer,mime:string,seconds:number,signal:AbortSignal,loadWorker:WorkerLoader=loadExistingOcr){
 if(signal.aborted||!['video/mp4','video/webm','video/quicktime'].includes(mime)||!bytes.byteLength||bytes.byteLength>CRM_VIDEO_MAX_BYTES||!Number.isFinite(seconds)||seconds<0||seconds>CRM_VIDEO_MAX_SECONDS)throw new Error('video_limit');
 const player=document.createElement('video'),canvas=document.createElement('canvas');
 const url=URL.createObjectURL(new Blob([bytes],{type:mime}));
 player.preload='auto';player.muted=true;player.playsInline=true;
 let worker:Worker|undefined;
 try{
  await waitVideo(player,'loadedmetadata',signal,()=>{player.src=url;player.load()},()=>player.readyState>=1);
  if(!validVideoTime(seconds,player.duration)||player.videoWidth<=0||player.videoHeight<=0||player.videoWidth*player.videoHeight>3840*2160)throw new Error('video_limit');
  if(player.readyState<2)await waitVideo(player,'loadeddata',signal,()=>{},()=>player.readyState>=2);
  if(Math.abs(player.currentTime-seconds)>0.001)await waitVideo(player,'seeked',signal,()=>{player.currentTime=seconds},()=>!player.seeking&&Math.abs(player.currentTime-seconds)<0.001);
  if(signal.aborted||player.seeking||player.readyState<2||!validVideoTime(player.currentTime,player.duration))throw new Error('video_decode');
  const time=player.currentTime,scale=Math.min(1,1600/Math.max(player.videoWidth,player.videoHeight));
  canvas.width=Math.max(1,Math.floor(player.videoWidth*scale));canvas.height=Math.max(1,Math.floor(player.videoHeight*scale));
  const context=canvas.getContext('2d');if(!context)throw new Error('video_decode');
  context.drawImage(player,0,0,canvas.width,canvas.height);
  worker=await loadWorker(signal);if(signal.aborted)throw new Error('cancelled');
  const result=await worker.recognize(canvas,signal);if(signal.aborted)throw new Error('cancelled');
  return projectVideoFrame(time,result.text,result.confidence);
 }finally{
  worker?.terminate();canvas.width=0;canvas.height=0;player.pause();player.removeAttribute('src');player.load();URL.revokeObjectURL(url);
 }
}
