import { useCallback, useEffect, useRef, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { ClipboardList, RefreshCw, Plus, ArrowLeft, Copy } from "lucide-react";
import NucleoCollaborationCenter from "./NucleoCollaborationCenter";
import NucleoManagerExpectations from "./NucleoManagerExpectations";

const db = supabase as unknown as SupabaseClient;
type Front = {id:string;code:string;title:string;kind:string;parent_id:string|null;status:string};
type Order = {collaboration_id?:string|null;id:string;module_id:string;workstream_id:string;title:string;instruction:string;expected_result:string;priority:string;status:string;issued_at:string;issued_by:string;result:string;evidence:string;residual:string;cancel_reason:string;terminal_at:string|null;terminal_origin:string|null;terminal_actor:string|null;return_request:string|null};
type Draft = {id:string;module_id:string;workstream_id:string;title:string;instruction:string;expected_result:string;priority:string};
type Snapshot = {user:string;fronts:Front[];orders:Order[];pilot:string|null;readAt:string};
const statusName:Record<string,string> = {disponibilizada:"Aguardando acionamento",entregue:"Entregue",bloqueada:"Retorno bloqueado",cancelada:"Cancelada"};
const statusColor:Record<string,string> = {disponibilizada:"bg-blue-50 text-blue-800",entregue:"bg-emerald-50 text-emerald-800",bloqueada:"bg-amber-50 text-amber-900",cancelada:"bg-slate-100 text-slate-700"};
const moduleNames:Record<string,string> = {ASS:"Assistente IA",CAP:"Captura Central",CRM:"CRM",DIG:"Digital",FIN:"Financeiro",NUC:"Núcleo",OPE:"Operações",ROT:"Rotina",SAU:"Saúde",SHO:"Integração Shopee"};
const pilotId="0f743094-548a-4381-9246-3b10ec3a5f5b";
function parentModule(f:Front, all:Front[]) {const p=all.find(x=>x.id===f.parent_id);return f.kind==="frente"?p?.id:f.kind==="subfrente"?p?.parent_id:undefined;}
function Field({label,value}:{label:string;value:string}){return <div className="min-w-0 space-y-1"><p className="text-xs font-medium text-slate-500">{label}</p><p className="whitespace-pre-wrap break-words text-sm leading-relaxed">{value||"Não registrado"}</p></div>;}
function pilotText(row:unknown):string|null {
 const e=row as {id?:string;workstream_id?:string;registration_request_id?:string;registration_origin?:string;after_state?:{next_action?:string}}|null;
 if(e?.id!==pilotId||e.workstream_id!=="1dd253ad-0e64-4bfe-8b93-c20872daacc1"||e.registration_request_id!=="0c010001-9f72-4cb6-9cb0-46d8f57fb221"||e.registration_origin!=="administrativo_lovable")return null;
 const s=e.after_state?.next_action||"", marker="CO-PILOTO-001 — RETORNO | V0.2 | ENTREGUE";
 const start=s.indexOf(marker);return start<0?null:s.slice(start).split("\n\nAção vigente:")[0];
}
export default function NucleoCoordinationCenter(){
 const {session}=useAuth();const uid=session?.user?.id||null;
 const live=useRef<string|null>(uid);live.current=uid;
 const seq=useRef(0), writing=useRef(false);
 const [snap,setSnap]=useState<Snapshot|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState(""),[busy,setBusy]=useState(false);
 const [collaborationMode,setCollaborationMode]=useState(false);
 const [expectationMode,setExpectationMode]=useState(false);
 const [module,setModule]=useState(""),[selected,setSelected]=useState(""),[draft,setDraft]=useState<Draft|null>(null),[cancel,setCancel]=useState(""),[notice,setNotice]=useState("");
 const refresh=useCallback(async()=>{
   const turn=++seq.current;setLoading(true);setError("");
   if(!uid){setSnap(null);setError("Sessão autenticada necessária.");setLoading(false);return;}
   try{
     const cap=await db.from("app_admin_capabilities").select("id").eq("auth_user_id",uid).eq("capability","nucleo_manage").eq("active",true).is("revoked_at",null).limit(1);
     if(cap.error||!cap.data?.length)throw new Error("Acesso à coordenação não autorizado ou não verificável.");
     const [f,o,p]=await Promise.all([
       db.from("nucleo_development_workstreams").select("id,code,title,kind,parent_id,status").order("code").limit(1000),
       db.from("nucleo_coordination_orders").select("*").order("issued_at",{ascending:false}).limit(500),
       db.from("nucleo_development_events").select("id,workstream_id,registration_request_id,registration_origin,after_state").eq("id",pilotId).maybeSingle()
     ]);
     if(f.error||o.error||p.error)throw new Error("Não foi possível consultar as fontes oficiais de coordenação.");
     if(f.data?.length===1000||o.data?.length===500)throw new Error("Limite de consulta atingido. Não é possível declarar uma visão completa.");
     if(live.current===uid&&seq.current===turn)setSnap({user:uid,fronts:(f.data||[]) as Front[],orders:(o.data||[]) as Order[],pilot:pilotText(p.data),readAt:new Date().toLocaleString("pt-BR")});
   }catch(e){if(live.current===uid&&seq.current===turn){setSnap(null);setError(e instanceof Error?e.message:"Falha de consulta.");}}
   finally{if(live.current===uid&&seq.current===turn)setLoading(false);}
 },[uid]);
 useEffect(()=>{setSnap(null);setCollaborationMode(false);setExpectationMode(false);setDraft(null);setSelected("");setModule("");setCancel("");setNotice("");void refresh();return()=>{seq.current++;};},[refresh]);
 const data=snap?.user===uid?snap:null;
 const roots=(data?.fronts||[]).filter(f=>f.kind==="modulo"&&!f.parent_id);
 const orders=data?.orders||[];
 const visible=orders.filter(o=>!module||o.module_id===module);
 const detail=orders.find(o=>o.id===selected);
 const begin=()=>{setNotice("");setSelected("");setDraft({id:crypto.randomUUID(),module_id:module,workstream_id:"",title:"",instruction:"",expected_result:"",priority:"normal"});};
 const write=async(fn:()=>Promise<void>)=>{if(writing.current||!uid||!data||loading)return;writing.current=true;setBusy(true);setNotice("");try{await fn();}catch(e){if(live.current===uid)setNotice(e instanceof Error?e.message:"Operação não confirmada. Atualize antes de tentar novamente.");}finally{writing.current=false;setBusy(false);}};
 const issue=()=>void write(async()=>{
  if(!draft)return;
  const row={...draft,title:draft.title.trim(),instruction:draft.instruction.trim(),expected_result:draft.expected_result.trim()};
  const existing=await db.from("nucleo_coordination_orders").select("*").eq("id",row.id).maybeSingle();
  if(existing.error)throw new Error("Não foi possível verificar a idempotência da emissão.");
  if(live.current!==uid)return;
  if(!existing.data){const ins=await db.from("nucleo_coordination_orders").insert(row);if(ins.error&&ins.error.code!=="23505")throw new Error("Emissão não confirmada: "+ins.error.message);}
  const check=await db.from("nucleo_coordination_orders").select("*").eq("id",row.id).maybeSingle();
  if(check.error||!check.data||check.data.issued_by!==uid||Object.entries(row).some(([k,v])=>check.data[k]!==v))throw new Error("Emissão não confirmada. Verifique se já existe uma ordem aberta para este módulo e atualize.");
  if(live.current===uid){setDraft(null);setSelected(row.id);setModule(row.module_id);setNotice("Ordem registrada e confirmada no Core. Acionamento manual necessário.");await refresh();}
 });
 const cancelOrder=()=>void write(async()=>{
  if(!detail||!cancel.trim())return;
  const q=await db.from("nucleo_coordination_orders").update({status:"cancelada",cancel_reason:cancel.trim()}).eq("id",detail.id).eq("status","disponibilizada").select("id,status,cancel_reason,terminal_actor").maybeSingle();
  if(q.error||!q.data||q.data.status!=="cancelada"||q.data.cancel_reason!==cancel.trim()||q.data.terminal_actor!==uid)throw new Error("Cancelamento não confirmado; atualize e confira o estado.");
  if(live.current===uid){setCancel("");setNotice("Cancelamento registrado.");await refresh();}
 });
 const commandCode=detail?.collaboration_id?data?.fronts.find(f=>f.id===detail.workstream_id)?.code:roots.find(f=>f.id===detail?.module_id)?.code;
 const copy=async(code:string)=>{try{await navigator.clipboard.writeText("EXECUTE A PRÓXIMA ORDEM DO NÚCLEO — "+code+".");setNotice("Comando copiado. Envie ao especialista no Chat normal.");}catch{setNotice("Não foi possível copiar. Use o comando exibido.");}};
 return <section aria-label="Central de Coordenação" className="min-w-0 space-y-4 rounded-2xl border border-blue-200 border-t-4 border-t-blue-600 bg-white p-4 sm:p-6">
  <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="flex items-center gap-2 text-xl font-semibold"><ClipboardList className="h-5 w-5 text-blue-600"/>Central de Coordenação</h2><p className="text-sm text-slate-600">Ordens consultivas independentes do desenvolvimento. Acionamento manual pelo Chat normal.</p></div><div className="flex gap-2"><Button variant="outline" onClick={()=>void refresh()} disabled={loading||busy}><RefreshCw className="mr-2 h-4 w-4"/>Atualizar</Button><Button onClick={begin} disabled={!data||loading||busy||!!draft||collaborationMode||expectationMode}><Plus className="mr-2 h-4 w-4"/>Nova ordem</Button></div></div>
  {notice&&<p role="status" className="rounded-lg border bg-slate-50 p-3 text-sm">{notice}</p>}
  {loading&&<p role="status" className="text-sm text-slate-600">Consultando Core…</p>}
  {error&&<p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-900">{error}</p>}
  {data&&!loading&&<div className="flex flex-wrap gap-2"><Button variant={collaborationMode||expectationMode?"outline":"default"} onClick={()=>{setCollaborationMode(false);setExpectationMode(false);void refresh();}} disabled={busy}>Ordens</Button><Button variant={collaborationMode?"default":"outline"} onClick={()=>{setCollaborationMode(true);setExpectationMode(false);setDraft(null);setSelected("");}} disabled={busy||!!draft}>Colaborações</Button><Button variant={expectationMode?"default":"outline"} onClick={()=>{setExpectationMode(true);setCollaborationMode(false);setSelected("");}} disabled={busy||!!draft}>Expectativas</Button></div>}
  {data&&!loading&&collaborationMode&&uid&&<NucleoCollaborationCenter key={uid} uid={uid}/>}
  {data&&!loading&&expectationMode&&uid&&<NucleoManagerExpectations key={uid} uid={uid} fronts={data.fronts}/>}
  {data&&!loading&&!collaborationMode&&!expectationMode&&<>
   <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{Object.entries(statusName).map(([k,label])=><div key={k} className={"rounded-xl border p-3 "+statusColor[k]}><p className="text-2xl font-semibold">{orders.filter(o=>o.status===k).length}</p><p className="text-xs">{label}</p></div>)}</div>
   <p className="text-xs text-slate-500">Contadores de ordens V1; piloto anterior separado. Não indicam presença online, execução em andamento ou aceite humano.</p>
   {draft?<form className="space-y-3 rounded-xl border p-4" onSubmit={e=>{e.preventDefault();issue();}}>
    <h3 className="font-semibold">Disponibilizar ordem consultiva</h3>
    <p className="text-sm text-slate-600">Somente investigação e retorno documental. Não autoriza alterar código, dados de domínio, permissões ou produção. Uma ordem aberta por módulo.</p>
    <label className="block text-sm">Especialidade<select required className="mt-1 w-full rounded-md border bg-white p-2" value={draft.module_id} disabled={busy} onChange={e=>setDraft({...draft,module_id:e.target.value,workstream_id:""})}><option value="">Selecione</option>{roots.map(f=><option key={f.id} value={f.id}>{moduleNames[f.code]||f.title}</option>)}</select></label>
    <label className="block text-sm">Frente vinculada<select required className="mt-1 w-full rounded-md border bg-white p-2" value={draft.workstream_id} disabled={busy} onChange={e=>setDraft({...draft,workstream_id:e.target.value})}><option value="">Selecione</option>{data.fronts.filter(f=>f.status!=="concluido"&&parentModule(f,data.fronts)===draft.module_id).map(f=><option key={f.id} value={f.id}>{f.code} · {f.title}</option>)}</select></label>
    <label className="block text-sm">Título<Input required minLength={3} maxLength={180} value={draft.title} disabled={busy} onChange={e=>setDraft({...draft,title:e.target.value})}/></label>
    <label className="block text-sm">Ordem e limites<Textarea required minLength={10} maxLength={6000} value={draft.instruction} disabled={busy} onChange={e=>setDraft({...draft,instruction:e.target.value})}/></label>
    <label className="block text-sm">Resultado esperado da ordem<Textarea required minLength={10} maxLength={4000} value={draft.expected_result} disabled={busy} onChange={e=>setDraft({...draft,expected_result:e.target.value})}/></label>
    <label className="block text-sm">Prioridade<select className="mt-1 w-full rounded-md border bg-white p-2" value={draft.priority} disabled={busy} onChange={e=>setDraft({...draft,priority:e.target.value})}>{[["baixa","Baixa"],["normal","Normal"],["alta","Alta"],["critica","Crítica"]].map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
    <div className="flex gap-2"><Button type="submit" disabled={busy||!draft.workstream_id||orders.some(o=>o.module_id===draft.module_id&&o.status==="disponibilizada")}>Disponibilizar ordem</Button><Button type="button" variant="outline" disabled={busy} onClick={()=>setDraft(null)}>Voltar</Button></div>
    {orders.some(o=>o.module_id===draft.module_id&&o.status==="disponibilizada")&&<p className="text-sm text-amber-800">Já existe uma ordem disponível neste módulo.</p>}
   </form>:detail?<article className="space-y-4 rounded-xl border p-4">
     <Button variant="ghost" onClick={()=>{setSelected("");setCancel("");}}><ArrowLeft className="mr-2 h-4 w-4"/>Voltar às ordens</Button>
     <div className="flex flex-wrap items-center gap-2"><h3 className="text-lg font-semibold">{detail.title}</h3><span className={"rounded-full px-2 py-1 text-xs "+statusColor[detail.status]}>{statusName[detail.status]}</span></div>
     <p className="text-xs text-slate-500 break-all">{detail.id} · {data.fronts.find(f=>f.id===detail.workstream_id)?.code||"Frente não localizada"} · {new Date(detail.issued_at).toLocaleString("pt-BR")} · prioridade {detail.priority}</p>
     {detail.collaboration_id&&<p className="text-xs text-blue-800">Ordem de colaboração · solicitação {detail.collaboration_id}. Consulte a aba Colaborações para origem e retorno compartilhado.</p>}
     <Field label="Ordem e limites" value={detail.instruction}/><Field label="Resultado esperado da ordem" value={detail.expected_result}/>
     {detail.status==="disponibilizada"?<div className="space-y-3 rounded-lg bg-blue-50 p-3"><p className="text-sm font-medium">EXECUTE A PRÓXIMA ORDEM DO NÚCLEO — {commandCode}.</p><Button variant="outline" onClick={()=>void copy(commandCode||"")} disabled={!commandCode}><Copy className="mr-2 h-4 w-4"/>Copiar comando</Button><label className="block text-sm">Motivo para cancelar<Input maxLength={2000} value={cancel} disabled={busy} onChange={e=>setCancel(e.target.value)}/></label><Button variant="outline" disabled={busy||!cancel.trim()} onClick={cancelOrder}>Cancelar ordem</Button></div>:<div className="space-y-3 rounded-lg border p-3">{detail.status==="cancelada"?<Field label="Motivo de cancelamento" value={detail.cancel_reason}/>:<><Field label="Retorno do especialista" value={detail.result}/><Field label="Evidências" value={detail.evidence}/><Field label="Diferença residual" value={detail.residual}/></>}<p className="text-xs text-slate-500 break-all">Origem: {detail.terminal_origin} · {detail.terminal_at?new Date(detail.terminal_at).toLocaleString("pt-BR"):""}{detail.return_request?" · request "+detail.return_request:""}. Não equivale ao aceite da frente.</p></div>}
   </article>:<>
   <div className="grid grid-cols-2 gap-2 md:grid-cols-5">{roots.map(f=><button type="button" key={f.id} aria-pressed={module===f.id} onClick={()=>setModule(module===f.id?"":f.id)} className={"rounded-xl border p-3 text-left text-sm transition-colors "+(module===f.id?"border-blue-500 bg-blue-50":"hover:bg-slate-50")}><p className="text-xs text-blue-700">{f.code}</p><p className="font-medium">{moduleNames[f.code]||f.title}</p><p className="text-xs text-slate-500">{orders.filter(o=>o.module_id===f.id&&o.status==="disponibilizada").length} aguardando</p></button>)}</div>
   <div className="flex items-center justify-between"><h3 className="font-semibold">Ordens registradas</h3>{module&&<Button variant="ghost" onClick={()=>setModule("")}>Todos os módulos</Button>}</div>
   {!visible.length&&<p className="rounded-lg border p-3 text-sm text-slate-500">Nenhuma ordem V1 nesta seleção.</p>}
   {visible.map(o=><button type="button" key={o.id} onClick={()=>setSelected(o.id)} className="flex w-full flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-left hover:bg-slate-50"><div className="min-w-0"><p className="font-medium break-words">{o.title}</p><p className="text-xs text-slate-500">{data.fronts.find(f=>f.id===o.workstream_id)?.code} · {new Date(o.issued_at).toLocaleString("pt-BR")}</p></div><span className={"rounded-full px-2 py-1 text-xs "+statusColor[o.status]}>{statusName[o.status]}</span></button>)}
   {data.pilot&&(!module||roots.some(f=>f.id===module&&f.code==="CRM"))&&<details className="rounded-xl border border-emerald-200 bg-emerald-50/30 p-3"><summary className="cursor-pointer font-medium text-sm">Piloto histórico · CO-PILOTO-001 · Entregue (CRM)</summary><p className="mt-2 text-xs text-slate-500">Referência ao evento M3 original, não uma nova ordem V1.</p><p className="mt-2 whitespace-pre-wrap break-words text-sm">{data.pilot}</p><a className="mt-2 inline-block text-sm text-blue-700 underline" href="https://github.com/amordefamiliadocesfinos-lab/central-mind-tree-7bcb6d3e/issues/1355" target="_blank" rel="noreferrer">Ordem piloto original</a></details>}
   </>}
   <p className="text-xs text-slate-500">Última consulta: {data.readAt}. Nenhum disparo automático de conversas.</p>
  </>}
 </section>;
}
