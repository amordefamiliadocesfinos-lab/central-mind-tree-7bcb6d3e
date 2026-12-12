import {useEffect,useRef,useState} from "react";
import type {SupabaseClient} from "@supabase/supabase-js";
import {supabase} from "@/integrations/supabase/client";
import {Button} from "@/components/ui/button";
import {Textarea} from "@/components/ui/textarea";
import {ArrowRight,CheckCircle2,ClipboardList} from "lucide-react";
import {explicitNextActionExcerpt} from "@/lib/nucleo/managerActionV13";
import type {ExpectationFrontState} from "@/lib/nucleo/expectationJourney";
import NucleoExpectationProgress from "./NucleoExpectationProgress";
import NucleoExpectationStages from "./NucleoExpectationStages";
const db=supabase as unknown as SupabaseClient;
type Proposal={code:string;title:string;specialist:string;expected_result:string;map:string;initial_scope:string;acceptance:string};
type Decision={expectation_id:string;return_request:string;decision:string;note:string;proposal:Proposal|Record<string,never>;front_id:string|null;decided_at:string;decided_by:string};
type Props={uid:string;id:string;request:string;original:string;moduleId:string;moduleCode:string};
const fields:[keyof Proposal,string,number][]=[["code","Código da frente",80],["title","Título",180],["specialist","Responsável funcional",180],["expected_result","Resultado esperado",4000],["map","Mapa candidato (não autoriza etapas posteriores)",8000],["initial_scope","Primeira etapa exclusivamente consultiva",4000],["acceptance","Critérios de aceite",4000]];
const blank:Proposal={code:"",title:"",specialist:"",expected_result:"",map:"",initial_scope:"",acceptance:""};
const pilot:Proposal={code:"CRM-SA",title:"Atendimento semiautomático e continuidade supervisionada",specialist:"Especialista CRM 11 (papel funcional)",expected_result:"Jornada comercial integrada, assistida e progressivamente automatizável, com confirmação humana antes de efeitos e continuidade comercial coerente.",map:"S0 — Inventário funcional por diferença.\nS1 — Atendimento assistido integrado.\nS2 — Continuidade comercial supervisionada.\nS3 — Piloto operacional humano autorizado.\nS4 — Automação controlada, com autorização específica por classe.\nReutilizar CRM-UX02 e preservar integralmente CRM 10, seus mapas, checkpoints e gates documentais. S1–S4 não autorizadas.",initial_scope:"S0 — Diagnóstico funcional por diferença. Recuperar patrimônio e inventariar capacidades/lacunas/provas/responsáveis; identificar dependências com CRM-UX02 e preservar CRM 10. Não usar dados reais nem testes produtivos. Não iniciar S1–S4.",acceptance:"Matriz capacidade existente/lacuna/prova/responsável e jornada de referência; critérios de risco e dependências identificados sem reconstruir recursos. Submeter escopo S1 a decisão expressa do gestor."};
// Presentation only. The stage guard, never this text, grants authority.
function currentAction(text:string|undefined) {
 const original=text?.trim()||"";
 if(!original)return "Não registrada";
 return explicitNextActionExcerpt(original)||(!/[\r\n]/.test(original)&&original.length<=480?original:"Consulte o histórico para conferir a próxima ação registrada.");
}
const labels:Record<string,string>={aprovar:"Frente aprovada — etapa consultiva inicial autorizada",refinar:"Refinamento solicitado",recusar:"Proposta recusada"};
export default function NucleoExpectationDecision({uid,id,request,original,moduleId,moduleCode}:Props){
 const isPilot=id==="4d5f1494-064c-4b1a-8c74-d5615806102e"&&request==="b3e0b2c1-1c7d-4a6f-9a53-4d5f1494064c";
 const [proposal,setProposal]=useState<Proposal>(()=>isPilot?{...pilot}:{...blank,code:moduleCode+"-"});
 const [choice,setChoice]=useState("aprovar"),[note,setNote]=useState(""),[confirmed,setConfirmed]=useState(false),[saved,setSaved]=useState<Decision|null>(null),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(""),[frontVerified,setFrontVerified]=useState(false),[frontState,setFrontState]=useState<ExpectationFrontState|null>(null),[editing,setEditing]=useState(false);
 const live=useRef(false),writing=useRef(false);
 const read=async()=>{
  const q=await db.from("nucleo_expectation_decisions").select("*").eq("expectation_id",id).maybeSingle();
  if(q.error)throw Error("Decisão indisponível: "+q.error.message);
  const d=q.data as Decision|null;
  if(d&&d.return_request!==request)throw Error("Decisão divergente do retorno. Não repetir.");
  let verified=false;
  let state:ExpectationFrontState|null=null;
  if(d?.front_id){
   const [f,h]=await Promise.all([db.from("nucleo_development_workstreams").select("id,parent_id,code,status,result_assessment,achieved_result,result_evidence,evidence_state,next_action").eq("id",d.front_id).maybeSingle(),db.from("nucleo_development_events").select("after_state,actor_auth_uid,event_type,registration_origin").eq("workstream_id",d.front_id).eq("event_type","criado")]);
   const event=h.data?.[0],a=event?.after_state;
   verified=!f.error&&!h.error&&!!f.data&&f.data.parent_id===moduleId&&f.data.code===d.proposal.code&&h.data?.length===1&&event?.actor_auth_uid===d.decided_by&&event?.registration_origin==="auth_app"&&a?.user_need===original&&a?.expected_result===d.proposal.expected_result&&a?.result_source==="NUC-EXP decisão autenticada "+id+"; diagnóstico entregue request "+request;
   if(!verified)throw Error("Decisão existe, mas vínculo/histórico não confirmado. Não repetir.");
   state=f.data as ExpectationFrontState;
  }
  if(live.current){setSaved(d);setFrontVerified(verified);setFrontState(state);}
  return d;
 };
 useEffect(()=>{live.current=true;setLoading(true);setError("");void read().catch(e=>{if(live.current)setError(String(e.message||e));}).finally(()=>{if(live.current)setLoading(false);});return()=>{live.current=false;};},[uid,id,request]);
 const valid=note.trim().length>=10&&note.length<=4000&&confirmed&&(choice!=="aprovar"||(fields.every(([k,,max])=>proposal[k].trim().length>=3&&proposal[k].length<=max)&&proposal.code.startsWith(moduleCode+"-")&&/^[A-Z][A-Z0-9]{0,11}(-[A-Z0-9]{1,12})*$/.test(proposal.code)));
 const submit=async()=>{
  if(!valid||saved||loading||error||writing.current)return;
  writing.current=true;setBusy(true);setError("");
  try{
   const old=await read();if(old||!live.current)return;
   const {data:auth}=await supabase.auth.getUser();if(auth.user?.id!==uid||!live.current)throw Error("Sessão alterada.");
   const row={expectation_id:id,return_request:request,decision:choice,note,proposal:choice==="aprovar"?proposal:{}};
   const q=await db.from("nucleo_expectation_decisions").insert(row);
   if(q.error&&q.error.code!=="23505")throw Error("Decisão não confirmada: "+q.error.message);
   const d=await read();
   if(!d||d.decided_by!==uid||d.decision!==choice||d.note!==note||(choice==="aprovar"&&fields.some(([k])=>d.proposal[k]!==proposal[k])))throw Error("Readback não corresponde à decisão. Atualize antes de repetir.");
  }catch(e){if(live.current)setError(e instanceof Error?e.message:"Decisão não confirmada.");}finally{writing.current=false;if(live.current)setBusy(false);}
 };
 const completeProposal=fields.every(([k,,max])=>proposal[k].trim().length>=3&&proposal[k].length<=max)&&proposal.code.startsWith(moduleCode+"-")&&/^[A-Z][A-Z0-9]{0,11}(-[A-Z0-9]{1,12})*$/.test(proposal.code);
 const value=(label:string,text:string)=><div className="min-w-0"><p className="text-xs font-medium text-muted-foreground">{label}</p><p className="text-sm whitespace-pre-wrap [overflow-wrap:anywhere]">{text||"A definir"}</p></div>;
 return <section className="rounded-2xl border border-[#d2e3fc] bg-card p-3 sm:p-4 space-y-4 min-w-0 dark:border-slate-700" aria-label="Decisão do gestor">
 <div className="flex items-center gap-3"><span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#e8f0fe] text-[#1a73e8]"><ClipboardList aria-hidden="true" className="h-5 w-5"/></span><div><h4 className="text-lg font-semibold">Decisão do gestor</h4><p className="text-sm text-muted-foreground">Confira o resultado esperado, o mapa e o que precisa da sua decisão.</p></div></div>
 {loading?<p role="status">Consultando decisão…</p>:!error&&<>
 {!saved?.front_id&&<NucleoExpectationProgress orderStatus="entregue" decision={saved?.decision||null} verified={frontVerified} front={frontState}/>}
 {saved?<div className="space-y-3">
 {!saved.front_id&&<p role="status" className={"flex items-center gap-2 rounded-xl border px-3 py-2 text-sm font-semibold "+(saved.decision==="aprovar"?"border-[#cce8d3] bg-[#dff5e6] text-[#137333]":saved.decision==="refinar"?"border-[#fce8b2] bg-[#fef7e0] text-[#795500]":"border-[#d5dce7] bg-[#edf1f6] text-[#3c4043]")}>{saved.decision==="aprovar"&&<CheckCircle2 aria-hidden="true" className="h-4 w-4 shrink-0"/>}{labels[saved.decision]}</p>}
 {saved.front_id&&<>
 <div className="rounded-xl border bg-card p-4 space-y-4">
 <h5 className="font-semibold text-base">{saved.proposal.title}</h5>
 {value("Resultado esperado",saved.proposal.expected_result)}
 <div className="grid gap-3 sm:grid-cols-2">
 <div><p className="text-xs text-muted-foreground">Situação geral registrada</p><p className="text-sm font-medium">{frontState?.status==="planejado"?"Planejada":frontState?.status==="em_andamento"?"Em andamento":frontState?.status==="em_validacao"?"Em validação":frontState?.status==="bloqueado"?"Bloqueada":frontState?.status==="concluido"?"Concluída":"Não disponível"}</p></div>
 <div><p className="text-xs text-muted-foreground">Atendimento da sua expectativa</p><p className="text-sm font-medium">{frontState?.result_assessment==="atendido"?"Atendida":frontState?.result_assessment==="parcialmente_atendido"?"Parcialmente atendida":frontState?.result_assessment==="nao_atendido"?"Não atendida":frontState?.result_assessment==="nao_avaliado"?"Ainda não avaliada":"Não disponível"}</p></div>
 </div>
 <div className="rounded-lg border border-l-[#1a73e8] border-l-4 bg-[#f7faff] p-3 dark:bg-slate-800"><p className="mb-1 flex items-center gap-2 text-sm font-semibold"><ArrowRight aria-hidden="true" className="h-4 w-4 shrink-0"/>Próximo passo registrado</p><p className="whitespace-pre-wrap [overflow-wrap:anywhere] text-sm leading-relaxed">{currentAction(frontState?.next_action)}</p></div>
 <p className="text-xs text-muted-foreground">A situação geral e o atendimento são independentes das entregas de cada etapa.</p>
 </div>
 <NucleoExpectationStages key={saved.front_id} uid={uid} frontId={saved.front_id}/>
 <details className="rounded-lg border p-3"><summary className="cursor-pointer text-sm font-medium">Escopo e critérios aprovados</summary><div className="mt-3 space-y-3">{value("Frente",saved.proposal.code+" — "+saved.proposal.title)}{value("Responsável funcional aprovado",saved.proposal.specialist)}{value("Mapa aprovado",saved.proposal.map)}{value("Etapa inicial autorizada",saved.proposal.initial_scope)}{value("Critérios de aceite",saved.proposal.acceptance)}<p className="text-xs text-muted-foreground">A aprovação original autoriza somente a etapa consultiva inicial; o acionamento é manual e etapas posteriores exigem autorização.</p></div></details>
 <details className="rounded-lg border p-3"><summary className="cursor-pointer text-sm font-medium">Histórico e evidências da frente</summary><div className="mt-3 space-y-3"><NucleoExpectationProgress orderStatus="entregue" decision={saved.decision} verified={frontVerified} front={frontState}/>{value("Resultado global registrado",frontState?.achieved_result||"")}{value("Evidência registrada",frontState?.result_evidence||"")}{value("Histórico integral e próxima ação",frontState?.next_action||"")}</div></details>
 </>}
 <details className="rounded-lg border p-3"><summary className="cursor-pointer text-sm font-medium">Ver decisão registrada e rastreabilidade</summary><div className="mt-3 space-y-2">{value("Decisão original",labels[saved.decision]||saved.decision)}{value("Fundamentação",saved.note)}{saved.front_id&&<p className="text-sm">{frontVerified?"Registro M3 e evento de criação autenticado confirmados.":"Vínculo pendente de conferência."}</p>}<p className="text-xs text-muted-foreground break-all">{new Date(saved.decided_at).toLocaleString("pt-BR")} · {saved.expectation_id}</p></div></details>
 </div>:<>
 <div className="flex flex-wrap gap-2" role="group" aria-label="Escolher decisão">{[["aprovar","Aprovar"],["refinar","Pedir ajuste"],["recusar","Recusar"]].map(([key,label])=><Button key={key} variant={choice===key?"default":"outline"} aria-pressed={choice===key} disabled={busy} onClick={()=>{setChoice(key);setConfirmed(false);}}>{label}</Button>)}</div>
 {choice==="aprovar"?<>
 <div className="rounded-xl border border-[#d2e3fc] bg-[#edf4ff] p-3 space-y-3 dark:border-slate-700 dark:bg-slate-800"><h5 className="font-semibold text-[#174ea6] dark:text-blue-200">{proposal.code} — {proposal.title||"Nova frente"}</h5>{isPilot&&<p className="text-xs text-muted-foreground">Proposta preparada a partir do parecer CRM 11. Revise antes de aprovar.</p>}{value("Responsável funcional",proposal.specialist)}{value("Resultado esperado",proposal.expected_result)}{value("O que será autorizado agora",proposal.initial_scope)}<p className="rounded-lg border border-[#fce8b2] bg-[#fef7e0] p-3 text-sm text-[#795500]">Somente investigação consultiva. Não autoriza código, dados, permissões, produção ou etapas posteriores.</p></div>
 <div className="rounded-lg border p-3"><Button variant="ghost" className="h-auto min-h-10 w-full justify-start whitespace-normal text-left" aria-expanded={editing||!completeProposal} disabled={!completeProposal||busy} onClick={()=>setEditing(v=>!v)}>{editing||!completeProposal?"Proposta completa — revisão":"Revisar ou editar proposta completa"}</Button>{(editing||!completeProposal)&&<div className="mt-3 space-y-3">{fields.map(([k,label,max])=><label key={k} className="block text-sm">{label}<Textarea rows={k==="map"?5:2} maxLength={max} value={proposal[k]} disabled={busy} onChange={e=>{setProposal(p=>({...p,[k]:e.target.value}));setConfirmed(false);}}/></label>)}</div>}</div>
 </>:<p className="text-sm">A decisão ficará registrada. Não cria frente, não reemite ordem e não aciona o especialista automaticamente.</p>}
 <label className="block text-sm font-medium">Motivo da decisão<Textarea rows={2} placeholder="Registre brevemente sua decisão…" value={note} maxLength={4000} disabled={busy} onChange={e=>{setNote(e.target.value);setConfirmed(false);}}/><span className="text-xs text-muted-foreground">Mínimo de 10 caracteres.</span></label>
 <label className="flex gap-2 items-start text-sm"><input type="checkbox" className="mt-1 h-4 w-4 shrink-0" checked={confirmed} disabled={busy} onChange={e=>setConfirmed(e.target.checked)}/>Confirmo a decisão e seus limites. O registro é imutável.</label>
 <Button className="min-h-11 w-full sm:w-auto whitespace-normal h-auto rounded-full bg-[#1a73e8] px-5 py-2 text-white hover:bg-[#185abc] focus-visible:ring-[#1a73e8]" disabled={!valid||busy} onClick={()=>void submit()}>{busy?"Registrando…":choice==="aprovar"?"Aprovar frente e autorizar etapa inicial":"Registrar decisão"}</Button>
 </>}
 </>}
 {error&&<p role="alert" className="text-sm text-red-800 dark:text-red-300">{error} Atualize as expectativas antes de nova tentativa.</p>}
 </section>;
}
