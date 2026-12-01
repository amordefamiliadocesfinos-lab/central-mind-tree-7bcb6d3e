import {CheckCircle2,Circle} from "lucide-react";
import {expectationJourney,type ExpectationFrontState} from "@/lib/nucleo/expectationJourney";
export default function NucleoExpectationProgress({orderStatus="",decision=null,verified=false,front=null}:{orderStatus?:string;decision?:string|null;verified?:boolean;front?:ExpectationFrontState|null}){
 const journey=expectationJourney(orderStatus,decision,verified,front);
 return <div className="rounded-lg bg-muted/40 p-3 space-y-2"><h5 className="text-sm font-semibold">Acompanhamento</h5><ol className="grid gap-2 sm:grid-cols-2">{journey.map(step=><li key={step.label} className="flex items-center gap-2 text-sm">{step.done?<CheckCircle2 aria-hidden="true" className="h-4 w-4 shrink-0 text-emerald-600"/>:<Circle aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground"/>}<span>{step.label}<span className="sr-only"> — {step.done?"Confirmado":"Não confirmado"}</span></span></li>)}</ol><p className="text-xs text-muted-foreground">Indicadores automáticos dos registros; não são caixas para marcar.</p></div>;
}
