import {useEffect,useRef,useState} from "react";
import type {SupabaseClient} from "@supabase/supabase-js";
import {supabase} from "@/integrations/supabase/client";
import {Button} from "@/components/ui/button";
import {Textarea} from "@/components/ui/textarea";
const db=supabase as unknown as SupabaseClient;
type Option={act:string;code:string;kind:"authorize"|"evaluate"|"deploy"|"scope"|"revoke_scope";event_id:string;scope:string;evidence?:string;reference?:string};
type Stage={code:string;title:string;legacy:boolean};
type Act={act:string;outcome:string;scope:string;note:string;decided_by:string;decided_at:string;delivery_event_id:string};
type Projection={stages:Stage[];options:Option[];reason?:string};
const labels:Record<string,string>={atendido:"Atendido",parcialmente_atendido:"Parcialmente atendido",nao_atendido:"Não atendido",autorizado:"Autorizado"};
const label=(o:Option)=>o.kind==="scope"?"Autorizar continuidade dentro do escopo":o.kind==="revoke_scope"?"Revogar autorização de escopo":o.kind==="authorize"?"Autorizar trabalho "+o.code:o.kind==="evaluate"?"Avaliar entrega "+o.code:"Autorizar publicação "+o.code;
const isDeployment=(a:Act)=>a.act==="autorizar_implantacao_s1"||a.act.startsWith("implantar_etapa:");
const actLabel=(a:Act)=>a.act.startsWith("autorizar_escopo:S4")?"Escopo de continuidade":a.act.startsWith("revogar_escopo:S4")?"Revogação do escopo":isDeployment(a)?"Publicação":a.act.startsWith("autorizar_")?"Desenvolvimento":"Avaliação";
export function stageActCode(a:Pick<Act,"act">){return a.act==="avaliar_s0"?"S0":["autorizar_s1","avaliar_s1","autorizar_implantacao_s1"].includes(a.act)?"S1":a.act.split(":")[1]||"";}
export function stageSummary(stage:Stage,history:Act[],options:Option[]){
 const pending=options.filter(o=>o.code===stage.code&&o.kind!=="scope"&&o.kind!=="revoke_scope");
 if(pending.length)return {text:pending.map(label).join(" · "),attention:true};
 const assessment=history.find(a=>a.act==="avaliar_s0"||a.act==="avaliar_s1"||a.act.startsWith("avaliar_etapa:"));
 if(assessment&&assessment.outcome!=="atendido")return {text:"Última entrega: "+(labels[assessment.outcome]||assessment.outcome),attention:true};
 if(assessment){
  const authorized=history.some(a=>isDeployment(a)&&a.delivery_event_id===assessment.delivery_event_id&&a.outcome==="autorizado");
  return {text:authorized?"Última entrega avaliada como atendida; publicação autorizada":"Última entrega avaliada como atendida",attention:false};
 }
 if(history.some(a=>(a.act==="autorizar_s1"||a.act.startsWith("autorizar_etapa:"))&&a.outcome==="autorizado"))return {text:"Autorização de desenvolvimento registrada",attention:false};
 return {text:"Sem decisão registrada",attention:false};
}
export default function NucleoMapStageDecisions({uid,frontId}:{uid:string;frontId:string}){
 const [data,setData]=useState<Projection|null>(null),[acts,setActs]=useState<Act[]>([]),[selected,setSelected]=useState(""),[note,setNote]=useState(""),[choice,setChoice]=useState(""),[confirmed,setConfirmed]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState("");
 const lock=useRef(false);
 const load=async()=>{
  const [p,a]=await Promise.all([db.rpc("nucleo_exp04_stage_options",{p_front:frontId}),db.from("nucleo_expectation_stage_acts").select("act,outcome,scope,note,decided_by,decided_at,delivery_event_id").eq("front_id",frontId).order("decided_at",{ascending:false}).order("act",{ascending:false})]);
  if(p.error||a.error)throw Error("Consulta das etapas indisponível. Atualize antes de decidir.");
  const projection=p.data as Projection, history=(a.data||[]) as Act[];
  setData(projection);setActs(history);return {projection,history};
 };
 useEffect(()=>{setData(null);setError("");void load().catch(e=>setError(e.message));},[uid,frontId]);
 const options=data?.options||[], routineOptions=options.filter(o=>o.kind!=="scope"&&o.kind!=="revoke_scope"), scopeOptions=options.filter(o=>o.kind==="scope"||o.kind==="revoke_scope"), option=routineOptions.find(o=>o.act===selected)||routineOptions[0], scopeOption=scopeOptions.find(o=>o.act===selected);
 useEffect(()=>{setNote("");setChoice("");setConfirmed(false);},[uid,frontId,option?.act,option?.event_id,option?.scope,scopeOption?.act,scopeOption?.event_id,scopeOption?.scope]);
 const decision=scopeOption||option;
 const submit=async()=>{
  const option=decision;
  if(!option||lock.current||!confirmed||note.trim().length<10||note.length>4000||(option.kind==="evaluate"&&!choice))return;
  lock.current=true;setBusy(true);setError("");
  try{
   const {data:auth}=await supabase.auth.getUser();if(auth.user?.id!==uid)throw Error("Sessão alterada.");
   const before=await load();const fresh=before.projection.options.find(o=>o.act===option.act);
   if(!fresh||fresh.event_id!==option.event_id||fresh.scope!==option.scope)throw Error("Estado alterado. Confira antes de decidir.");
   const outcome=option.kind==="evaluate"?choice:"autorizado";
   const q=await db.from("nucleo_expectation_stage_acts").insert({front_id:frontId,act:option.act,delivery_event_id:option.event_id,outcome,note});
   if(q.error)throw Error("Decisão não confirmada. Atualize antes de repetir: "+q.error.message);
   const after=await load();const a=after.history.find(x=>x.act===option.act);
   if(!a||a.outcome!==outcome||a.scope!==option.scope||a.note!==note||a.decided_by!==uid||a.delivery_event_id!==option.event_id)throw Error("Readback divergente. Não repita.");
   setSelected("");setNote("");setChoice("");setConfirmed(false);
  }catch(e){setError(e instanceof Error?e.message:"Decisão não confirmada.");}finally{lock.current=false;setBusy(false);}
 };
 if(!data&&!error)return <p className="text-xs text-muted-foreground">Consultando etapas do mapa…</p>;
 if(data&&!data.stages.length&&!data.reason&&!error)return null;
 return <section className="rounded-lg border bg-card p-3 space-y-3" aria-label="Decisões do mapa aprovado">
 <h5 className="text-base font-semibold">Mapa de trabalho</h5>
 {error&&<p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}
 {data&&<ol className="divide-y rounded-lg border" aria-label="Etapas do mapa aprovado">{data.stages.map(s=>{const related=acts.filter(a=>stageActCode(a)===s.code);const summary=stageSummary(s,related,options);return <li key={s.code} className="min-w-0 px-3 py-3"><div className="flex flex-wrap items-baseline justify-between gap-1"><p className="font-medium text-sm">{s.code} — {s.title}</p>{summary.attention&&<span className="text-xs font-medium text-amber-800 dark:text-amber-300">Requer atenção</span>}</div><p className="mt-1 text-sm text-muted-foreground">{summary.text}</p></li>})}</ol>}
 <p className="text-xs text-muted-foreground">O mapa mostra decisões registradas, não confirma publicação nem conclusão de uma etapa.</p>
 {data?.reason&&<p className="text-sm text-muted-foreground">{data.reason}</p>}
 {scopeOptions.length>0&&!error&&<details className="rounded-lg border p-3"><summary className="cursor-pointer text-sm font-medium">Autonomia dentro do escopo aprovado</summary><p className="mt-2 text-sm">Esta opção NÃO autoriza uma PR específica. Ela concede ou revoga a continuidade de várias entregas futuras. Para uma única entrega, utilize a seção de publicação abaixo.</p>{scopeOptions.map(o=><Button key={o.act} variant="outline" size="sm" disabled={busy} onClick={()=>{setNote("");setChoice("");setConfirmed(false);setSelected(o.act);}}>{label(o)}</Button>)}</details>}
 {scopeOption&&!error&&<div className="rounded-lg border p-3 space-y-2"><h6 className="font-semibold">{label(scopeOption)}</h6><p className="text-sm">{scopeOption.scope}</p><label className="block text-sm">{scopeOption.kind==="scope"?"Motivo para autorizar várias entregas futuras":"Motivo para retirar a autonomia"}<Textarea value={note} rows={2} maxLength={4000} disabled={busy} onChange={e=>{setNote(e.target.value);setConfirmed(false);}}/></label><label className="flex gap-2 text-sm"><input type="checkbox" checked={confirmed} disabled={busy} onChange={e=>setConfirmed(e.target.checked)}/>{scopeOption.kind==="scope"?"Confirmo a autorização de continuidade, não apenas uma PR.":"Confirmo que desejo retirar a autorização de continuidade."}</label><Button disabled={busy||!confirmed||note.trim().length<10} onClick={()=>void submit()}>{label(scopeOption)}</Button><Button variant="ghost" disabled={busy} onClick={()=>{setSelected("");setNote("");setConfirmed(false);}}>Cancelar</Button></div>}
 {!option&&!scopeOption&&!error&&<p className="text-xs text-muted-foreground">Nenhuma decisão disponível neste momento.</p>}
 {option&&!scopeOption&&!error&&<div className="space-y-3 rounded-lg border border-blue-200 p-3 dark:border-blue-800">
 <h6 className="font-semibold">Sua decisão agora — entrega específica</h6>
 {routineOptions.length>0&&<div className="flex flex-wrap gap-2">{routineOptions.map(o=><Button key={o.act} size="sm" disabled={busy} variant={option.act===o.act?"default":"outline"} onClick={()=>setSelected(o.act)}>{label(o)}</Button>)}</div>}
 <p className="font-semibold text-sm">{label(option)}</p>
 {option.scope&&<p className="text-sm whitespace-pre-wrap break-words">{option.scope}</p>}
 {option.evidence&&<details><summary className="cursor-pointer text-sm">Ver entrega e evidências</summary><p className="whitespace-pre-wrap break-words text-sm [overflow-wrap:anywhere]">{option.evidence}</p>{option.reference&&<a className="underline text-sm" href={option.reference} target="_blank" rel="noreferrer">Fonte oficial</a>}</details>}
 {option.kind==="evaluate"&&<fieldset className="space-y-2"><legend className="sr-only">Avaliação da entrega</legend>{Object.entries(labels).filter(([k])=>k!=="autorizado").map(([k,l])=><label key={k} className="flex items-center gap-2 text-sm"><input type="radio" name={"map-"+option.act} disabled={busy} checked={choice===k} onChange={()=>{setChoice(k);setConfirmed(false);}}/>{l}</label>)}</fieldset>}
 <label className="block text-sm">Motivo da decisão<Textarea rows={2} value={note} maxLength={4000} disabled={busy} onChange={e=>{setNote(e.target.value);setConfirmed(false);}}/></label>
 <label className="flex items-start gap-2 text-sm"><input type="checkbox" disabled={busy} checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>Confirmo esta decisão e seus limites. Registro imutável.</label>
 <Button className="min-h-11 h-auto whitespace-normal w-full sm:w-auto rounded-full bg-[#1a73e8] text-white" disabled={busy||!confirmed||note.trim().length<10||(option.kind==="evaluate"&&!choice)} onClick={()=>void submit()}>{busy?"Registrando…":label(option)}</Button>
 </div>}
 {acts.find(a=>/^(autorizar|revogar)_escopo:S4/.test(a.act))?.act.startsWith("revogar_escopo:S4")&&<p className="text-sm text-muted-foreground">Autorização de continuidade revogada. Permanecem as decisões por entrega.</p>}
 {data&&acts.length>0&&<details className="rounded-lg border p-3"><summary className="cursor-pointer text-sm font-medium">Histórico de decisões ({acts.length})</summary><div className="mt-3 space-y-2">{acts.map(a=><details key={a.act} className="rounded-md border p-2"><summary className="cursor-pointer text-sm">{stageActCode(a)||a.act} · {actLabel(a)}: {labels[a.outcome]||a.outcome} · {new Date(a.decided_at).toLocaleString("pt-BR")}</summary><p className="mt-2 whitespace-pre-wrap break-words [overflow-wrap:anywhere] text-sm">{a.scope}{"\n"}{a.note}</p></details>)}</div></details>}
 <Button variant="ghost" size="sm" disabled={busy} onClick={()=>{setError("");void load().catch(e=>setError(e.message));}}>Atualizar etapas</Button>
 </section>;
}
