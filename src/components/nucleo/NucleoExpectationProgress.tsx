import {CheckCircle2,Circle,ArrowRight,AlertCircle} from "lucide-react";
import {expectationJourney,type ExpectationFrontState} from "@/lib/nucleo/expectationJourney";
export default function NucleoExpectationProgress({orderStatus="",decision=null,verified=false,front=null}:{orderStatus?:string;decision?:string|null;verified?:boolean;front?:ExpectationFrontState|null}){
 const journey=expectationJourney(orderStatus,decision,verified,front);
 const count=journey.filter(step=>step.done).length;
 const halted=["bloqueada","cancelada"].includes(orderStatus)||["refinar","recusar"].includes(decision||"")||front?.status==="bloqueado";
 const next=halted?-1:journey.findIndex(step=>!step.done);
 const tone=orderStatus==="bloqueada"||front?.status==="bloqueado"?"border-[#f5c6c3] bg-[#fce8e6] text-[#a50e0e]":decision==="refinar"?"border-[#fce8b2] bg-[#fef7e0] text-[#795500]":"border-[#d5dce7] bg-[#edf1f6] text-[#3c4043]";
 const interruption=orderStatus==="bloqueada"||front?.status==="bloqueado"?"Jornada bloqueada":orderStatus==="cancelada"?"Diagnóstico cancelado":decision==="recusar"?"Proposta recusada":decision==="refinar"?"Ajuste solicitado":"";
 return <section className="rounded-2xl border border-[#d2e3fc] bg-[#edf4ff] p-4 space-y-3 dark:border-slate-700 dark:bg-slate-800" aria-label="Progresso da jornada">
  <div className="flex flex-wrap items-center justify-between gap-2">
   <div><h5 className="text-sm font-semibold text-[#174ea6] dark:text-blue-200">Progresso da jornada</h5><p className="text-xs text-[#5f6368] dark:text-slate-300">Marcos confirmados no Core</p></div>
   <span className="rounded-full border border-[#cce8d3] bg-[#dff5e6] px-3 py-1.5 text-sm font-semibold tabular-nums text-[#137333]">{count}/{journey.length} confirmados</span>
  </div>
  <div role="progressbar" aria-label="Marcos confirmados da jornada" aria-valuemin={0} aria-valuemax={journey.length} aria-valuenow={count} aria-valuetext={count+" de "+journey.length+" marcos confirmados"} className="flex h-2.5 gap-1 overflow-hidden rounded-full bg-[#d9dfe9] dark:bg-slate-700">
   {journey.map((step,i)=><span key={step.label} aria-hidden="true" className={"h-full flex-1 rounded-full "+(step.done?"bg-[#34a853]":i===next?"bg-[#e8f0fe] ring-1 ring-inset ring-[#1a73e8]":"bg-[#cdd7e5] dark:bg-slate-600")}/>)}
  </div>
  {halted&&<p className={"flex items-center gap-2 rounded-lg border p-2 text-xs font-medium "+tone}><AlertCircle aria-hidden="true" className="h-4 w-4 shrink-0"/>{interruption}</p>}
  <ol className="grid gap-1.5 sm:grid-cols-2">
   {journey.map((step,i)=><li key={step.label} className={"flex min-w-0 items-center gap-2 rounded-lg px-2 py-1.5 text-sm "+(step.done?"bg-white/80 text-[#137333] dark:bg-slate-900 dark:text-green-300":i===next?"bg-[#d2e3fc] font-medium text-[#174ea6] dark:bg-blue-950 dark:text-blue-200":"text-[#5f6368] dark:text-slate-300")}>
    {step.done?<CheckCircle2 aria-hidden="true" className="h-4 w-4 shrink-0"/>:i===next?<ArrowRight aria-hidden="true" className="h-4 w-4 shrink-0"/>:<Circle aria-hidden="true" className="h-4 w-4 shrink-0"/>}
    <span className="min-w-0">{step.label}<span className="sr-only"> — {step.done?"Confirmado":i===next?"Próximo marco não confirmado":"Não confirmado"}</span></span>
   </li>)}
  </ol>
  <p className="text-xs text-[#5f6368] dark:text-slate-300">Indica marcos registrados, não percentual de desenvolvimento nem aceite da expectativa.</p>
 </section>;
}
