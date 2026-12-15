import {useEffect,useState,useRef} from 'react';
import {Button} from '@/components/ui/button';
import {ProtectedOwnerDecision} from './ProtectedOwnerDecision';
import {ProtectedOperationConnection,protectedOperationTransport} from './ProtectedOperationConnection';
import {readProtectedReference,recoverReferenceFromStatus,recoveredOperationIdentity,releaseExecutedReference,releaseClosedReference,operationStatusView,type OperationIdentity} from '@/lib/financial/protectedOperationView';

export function protectedReferencePresent(kind:OperationIdentity['kind']){
 try{return readProtectedReference(localStorage,kind)!==null;}catch{return true;}
}
export function ProtectedOperationRecovery({kind,revision,onChanged,allowExecution}:{kind:OperationIdentity['kind'];revision:number;onChanged:()=>void;allowExecution:boolean}){
 const [ref,setRef]=useState<ReturnType<typeof readProtectedReference>>(null),[identity,setIdentity]=useState<OperationIdentity|null>(null);
 const [error,setError]=useState(''),[busy,setBusy]=useState(false),[confirmed,setConfirmed]=useState(false);
 const lock=useRef(false);
 const read=()=>{try{setRef(readProtectedReference(localStorage,kind));setIdentity(recoveredOperationIdentity(localStorage,kind));setError('');}catch{setError('Referência local indisponível. Não inicie outra operação.');setRef(null);setIdentity(null);}};
 useEffect(()=>{read();setConfirmed(false);},[kind,revision]);
 const recover=async()=>{
  if(lock.current||!ref)return;
  lock.current=true;setBusy(true);setError('');
  try{
   const raw=await protectedOperationTransport.status(ref.requestId);
   if(!ref.payloadHash){const key='fin-protected-uncertain-v1:'+ref.requestId;localStorage.setItem(key,'1');if(localStorage.getItem(key)!=='1')throw Error('Referência não preservada.');}
   recoverReferenceFromStatus(localStorage,kind,raw,Date.now());read();onChanged();
  }catch{setError('Consulta não confirmada. Preserve a mesma referência; não envie novamente.');}
  finally{lock.current=false;setBusy(false);}
 };
 const release=async()=>{
  if(lock.current||!confirmed||!identity)return;
  lock.current=true;setBusy(true);setError('');
  try{
   const raw=await protectedOperationTransport.status(identity.requestId);
   const state=operationStatusView(raw,identity,Date.now(),true).state;
   if(state==='closed')releaseClosedReference(localStorage,kind,raw,Date.now(),true);
   else if(state==='executed')releaseExecutedReference(localStorage,kind,raw,Date.now(),true);
   else throw Error('Recibo ou encerramento não confirmado.');read();setConfirmed(false);onChanged();
  }catch{setError('Não foi possível confirmar o recibo ou o encerramento administrativo. Referência mantida.');}
  finally{lock.current=false;setBusy(false);}
 };
 if(!ref&&!error)return null;
 return <div className="rounded border p-3 space-y-2 text-sm">
  <strong>Recuperação de solicitação protegida</strong>
  {error&&<p role="alert" className="text-destructive">{error}</p>}
  {ref&&<><p className="break-all text-xs">Referência preservada: {ref.requestId}</p>{!identity?<><p>Confirmação inicial ausente. A recuperação não autoriza executar; encaminhe à revisão.</p><Button type="button" variant="outline" disabled={busy} onClick={recover}>Consultar a mesma solicitação</Button></>:<>
   {allowExecution&&<ProtectedOwnerDecision key={identity.requestId+':'+identity.payloadHash} identity={identity}/>}
   <ProtectedOperationConnection identity={identity} allowExecution={allowExecution}/>
   <label className="flex gap-2 items-start"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>Conferi os movimentos do recibo histórico ou a decisão de encerramento administrativo.</label>
   <Button type="button" variant="outline" disabled={!confirmed||busy} onClick={release}>Conferir resolução e liberar referência</Button>
   <p className="text-xs text-muted-foreground">Solicitação ausente, expirada ou incerta exige revisão competente; não é liberada automaticamente.</p>
  </>}</>}
 </div>;
}
