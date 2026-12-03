// P04: pure presentation contract. No RPC calls, activation, or legacy fallback.
export type OperationIdentity={requestId:string;kind:'transfer'|'invoice';payloadHash:string};
type View={state:'pending'|'approved'|'executed'|'expired'|'closed'|'review';canExecute:boolean;message:string;receipt:Record<string,unknown>|null};
const review=():View=>({state:'review',canExecute:false,message:'Resultado não confirmado. Consulte a mesma solicitação; não crie outra nem repita a baixa.',receipt:null});
function record(x:unknown):Record<string,unknown>|null{return x!==null&&typeof x==='object'&&!Array.isArray(x)?x as Record<string,unknown>:null;}
function timestamp(x:unknown):number{return typeof x==='string'?Date.parse(x):NaN;}
export function operationStatusView(raw:unknown,expected:OperationIdentity,now:number,uncertain=false):View{
 const s=record(raw);
 if(!s||!expected.requestId||!['transfer','invoice'].includes(expected.kind)||!/^[a-f0-9]{64}$/.test(expected.payloadHash)||s.contract!=='fin-e3-operation-status-v1'||s.request_id!==expected.requestId||s.kind!==expected.kind||s.payload_hash!==expected.payloadHash||!Number.isFinite(now))return review();
 if(s.state==='closed'){
  if(s.receipt!==null||s.completed_at!==null||s.approved_until!==null||!Number.isFinite(timestamp(s.closed_at))||timestamp(s.closed_at)>now)return review();
  return {state:'closed',canExecute:false,message:'Encerramento administrativo confirmado; nenhuma execução autorizada.',receipt:null};
 }
 if(s.closed_at!=null)return review();
 const receipt=record(s.receipt);
 if(s.state==='executed'){
  if(!receipt||receipt.contract!=='fin-e3-operation-v1'||receipt.request_id!==expected.requestId||receipt.kind!==expected.kind||!Number.isFinite(timestamp(s.completed_at))||typeof receipt.replayed!=='boolean')return review();
  if(expected.kind==='transfer'&&(typeof receipt.debit!=='string'||typeof receipt.credit!=='string'||!receipt.debit||!receipt.credit||receipt.debit===receipt.credit))return review();
  if(expected.kind==='invoice'&&(typeof receipt.count!=='number'||!Number.isInteger(receipt.count)||receipt.count<1||receipt.count>500))return review();
  return {state:'executed',canExecute:false,message:'Execução histórica registrada. Consulte os movimentos para conferir a situação atual.',receipt};
 }
 if(s.receipt!==null||s.completed_at!==null)return review();
 if(s.state==='pending'&&timestamp(s.request_expires_at)>now&&s.approved_until===null)return {state:'pending',canExecute:false,message:'Aguardando autorização específica.',receipt:null};
 if(s.state==='approved'&&timestamp(s.approved_until)>now)return {state:'approved',canExecute:!uncertain,message:uncertain?'Resultado anterior incerto. Reconciliação necessária antes de executar.':'Autorização válida. Confirme explicitamente a operação.',receipt:null};
 if(s.state==='expired'||(s.state==='approved'&&Number.isFinite(timestamp(s.approved_until))&&timestamp(s.approved_until)<=now)||(s.state==='pending'&&Number.isFinite(timestamp(s.request_expires_at))&&timestamp(s.request_expires_at)<=now))return {state:'expired',canExecute:false,message:'Solicitação expirada; nenhuma execução automática.',receipt:null};
 return review();
}

/** Request acknowledgement supplies identity only, never authority to execute. */
export function readOperationRequest(raw:unknown,requestId:string,kind:OperationIdentity['kind']):OperationIdentity{
 const s=record(raw);
 if(!s||!requestId||!['transfer','invoice'].includes(kind)||s.contract!=='fin-e3-operation-request-v1'||s.request_id!==requestId||s.kind!==kind||typeof s.payload_hash!=='string'||!/^[a-f0-9]{64}$/.test(s.payload_hash)||!Number.isFinite(timestamp(s.expires_at))||!['pending','approved','executed','expired','closed'].includes(String(s.state)))throw Error('Solicitação não confirmada. Preserve o mesmo ID; não gere outra automaticamente.');
 return {requestId,kind,payloadHash:s.payload_hash};
}

