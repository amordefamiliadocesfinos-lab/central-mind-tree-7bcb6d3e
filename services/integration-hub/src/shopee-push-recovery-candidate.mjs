// E2.6 consultative recovery assessment. No writer, queue redrive or effect.
import {pushTaskIdentity} from './shopee-push-dispatch-candidate.mjs';
const key=k=>typeof k==='string'&&/^[0-9a-f]{64}$/.test(k);
const time=n=>Number.isSafeInteger(n)&&n>=0;
export function assessPushRecovery({eventKey,dispatchedAt,queue,worker,now,maxWaitMs=300000}={}){
 if(!key(eventKey)||!time(now)||!time(dispatchedAt)||dispatchedAt>now||!time(maxWaitMs)||maxWaitMs<1)return 'review_invalid';
 const taskId=pushTaskIdentity(eventKey);
 // Receipts are trusted-reader inputs, NOT proof of authentication. No retry here.
 if(worker!=null){
  if(worker.eventKey!==eventKey||worker.taskId!==taskId||!time(worker.observedAt)||worker.observedAt<dispatchedAt||worker.observedAt>now)return 'review_worker_receipt';
  if(worker.status==='completed')return 'shadow_completed';
  if(worker.status==='running'){
   if(!time(worker.leaseUntil)||worker.leaseUntil<=worker.observedAt)return 'review_worker_receipt';
   return worker.leaseUntil>now?'worker_active':'review_worker_expired';
  }
  return 'review_worker_receipt';
 }
 if(queue!=null){
  if(queue.eventKey!==eventKey||queue.taskId!==taskId||!time(queue.observedAt)||queue.observedAt<dispatchedAt||queue.observedAt>now||queue.status!=='accepted')return 'review_queue_receipt';
  if(now-queue.observedAt>maxWaitMs)return 'review_queue_stale';
  return now-dispatchedAt<maxWaitMs?'await_worker':'review_queue_overdue';
 }
 return now-dispatchedAt<maxWaitMs?'await_evidence':'review_missing_execution';
}
