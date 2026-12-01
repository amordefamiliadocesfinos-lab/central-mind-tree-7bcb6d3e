// E2.4 candidate: no runtime registration, external provider or commercial authority.
const validKey=k=>typeof k==='string'&&/^[0-9a-f]{64}$/.test(k);
const positive=n=>Number.isSafeInteger(n)&&n>0;
export function pushTaskIdentity(eventKey){
 if(!validKey(eventKey))throw Error('invalid_event_key');
 return 'sho-push-v1-'+eventKey;
}
export function makePushDispatcher({enabled=false,claim,finish,enqueue,lookup,observe=()=>{}}={}){
 const report=(result)=>{try{observe({result});}catch{}return {result};};
 return async function dispatch(){
  if(enabled!==true||[claim,finish,enqueue,lookup].some(x=>typeof x!=='function'))return report('disabled');
  let c;try{c=await claim();}catch{return report('claim_unavailable');}
  if(c===null)return report('idle');
  if(!c||!validKey(c.eventKey)||!positive(c.generation)||!positive(c.attempt)||c.attempt>8)return report('invalid_claim');
  const task=Object.freeze({taskId:pushTaskIdentity(c.eventKey),eventKey:c.eventKey});
  const matches=r=>r&&r.taskId===task.taskId&&r.eventKey===task.eventKey&&r.status==='accepted';
  let receipt;
  try{receipt=await enqueue(task);}catch{/* ambiguous; reconcile before finishing */}
  if(!matches(receipt)){
   try{receipt=await lookup(task.taskId);}catch{/* leave retryable */}
  }
  const outcome=matches(receipt)?'accepted':'retry';
  try{
   if(await finish(c.eventKey,c.generation,outcome)!==true)return report('claim_lost');
  }catch{return report('finish_unconfirmed');}
  return report(outcome==='accepted'?'dispatched':'retry_scheduled');
 };
}
// A dispatched row is NOT proof of execution. Audit only, no automatic redrive.
export function assessDispatchRecovery({eventKey,queueReceipt,workerReceipt}={}){
 if(!validKey(eventKey))return 'review';
 const taskId=pushTaskIdentity(eventKey);
 if(workerReceipt?.eventKey===eventKey&&workerReceipt?.status==='completed')return 'completed';
 if(workerReceipt?.eventKey===eventKey&&workerReceipt?.status==='running')return 'worker_active';
 if(queueReceipt?.taskId===taskId&&queueReceipt?.eventKey===eventKey&&queueReceipt?.status==='accepted')return 'await_worker';
 return 'review_missing_execution';
}
