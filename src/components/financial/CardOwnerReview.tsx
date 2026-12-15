import { scopeBusinessQuery } from '@/lib/financial/businessContext';
import {useEffect,useRef,useState} from 'react';
import {supabase} from '@/integrations/supabase/client';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {useToast} from '@/hooks/use-toast';
import {buildCardRegularizationPlan,type ExistingObligation,type RegularizationLine} from '@/lib/financial/cardRegularizationPlan';

type Line=RegularizationLine&{externalId?:string};
type Entry=ExistingObligation&{import_transaction_date?:string|null};
type Category={id:string;name:string;type:string;is_active:boolean};
type Mode='skip'|'new'|'link'|'date';
type Draft={line:Line;mode:Mode;entryId:string;categoryId:string;candidates:Entry[];dateTarget?:Entry};
type Payload={mode:Exclude<Mode,'skip'>;hash:string;description:string;external_id:string;source_date:string;amount:string;category_id:string;entry_id:string|null;due_date:string};
type Preview={id:string;account_id:string;file_name:string;file_digest:string;rows:Payload[];candidates:Entry[];receipt:unknown;owner_review:boolean;contract:string};
const fields='id,description,value:value::text,account_id,due_date,category_id,purchase_order_id,order_id,import_hash,import_source,value_paid:value_paid::text,payment_date,is_conciliated,lifecycle_status,type,import_transaction_date';
const money=(v:string|number|null)=>v===null?'Inválido':Number(v).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const exact=(v:string|number,cents:number|null)=>cents!==null&&Number.isFinite(Number(v))&&Number(v)===cents/100;
const sameLabel=(a:string,b:string)=>a.trim().toLowerCase()===b.trim().toLowerCase();
const isOpen=(e:Entry)=>e.type==='pagar'&&e.lifecycle_status==='active'&&Number(e.value_paid)===0&&!e.payment_date&&e.is_conciliated!==true;
const payloadKey=(p:Payload)=>JSON.stringify([p.mode,p.hash,p.description,p.external_id,p.source_date,Number(p.amount),p.category_id,p.entry_id??null,p.due_date]);
const digestFile=async(file:File)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await file.arrayBuffer()))).map(v=>v.toString(16).padStart(2,'0')).join('');

