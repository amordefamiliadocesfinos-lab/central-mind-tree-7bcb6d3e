// P04: pure presentation contract. No RPC calls, activation, or legacy fallback.
export type OperationIdentity={requestId:string;kind:'transfer'|'invoice';payloadHash:string};
type View={state:'pending'|'approved'|'executed'|'expired'|'review';canExecute:boolean;message:string;receipt:Record<string,unknown>|null};
const review=():View=>({state:'review',canExecute:false,message:'Resultado não confirmado. Consulte a mesma solicitação; não crie outra nem repita a baixa.',receipt:null});
function record(x:unknown):Record<string,unknown>|null{return x!==null&&typeof x==='object'&&!Array.isArray(x)?x as Record<string,unknown>:null;}
function timestamp(x:unknown):number{return typeof x==='string'?Date.parse(x):NaN;}
export function operationStatusView(raw:unknown,expected:OperationIdentity,now:number,uncertain=false):View{
 const s=record(raw);
 if(!s||!expected.requestId||!['transfer','invoice'].includes(expected.kind)||!/^[a-f0-9]{64}$/.test(expected.payloadHash)||s.contract!=='fin-e3-operation-status-v1'||s.request_id!==expected.requestId||s.kind!==expected.kind||s.payload_hash!==expected.payloadHash||!Number.isFinite(now))return review();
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
 if(!s||!requestId||!['transfer','invoice'].includes(kind)||s.contract!=='fin-e3-operation-request-v1'||s.request_id!==requestId||s.kind!==kind||typeof s.payload_hash!=='string'||!/^[a-f0-9]{64}$/.test(s.payload_hash)||!Number.isFinite(timestamp(s.expires_at))||!['pending','approved','executed','expired'].includes(String(s.state)))throw Error('Solicitação não confirmada. Preserve o mesmo ID; não gere outra automaticamente.');
 return {requestId,kind,payloadHash:s.payload_hash};
}
