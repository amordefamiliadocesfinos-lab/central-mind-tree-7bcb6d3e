import {useEffect,useRef,useState} from 'react';
import {Button} from '@/components/ui/button';
import {operationStatusView,type OperationIdentity} from '@/lib/financial/protectedOperationView';

// Candidate for the coordinated P04 cut. No automatic request, execution, retry,
// or legacy fallback. The caller must retain the same identity after uncertainty.
export type ProtectedOperationTransport={
 status:(id:string)=>Promise<unknown>;
 apply:(id:string)=>Promise<unknown>;
};
export function ProtectedOperationPanel({identity,transport,priorUncertain,onUncertain}:{identity:OperationIdentity;transport:ProtectedOperationTransport;priorUncertain:boolean;onUncertain:(id:string)=>void}){
 // A keyed child prevents a late response from crossing requests.
 return <Operation key={identity.requestId+':'+identity.kind+':'+identity.payloadHash} identity={identity} transport={transport} priorUncertain={priorUncertain} onUncertain={onUncertain}/>;
}
function Operation({identity,transport,priorUncertain,onUncertain}:{identity:OperationIdentity;transport:ProtectedOperationTransport;priorUncertain:boolean;onUncertain:(id:string)=>void}){
 const [raw,setRaw]=useState<unknown>(null),[busy,setBusy]=useState(false),[confirmed,setConfirmed]=useState(false),[uncertain,setUncertain]=useState(false),[now,setNow]=useState(Date.now),[error,setError]=useState('');
 const lock=useRef(false),alive=useRef(true);
 useEffect(()=>{alive.current=true;const t=window.setInterval(()=>setNow(Date.now()),1000);return()=>{alive.current=false;window.clearInterval(t);};},[]);
 const view=operationStatusView(raw,identity,now,uncertain||priorUncertain);
 const refresh=async()=>{
  if(lock.current)return;
  lock.current=true;setBusy(true);setConfirmed(false);setError('');
  try{const response=await transport.status(identity.requestId);if(alive.current){setRaw(response);setNow(Date.now());}}
  catch{if(alive.current){setRaw(null);setError('Consulta indisponível. Mantenha a referência; não repita a operação.');}}
  finally{lock.current=false;if(alive.current)setBusy(false);}
 };
 const execute=async()=>{
  if(lock.current||!confirmed||!operationStatusView(raw,identity,Date.now(),uncertain||priorUncertain).canExecute)return;
  lock.current=true;setBusy(true);setConfirmed(false);setError('');
  // Once dispatched, only a valid historical status can resolve the result.
  setUncertain(true);
  try{
   onUncertain(identity.requestId);
   await transport.apply(identity.requestId);
   const response=await transport.status(identity.requestId);
   if(alive.current){setRaw(response);setNow(Date.now());}
  }catch{if(alive.current){setRaw(null);setError('Resultado incerto. Consulte a mesma solicitação antes de qualquer nova ação.');}}
  finally{lock.current=false;if(alive.current)setBusy(false);}
 };
 return <section className="rounded border p-3 space-y-3 text-sm" aria-label="Operação financeira protegida">
  <h3 className="font-semibold">{identity.kind==='transfer'?'Transferência protegida':'Pagamento protegido de fatura'}</h3>
  <p className="break-all text-xs">Solicitação: {identity.requestId}</p>
  <p role="status">{view.message}</p>
  {error&&<p role="alert" className="text-destructive">{error}</p>}
  {view.state==='executed'&&view.receipt&&<div className="space-y-1 rounded border p-2"><strong>Recibo histórico</strong>{identity.kind==='transfer'?<><p className="break-all">Débito: {String(view.receipt.debit)}</p><p className="break-all">Crédito: {String(view.receipt.credit)}</p></>:<p>Compras registradas: {String(view.receipt.count)}</p>}<p className="text-xs">Não comprova saldo atual nem conciliação.</p></div>}
  {view.canExecute&&!busy&&<label className="flex items-start gap-2"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>Confirmo a execução da solicitação identificada e autorizada.</label>}
  <div className="flex flex-wrap gap-2"><Button type="button" variant="outline" disabled={busy} onClick={refresh}>Consultar situação</Button>{view.canExecute&&<Button type="button" disabled={busy||!confirmed} onClick={execute}>Executar operação autorizada</Button>}</div>
 </section>;
}