/** Local recovery reference only. No payload, note, credential or financial value.
 * A per-browser slot is not a cross-device idempotency guarantee. */
type JournalStorage={getItem:(key:string)=>string|null;setItem:(key:string,value:string)=>void;removeItem:(key:string)=>void};
type JournalReference={requestId:string;kind:OperationIdentity['kind'];payloadHash:string|null};
const uuid=(id:unknown)=>typeof id==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
const journalKey=(kind:OperationIdentity['kind'])=>'fin-protected-request-v1:'+kind;
export function readProtectedReference(storage:JournalStorage,kind:OperationIdentity['kind']):JournalReference|null{
 const raw=storage.getItem(journalKey(kind));if(raw===null)return null;
 const x=record(JSON.parse(raw));
 if(!x||!uuid(x.requestId)||x.kind!==kind||(x.payloadHash!==null&&(typeof x.payloadHash!=='string'||!/^[a-f0-9]{64}$/.test(x.payloadHash))))throw Error('Referência local inválida; revisão necessária.');
 return {requestId:x.requestId as string,kind,payloadHash:x.payloadHash as string|null};
}
function preserveReference(storage:JournalStorage,x:JournalReference){
 const key=journalKey(x.kind),raw=JSON.stringify(x);
 storage.setItem(key,raw);
 if(storage.getItem(key)!==raw)throw Error('Referência não preservada; não execute.');
}
export function reserveProtectedReference(storage:JournalStorage,kind:OperationIdentity['kind'],requestId:string){
 if(!uuid(requestId)||!['transfer','invoice'].includes(kind))throw Error('Identidade inválida.');
 if(readProtectedReference(storage,kind)!==null)throw Error('Solicitação anterior preservada; consulte antes de criar outra.');
 preserveReference(storage,{requestId,kind,payloadHash:null});
}
export function acknowledgeProtectedReference(storage:JournalStorage,identity:OperationIdentity){
 const old=readProtectedReference(storage,identity.kind);
 if(!old||old.requestId!==identity.requestId||!uuid(identity.requestId)||!/^[a-f0-9]{64}$/.test(identity.payloadHash)||(old.payloadHash!==null&&old.payloadHash!==identity.payloadHash))throw Error('Referência divergente; revisão necessária.');
 preserveReference(storage,identity);
}
export function recoveredOperationIdentity(storage:JournalStorage,kind:OperationIdentity['kind']):OperationIdentity|null{
 const x=readProtectedReference(storage,kind);
 return x&&x.payloadHash?{requestId:x.requestId,kind:x.kind,payloadHash:x.payloadHash}:null;
}
// Only a caller with explicit reconciliation of a matching executed receipt
// may release the slot. An expired/missing/unknown status never clears it.
export function releaseExecutedReference(storage:JournalStorage,kind:OperationIdentity['kind'],raw:unknown,now:number,confirmed:boolean){
 const identity=recoveredOperationIdentity(storage,kind);
 if(!confirmed||!identity||operationStatusView(raw,identity,now).state!=='executed')throw Error('Recibo confirmado necessário para liberar a referência.');
 storage.removeItem(journalKey(kind));
 if(storage.getItem(journalKey(kind))!==null)throw Error('Não foi possível liberar a referência.');
}

/** Recover a lost acknowledgement from the same session-scoped status contract.
 * A recovered hash identifies the request; it never approves or repeats it. */
export function recoverReferenceFromStatus(storage:JournalStorage,kind:OperationIdentity['kind'],raw:unknown,now:number){
 const old=readProtectedReference(storage,kind),s=record(raw);
 if(!old||!s||s.contract!=='fin-e3-operation-status-v1'||s.request_id!==old.requestId||s.kind!==kind||typeof s.payload_hash!=='string'||!/^[a-f0-9]{64}$/.test(s.payload_hash))throw Error('Solicitação não confirmada.');
 const identity={requestId:old.requestId,kind,payloadHash:s.payload_hash};
 if(operationStatusView(raw,identity,now,true).state==='review')throw Error('Situação não confirmada.');
 acknowledgeProtectedReference(storage,identity);
 return identity;
}

