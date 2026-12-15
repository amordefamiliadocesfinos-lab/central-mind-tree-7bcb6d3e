import {useEffect,useRef,useState} from "react";
import type {SupabaseClient} from "@supabase/supabase-js";
import {supabase} from "@/integrations/supabase/client";
import {Button} from "@/components/ui/button";
import {Textarea} from "@/components/ui/textarea";
import {CheckCircle2,Lock,Clock} from "lucide-react";
import NucleoMapStageDecisions from "./NucleoMapStageDecisions";
const db=supabase as unknown as SupabaseClient;
const pilot="4d5f1494-064c-4b1a-8c74-d5615806102e";
const s1Request="59d80c16-7e21-45bc-aea9-cde151900003";
const s1Head="8b9fc6ab6d4cfb8132bb45542d62e3b136dd0dfa";
const s1Reference="https://github.com/amordefamiliadocesfinos-lab/central-mind-tree-7bcb6d3e/issues/1037#issuecomment-7390776221";
const deliveryRequest="e0040100-89d4-4b0f-91b4-2c5fe9747d06";
const scope="S1 — Desenvolver exclusivamente a integração funcional entre fila prioritária, Inbox, Assistente CRM, sugestões de resposta/Resultado/Próxima Ação e confirmação humana, reaproveitando componentes e escritores existentes. Validar com dados sintéticos, revisão, aprovação, rejeição, contexto insuficiente e invalidação de sugestões; sem efeitos produtivos, novas permissões, S2–S4, OCR, Digital, CA15 ou interferência CRM 10. Implantação produtiva e piloto real exigem decisão específica.";
type Act={act:string;outcome:string;note:string;scope:string;decided_by:string;decided_at:string;delivery_event_id:string};
type Delivery={id:string;registration_reference?:string;registration_origin?:string;after_state:{achieved_result:string;result_evidence:string;expected_result?:string;user_need?:string;next_action?:string}};
const labels:Record<string,string>={atendido:"Atendido",parcialmente_atendido:"Parcialmente atendido",nao_atendido:"Não atendido"};
export default function NucleoExpectationStages({uid,frontId}:{uid:string;frontId:string}){
 const [acts,setActs]=useState<Act[]>([]),[delivery,setDelivery]=useState<Delivery|null>(null),[s1,setS1]=useState<Delivery|null>(null),[ready,setReady]=useState(false),[error,setError]=useState(""),[busy,setBusy]=useState(false),[choice,setChoice]=useState(""),[note,setNote]=useState(""),[confirmed,setConfirmed]=useState(false);
 const lock=useRef(false);
 const load=async()=>{
  const [a,h,w,v]=await Promise.all([db.from("nucleo_expectation_stage_acts").select("*").eq("front_id",frontId),db.from("nucleo_development_events").select("id,after_state").eq("workstream_id",frontId).eq("registration_request_id",deliveryRequest).maybeSingle(),db.from("nucleo_development_workstreams").select("code,status,result_assessment,achieved_result,result_evidence,expected_result,user_need,next_action").eq("id",frontId).maybeSingle(),db.from("nucleo_development_events").select("id,after_state,registration_origin,registration_reference").eq("workstream_id",frontId).eq("registration_request_id",s1Request).maybeSingle()]);
  if(a.error||h.error||w.error||v.error)throw Error("Consulta das etapas indisponível. Atualize antes de decidir.");
  const d=h.data as Delivery|null;
  const valid=!!d&&!!w.data&&w.data.code==="CRM-SA"&&!["concluido","bloqueado"].includes(w.data.status)&&w.data.result_assessment==="nao_avaliado"&&d.after_state.achieved_result===w.data.achieved_result&&d.after_state.result_evidence===w.data.result_evidence;
  const candidate=v.data as Delivery|null;
  const s1Valid=!!valid&&!!candidate&&candidate.id!==d?.id&&candidate.registration_origin==="administrativo_lovable"&&candidate.registration_reference===s1Reference&&candidate.after_state.expected_result===w.data?.expected_result&&candidate.after_state.user_need===w.data?.user_need&&candidate.after_state.achieved_result===w.data?.achieved_result&&candidate.after_state.result_evidence===w.data?.result_evidence&&!!candidate.after_state.next_action?.includes(s1Head)&&!!w.data?.next_action?.includes(s1Head);
  setActs((a.data||[]) as Act[]);setDelivery(valid?d:null);setS1(s1Valid?candidate:null);setReady(true);
  return {acts:(a.data||[]) as Act[],delivery:valid?d:null,s1:s1Valid?candidate:null};
 };
 useEffect(()=>{if(frontId===pilot){setReady(false);setError("");void load().catch(e=>setError(e.message));}},[frontId,uid]);
 const assessment=acts.find(a=>a.act==="avaliar_s0"),authorization=acts.find(a=>a.act==="autorizar_s1");
 const s1Assessment=acts.find(a=>a.act==="avaliar_s1"),implantation=acts.find(a=>a.act==="autorizar_implantacao_s1");
 const next=!assessment?"avaliar_s0":!authorization?"autorizar_s1":!s1Assessment?"avaliar_s1":"autorizar_implantacao_s1";
 const isAssessment=next==="avaliar_s0"||next==="avaliar_s1";
 const selectedDelivery=authorization?s1:delivery;
 const canDecide=!!selectedDelivery&&!implantation&&(!assessment||assessment.outcome==="atendido")&&(!authorization||(!s1Assessment||(s1Assessment.outcome==="atendido")));
 useEffect(()=>{setChoice("");setNote("");setConfirmed(false);},[next,selectedDelivery?.id,uid]);
 const submit=async()=>{
  if(lock.current||!selectedDelivery||!canDecide||!confirmed||note.trim().length<10||note.length>4000||(isAssessment&&!labels[choice]))return;
  lock.current=true;setBusy(true);setError("");
  try{
   const {data:auth}=await supabase.auth.getUser();if(auth.user?.id!==uid)throw Error("Sessão alterada.");
   const before=await load();if((authorization?before.s1:before.delivery)?.id!==selectedDelivery.id||before.acts.some(a=>a.act===next))throw Error("Estado alterado. Confira antes de decidir.");
   const outcome=isAssessment?choice:"autorizado";
   const q=await db.from("nucleo_expectation_stage_acts").insert({front_id:frontId,act:next,delivery_event_id:selectedDelivery.id,outcome,note});
   if(q.error)throw Error("Decisão não confirmada. Atualize antes de repetir: "+q.error.message);
   const after=await load();const a=after.acts.find(x=>x.act===next);
   if(!a||a.decided_by!==uid||a.outcome!==outcome||a.note!==note||a.delivery_event_id!==selectedDelivery.id||(next==="autorizar_s1"&&a.scope!==scope)||(next==="autorizar_implantacao_s1"&&(!a.scope.includes(s1Head))))throw Error("Readback divergente. Não repita.");
   setNote("");setConfirmed(false);setChoice("");
  }catch(e){setError(e instanceof Error?e.message:"Decisão não confirmada.");}finally{lock.current=false;setBusy(false);}
 };
 if(frontId!==pilot)return <NucleoMapStageDecisions uid={uid} frontId={frontId}/>;
 // Once the initial decisions exist, use the same map as all later stages.
 // The exact legacy evidence remains accessible; no authority is derived from this view.
 if(ready&&implantation&&!error)return <section className="min-w-0 space-y-3" aria-label="Etapas do desenvolvimento">
 <NucleoMapStageDecisions uid={uid} frontId={frontId}/>
 <details className="rounded-lg border bg-card p-3">
 <summary className="cursor-pointer text-sm font-medium">Evidências e pendências históricas de S0 e S1</summary>
 <div className="mt-3 space-y-3 text-sm">
 <h6 className="font-medium">S0 — Diagnóstico funcional</h6>
 {delivery?<div className="whitespace-pre-wrap break-words [overflow-wrap:anywhere] space-y-2"><p>{delivery.after_state.achieved_result}</p><p>{delivery.after_state.result_evidence}</p></div>:<p>Entrega original indisponível nesta consulta. As decisões continuam no histórico.</p>}
 <h6 className="font-medium">S1 — Atendimento assistido</h6>
 {s1?<><p>PR #1519 · 66/66 contraprovas relatadas · 6/6 CI verificadas na entrega.</p><p className="break-all text-xs">Revisão vinculada: {s1Head}</p></>:<p>Entrega original indisponível nesta consulta.</p>}
 <p>Controlador, envio e persistência sintéticos; sem homologação de produção.</p>
 <a className="underline" href="https://github.com/amordefamiliadocesfinos-lab/central-mind-tree-7bcb6d3e/pull/1519#issuecomment-7390584557" target="_blank" rel="noreferrer">Parecer técnico original</a>
 <p>S1 técnica atendida; provas operacionais residuais adiadas conforme decisão do gestor.</p>
 <p>Investigação de dependências em paralelo: 37 alertas relatados (2 críticos), impacto ainda não qualificado nesse registro histórico. <a className="underline" href="https://github.com/amordefamiliadocesfinos-lab/central-mind-tree-7bcb6d3e/issues/1524" target="_blank" rel="noreferrer">Encaminhamento à Estabilidade</a>.</p>
 </div></details>
 </section>;
 return <section className="rounded-xl border border-[#d2e3fc] bg-[#edf4ff] p-3 sm:p-4 space-y-3 dark:bg-slate-800 dark:border-slate-700" aria-label="Etapas do desenvolvimento">
 <h5 className="font-semibold text-[#174ea6] dark:text-blue-200">Etapas do desenvolvimento</h5>
 <p className="text-xs text-muted-foreground">Decisões históricas S0/S1 e continuidade pelo mapa aprovado. Não altera a avaliação global da frente.</p>
 <div className="grid grid-cols-2 gap-1" aria-label="Etapas históricas">{["S0","S1"].map((s,i)=><div key={s} className={"rounded-md p-2 text-center text-xs font-semibold "+(i===0&&assessment?.outcome==="atendido"?"bg-[#dff5e6] text-[#137333]":i===0&&delivery?"bg-[#fef7e0] text-[#795500]":i===1&&authorization?"bg-[#d2e3fc] text-[#174ea6]":"bg-muted text-muted-foreground")}>{s}</div>)}</div>
 {error&&<p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}
 {!ready&&!error&&<p role="status">Consultando etapas…</p>}
 {ready&&<><div className="rounded-lg border bg-card p-3 space-y-2"><p className="flex gap-2 items-center font-medium text-sm">{assessment?.outcome==="atendido"?<CheckCircle2 className="h-4 w-4 text-[#137333]"/>:<Clock className="h-4 w-4 text-[#795500]"/>}S0 — Diagnóstico funcional</p><p className="text-sm">{assessment?labels[assessment.outcome]:delivery?"Entrega registrada — avaliar":"Entrega exata indisponível; decisão bloqueada"}</p>{delivery&&<details><summary className="cursor-pointer text-sm font-medium">Ver entrega e evidências</summary><div className="mt-2 text-sm space-y-2 [overflow-wrap:anywhere] whitespace-pre-wrap"><p>{delivery.after_state.achieved_result}</p><p>{delivery.after_state.result_evidence}</p></div></details>}{assessment&&<details><summary className="cursor-pointer text-xs">Ver decisão registrada</summary><p className="text-sm whitespace-pre-wrap [overflow-wrap:anywhere]">{assessment.note}</p></details>}</div>
 <div className="rounded-lg border bg-card p-3 space-y-2"><p className="flex items-center gap-2 font-medium text-sm">{authorization?<CheckCircle2 className="h-4 w-4 text-[#137333]"/>:<Lock className="h-4 w-4"/>}S1 — Atendimento assistido integrado</p><p className="text-sm">{authorization?(delivery?"Autorização registrada — CRM 11 deve conferir a vigência pelo ASS1 antes de atuar":"Autorização histórica — entrega/estado alterado; não executar"):assessment?.outcome==="atendido"&&delivery?"Disponível para decisão separada":"Não autorizada"}</p>{authorization&&<details><summary className="cursor-pointer text-sm">Ver escopo autorizado e decisão</summary><p className="text-sm whitespace-pre-wrap [overflow-wrap:anywhere]">{authorization.scope}{"\n\n"}{authorization.note}</p></details>}</div>
 {authorization&&<div className="rounded-lg border bg-card p-3 space-y-2">
 <p className="font-semibold text-sm">Entrega S1 — candidato de laboratório</p>
 {s1?<><p className="text-sm">PR #1519 · 66/66 contraprovas relatadas · 6/6 CI verificadas na entrega.</p><p className="text-xs break-all">Revisão vinculada: {s1Head}</p><p className="text-xs">Controlador, envio e persistência sintéticos; sem homologação de produção.</p><a className="text-sm underline" href="https://github.com/amordefamiliadocesfinos-lab/central-mind-tree-7bcb6d3e/pull/1519#issuecomment-7390584557" target="_blank" rel="noreferrer">Ver parecer técnico e evidências</a></>:<p className="text-sm">Entrega exata indisponível; não decidir.</p>}
 <p className="text-sm">{s1Assessment?labels[s1Assessment.outcome]:"Aguardando avaliação da entrega S1"}</p>
 {s1Assessment&&<details><summary className="cursor-pointer text-xs">Ver avaliação registrada</summary><p className="whitespace-pre-wrap text-sm">{s1Assessment.note}</p></details>}
 <p className="text-xs text-muted-foreground">Investigação de dependências em paralelo: 37 alertas relatados (2 críticos), impacto ainda não qualificado. <a className="underline" href="https://github.com/amordefamiliadocesfinos-lab/central-mind-tree-7bcb6d3e/issues/1524" target="_blank" rel="noreferrer">Ver encaminhamento à Estabilidade</a>. Nenhuma avaliação concede autorização de implantação.</p>
 {s1Assessment&&s1Assessment.outcome!=="atendido"&&<p className="text-sm">Implantação bloqueada pela avaliação da S1; nova entrega requer decisão posterior.</p>}
 {implantation&&<details><summary>Autorização de implantação registrada</summary><p className="whitespace-pre-wrap text-sm">{implantation.scope}{"\n"}{implantation.note}</p></details>}
 </div>}
 {implantation&&<><p className="text-xs text-muted-foreground">S1 técnica atendida; provas operacionais residuais adiadas conforme decisão do gestor. Nenhuma autorização automática de etapa posterior.</p><NucleoMapStageDecisions uid={uid} frontId={frontId}/></>}
 {canDecide&&!error&&<div className="rounded-lg border bg-card p-3 space-y-3">
 <p className="font-semibold text-sm">{next==="avaliar_s0"?"Avaliar somente S0":next==="autorizar_s1"?"Autorizar S1":next==="avaliar_s1"?"Avaliar somente entrega S1":"Autorizar implantação S1"}</p>
 {isAssessment?<fieldset className="space-y-2"><legend className="sr-only">{next==="avaliar_s1"?"Avaliação da S1":"Avaliação da S0"}</legend>{Object.entries(labels).map(([key,label])=><label key={key} className="flex items-center gap-2 text-sm"><input type="radio" name={"exp04-assessment-"+next} checked={choice===key} disabled={busy} onChange={()=>{setChoice(key);setConfirmed(false);}}/>{label}</label>)}</fieldset>:<p className="text-sm leading-relaxed">{next==="autorizar_s1"?scope:"Autorizar somente integração/publicação do candidato vinculado, após reconciliação técnica e de autoridade, mantendo os controles de segurança e publicação vigentes. A investigação dos alertas segue em paralelo; não é parecer favorável. Sem piloto real ou S2–S4."}</p>}
 <label className="block text-sm">Motivo da decisão<Textarea value={note} rows={2} maxLength={4000} disabled={busy} onChange={e=>{setNote(e.target.value);setConfirmed(false);}}/></label>
 <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={confirmed} disabled={busy} onChange={e=>setConfirmed(e.target.checked)}/>Confirmo esta decisão e seus limites. Registro imutável.</label>
 <Button className="min-h-11 h-auto whitespace-normal w-full sm:w-auto rounded-full bg-[#1a73e8] text-white" disabled={busy||!confirmed||note.trim().length<10||(isAssessment&&!choice)} onClick={()=>void submit()}>{busy?"Registrando…":next==="avaliar_s0"?"Registrar avaliação S0":next==="autorizar_s1"?"Autorizar somente S1":next==="avaliar_s1"?"Registrar avaliação S1":"Autorizar implantação S1"}</Button>
 </div>}
 {assessment&&assessment.outcome!=="atendido"&&<p className="text-sm">S1 bloqueada. Nova entrega e revisão exigem decisão posterior; o piloto não reabre avaliações.</p>}
 </>}
 <Button variant="outline" size="sm" disabled={busy} onClick={()=>{setError("");void load().catch(e=>setError(e.message));}}>Atualizar etapas</Button>
 </section>;
}
