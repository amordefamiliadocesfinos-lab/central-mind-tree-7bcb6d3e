// V0.3 - experimental UI; copy ONLY into a disposable app checkout.
import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';

type Row = { hash: string; date: string; description: string; externalId?: string; type: 'entrada'|'saida'; amount: number|null; status: string };
type Category = { id: string; name: string; type: string };
type ReviewLine = { hash: string; mode: 'new'|'link'|'date'; source_date: string; amount: string|number; external_id: string; description: string; category_id: string; due_date: string|null; entry_id?: string|null };
type RequestPreview = { request_id: string; actor_id: string; account_id: string; state: string; expires_at: string };
type ReviewPreview = { id: string; actor_id: string; account_id: string; file_name: string; file_digest: string; rows: ReviewLine[]; snapshot_hash: string; candidates: unknown[]; approved_at: string|null };
type Props = { accountId: string; file: File|null; rows: readonly Row[]; categories: readonly Category[]; residualReady: boolean; authorityReady: boolean; onRefresh: () => void; onReviewId: (id: string) => void };
async function rpc<T>(name:string,args:Record<string,unknown>):Promise<T> {
  const { data,error }=await (supabase.rpc as any)(name,args);
  if(error) throw new Error(error.message||'RPC indisponível');
  if(data==null) throw new Error('Resposta ausente');
  return data as T;
}
async function digest(file:File) { return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await file.arrayBuffer()))).map(x=>x.toString(16).padStart(2,'0')).join(''); }
const btn='border rounded px-3 py-1 disabled:opacity-50';
const field='border rounded p-2 w-full';
export function G3LabControls({accountId,file,rows,categories,residualReady,authorityReady,onRefresh,onReviewId}:Props){
  const [requestCode,setRequestCode]=useState('');
  const [request,setRequest]=useState<RequestPreview|null>(null);
  const [ordinary,setOrdinary]=useState(false);const [reviewed,setReviewed]=useState(false);
  const [reason,setReason]=useState('');const [confirm,setConfirm]=useState(false);
  const [reviewCode,setReviewCode]=useState('');const [review,setReview]=useState<ReviewPreview|null>(null);
  const [reviewReason,setReviewReason]=useState('');const [reviewConfirm,setReviewConfirm]=useState(false);
  const [hash,setHash]=useState('');const [mode,setMode]=useState<'new'|'link'|'date'>('new');
  const [category,setCategory]=useState('');const [due,setDue]=useState('');const [entry,setEntry]=useState('');
  const [pendingId,setPendingId]=useState('');const [busy,setBusy]=useState(false);const [message,setMessage]=useState('');
  useEffect(()=>{setRequest(null);setReview(null);setConfirm(false);setReviewConfirm(false);setHash('');setPendingId('');setMessage('');},[accountId,file]);
  const eligible=rows.filter(r=>r.type==='saida'&&r.amount!==null&&r.amount>0&&!!r.externalId&&['not_found','found','review'].includes(r.status));
  const selected=eligible.find(r=>r.hash===hash);
  const withCategory=categories.filter(c=>['pagar','ambos'].includes(c.type));
  const execute=async(work:()=>Promise<void>)=>{if(busy)return;setBusy(true);setMessage('');try{await work();}catch(e){setMessage(e instanceof Error?e.message:String(e));}finally{setBusy(false);}};
  if(!accountId)return null;
  return <section className="rounded border p-3 space-y-3" aria-label="G3 laboratório">
    <strong>G3 — fluxo experimental V0.3 (somente teste)</strong>
    {authorityReady&&<div className="space-y-2 border-t pt-2">
      <strong>Concessão por autoridade financeira</strong>
      <input className={field} aria-label="Código da solicitação" value={requestCode} disabled={busy} onChange={e=>{setRequestCode(e.target.value);setRequest(null);setConfirm(false);}} placeholder="Código da solicitação"/>
      <button type="button" className={btn} disabled={busy||!requestCode.trim()} onClick={()=>void execute(async()=>{const p=await rpc<RequestPreview>('fin_g3_lab_request_preview',{p_request:requestCode.trim()});if(p.request_id!==requestCode.trim()||p.account_id!==accountId)throw Error('Solicitação não corresponde ao cartão selecionado.');setRequest(p);setConfirm(false);setOrdinary(false);setReviewed(false);})}>Conferir solicitação</button>
      {request&&<div className="space-y-2">
        <p>Operador: {request.actor_id} · Conta: {request.account_id} · Estado: {request.state} · Prazo: {request.expires_at}</p>
        <label className="block"><input type="checkbox" checked={ordinary} disabled={busy} onChange={e=>{setOrdinary(e.target.checked);setConfirm(false);}}/> Registrar compras ordinárias</label>
        <label className="block"><input type="checkbox" checked={reviewed} disabled={busy} onChange={e=>{setReviewed(e.target.checked);setConfirm(false);}}/> Propor e aplicar revisões individualmente aprovadas</label>
        <input className={field} value={reason} disabled={busy} onChange={e=>{setReason(e.target.value);setConfirm(false);}} placeholder="Motivo da decisão"/>
        <label className="block"><input type="checkbox" checked={confirm} disabled={busy} onChange={e=>setConfirm(e.target.checked)}/> Confirmo operador, cartão e escopos (validade de uma hora).</label>
        <button type="button" className={btn} disabled={busy||!confirm||!reason.trim()||!(ordinary||reviewed)||request.state!=='pending'} onClick={()=>void execute(async()=>{await rpc('fin_g3_lab_decide',{p_request:request.request_id,p_ordinary:ordinary,p_reviewed:reviewed,p_reason:reason.trim()});setRequest({...request,state:'decided'});setConfirm(false);onRefresh();setMessage('Decisão registrada.');})}>Conceder escopo</button>
        <button type="button" className={btn} disabled={busy||request.state!=='decided'} onClick={()=>void execute(async()=>{if(await rpc<boolean>('fin_g3_lab_revoke',{p_request:request.request_id})!==true)throw Error('Concessão ativa não localizada.');setRequest(null);onRefresh();setMessage('Concessão revogada.');})}>Revogar concessão</button>
      </div>}
      <div className="space-y-2 border-t pt-2">
        <strong>Revisão por autoridade independente</strong>
        <input className={field} value={reviewCode} disabled={busy} onChange={e=>{setReviewCode(e.target.value);setReview(null);setReviewConfirm(false);}} placeholder="Código da proposta de revisão"/>
        <button type="button" className={btn} disabled={busy||!reviewCode.trim()} onClick={()=>void execute(async()=>{const p=await rpc<ReviewPreview>('fin_g3_lab_review_inspect',{p_id:reviewCode.trim()});if(p.id!==reviewCode.trim()||p.account_id!==accountId)throw Error('Revisão não corresponde ao cartão.');setReview(p);setReviewConfirm(false);})}>Conferir proposta</button>
        {review&&<div className="space-y-2">
          <p>Operador {review.actor_id} · {review.file_name} · {review.approved_at?'Aprovada':'Pendente'}</p>
          <p className="break-all text-xs">SHA-256: {review.file_digest}</p>
          {review.rows.map(r=><div key={r.hash} className="border p-2 text-sm">{r.mode} · {r.description} · R$ {r.amount} · origem {r.source_date} · vencimento {r.due_date||'preservado'} · categoria {categories.find(c=>c.id===r.category_id)?.name||r.category_id} · vínculo {r.entry_id||'nenhum'}</div>)}
          <details><summary>Registros candidatos do snapshot</summary><pre className="whitespace-pre-wrap text-xs">{JSON.stringify(review.candidates,null,2)}</pre></details>
          <p className="text-xs">Carregue o mesmo OFX e confira os registros antes da aprovação. O laboratório ainda não valida o OFX bruto no servidor.</p>
          <input className={field} value={reviewReason} disabled={busy} onChange={e=>{setReviewReason(e.target.value);setReviewConfirm(false);}} placeholder="Justificativa da revisão"/>
          <label className="block"><input type="checkbox" checked={reviewConfirm} disabled={busy} onChange={e=>setReviewConfirm(e.target.checked)}/> Confirmo o arquivo, as ações, os candidatos e os vínculos apresentados.</label>
          <button type="button" className={btn} disabled={busy||!file||!reviewConfirm||reviewReason.trim().length<12||!!review.approved_at} onClick={()=>void execute(async()=>{if(!file||file.name!==review.file_name||await digest(file)!==review.file_digest||!review.rows.every(r=>rows.some(x=>x.hash===r.hash&&x.externalId===r.external_id&&x.type==='saida'&&x.date===r.source_date&&x.description===r.description&&x.amount===Math.round(Number(r.amount)*100))))throw Error('OFX/linhas não correspondem à revisão.');await rpc('fin_g3_lab_review_approve',{p_id:review.id,p_snapshot_hash:review.snapshot_hash,p_confirm:true,p_reason:reviewReason.trim()});setReviewConfirm(false);setReview(null);setMessage('Revisão aprovada. Informe o código ao operador.');})}>Aprovar revisão exata</button>
        </div>}
      </div>
    </div>}
    {residualReady&&file&&<div className="space-y-2 border-t pt-2">
      <strong>Propor revisão de uma linha do OFX</strong>
      <select className={field} value={hash} disabled={busy} onChange={e=>{setHash(e.target.value);setEntry('');setDue('');}}><option value="">Selecione uma compra</option>{eligible.map(r=><option key={r.hash} value={r.hash}>{r.date} · {r.description} · R$ {(r.amount!/100).toFixed(2)}</option>)}</select>
      <select className={field} value={mode} disabled={busy} onChange={e=>setMode(e.target.value as typeof mode)}><option value="new">Nova compra revisada</option><option value="link">Vincular obrigação existente</option><option value="date">Corrigir vencimento</option></select>
      <select className={field} value={category} disabled={busy} onChange={e=>setCategory(e.target.value)}><option value="">Categoria</option>{withCategory.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select>
      {mode!=='new'&&<input className={field} value={entry} disabled={busy} onChange={e=>setEntry(e.target.value)} placeholder="ID exato da obrigação existente (fixture)"/>}
      <label className="block">Vencimento (vazio somente para vínculo)<input className={field} type="date" value={due} disabled={busy} onChange={e=>setDue(e.target.value)}/></label>
      <button type="button" className={btn} disabled={busy||!selected||!category||(mode!=='link'&&!due)||(mode!=='new'&&!entry.trim())} onClick={()=>void execute(async()=>{if(!selected||!file||selected.amount===null||!selected.externalId)throw Error('Compra inválida.');if(mode==='new'&&selected.status==='found')throw Error('Compra já registrada.');if(mode==='date'&&selected.status!=='found')throw Error('Correção de vencimento requer compra identificada.');const r:ReviewLine={hash:selected.hash,mode,source_date:selected.date,amount:(selected.amount/100).toFixed(2),external_id:selected.externalId,description:selected.description,category_id:category,due_date:due||null,entry_id:mode==='new'?null:entry.trim()};const p=await rpc<{id:string;state:string}>('fin_g3_lab_propose_review',{p_account:accountId,p_file_name:file.name,p_file_digest:await digest(file),p_payload:[r]});if(p.state!=='pending'||!p.id)throw Error('Proposta não confirmada.');setPendingId(p.id);onReviewId(p.id);setMessage('Proposta pendente. Nenhuma despesa gravada.');})}>Enviar proposta</button>
      {pendingId&&<p className="break-all">Código para a autoridade: {pendingId}</p>}
    </div>}
    {message&&<p role="status" className="break-words">{message}</p>}
  </section>;
}
