import {useEffect,useRef,useState} from "react";
import type {SupabaseClient} from "@supabase/supabase-js";
import {supabase} from "@/integrations/supabase/client";
import {Button} from "@/components/ui/button";
import {Textarea} from "@/components/ui/textarea";
const db=supabase as unknown as SupabaseClient;
type Option={act:string;code:string;kind:"authorize"|"evaluate"|"deploy";event_id:string;scope:string;evidence?:string;reference?:string};
type Stage={code:string;title:string;legacy:boolean};
type Act={act:string;outcome:string;scope:string;note:string;decided_by:string;delivery_event_id:string};
type Projection={stages:Stage[];options:Option[];reason?:string};
const labels:Record<string,string>={atendido:"Atendido",parcialmente_atendido:"Parcialmente atendido",nao_atendido:"Não atendido",autorizado:"Autorizado"};
const label=(o:Option)=>o.kind==="authorize"?"Autorizar desenvolvimento "+o.code:o.kind==="evaluate"?"Avaliar entrega "+o.code:"Autorizar implantação "+o.code;
export default function NucleoMapStageDecisions({uid,frontId}:{uid:string;frontId:string}){
 const [data,setData]=useState<Projection|null>(null),[acts,setActs]=useState<Act[]>([]),[selected,setSelected]=useState(""),[note,setNote]=useState(""),[choice,setChoice]=useState(""),[confirmed,setConfirmed]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState("");
 const lock=useRef(false);
 const load=async()=>{
  const [p,a]=await Promise.all([db.rpc("nucleo_exp04_stage_options",{p_front:frontId}),db.from("nucleo_expectation_stage_acts").select("act,outcome,scope,note,decided_by,delivery_event_id").eq("front_id",frontId)]);
  if(p.error||a.error)throw Error("Consulta das etapas indisponível. Atualize antes de decidir.");
  const projection=p.data as Projection, history=(a.data||[]) as Act[];
  setData(projection);setActs(history);return {projection,history};
 };
 useEffect(()=>{setData(null);setError("");void load().catch(e=>setError(e.message));},[uid,frontId]);
 const options=data?.options||[], option=options.find(o=>o.act===selected)||options[0];
 useEffect(()=>{setNote("");setChoice("");setConfirmed(false);},[uid,frontId,option?.act,option?.event_id,option?.scope]);
 const submit=async()=>{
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
 if(data&&!data.stages.length&&!error)return null;
 return <section className="rounded-lg border bg-card p-3 space-y-3" aria-label="Decisões do mapa aprovado">
 <h5 className="text-sm font-semibold">Continuidade pelo mapa aprovado</h5>
 {error&&<p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}
 {data?.stages.filter(s=>!s.legacy).map(s=>{const related=acts.filter(a=>a.act.split(":")[1]===s.code);return <div key={s.code} className="border-b pb-2 space-y-1"><p className="font-medium text-sm">{s.code} — {s.title}</p>{related.length?related.map(a=><details key={a.act}><summary className="cursor-pointer text-xs">{a.act.startsWith("autorizar_")?"Desenvolvimento":a.act.startsWith("implantar_")?"Implantação":"Avaliação"}: {labels[a.outcome]||a.outcome}</summary><p className="whitespace-pre-wrap break-words text-sm">{a.scope}{"\n"}{a.note}</p></details>):<p className="text-xs text-muted-foreground">{options.some(o=>o.code===s.code)?"Decisão disponível":data?.stages[0]?.code===s.code?"Etapa consultiva inicial — aguardando entrega":"Aguardando autorização específica"}</p>}</div>})}
 {data?.reason&&<p className="text-xs text-muted-foreground">{data.reason}</p>}
 {!option&&!error&&<p className="text-xs text-muted-foreground">Nenhuma nova decisão disponível. Acompanhe o desenvolvimento e a entrega registrada.</p>}
 {option&&!error&&<div className="space-y-3">
 {options.length>1&&<div className="flex flex-wrap gap-2">{options.map(o=><Button key={o.act} size="sm" disabled={busy} variant={option.act===o.act?"default":"outline"} onClick={()=>setSelected(o.act)}>{label(o)}</Button>)}</div>}
 <p className="font-semibold text-sm">{label(option)}</p>
 {option.scope&&<p className="text-sm whitespace-pre-wrap break-words">{option.scope}</p>}
 {option.evidence&&<details><summary className="cursor-pointer text-sm">Ver entrega e evidências</summary><p className="whitespace-pre-wrap break-words text-sm">{option.evidence}</p>{option.reference&&<a className="underline text-sm" href={option.reference} target="_blank" rel="noreferrer">Fonte oficial</a>}</details>}
 {option.kind==="evaluate"&&<fieldset className="space-y-2"><legend className="sr-only">Avaliação da entrega</legend>{Object.entries(labels).filter(([k])=>k!=="autorizado").map(([k,l])=><label key={k} className="flex items-center gap-2 text-sm"><input type="radio" name={"map-"+option.act} disabled={busy} checked={choice===k} onChange={()=>{setChoice(k);setConfirmed(false);}}/>{l}</label>)}</fieldset>}
 <label className="block text-sm">Motivo da decisão<Textarea rows={2} value={note} maxLength={4000} disabled={busy} onChange={e=>{setNote(e.target.value);setConfirmed(false);}}/></label>
 <label className="flex items-start gap-2 text-sm"><input type="checkbox" disabled={busy} checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>Confirmo esta decisão e seus limites. Registro imutável.</label>
 <Button className="min-h-11 h-auto whitespace-normal w-full sm:w-auto rounded-full bg-[#1a73e8] text-white" disabled={busy||!confirmed||note.trim().length<10||(option.kind==="evaluate"&&!choice)} onClick={()=>void submit()}>{busy?"Registrando…":label(option)}</Button>
 </div>}
 <Button variant="outline" size="sm" disabled={busy} onClick={()=>{setError("");void load().catch(e=>setError(e.message));}}>Atualizar etapas</Button>
 </section>;
}
