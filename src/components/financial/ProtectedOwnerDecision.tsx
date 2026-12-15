import { scopeBusinessQuery } from '@/lib/financial/businessContext';
import {useRef,useState} from 'react';
import {Button} from '@/components/ui/button';
import {supabase} from '@/integrations/supabase/client';
import {readOwnerOperationReview,type OperationIdentity,type OwnerOperationReview} from '@/lib/financial/protectedOperationView';

const cents=(v:string)=>BigInt(v.replace('.',''));
const reais=(n:bigint)=>'R$ '+(n/100n).toLocaleString('pt-BR')+','+String(n%100n).padStart(2,'0');
// Candidate mounted only in the protected cut. Never stores code, QR or token
// in the operation journal. Native Auth verifies MFA; server validates its proof.
export function ProtectedOwnerDecision({identity}:{identity:OperationIdentity}){
 const [review,setReview]=useState<OwnerOperationReview|null>(null),[labels,setLabels]=useState<Record<string,string>>({}),[factor,setFactor]=useState(''),[qr,setQr]=useState(''),[code,setCode]=useState(''),[confirm,setConfirm]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[noFactor,setNoFactor]=useState(false);
 const lock=useRef(false);
 const run=async(action:()=>Promise<void>)=>{
  if(lock.current)return;lock.current=true;setBusy(true);setMessage('');
  try{await action();}catch{setMessage('Confirmação não comprovada. Consulte a mesma solicitação; não crie outra.');}
  finally{lock.current=false;setBusy(false);setCode('');}
 };
 const load=()=>run(async()=>{
  setReview(null);setConfirm(false);setQr('');setFactor('');setNoFactor(false);
  const {data,error}=await (supabase.rpc as any)('fin_e3_review_operation_v1',{p_request:identity.requestId});
  if(error)throw error;
  const next=readOwnerOperationReview(data,identity,Date.now());
  const ids=[next.sourceId,next.kind==='transfer'?next.targetId:next.cardId];
  const accounts=await scopeBusinessQuery(supabase.from('financial_accounts').select('id,name')).in('id',ids);
  if(accounts.error||accounts.data?.length!==2||ids.some(id=>!accounts.data?.some(x=>x.id===id)))throw Error('Contas não confirmadas');
  setLabels(Object.fromEntries(accounts.data.map(x=>[x.id,x.name])));
  const factors=await supabase.auth.mfa.listFactors();
  if(factors.error)throw factors.error;
  const verified=factors.data.totp.filter(x=>x.status==='verified');
  setFactor(verified[0]?.id??'');setNoFactor(verified.length===0);setReview(next);
 });
 const enroll=()=>run(async()=>{
  if(!review||!noFactor||factor)throw Error('Configuração indisponível');
  const {data,error}=await supabase.auth.mfa.enroll({factorType:'totp',friendlyName:'Painel Central Financeiro'});
  if(error||!data?.totp?.qr_code)throw Error('Configuração indisponível');
  setFactor(data.id);setQr(data.totp.qr_code);setConfirm(false);
 });
 const verify=()=>run(async()=>{
  if(!review||!factor||!/^\d{6}$/.test(code)||(!qr&&!confirm)||review.expiresAt<=Date.now())throw Error('Confirmação inválida');
  const result=await supabase.auth.mfa.challengeAndVerify({factorId:factor,code});
  if(result.error)throw result.error;
  if(qr){setQr('');setNoFactor(false);setConfirm(false);setMessage('Autenticador configurado. Confira a operação e utilize um novo código para autorizá-la.');return;}
  const {data,error}=await (supabase.rpc as any)('fin_e3_decide_operation_v1',{p_request:identity.requestId,p_actor:review.actorId,p_session:review.sessionId,p_kind:identity.kind,p_hash:identity.payloadHash,p_confirm:true});
  if(error||data?.contract!=='fin-e3-authenticated-decision-v1'||data?.request_id!==identity.requestId||data?.payload_hash!==identity.payloadHash)throw Error('Decisão não confirmada');
  setReview(null);setConfirm(false);setMessage('Autorização registrada. Consulte a situação abaixo antes de executar. Nenhum pagamento foi efetuado pela autorização.');
 });
 return <section className="rounded border p-3 space-y-2 text-sm">
  <strong>Confirmação do proprietário</strong>
  <p className="text-xs">Confira os dados registrados no servidor. A autorização é individual; não executa a operação.</p>
  {message&&<p role="status">{message}</p>}
  {!review?<Button type="button" variant="outline" disabled={busy} onClick={load}>Conferir solicitação para autorizar</Button>:<>
   <p>Origem: <strong>{labels[review.sourceId]}</strong></p>
   <p>{review.kind==='transfer'?'Destino':'Cartão'}: <strong>{labels[review.kind==='transfer'?review.targetId:review.cardId]}</strong></p>
   <p>Data do movimento: {review.movementDate}</p>
   {review.kind==='transfer'?<><p>Valor: <strong>{reais(cents(review.value))}</strong></p><p className="break-words">Observação: {review.note||'—'}</p></>:<>
    <p>Período: {review.periodStart} a {review.periodEnd}</p><p>Total: <strong>{reais(review.items.reduce((n,x)=>n+cents(x.value)-cents(x.paid),0n))}</strong> · {review.items.length} compra(s)</p>
    <details><summary>Conferir compras</summary><div className="max-h-48 overflow-auto">{review.items.map(x=><div key={x.id} className="border-t py-1 break-all text-xs">{x.id} · vencimento {x.dueDate} · aberto {reais(cents(x.value)-cents(x.paid))}</div>)}</div></details>
   </>}
   {noFactor&&!qr&&<><p>Configure um autenticador de dois fatores uma única vez. Ao verificar o novo fator, outras sessões podem ser encerradas.</p><Button type="button" variant="outline" disabled={busy||!!factor} onClick={enroll}>Configurar meu autenticador</Button></>}
   {qr&&<><p>Escaneie o QR no seu aplicativo autenticador. Não compartilhe o código.</p><img className="w-40 h-40 bg-white" alt="QR para configuração do autenticador" src={qr}/></>}
   {factor&&<><label className="block">Código do autenticador<input type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={e=>setCode(e.target.value.replace(/[^0-9]/g,''))} className="block border rounded p-2 w-full" /></label>
   {!qr&&<label className="flex gap-2"><input type="checkbox" checked={confirm} onChange={e=>setConfirm(e.target.checked)}/>Confirmo exatamente os dados acima.</label>}
   <Button type="button" disabled={busy||code.length!==6||(!qr&&!confirm)} onClick={verify}>{qr?'Verificar configuração':'Autenticar e autorizar'}</Button></>}
  </>}
 </section>;
}