/** Only explicit server closure (never expiration) can release an unexecuted reference. */
export function releaseClosedReference(storage:JournalStorage,kind:OperationIdentity['kind'],raw:unknown,now:number,confirmed:boolean){
 const identity=recoveredOperationIdentity(storage,kind);
 if(!confirmed||!identity||operationStatusView(raw,identity,now,true).state!=='closed')throw Error('Encerramento administrativo confirmado necessário.');
 storage.removeItem(journalKey(kind));
 if(storage.getItem(journalKey(kind))!==null)throw Error('Não foi possível liberar a referência.');
}

type OwnerReviewBase={actorId:string;sessionId:string;expiresAt:number;sourceId:string;movementDate:string};
export type OwnerOperationReview=OwnerReviewBase&(
 {kind:'transfer';targetId:string;value:string;note:string}|
 {kind:'invoice';cardId:string;periodStart:string;periodEnd:string;items:{id:string;value:string;paid:string;dueDate:string}[]}
);
const exactMoney=(v:unknown):v is string=>typeof v==='string'&&/^(0|[1-9][0-9]{0,13})\.[0-9]{2}$/.test(v)&&BigInt(v.replace('.',''))<=9007199254740991n;
const isoDate=(v:unknown):v is string=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v));
/** Render only the server-reviewed canonical values, not the mutable form. */
export function readOwnerOperationReview(raw:unknown,identity:OperationIdentity,now:number):OwnerOperationReview{
 const s=record(raw),p=record(s?.payload);
 if(!s||!p||s.contract!=='fin-e3-authenticated-review-v1'||s.request_id!==identity.requestId||s.kind!==identity.kind||s.payload_hash!==identity.payloadHash||!uuid(s.actor_id)||!uuid(s.session_id)||s.approved_until!==null||s.closed_at!==null||s.completed_at!==null||!Number.isFinite(now)||!(timestamp(s.request_expires_at)>now)||!uuid(p.source_id)||!isoDate(p.movement_date))throw Error('Solicitação não disponível para confirmação.');
 const base={actorId:s.actor_id as string,sessionId:s.session_id as string,expiresAt:timestamp(s.request_expires_at),sourceId:p.source_id as string,movementDate:p.movement_date};
 if(identity.kind==='transfer'){
  if(!uuid(p.target_id)||p.target_id===p.source_id||!exactMoney(p.value)||BigInt(p.value.replace('.',''))<=0n||typeof p.note!=='string')throw Error('Transferência não confirmada.');
  return {...base,kind:'transfer',targetId:p.target_id as string,value:p.value,note:p.note};
 }
 if(!uuid(p.card_id)||p.card_id===p.source_id||!isoDate(p.period_start)||!isoDate(p.period_end)||p.period_start>p.period_end||!Array.isArray(p.items)||p.items.length<1||p.items.length>500)throw Error('Fatura não confirmada.');
 const items=p.items.map(rawItem=>{
  const x=record(rawItem);
  if(!x||!uuid(x.id)||!exactMoney(x.value)||!exactMoney(x.paid)||BigInt(x.value.replace('.',''))<=BigInt(x.paid.replace('.',''))||!isoDate(x.due_date)||x.due_date<(p.period_start as string)||x.due_date>(p.period_end as string))throw Error('Compra não confirmada.');
  return {id:x.id as string,value:x.value,paid:x.paid,dueDate:x.due_date};
 });
 if(new Set(items.map(x=>x.id)).size!==items.length||items.reduce((n,x)=>n+BigInt(x.value.replace('.',''))-BigInt(x.paid.replace('.','')),0n)>9007199254740991n)throw Error('Fatura não confirmada.');
 return {...base,kind:'invoice',cardId:p.card_id as string,periodStart:p.period_start,periodEnd:p.period_end,items};
}

export type Gr01CutMode='legacy'|'staged'|'active'|'paused'|'unknown';
/** Only an explicitly missing RPC before cut may retain pre-install behavior.
 * A configured protected build or any other transport/contract error fails closed. */
export function readGr01CutMode(raw:unknown,error:unknown,protectedBuild:boolean):Gr01CutMode{
 if(error){const e=record(error);return !protectedBuild&&e?.code==='PGRST202'&&typeof e.message==='string'&&e.message.includes('fin_gr01_cut_status_v1')?'legacy':'unknown';}
 const s=record(raw);
 return s?.contract==='fin-gr01-cut-v1'&&(s.mode==='staged'||s.mode==='active'||s.mode==='paused')?s.mode:'unknown';
}
