import { Target } from "lucide-react";
import type { DevelopmentWorkstream } from "@/lib/nucleo/development.types";

export const resultAssessments = [
  ["nao_avaliado","Não avaliado"],["nao_atendido","Não atendido"],
  ["parcialmente_atendido","Parcialmente atendido"],["atendido","Atendido"],
] as const;
export const resultKeys = ["user_need","expected_result","result_source","achieved_result","result_assessment","result_evidence"] as const;
export function resultSchemaAvailable(item:DevelopmentWorkstream){return resultKeys.every(key=>typeof item[key]==="string");}
export function resultAssessmentLabel(item:DevelopmentWorkstream){
  return resultAssessments.find(([key])=>key===item.result_assessment)?.[1]??"Não disponível";
}
function ResultField({label,value}:{label:string;value?:string}){
  return <div className="space-y-1"><p className="text-xs font-semibold">{label}</p><p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere] text-sm leading-relaxed">{value?.trim()||"Não registrado."}</p></div>;
}
export default function NucleoExpectedResult({item,compact=false}:{item:DevelopmentWorkstream;compact?:boolean}){
  if(item.kind==="modulo")return null;
  const available=resultSchemaAvailable(item),defined=available&&!!item.expected_result?.trim();
  return <section aria-label="Resultado esperado" className="min-w-0 space-y-3 rounded-xl border border-blue-200 bg-blue-50/70 p-3 text-slate-900 dark:border-blue-800 dark:bg-slate-900 dark:text-slate-100">
    <h3 className="flex items-center gap-2 text-sm font-semibold"><Target aria-hidden="true" className="h-4 w-4 shrink-0 text-blue-600"/> Resultado esperado</h3>
    {!available?<p className="text-sm">Estrutura de resultado indisponível nesta consulta.</p>:!defined?<p className="text-sm">Resultado esperado ainda não definido.</p>:<>
      <p className={"whitespace-pre-wrap break-words [overflow-wrap:anywhere] text-sm leading-relaxed "+(compact?"line-clamp-3":"")}>{item.expected_result}</p>
      <p className="text-sm font-medium">Atendimento da expectativa: {resultAssessmentLabel(item)}</p>
      {!compact&&<>
        {item.result_assessment==="nao_avaliado"?<p className="text-sm text-muted-foreground">O resultado global ainda não foi avaliado. O registro abaixo pode pertencer a uma etapa anterior.</p>:<ResultField label="Resultado alcançado" value={item.achieved_result}/>}
        <details className="rounded-md border border-blue-200 p-3 dark:border-blue-800">
          <summary className="cursor-pointer text-sm font-medium">Necessidade original, registro e evidências</summary>
          <div className="mt-3 space-y-3">
            <ResultField label="Necessidade original" value={item.user_need}/>
            <ResultField label="Fonte da expectativa / decisão" value={item.result_source}/>
            {item.result_assessment==="nao_avaliado"&&<ResultField label="Resultado global registrado" value={item.achieved_result}/>}
            <ResultField label="Evidência e decisão de atendimento" value={item.result_evidence}/>
            <p className="text-xs">Avaliação independente da situação técnica da frente.</p>
          </div>
        </details>
      </>}
    </>}
  </section>;
}
