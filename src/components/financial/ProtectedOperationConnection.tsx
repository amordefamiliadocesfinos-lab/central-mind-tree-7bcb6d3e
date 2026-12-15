import {useState} from 'react';
import {supabase} from '@/integrations/supabase/client';
import {ProtectedOperationPanel,type ProtectedOperationTransport} from './ProtectedOperationPanel';
import {readOperationRequest,reserveProtectedReference,acknowledgeProtectedReference,type OperationIdentity} from '@/lib/financial/protectedOperationView';

// Cut-ready transport for the existing LAB contract. Deliberately not mounted
// in AccountsManager: caller activation requires a coordinated authorized cut.
// No fallback to direct inserts, no automatic request or retry.
export const protectedOperationTransport:ProtectedOperationTransport={
 async status(id){
  const {data,error}=await (supabase.rpc as any)('fin_e3_operation_status_v1',{p_request:id});
  if(error)throw error;return data;
 },
 async apply(id){
  const {data,error}=await (supabase.rpc as any)('fin_e3_apply_operation_v1',{p_request:id});
  if(error)throw error;return data;
 }
};
function validIdentity(i:OperationIdentity){
 return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(i.requestId)&&/^[a-f0-9]{64}$/.test(i.payloadHash)&&['transfer','invoice'].includes(i.kind);
}
export function ProtectedOperationConnection({identity,allowExecution=true}:{identity:OperationIdentity;allowExecution?:boolean}){
 if(!validIdentity(identity))return <p role="alert">Identidade da solicitação não confirmada. Nenhuma execução disponível.</p>;
 return <Connection key={identity.requestId+':'+identity.kind+':'+identity.payloadHash} identity={identity} allowExecution={allowExecution}/>;
}
function Connection({identity,allowExecution}:{identity:OperationIdentity;allowExecution:boolean}){
 // Persist only an uncertainty flag keyed by opaque request ID, never payload or credentials.
 // Storage failure is fail-closed; caller must retain the identity separately.
 const key='fin-protected-uncertain-v1:'+identity.requestId;
 const [uncertain,setUncertain]=useState(()=>{try{return localStorage.getItem(key)!==null;}catch{return true;}});
 const mark=(id:string)=>{
  if(id!==identity.requestId)throw Error('Identidade divergente');
  setUncertain(true);
  localStorage.setItem(key,'1');
  if(localStorage.getItem(key)!=='1')throw Error('Não foi possível preservar a referência');
 };
 return <ProtectedOperationPanel identity={identity} transport={protectedOperationTransport} priorUncertain={uncertain||!allowExecution} onUncertain={mark}/>;
}

type TransferPayload={source_id:string;target_id:string;value:string;movement_date:string;note:string};
type InvoicePayload={card_id:string;source_id:string;movement_date:string;period_start:string;period_end:string;items:{id:string;value:string;paid:string;due_date:string}[]};
type RequestDraft={kind:'transfer';payload:TransferPayload}|{kind:'invoice';payload:InvoicePayload};
// Persist an opaque recovery reference before dispatch. No automatic retry or
// fallback, no payload stored locally. The caller must retain the original draft.
// Still a LAB candidate; mounting requires coordinated activation.
export async function requestProtectedOperation(requestId:string,draft:RequestDraft):Promise<OperationIdentity>{
 if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(requestId))throw Error('Identidade de solicitação inválida.');
 reserveProtectedReference(localStorage,draft.kind,requestId);
 const {data,error}=await (supabase.rpc as any)('fin_e3_request_operation_v1',{p_request:requestId,p_kind:draft.kind,p_payload:draft.payload});
 if(error)throw Error('Solicitação não confirmada. Preserve o ID e a proposta original.');
 const identity=readOperationRequest(data,requestId,draft.kind);
 acknowledgeProtectedReference(localStorage,identity);
 return identity;
}
