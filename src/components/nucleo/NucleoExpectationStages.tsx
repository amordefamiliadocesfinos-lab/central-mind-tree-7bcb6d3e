import {useEffect,useRef,useState} from "react";
import type {SupabaseClient} from "@supabase/supabase-js";
import {supabase} from "@/integrations/supabase/client";
import {Button} from "@/components/ui/button";
import {Textarea} from "@/components/ui/textarea";
import {CheckCircle2,Lock,Clock} from "lucide-react";
const db=supabase as unknown as SupabaseClient;
const pilot="4d5f1494-064c-4b1a-8c74-d5615806102e";
const deliveryRequest="e0040100-89d4-4b0f-91b4-2c5fe9747d06";
const scope="S1 — Desenvolver exclusivamente a integração funcional entre fila prioritária, Inbox, Assistente CRM, sugestões de resposta/Resultado/Próxima Ação e confirmação humana, reaproveitando componentes e escritores existentes. Validar com dados sintéticos, revisão, aprovação, rejeição, contexto insuficiente e invalidação de sugestões; sem efeitos produtivos, novas permissões, S2–S4, OCR, Digital, CA15 ou interferência CRM 10. Implantação produtiva e piloto real exigem decisão específica.";
type Act={act:string;outcome:string;note:string;scope:string;decided_by:string;decided_at:string;delivery_event_id:string};
type Delivery={id:string;after_state:{achieved_result:string;result_evidence:string}};
const labels:Record<string,string>={atendido:"Atendido",parcialmente_atendido:"Parcialmente atendido",nao_atendido:"Não atendido"};
export default function NucleoExpectationStages({uid,frontId}:{uid:string;frontId:string}){
 const [acts,setActs]=useState<Act[]>([]),[delivery,setDelivery]=useState<Delivery|null>(null),[ready,setReady]=useState(false),[error,setError]=useState(""),[busy,setBusy]=useState(false),[choice,setChoice]=useState(""),[note,setNote]=useState(""),[confirmed,setConfirmed]=useState(false);
 const lock=useRef(false);
 const load=async()=>{
  const [a,h,w]=await Promise.all([db.from("nucleo_expectation_stage_acts").select("*").eq("front_id",frontId),db.from("nucleo_development_events").select("id,after_state").eq("workstream_id",frontId).eq("registration_request_id",deliveryRequest).maybeSingle(),db.from("nucleo_development_workstreams").select("code,status,result_assessment,achieved_result,result_evidence").eq("id",frontId).maybeSingle()]);
  if(a.error||h.error||w.error)throw Error("Consulta das etapas indisponível. Atualize antes de decidir.");
  const d=h.data as Delivery|null;
  const valid=!!d&&!!w.data&&w.data.code==="CRM-SA"&&!["concluido","bloqueado"].includes(w.data.status)&&w.data.result_assessment==="nao_avaliado"&&d.after_state.achieved_result===w.data.achieved_result&&d.after_state.result_evidence===w.data.result_evidence;
  setActs((a.data||[]) as Act[]);setDelivery(valid?d:null);setReady(true);
  return {acts:(a.data||[]) as Act[],delivery:valid?d:null};
 };
 useEffect(()=>{if(frontId===pilot){setReady(false);setError("");void load().catch(e=>setError(e.message));}},[frontId,uid]);
 const assessment=acts.find(a=>a.act==="avaliar_s0"),authorization=acts.find(a=>a.act==="autorizar_s1");
 const next=assessment?"autorizar_s1":"avaliar_s0";
 const submit=async()=>{
  if(lock.current||!delivery||!confirmed||note.trim().length<10||note.length>4000||authorization||(!assessment&&!labels[choice])||(assessment&&assessment.outcome!=="atendido"))return;
  lock.current=true;setBusy(true);setError("");
  try{
   const {data:auth}=await supabase.auth.getUser();if(auth.user?.id!==uid)throw Error("Sessão alterada.");
   const before=await load();if(!before.delivery||before.delivery.id!==delivery.id||before.acts.some(a=>a.act===next))throw Error("Estado alterado. Confira antes de decidir.");
   const outcome=assessment?"autorizado":choice;
   const q=await db.from("nucleo_expectation_stage_acts").insert({front_id:frontId,act:next,delivery_event_id:delivery.id,outcome,note});
   if(q.error)throw Error("Decisão não confirmada. Atualize antes de repetir: "+q.error.message);
   const after=await load();const a=after.acts.find(x=>x.act===next);
   if(!a||a.decided_by!==uid||a.outcome!==outcome||a.note!==note||a.delivery_event_id!==delivery.id||(next==="autorizar_s1"&&a.scope!==scope))throw Error("Readback divergente. Não repita.");
   setNote("");setConfirmed(false);setChoice("");
  }catch(e){setError(e instanceof Error?e.message:"Decisão não confirmada.");}finally{lock.current=false;setBusy(false);}
 };
 if(frontId!==pilot)return null;
 return <section className="rounded-xl border border-[#d2e3fc] bg-[#edf4ff] p-3 sm:p-4 space-y-3 dark:bg-slate-800 dark:border-slate-700" aria-label="Etapas do desenvolvimento">
 <h5 className="font-semibold text-[#174ea6] dark:text-blue-200">Etapas do desenvolvimento</h5>
 <p className="text-xs text-muted-foreground">Piloto S0 → S1. Não altera a avaliação global da frente.</p>
 <div className="grid grid-cols-5 gap-1" aria-label="Cinco etapas do mapa">{["S0","S1","S2","S3","S4"].map((s,i)=><div key={s} className={"rounded-md p-2 text-center text-xs font-semibold "+(i===0&&assessment?.outcome==="atendido"?"bg-[#dff5e6] text-[#137333]":i===0&&delivery?"bg-[#fef7e0] text-[#795500]":i===1&&authorization?"bg-[#d2e3fc] text-[#174ea6]":"bg-muted text-muted-foreground")}>{s}</div>)}</div>
 {error&&<p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}
 {!ready&&!error&&<p role="status">Consultando etapas…</p>}
 {ready&&<><div className="rounded-lg border bg-card p-3 space-y-2"><p className="flex gap-2 items-center font-medium text-sm">{assessment?.outcome==="atendido"?<CheckCircle2 className="h-4 w-4 text-[#137333]"/>:<Clock className="h-4 w-4 text-[#795500]"/>}S0 — Diagnóstico funcional</p><p className="text-sm">{assessment?labels[assessment.outcome]:delivery?"Entrega registrada — avaliar":"Entrega exata indisponível; decisão bloqueada"}</p>{delivery&&<details><summary className="cursor-pointer text-sm font-medium">Ver entrega e evidências</summary><div className="mt-2 text-sm space-y-2 [overflow-wrap:anywhere] whitespace-pre-wrap"><p>{delivery.after_state.achieved_result}</p><p>{delivery.after_state.result_evidence}</p></div></details>}{assessment&&<details><summary className="cursor-pointer text-xs">Ver decisão registrada</summary><p className="text-sm whitespace-pre-wrap [overflow-wrap:anywhere]">{assessment.note}</p></details>}</div>
 <div className="rounded-lg border bg-card p-3 space-y-2"><p className="flex items-center gap-2 font-medium text-sm">{authorization?<CheckCircle2 className="h-4 w-4 text-[#137333]"/>:<Lock className="h-4 w-4"/>}S1 — Atendimento assistido integrado</p><p className="text-sm">{authorization?(delivery?"Autorização registrada — CRM 11 deve conferir a vigência pelo ASS1 antes de atuar":"Autorização histórica — entrega/estado alterado; não executar"):assessment?.outcome==="atendido"&&delivery?"Disponível para decisão separada":"Não autorizada"}</p>{authorization&&<details><summary className="cursor-pointer text-sm">Ver escopo autorizado e decisão</summary><p className="text-sm whitespace-pre-wrap [overflow-wrap:anywhere]">{authorization.scope}{"\n\n"}{authorization.note}</p></details>}</div>
 <p className="text-xs text-muted-foreground">S2–S4 permanecem não autorizadas. Nenhuma ação automática ou produtiva.</p>
 {delivery&&!authorization&&!error&&(!assessment||assessment.outcome==="atendido")&&<div className="rounded-lg border bg-card p-3 space-y-3">
 <p className="font-semibold text-sm">{assessment?"Autorizar S1":"Avaliar somente S0"}</p>
 {!assessment?<fieldset className="space-y-2"><legend className="sr-only">Avaliação da S0</legend>{Object.entries(labels).map(([key,label])=><label key={key} className="flex items-center gap-2 text-sm"><input type="radio" name="exp04-assessment" checked={choice===key} disabled={busy} onChange={()=>{setChoice(key);setConfirmed(false);}}/>{label}</label>)}</fieldset>:<p className="text-sm leading-relaxed">{scope}</p>}
 <label className="block text-sm">Motivo da decisão<Textarea value={note} rows={2} maxLength={4000} disabled={busy} onChange={e=>{setNote(e.target.value);setConfirmed(false);}}/></label>
 <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={confirmed} disabled={busy} onChange={e=>setConfirmed(e.target.checked)}/>Confirmo esta decisão e seus limites. Registro imutável.</label>
 <Button className="min-h-11 h-auto whitespace-normal w-full sm:w-auto rounded-full bg-[#1a73e8] text-white" disabled={busy||!confirmed||note.trim().length<10||(!assessment&&!choice)} onClick={()=>void submit()}>{busy?"Registrando…":assessment?"Autorizar somente S1":"Registrar avaliação S0"}</Button>
 </div>}
 {assessment&&assessment.outcome!=="atendido"&&<p className="text-sm">S1 bloqueada. Nova entrega e revisão exigem decisão posterior; o piloto não reabre avaliações.</p>}
 </>}
 <Button variant="outline" size="sm" disabled={busy} onClick={()=>{setError("");void load().catch(e=>setError(e.message));}}>Atualizar etapas</Button>
 </section>;
}
