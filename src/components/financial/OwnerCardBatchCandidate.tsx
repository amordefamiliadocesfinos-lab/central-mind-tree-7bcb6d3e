import {useEffect,useRef,useState} from 'react';
import {Button} from '@/components/ui/button';
import {supabase} from '@/integrations/supabase/client';

type Purchase={mode:string;type:string;hash:string;description:string;external_id:string;movement_date:string;value:string;category_id:string};
type Props={accountId:string;accountName:string;fileName:string;rows:Purchase[];disabled:boolean;onImported:()=>void;onUncertain:()=>void;onBusyChange:(busy:boolean)=>void};
const contract='fin-g3-owner-batch-candidate-v1';
const equal=(a:unknown,b:unknown):boolean=>{
 if(a===b)return true;
 if(Array.isArray(a)&&Array.isArray(b))return a.length===b.length&&a.every((v,i)=>equal(v,b[i]));
 if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)||Array.isArray(b))return false;
 const x=a as Record<string,unknown>,y=b as Record<string,unknown>;
 return Object.keys(x).length===Object.keys(y).length&&Object.keys(x).every(k=>Object.prototype.hasOwnProperty.call(y,k)&&equal(x[k],y[k]));
};
// Candidate is absent unless the server explicitly reports this specific account scope.
// It never uses or grants the existing G3 authorization, nor authorizes corrections.
export function OwnerCardBatchCandidate({accountId,accountName,fileName,rows,disabled,onImported,onUncertain,onBusyChange}:Props){
 const [ready,setReady]=useState(false),[request,setRequest]=useState<{id:string;challengeId:string;expiresAt:number}|null>(null),[factor,setFactor]=useState(''),[code,setCode]=useState(''),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const inFlight=useRef(false),requestId=useRef<string|null>(null),challengeRef=useRef<{id:string;factorId:string}|null>(null),alive=useRef(true);
 useEffect(()=>{alive.current=true;let active=true;
  void Promise.resolve((supabase.rpc as any)('fin_g3_owner_card_status_candidate_v1',{p_account:accountId})).then(({data,error})=>{
   if(active)setReady(!error&&data?.contract===contract&&data?.account_id===accountId&&data?.ready===true);
  },()=>{if(active)setReady(false);});
  return()=>{active=false;alive.current=false;};
 },[accountId]);
 const run=async(fn:()=>Promise<void>)=>{
  if(inFlight.current||disabled)return;
  inFlight.current=true;onBusyChange(true);setBusy(true);setMessage('');
  try{await fn();}catch{if(alive.current)setMessage('Não foi possível confirmar a solicitação. Nenhuma liberação é presumida.');}
  finally{inFlight.current=false;onBusyChange(false);if(alive.current){setBusy(false);setCode('');}}
 };
 const prepare=()=>run(async()=>{
  const factors=await supabase.auth.mfa.listFactors();
  if(factors.error)throw factors.error;
  const verified=factors.data.totp.find(x=>x.status==='verified');
  if(!verified){setMessage('Configure seu autenticador na área de segurança da conta antes de autorizar.');return;}
  const id=requestId.current??crypto.randomUUID();requestId.current=id;
  const {data,error}=await (supabase.rpc as any)('fin_g3_owner_card_prepare_candidate_v1',{p_id:id,p_account:accountId,p_file_name:fileName,p_rows:rows});
  if(error){if(error.message==='another owner batch pending'){setMessage('Já existe um lote aguardando confirmação nesta sessão. Conclua o lote original ou aguarde sua expiração.');return;}throw error;}
  const expiresAt=Date.parse(data?.expires_at);
  if(data?.contract!==contract||data.request_id!==id||data.account_id!==accountId||data.file_name!==fileName||!equal(data.rows,rows)||!Number.isFinite(expiresAt)||expiresAt<=Date.now())throw Error('Batch mismatch');
  if(!alive.current)return;
  let challenge=challengeRef.current;
  if(!challenge){
   const native=await supabase.auth.mfa.challenge({factorId:verified.id});
   if(native.error||!native.data?.id)throw Error('Native challenge unavailable');
   challenge={id:native.data.id,factorId:verified.id};challengeRef.current=challenge;
  }
  if(challenge.factorId!==verified.id)throw Error('Factor changed');
  const binding=await (supabase.rpc as any)('fin_g3_owner_card_bind_candidate_v1',{p_id:id,p_factor:challenge.factorId,p_challenge:challenge.id});
  if(binding.error||binding.data?.contract!=='fin-g3-owner-challenge-candidate-v1'||binding.data.request_id!==id||binding.data.challenge_id!==challenge.id||binding.data.factor_id!==challenge.factorId)throw Error('Challenge binding not confirmed');
  if(alive.current){setRequest({id,challengeId:challenge.id,expiresAt});setFactor(challenge.factorId);}
 });
 const confirm=()=>run(async()=>{
  if(!request||request.expiresAt<=Date.now()||!factor||!/^\d{6}$/.test(code))throw Error('Invalid confirmation');
  const proof=await supabase.auth.mfa.verify({factorId:factor,challengeId:request.challengeId,code});
  if(proof.error)throw proof.error;
  if(!alive.current)return;
  // From this point a lost response can hide a successful write. Never submit a fresh batch.
  try{
   const {data,error}=await (supabase.rpc as any)('fin_g3_owner_card_confirm_candidate_v1',{p_id:request.id,p_confirm:true});
   if(error||data?.contract!=='fin-e3-card-v1'||data.authorization!=='owner-batch'||data.request_id!==request.id||data.count!==rows.length||!Number.isInteger(data.new_count)||data.new_count<0||data.new_count>rows.length||!Array.isArray(data.rows)||data.rows.length!==rows.length||new Set(data.rows.map((x:any)=>x.hash)).size!==rows.length||rows.some(r=>!data.rows.some((x:any)=>x.hash===r.hash&&typeof x.entry_id==='string'&&x.movement_id===null&&typeof x.replayed==='boolean'))||data.rows.filter((x:any)=>x.replayed===false).length!==data.new_count)throw Error('Receipt mismatch');
   onImported();
  }catch{onUncertain();if(alive.current)setMessage('Resultado não confirmado. Releia a fatura e confira o Financeiro antes de tentar novamente.');}
 });
 if(!ready||rows.length===0)return null;
 return <section className="rounded border p-3 space-y-2 text-sm">
  <strong>Registrar compras com confirmação do proprietário</strong>
  <p>{accountName} · {fileName} · {rows.length} compra(s). Não realiza pagamentos nem movimenta caixa.</p>
  {message&&<p role="status">{message}</p>}
  {!request?<Button type="button" variant="outline" disabled={disabled||busy} onClick={prepare}>Conferir lote para registrar</Button>:<>
   <p>Confira o lote retornado pelo servidor antes de autenticar. A validade da solicitação termina às {new Date(request.expiresAt).toLocaleTimeString('pt-BR')}.</p>
   <div className="max-h-48 overflow-auto rounded border p-2" aria-label="Compras do lote a confirmar">{rows.map(r=><div key={r.hash} className="border-b py-1"><p>{r.description}</p><p className="text-xs">{r.movement_date} · {Number(r.value).toLocaleString('pt-BR',{style:'currency',currency:'BRL'})}</p></div>)}</div>
   <p className="text-xs">Digite o código pessoalmente. Não compartilhe o código ou a sessão de confirmação com agentes.</p>
   <label className="block">Código do autenticador<input className="block border rounded p-2 w-full" type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={e=>setCode(e.target.value.replace(/[^0-9]/g,''))}/></label>
   <Button type="button" disabled={disabled||busy||code.length!==6} onClick={confirm}>Autenticar e registrar compras</Button>
  </>}
 </section>;
}