export function CardOwnerReview({accountId,file,lines,categories,onImported,onUncertain,disabled,onBusyChange}:{accountId:string;file:File;lines:readonly Line[];categories:readonly Category[];onImported:()=>void;onUncertain:()=>void;disabled:boolean;onBusyChange:(busy:boolean)=>void}){
 const {toast}=useToast();
 const [due,setDue]=useState('');const [drafts,setDrafts]=useState<Draft[]|null>(null);const [preview,setPreview]=useState<Preview|null>(null);
 const [confirmed,setConfirmed]=useState(false);const [busy,setBusy]=useState(false);const [error,setError]=useState('');const [uncertain,setUncertain]=useState(false);
 const request=useRef(0);const inFlight=useRef(false);
 useEffect(()=>{request.current++;setDue('');setDrafts(null);setPreview(null);setConfirmed(false);setError('');setUncertain(false);},[accountId,file,lines]);
 const cats=categories.filter(c=>c.is_active&&['pagar','ambos'].includes(c.type));
 const invalidate=()=>{setPreview(null);setConfirmed(false);};
 const changeDue=(value:string)=>{setDue(value);setDrafts(null);invalidate();setError('');};
 const load=async()=>{
  if(inFlight.current||uncertain||disabled)return;
  inFlight.current=true;setBusy(true);onBusyChange(true);const token=++request.current;setError('');setDrafts(null);invalidate();
  try{
   buildCardRegularizationPlan(lines,[],accountId,due);
   const exactHashes=[...new Set(lines.filter(l=>l.type==='saida'&&l.status==='found').map(l=>l.hash))];
   const values=[...new Set(lines.filter(l=>l.type==='saida'&&l.status==='not_found'&&l.amount!==null&&l.amount>0).map(l=>(l.amount!/100).toFixed(2)))];
   const matched:Entry[]=[];const nearby:Entry[]=[];
   for(let i=0;i<exactHashes.length;i+=40){
    const {data,error,count}=await scopeBusinessQuery((supabase as any).from('financial_entries').select(fields,{count:'exact'})).eq('account_id',accountId).in('import_hash',exactHashes.slice(i,i+40));
    if(error||count!==(data||[]).length)throw Error('Consulta dos lançamentos originais incompleta.');
    matched.push(...(data||[]) as Entry[]);
   }
   for(let i=0;i<values.length;i+=40){
    const {data,error,count}=await scopeBusinessQuery((supabase as any).from('financial_entries').select(fields,{count:'exact'})).eq('type','pagar').eq('lifecycle_status','active').is('import_hash',null).is('import_source',null).eq('value_paid',0).is('payment_date',null).in('value',values.slice(i,i+40)).or('account_id.eq.'+accountId+',and(account_id.is.null,purchase_order_id.not.is.null)');
    if(error||count!==(data||[]).length)throw Error('Consulta das obrigações existentes incompleta.');
    nearby.push(...(data||[]) as Entry[]);
   }
   const plan=buildCardRegularizationPlan(lines,nearby,accountId,due);
   const result:Draft[]=plan.filter(p=>p.kind!=='matched').map(p=>{
    const line=lines.find(l=>l.hash===p.hash)!;
    const valid=line.type==='saida'&&!!line.externalId?.trim()&&line.amount!==null&&line.amount>0&&due>=line.date&&lines.filter(l=>l.hash===line.hash).length===1;
    const matches=matched.filter(e=>e.import_hash===line.hash&&isOpen(e)&&e.account_id===accountId&&e.import_source==='extrato_cartao'&&!e.purchase_order_id&&!!e.category_id&&cats.some(c=>c.id===e.category_id)&&exact(e.value,line.amount)&&(e.import_transaction_date??e.due_date)===line.date);
    const dateTarget=valid&&p.kind==='date'&&matches.length===1?matches[0]:undefined;
    const candidates=valid&&line.status==='not_found'?p.candidates.filter(e=>isOpen(e)&&!e.order_id&&!e.import_hash&&!e.import_source&&(!e.category_id||cats.some(c=>c.id===e.category_id))&&(!!e.purchase_order_id||e.account_id===accountId&&!!e.category_id&&sameLabel(e.description,line.description))):[];
    const manual=candidates.filter(e=>!e.purchase_order_id&&sameLabel(e.description,line.description));
    const auto=manual.length===1&&candidates.length===1?manual[0]:undefined;
    return {line,mode:dateTarget?'date':auto?'link':'skip',entryId:dateTarget?.id??auto?.id??'',categoryId:dateTarget?.category_id??auto?.category_id??'',candidates,dateTarget};
   });
   if(token===request.current)setDrafts(result);
  }catch(e){if(token===request.current)setError(e instanceof Error?e.message:'Falha na conferência.');}
  finally{inFlight.current=false;setBusy(false);onBusyChange(false);}
 };
 const setDraft=(i:number,patch:Partial<Draft>)=>{setDrafts(old=>old?.map((d,j)=>i===j?{...d,...patch}:d)??null);invalidate();};
 const selected=drafts?.filter(d=>d.mode!=='skip')??[];
 const validSelection=selected.length>0&&selected.length<=100&&selected.every(d=>{
  if(!d.line.externalId?.trim()||d.line.amount===null||d.line.amount<=0||!cats.some(c=>c.id===d.categoryId))return false;
  if(d.mode==='date')return d.dateTarget?.id===d.entryId&&d.dateTarget?.category_id===d.categoryId;
  if(d.mode==='link'){const e=d.candidates.find(x=>x.id===d.entryId);return !!e&&(!e.category_id||e.category_id===d.categoryId);}
  return d.mode==='new'&&d.line.status==='not_found'&&!d.entryId&&due>=d.line.date;
 })&&new Set(selected.filter(d=>d.entryId).map(d=>d.entryId)).size===selected.filter(d=>d.entryId).length&&new Set(selected.map(d=>d.line.hash)).size===selected.length;
 const prepare=async()=>{
  if(!validSelection||inFlight.current||uncertain||disabled)return;
  inFlight.current=true;setBusy(true);onBusyChange(true);const token=++request.current;setError('');invalidate();
  try{
   const payload:Payload[]=selected.map(d=>({mode:d.mode as Exclude<Mode,'skip'>,hash:d.line.hash,description:d.line.description,external_id:d.line.externalId!,source_date:d.line.date,amount:(d.line.amount!/100).toFixed(2),category_id:d.categoryId,entry_id:d.entryId||null,due_date:due}));
   const id=crypto.randomUUID(),digest=await digestFile(file);
   const {data,error}=await (supabase.rpc as any)('fin_g3_prepare_owner_residual_v1',{p_id:id,p_account:accountId,p_file_name:file.name,p_file_digest:digest,p_payload:payload});
   if(error)throw Error(error.message);
   if(data?.id!==id)throw Error('Preparação sem recibo confirmado.');
   const {data:read,error:readError}=await (supabase.rpc as any)('fin_op02_reviewed_residual_preview_v1',{p_id:id});
   if(readError)throw Error(readError.message);
   if(read?.contract!=='fin-op02-reviewed-v1'||read.id!==id||read.account_id!==accountId||read.file_name!==file.name||read.file_digest!==digest||read.owner_review!==true||read.receipt||!Array.isArray(read.rows)||!Array.isArray(read.candidates)||read.rows.length!==payload.length||new Set(read.rows.map((x:Payload)=>payloadKey(x))).size!==payload.length||payload.some(p=>!read.rows.some((x:Payload)=>payloadKey(x)===payloadKey(p))))throw Error('Prévia do servidor não corresponde ao lote. Nenhuma gravação iniciada.');
   if(token===request.current)setPreview(read as Preview);
  }catch(e){if(token===request.current)setError(e instanceof Error?e.message:'Não foi possível preparar a revisão.');}
  finally{inFlight.current=false;setBusy(false);onBusyChange(false);}
 };
 const apply=async()=>{
  if(!preview||!confirmed||inFlight.current||uncertain||disabled)return;
  inFlight.current=true;setBusy(true);onBusyChange(true);setError('');let submitted=false;
  try{
   if(preview.file_digest!==await digestFile(file)||preview.account_id!==accountId)throw Error('Arquivo ou cartão mudou. Confira novamente.');
   submitted=true;
   const {data,error}=await (supabase.rpc as any)('fin_op02_apply_reviewed_residual_v1',{p_id:preview.id});
   if(error)throw Error(error.message);
   if(data?.contract!=='fin-op02-reviewed-v1'||data.id!==preview.id||data.authority_kind!=='owner_capability'||typeof data.confirmed_by!=='string'||!Array.isArray(data.rows)||data.rows.length!==preview.rows.length||data.new_count!==preview.rows.filter(p=>p.mode==='new').length||preview.rows.some(p=>!data.rows.some((x:any)=>x.hash===p.hash&&x.mode===p.mode&&typeof x.entry_id==='string'&&(!p.entry_id||x.entry_id===p.entry_id))))throw Error('Recibo da regularização não confirmado.');
   toast({title:'Regularização concluída',description:'Lançamentos conferidos sem baixa de caixa.'});
   onImported();
  }catch(e){setError((e instanceof Error?e.message:'Falha na regularização.')+(submitted?' Confira o resultado e releia a fatura antes de repetir.':''));if(submitted){setUncertain(true);onUncertain();}}
  finally{inFlight.current=false;setBusy(false);onBusyChange(false);}
 };
 return <section className="rounded border p-3 space-y-3">
  <strong>Regularização pelo proprietário</strong>
  <p className="text-xs text-muted-foreground">Informe o vencimento da fatura. Confira o lote e confirme as correções, preservando a data de compra e os vínculos existentes. Nenhuma baixa de caixa.</p>
  <div className="flex gap-2 flex-wrap"><Input type="date" aria-label="Vencimento confirmado da fatura" value={due} disabled={busy||uncertain||disabled} onChange={e=>changeDue(e.target.value)} className="w-48"/><Button variant="outline" disabled={!due||busy||uncertain||disabled} onClick={load}>Conferir regularização</Button></div>
  {error&&<p role="alert" className="text-destructive text-sm">{error}</p>}
  {drafts&&<div className="space-y-2">
   <p className="text-sm">{selected.length} ações selecionadas · {selected.filter(d=>d.mode==='date').length} vencimentos · {selected.filter(d=>d.mode==='link').length} vínculos · {selected.filter(d=>d.mode==='new').length} novas compras</p>
   {drafts.map((d,i)=>{
    const valid=d.line.type==='saida'&&d.line.status==='not_found'&&!!d.line.externalId?.trim()&&d.line.amount!==null&&d.line.amount>0&&due>=d.line.date&&lines.filter(l=>l.hash===d.line.hash).length===1;
    const target=d.candidates.find(e=>e.id===d.entryId);
    return <div key={d.line.hash+':'+i} className="border-t pt-2 space-y-1 text-sm">
     <p className="font-medium">{d.line.description} · {money(d.line.amount===null?null:d.line.amount/100)} · compra {d.line.date}</p>
     <div className="flex flex-wrap gap-2">
      <select className="border rounded bg-background p-1" aria-label={'Ação '+d.line.description} disabled={busy||uncertain||disabled} value={d.mode} onChange={e=>{const mode=e.target.value as Mode;const t=mode==='date'?d.dateTarget:undefined;setDraft(i,{mode,entryId:t?.id??'',categoryId:t?.category_id??''});}}>
       <option value="skip">Não alterar</option>{d.dateTarget&&<option value="date">Corrigir vencimento</option>}{valid&&d.candidates.length>0&&<option value="link">Vincular obrigação existente</option>}{valid&&<option value="new">{d.candidates.length ? "Confirmar nova compra distinta" : "Registrar nova compra"}</option>}
      </select>
      {d.candidates.length>0&&<p className="text-xs text-amber-700">{d.candidates.length} possível(is) obrigação(ões) existente(s). Vincule a parcela correta antes de criar outra; vencimento divergente será ajustado somente na compra escolhida.</p>}
     {d.mode==='link'&&<select className="border rounded bg-background p-1 max-w-full" aria-label={'Vínculo '+d.line.description} disabled={busy||uncertain||disabled} value={d.entryId} onChange={e=>{const t=d.candidates.find(x=>x.id===e.target.value);setDraft(i,{entryId:t?.id??'',categoryId:t?.category_id??''});}}>
       <option value="">Selecione a obrigação</option>{d.candidates.map(e=><option key={e.id} value={e.id}>{e.description} · {money(e.value)} · {e.due_date}{e.due_date!==due?' → '+due:''} · {e.id.slice(0,8)}</option>)}
      </select>}
      {d.mode!=='skip'&&<select className="border rounded bg-background p-1" aria-label={'Categoria '+d.line.description} disabled={busy||uncertain||disabled||d.mode==='date'||!!target?.category_id} value={d.categoryId} onChange={e=>setDraft(i,{categoryId:e.target.value})}><option value="">Categoria</option>{cats.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select>}
     </div>
     {d.dateTarget&&<p className="text-xs">Vencimento atual: {d.dateTarget.due_date} → {due}</p>}
     {!valid&&!d.dateTarget&&<p className="text-xs text-muted-foreground">Sem ação automática elegível. Confira a identidade ou quitação.</p>}
    </div>;
   })}
   <Button disabled={!validSelection||busy||uncertain||disabled} onClick={prepare}>Preparar lote para confirmação</Button>
  </div>}
  {preview&&<div className="rounded border p-3 space-y-2">
   <strong>Prévia exata do servidor</strong>
   {preview.rows.map(p=><p key={p.hash} className="text-sm">{p.mode==='date'?'Corrigir vencimento':p.mode==='link'?'Vincular':'Registrar'}: {p.description} · {money(p.amount)} · {p.source_date} → {p.due_date}{p.entry_id?' · alvo '+p.entry_id:''} · {cats.find(c=>c.id===p.category_id)?.name??p.category_id}</p>)}
   <details><summary className="text-sm">Registros existentes considerados ({preview.candidates.length})</summary>{preview.candidates.map(e=><p key={e.id} className="text-xs">{e.description} · {money(e.value)} · {e.due_date} · {e.id}</p>)}</details>
   <label className="flex gap-2 items-start text-sm"><input type="checkbox" checked={confirmed} disabled={busy||uncertain||disabled} onChange={e=>setConfirmed(e.target.checked)}/>Confirmo estas ações exatas e o vencimento. Nenhum pagamento ou baixa.</label>
   <Button disabled={!confirmed||busy||uncertain||disabled} onClick={apply}>Confirmar e registrar regularização</Button>
  </div>}
 </section>;
}
