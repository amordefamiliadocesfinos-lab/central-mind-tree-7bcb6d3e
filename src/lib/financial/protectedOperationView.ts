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
