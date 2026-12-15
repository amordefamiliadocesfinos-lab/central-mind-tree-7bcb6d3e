import { useCallback,useEffect,useRef,useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import NucleoExpectationDecision from "./NucleoExpectationDecision";
import NucleoExpectationProgress from "./NucleoExpectationProgress";
import {FileCheck2,Target} from "lucide-react";
const db=supabase as unknown as SupabaseClient;
type Front={id:string;code:string;title:string;kind:string;parent_id:string|null;status:string};
type Exp={id:string;module_id:string;original_text:string;priority:string;created_at:string;created_by:string};
type Order={id:string;expectation_id:string;workstream_id:string;status:string;result:string;evidence:string;residual:string;cancel_reason:string;return_request:string|null};
type ExpectationDecision={expectation_id:string;decision:string;front_id:string|null};
type Snapshot={uid:string;expectations:Exp[];orders:Order[];decisions:ExpectationDecision[]};
const instruction=(text:string)=>"Investigue exclusivamente a expectativa original abaixo, reconcilie patrimônio e mapa, indique frente existente ou proposta de nova, evidências, diferença residual e menor evolução. Não altere código, dados, permissões ou produção. Não autoriza desenvolvimento.\n\n"+text;
const expected="Parecer fundamentado com necessidade original preservada, diagnóstico, proposta de frente e mapa incremental, critérios de aceite e próxima decisão do gestor.";
const priorities=[["baixa","Baixa"],["normal","Normal"],["alta","Alta"],["critica","Crítica"]];
export default function NucleoManagerExpectations({uid,fronts}:{uid:string;fronts:Front[]}){
 const [snap,setSnap]=useState<Snapshot|null>(null),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[message,setMessage]=useState(""),[error,setError]=useState(""),[module,setModule]=useState(""),[original,setOriginal]=useState(""),[priority,setPriority]=useState("normal"),[selected,setSelected]=useState(""),[front,setFront]=useState(""),[draftId,setDraftId]=useState(()=>crypto.randomUUID()),[creating,setCreating]=useState(false);
 const live=useRef<string|null>(uid),seq=useRef(0),writing=useRef(false);
 const refresh=useCallback(async()=>{const n=++seq.current;setLoading(true);setError("");try{
 const cap=await db.from("app_admin_capabilities").select("id").eq("auth_user_id",uid).eq("capability","nucleo_manage").eq("active",true).is("revoked_at",null).limit(1);
 if(cap.error||!cap.data?.length)throw Error("Acesso não autorizado.");
 const [e,o,d]=await Promise.all([db.from("nucleo_manager_expectations").select("*").order("created_at",{ascending:false}).limit(500),db.from("nucleo_coordination_orders").select("*").not("expectation_id","is",null).limit(500),db.from("nucleo_expectation_decisions").select("expectation_id,decision,front_id").limit(500)]);
 if(e.error||o.error||d.error||e.data?.length===500||o.data?.length===500||d.data?.length===500)throw Error("Consulta incompleta ou funcionalidade ainda não implantada.");
 if(live.current===uid&&seq.current===n)setSnap({uid,expectations:((e.data||[]) as Exp[]).filter(x=>!x.original_text.startsWith("Observação consultiva do gestor — ")),orders:(o.data||[]) as Order[],decisions:(d.data||[]) as ExpectationDecision[]});
 }catch(e){if(live.current===uid&&seq.current===n){setSnap(null);setError(e instanceof Error?e.message:"Falha de consulta.");}}finally{if(live.current===uid&&seq.current===n)setLoading(false);}},[uid]);
 useEffect(()=>{live.current=uid;void refresh();return()=>{live.current=null;seq.current++;};},[refresh,uid]);
 const data=snap?.uid===uid?snap:null,roots=fronts.filter(f=>f.kind==="modulo"&&!f.parent_id),item=data?.expectations.find(e=>e.id===selected),order=data?.orders.find(o=>o.expectation_id===selected);
 const candidates=fronts.filter(f=>f.kind==="frente"&&f.parent_id===item?.module_id&&f.status!=="concluido");
 const write=async(fn:()=>Promise<void>)=>{if(writing.current||loading||!data)return;writing.current=true;setBusy(true);setMessage("");try{await fn();}catch(e){if(live.current===uid)setMessage(e instanceof Error?e.message:"Operação não confirmada.");}finally{writing.current=false;if(live.current===uid)setBusy(false);}};
 const save=()=>void write(async()=>{
 const row={id:draftId,module_id:module,original_text:original,priority};
 if(!roots.some(f=>f.id===module)||original.trim().length<10||original.trim().length>4000||original.length>4000)return;
 const old=await db.from("nucleo_manager_expectations").select("*").eq("id",row.id).maybeSingle();
 if(old.error||live.current!==uid)throw Error("Não foi possível verificar registro anterior.");
 if(!old.data){const q=await db.from("nucleo_manager_expectations").insert(row);if(q.error&&q.error.code!=="23505")throw Error("Registro não confirmado: "+q.error.message);}
 const chk=await db.from("nucleo_manager_expectations").select("*").eq("id",row.id).maybeSingle();
 if(chk.error||!chk.data||chk.data.created_by!==uid||Object.entries(row).some(([k,v])=>chk.data[k]!==v))throw Error("Persistência não confirmada. Atualize antes de repetir.");
 if(live.current===uid){setSelected(row.id);setFront("");setOriginal("");setCreating(false);setDraftId(crypto.randomUUID());setMessage("Expectativa registrada. Nenhuma ordem ou autorização de desenvolvimento criada.");await refresh();}
 });
 const route=()=>void write(async()=>{
 if(!item||order||!candidates.some(f=>f.id===front))return;
 const row={id:item.id,expectation_id:item.id,module_id:item.module_id,workstream_id:front,title:"Diagnóstico de expectativa do gestor",instruction:instruction(item.original_text),expected_result:expected,priority:item.priority};
 const old=await db.from("nucleo_coordination_orders").select("*").eq("id",row.id).maybeSingle();
 if(old.error||live.current!==uid)throw Error("Não foi possível verificar emissão anterior.");
 if(!old.data){const q=await db.from("nucleo_coordination_orders").insert(row);if(q.error&&q.error.code!=="23505")throw Error("Encaminhamento não confirmado: "+q.error.message);}
 const chk=await db.from("nucleo_coordination_orders").select("*").eq("id",row.id).maybeSingle();
 if(chk.error||!chk.data||chk.data.issued_by!==uid||Object.entries(row).some(([k,v])=>chk.data[k]!==v))throw Error("Encaminhamento não confirmado. Confira se existe ordem aberta no módulo.");
 if(live.current===uid){setMessage("Diagnóstico encaminhado. Acione o especialista na aba Ordens; não autoriza desenvolvimento.");await refresh();}
 });
 const field=(label:string,value:string)=><div><p className="text-xs font-medium text-slate-500">{label}</p><p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere] text-sm leading-relaxed">{value||"Não registrado"}</p></div>;
 return <section className="space-y-4 rounded-2xl border border-[#e1e6ee] bg-white p-3 sm:p-4 dark:border-slate-700 dark:bg-slate-900" aria-label="Expectativas do gestor">
 <div className="flex flex-wrap justify-between gap-2"><div><h3 className="text-lg font-semibold">Expectativas do gestor</h3><p className="text-sm text-slate-600">O que você deseja e como está evoluindo.</p></div><div className="flex flex-wrap gap-2">{!selected&&<Button onClick={()=>setCreating(v=>!v)} disabled={busy||loading} aria-expanded={creating}>{creating?"Fechar cadastro":"Nova expectativa"}</Button>}<Button variant="outline" onClick={()=>void refresh()} disabled={busy||loading}>Atualizar</Button></div></div>
 {message&&<p role="status" className="rounded-lg border p-2 text-sm">{message}</p>}{error&&<p role="alert" className="text-red-800">{error}</p>}{loading&&<p role="status">Consultando Core…</p>}
 {data&&!loading&&(item?<article className="space-y-3 max-w-5xl mx-auto min-w-0">
 <Button variant="ghost" onClick={()=>{setSelected("");setFront("");}} disabled={busy}>Voltar às expectativas</Button>
 <div className="flex items-center gap-3"><span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#e8f0fe] text-[#1a73e8]"><Target aria-hidden="true" className="h-5 w-5"/></span><h4 className="text-xl font-semibold">{roots.find(f=>f.id===item.module_id)?.code} — Expectativa do gestor</h4></div>
 <div className="rounded-2xl border border-[#d2e3fc] bg-[#edf4ff] p-3 sm:p-4 space-y-2 dark:border-slate-700 dark:bg-slate-800">{field("O que você deseja",item.original_text)}<p className="text-xs text-muted-foreground">Registrada em {new Date(item.created_at).toLocaleDateString("pt-BR")} · Prioridade {priorities.find(([key])=>key===item.priority)?.[1]||item.priority}</p><details><summary className="cursor-pointer text-xs text-muted-foreground">Identificação do registro</summary><p className="text-xs break-all">{item.id} · {new Date(item.created_at).toLocaleString("pt-BR")}</p></details></div>
 {!(order?.status==="entregue"&&order.return_request)&&<NucleoExpectationProgress orderStatus={order?.status}/>}
 {order?.status==="entregue"&&order.return_request&&<NucleoExpectationDecision key={uid+item.id+order.return_request} uid={uid} id={item.id} request={order.return_request} original={item.original_text} moduleId={item.module_id} moduleCode={roots.find(f=>f.id===item.module_id)?.code||""}/>}
 {order?.status==="entregue"&&order.return_request?<details className="rounded-lg border p-3"><summary className="cursor-pointer text-sm font-medium">Diagnóstico inicial e parecer</summary><div className="mt-3 space-y-3">{field("Parecer",order.result)}{field("Evidências",order.evidence)}{field("Diferença residual",order.residual)}</div></details>:order?<div className={"rounded-xl border p-3 space-y-2 "+(order.status==="entregue"?"border-[#d2e3fc] bg-[#f7faff] dark:border-slate-700 dark:bg-slate-800":order.status==="bloqueada"?"border-[#f5c6c3] bg-[#fce8e6] text-[#a50e0e]":"border-[#e1e6ee] bg-card")}><p className="flex items-center gap-2 font-medium">{order.status==="entregue"&&<FileCheck2 aria-hidden="true" className="h-4 w-4 shrink-0 text-[#1a73e8]"/>}{order.status==="entregue"?"Parecer recebido":order.status==="bloqueada"?"Retorno bloqueado":order.status==="cancelada"?"Diagnóstico cancelado":"Diagnóstico encaminhado"}</p><p className="text-sm text-muted-foreground">Frente consultada: {fronts.find(f=>f.id===order.workstream_id)?.code||"Não localizada"}</p>{order.status==="entregue"||order.status==="bloqueada"?<details className="rounded-md border p-3"><summary className="cursor-pointer text-sm font-medium">Ver parecer, evidências e diferença residual</summary><div className="mt-3 space-y-3 min-w-0">{field("Parecer",order.result)}{field("Evidências",order.evidence)}{field("Diferença residual",order.residual)}</div></details>:order.status==="cancelada"?field("Cancelamento",order.cancel_reason):<p className="text-sm">Próxima ação: acionar o especialista na aba Ordens.</p>}{order.status==="entregue"&&!order.return_request&&<p role="alert" className="text-sm text-red-800">Referência do retorno indisponível; decisão não habilitada.</p>}</div>:<div className="space-y-2 rounded-lg border p-3"><p className="font-medium">Aguardando triagem</p><p className="text-sm">O Núcleo pode indicar uma frente para investigação. Você confirma o encaminhamento consultivo, não a implementação.</p>
 {candidates.length===1&&<p className="text-sm">Candidata existente: {candidates[0].code} — {candidates[0].title}. Confirme se é adequada ao diagnóstico.</p>}
 {candidates.length>0?<><label className="block text-sm">Frente para diagnóstico<select className="mt-1 w-full rounded-md border p-2" value={front} onChange={e=>setFront(e.target.value)} disabled={busy}><option value="">Selecione após conferir</option>{candidates.map(f=><option key={f.id} value={f.id}>{f.code} · {f.title}</option>)}</select></label><Button disabled={busy||!candidates.some(f=>f.id===front)} onClick={route}>Autorizar diagnóstico</Button></>:<p className="text-sm">Nenhuma frente ativa encontrada. A expectativa fica preservada para triagem pelo Núcleo.</p>}</div>}

 </article>:<>{creating&&<form className="space-y-3 rounded-lg border p-3" onSubmit={e=>{e.preventDefault();save();}}><h4 className="font-semibold">Nova expectativa</h4>
 <label className="block text-sm">Área que deseja melhorar<select required className="mt-1 w-full rounded-md border p-2" value={module} onChange={e=>setModule(e.target.value)} disabled={busy}><option value="">Selecione</option>{roots.map(f=><option key={f.id} value={f.id}>{f.code} · {f.title}</option>)}</select></label>
 <label className="block text-sm">O que você gostaria que acontecesse?<Textarea required minLength={10} maxLength={4000} value={original} onChange={e=>setOriginal(e.target.value)} placeholder="Descreva com suas palavras…" disabled={busy}/></label>
 <label className="block text-sm">Prioridade<select className="mt-1 w-full rounded-md border p-2" value={priority} onChange={e=>setPriority(e.target.value)} disabled={busy}>{priorities.map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
 <Button type="submit" className="min-h-11 rounded-full bg-[#1a73e8] px-5 text-white hover:bg-[#185abc]" disabled={busy||!module||original.trim().length<10}>Registrar expectativa</Button><p className="text-xs text-slate-500">O registro não cria uma ordem nem autoriza desenvolvimento.</p></form>}
 <h4 className="font-semibold">Suas expectativas</h4>{!data.expectations.length&&<p className="text-sm text-slate-500">Nenhuma expectativa registrada.</p>}{data.expectations.map(e=>{const d=data.decisions.find(x=>x.expectation_id===e.id),linked=fronts.find(f=>f.id===d?.front_id),orderState=data.orders.find(o=>o.expectation_id===e.id)?.status||"";
 const orderLabels:Record<string,string>={disponibilizada:"Aguardando diagnóstico",entregue:"Parecer recebido",bloqueada:"Atenção necessária",cancelada:"Diagnóstico cancelado"};
 const status=d?.decision==="aprovar"?(linked?(linked.status==="concluido"?"Concluída no registro":linked.status==="bloqueado"?"Atenção necessária":linked.status==="em_validacao"?"Em validação":"Em acompanhamento"):"Frente vinculada não localizada"):d?.decision==="refinar"?"Ajuste solicitado":d?.decision==="recusar"?"Não aprovada":orderLabels[orderState]||"Aguardando análise";
 return <button key={e.id} type="button" className="w-full rounded-lg border p-4 text-left hover:bg-slate-50" onClick={()=>{setSelected(e.id);setFront("");}}><p className="text-sm font-semibold">{linked?.title||roots.find(f=>f.id===e.module_id)?.title||"Área não localizada"}</p><p className="mt-1 text-xs text-muted-foreground">{status}</p><p className="mt-2 line-clamp-2 text-sm">{e.original_text}</p></button>})}</>)}
 </section>;
}
