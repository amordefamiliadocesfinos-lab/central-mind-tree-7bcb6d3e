import {useEffect,useRef,useState} from "react";
import type {SupabaseClient} from "@supabase/supabase-js";
import {supabase} from "@/integrations/supabase/client";
import {Button} from "@/components/ui/button";
import {Textarea} from "@/components/ui/textarea";
import {CheckCircle2,Circle} from "lucide-react";
import {expectationJourney,type ExpectationFrontState} from "@/lib/nucleo/expectationJourney";
const db=supabase as unknown as SupabaseClient;
type Proposal={code:string;title:string;specialist:string;expected_result:string;map:string;initial_scope:string;acceptance:string};
type Decision={expectation_id:string;return_request:string;decision:string;note:string;proposal:Proposal|Record<string,never>;front_id:string|null;decided_at:string;decided_by:string};
type Props={uid:string;id:string;request:string;original:string;moduleId:string;moduleCode:string};
const fields:[keyof Proposal,string,number][]=[["code","Código da frente",80],["title","Título",180],["specialist","Responsável funcional",180],["expected_result","Resultado esperado",4000],["map","Mapa candidato (não autoriza etapas posteriores)",8000],["initial_scope","Primeira etapa exclusivamente consultiva",4000],["acceptance","Critérios de aceite",4000]];
const blank:Proposal={code:"",title:"",specialist:"",expected_result:"",map:"",initial_scope:"",acceptance:""};
const pilot:Proposal={code:"CRM-SA",title:"Atendimento semiautomático e continuidade supervisionada",specialist:"Especialista CRM 11 (papel funcional)",expected_result:"Jornada comercial integrada, assistida e progressivamente automatizável, com confirmação humana antes de efeitos e continuidade comercial coerente.",map:"S0 — Inventário funcional por diferença.\nS1 — Atendimento assistido integrado.\nS2 — Continuidade comercial supervisionada.\nS3 — Piloto operacional humano autorizado.\nS4 — Automação controlada, com autorização específica por classe.\nReutilizar CRM-UX02 e preservar integralmente CRM 10, seus mapas, checkpoints e gates documentais. S1–S4 não autorizadas.",initial_scope:"S0 — Diagnóstico funcional por diferença. Recuperar patrimônio e inventariar capacidades/lacunas/provas/responsáveis; identificar dependências com CRM-UX02 e preservar CRM 10. Não usar dados reais nem testes produtivos. Não iniciar S1–S4.",acceptance:"Matriz capacidade existente/lacuna/prova/responsável e jornada de referência; critérios de risco e dependências identificados sem reconstruir recursos. Submeter escopo S1 a decisão expressa do gestor."};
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
 const journey=expectationJourney("entregue",saved?.decision||null,frontVerified,frontState);
 const value=(label:string,text:string)=><div className="min-w-0"><p className="text-xs font-medium text-muted-foreground">{label}</p><p className="text-sm whitespace-pre-wrap [overflow-wrap:anywhere]">{text||"A definir"}</p></div>;
 return <section className="rounded-xl border border-blue-200 bg-card p-4 space-y-4 min-w-0 dark:border-blue-800" aria-label="Decisão do gestor">
 <div><h4 className="text-lg font-semibold">Decisão do gestor</h4><p className="text-sm text-muted-foreground">Acompanhe o progresso e decida somente o próximo passo.</p></div>
 {loading?<p role="status">Consultando decisão…</p>:!error&&<>
 <div className="rounded-lg bg-muted/40 p-3 space-y-2"><h5 className="text-sm font-semibold">Acompanhamento</h5><ol className="grid gap-2 sm:grid-cols-2">{journey.map(step=><li key={step.label} className="flex items-center gap-2 text-sm">{step.done?<CheckCircle2 aria-hidden="true" className="h-4 w-4 shrink-0 text-emerald-600"/>:<Circle aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground"/>}<span>{step.label}<span className="sr-only"> — {step.done?"Confirmado":"Não confirmado"}</span></span></li>)}</ol><p className="text-xs text-muted-foreground">Indicadores automáticos dos registros; não são caixas para marcar.</p></div>
 {saved?<div className="space-y-3">
 <p role="status" className="font-semibold">{labels[saved.decision]}</p>
 {saved.front_id&&<><div className="rounded-lg border p-3 space-y-2"><p className="font-semibold">{saved.proposal.code} — {saved.proposal.title}</p>{value("Responsável funcional",saved.proposal.specialist)}{value("Próxima ação registrada",frontState?.next_action||"Não registrada")}{value("Resultado esperado",saved.proposal.expected_result)}<p className="text-xs text-muted-foreground">Situação técnica: {frontState?.status==="planejado"?"Planejado":frontState?.status==="em_andamento"?"Em andamento":frontState?.status==="em_validacao"?"Em validação":frontState?.status==="bloqueado"?"Bloqueado":frontState?.status==="concluido"?"Concluído":"Não disponível"} · Atendimento: {frontState?.result_assessment==="atendido"?"Atendido":frontState?.result_assessment==="parcialmente_atendido"?"Parcialmente atendido":frontState?.result_assessment==="nao_atendido"?"Não atendido":frontState?.result_assessment==="nao_avaliado"?"Não avaliado":"Não disponível"}</p><p className="text-sm">Acompanhe na Visão do gestor. A aprovação original autoriza apenas a etapa consultiva inicial; não aciona automaticamente o especialista nem autoriza implementação posterior.</p></div>
 <details className="rounded-lg border p-3"><summary className="cursor-pointer text-sm font-medium">Ver mapa e critérios aprovados</summary><div className="mt-3 space-y-3">{value("Mapa candidato",saved.proposal.map)}{value("Etapa inicial autorizada",saved.proposal.initial_scope)}{value("Critérios de aceite",saved.proposal.acceptance)}</div></details>
 {frontState?.achieved_result&&<details className="rounded-lg border p-3"><summary className="cursor-pointer text-sm font-medium">Ver resultado e evidência da frente</summary><div className="mt-3 space-y-2">{value("Resultado alcançado",frontState.achieved_result)}{value("Evidência",frontState.result_evidence||"")}</div></details>}</>}
 <details className="rounded-lg border p-3"><summary className="cursor-pointer text-sm font-medium">Ver decisão registrada e rastreabilidade</summary><div className="mt-3 space-y-2">{value("Fundamentação",saved.note)}{saved.front_id&&<p className="text-sm">{frontVerified?"Registro M3 e evento de criação autenticado confirmados.":"Vínculo pendente de conferência."}</p>}<p className="text-xs text-muted-foreground break-all">{new Date(saved.decided_at).toLocaleString("pt-BR")} · {saved.expectation_id}</p></div></details>
 </div>:<>
 <div className="flex flex-wrap gap-2" role="group" aria-label="Escolher decisão">{[["aprovar","Aprovar"],["refinar","Pedir ajuste"],["recusar","Recusar"]].map(([key,label])=><Button key={key} variant={choice===key?"default":"outline"} aria-pressed={choice===key} disabled={busy} onClick={()=>{setChoice(key);setConfirmed(false);}}>{label}</Button>)}</div>
 {choice==="aprovar"?<>
 <div className="rounded-lg border p-3 space-y-3"><h5 className="font-semibold">{proposal.code} — {proposal.title||"Nova frente"}</h5>{isPilot&&<p className="text-xs text-muted-foreground">Proposta preparada a partir do parecer CRM 11. Revise antes de aprovar.</p>}{value("Responsável funcional",proposal.specialist)}{value("Resultado esperado",proposal.expected_result)}{value("O que será autorizado agora",proposal.initial_scope)}<p className="rounded-md bg-amber-50 p-2 text-sm text-amber-950">Somente investigação consultiva. Não autoriza código, dados, permissões, produção ou etapas posteriores.</p></div>
 <details className="rounded-lg border p-3" open={editing||!completeProposal} onToggle={e=>{if(completeProposal)setEditing(e.currentTarget.open);}}><summary className="cursor-pointer font-medium text-sm">Revisar ou editar proposta completa</summary><div className="mt-3 space-y-3">{fields.map(([k,label,max])=><label key={k} className="block text-sm">{label}<Textarea rows={k==="map"?5:2} maxLength={max} value={proposal[k]} disabled={busy} onChange={e=>{setProposal(p=>({...p,[k]:e.target.value}));setConfirmed(false);}}/></label>)}</div></details>
 </>:<p className="text-sm">A decisão ficará registrada. Não cria frente, não reemite ordem e não aciona o especialista automaticamente.</p>}
 <label className="block text-sm font-medium">Motivo da decisão<Textarea rows={2} placeholder="Registre brevemente sua decisão…" value={note} maxLength={4000} disabled={busy} onChange={e=>{setNote(e.target.value);setConfirmed(false);}}/><span className="text-xs text-muted-foreground">Mínimo de 10 caracteres.</span></label>
 <label className="flex gap-2 items-start text-sm"><input type="checkbox" className="mt-1 h-4 w-4 shrink-0" checked={confirmed} disabled={busy} onChange={e=>setConfirmed(e.target.checked)}/>Confirmo a decisão e seus limites. O registro é imutável.</label>
 <Button className="min-h-11 w-full sm:w-auto whitespace-normal h-auto py-2" disabled={!valid||busy} onClick={()=>void submit()}>{busy?"Registrando…":choice==="aprovar"?"Aprovar frente e autorizar etapa inicial":"Registrar decisão"}</Button>
 </>}
 </>}
 {error&&<p role="alert" className="text-sm text-red-800 dark:text-red-300">{error} Atualize as expectativas antes de nova tentativa.</p>}
 </section>;
}
