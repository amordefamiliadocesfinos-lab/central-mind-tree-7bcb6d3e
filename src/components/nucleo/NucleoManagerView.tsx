import { useMemo, useRef, useState } from "react";
import NucleoExpectedResult, {resultAssessmentLabel,resultSchemaAvailable} from "@/components/nucleo/NucleoExpectedResult";
import { ArrowLeft, ChevronRight, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { humanWorkName, humanNucleusState } from "@/lib/nucleo/humanLanguageV1";
import { explicitNextActionExcerpt } from "@/lib/nucleo/managerActionV13";
import { managerBoard, managerFrontCode } from "@/lib/nucleo/managerBoardV1";
import type { DevelopmentWorkstream } from "@/lib/nucleo/development.types";

const moduleName=(item:DevelopmentWorkstream)=>item.code==="CRM"?"CRM":humanWorkName(item.code,item.title);
const field=(value:string)=>value.trim()||"Não registrado.";
const dateLabel=(value:string)=>{const date=new Date(value);return Number.isNaN(date.getTime())?"Não informada":date.toLocaleString("pt-BR");};
function ContextField({label,value}:{label:string;value:string}){
  return <div><p className="text-xs font-semibold text-slate-600">{label}</p><p className="mt-1 whitespace-pre-wrap break-words [overflow-wrap:anywhere] text-sm leading-relaxed text-slate-800">{field(value)}</p></div>;
}
function FrontCard({item,onOpenContext}:{item:DevelopmentWorkstream;onOpenContext:(id:string)=>void}){
  const defined=resultSchemaAvailable(item)&&!!item.expected_result?.trim();
  return <button id={`manager-context-${item.id}`} type="button" onClick={()=>onOpenContext(item.id)}
    className="w-full min-w-0 rounded-xl border border-slate-200 bg-white p-4 text-left hover:border-blue-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600">
    <span className="flex items-start justify-between gap-3">
      <span className="min-w-0">
        <span className="block text-xs text-slate-500">{managerFrontCode(item)}</span>
        <span className="block break-words font-semibold text-slate-900">{humanWorkName(item.code,item.title)}</span>
      </span><ChevronRight aria-hidden="true" className="mt-1 h-4 w-4 shrink-0 text-slate-500"/>
    </span>
    <span className="mt-2 block text-sm text-slate-700"><span className="font-medium">Situação registrada:</span> <span className={item.status==="bloqueado"?"font-semibold text-rose-800":item.status==="em_validacao"?"font-medium text-amber-800":""}>{humanNucleusState(item.status)}</span></span>
    <span className="mt-1 block text-sm text-slate-700">Atendimento da expectativa: {resultAssessmentLabel(item)}</span>
    <span className="mt-2 block text-xs font-medium text-slate-500">Resultado esperado</span>
    <span className="mt-1 block line-clamp-2 break-words text-sm text-slate-800">{defined?item.expected_result:"Expectativa não definida nesta consulta."}</span>
  </button>;
}
function FrontContext({item,parent}:{item:DevelopmentWorkstream;parent?:DevelopmentWorkstream}){
  const original=item.next_action.trim(),excerpt=explicitNextActionExcerpt(original);
  const action=excerpt||(!/[\r\n]/.test(original)&&original.length<=480?original:"");
  return <article aria-label="Contexto completo da frente" className="min-w-0 space-y-4">
    <NucleoExpectedResult item={item}/>
    <section className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
      <ContextField label="Situação registrada" value={humanNucleusState(item.status)}/>
      <ContextField label="Próxima ação registrada" value={action||(original?"Consulte o contexto completo no histórico abaixo.":"")}/>
      {item.blocker?.trim()&&<ContextField label="Impedimento registrado" value={item.blocker}/>}
      <p className="text-xs text-slate-500">Última atualização: {dateLabel(item.updated_at)}</p>
    </section>
    <details className="min-w-0 rounded-xl border border-slate-200 bg-white p-4">
      <summary className="cursor-pointer font-medium">Histórico, escopo e evidências</summary>
      <div className="mt-4 space-y-4">
        <ContextField label="Título original" value={item.title}/>
        {parent&&parent.kind!=="modulo"&&<ContextField label="Frente principal" value={parent.code+" — "+humanWorkName(parent.code,parent.title)}/>}
        <ContextField label="Responsável declarado" value={item.specialist}/>
        <ContextField label="Descrição integral" value={item.description}/>
        <ContextField label="Registro integral da evolução e próxima ação" value={item.next_action}/>
        <ContextField label="Critério de aceite" value={item.acceptance_criteria}/>
        <ContextField label="Evidência declarada" value={humanNucleusState(item.evidence_state)}/>
        <ContextField label="Nota de evidência" value={item.evidence_note}/>
      </div>
    </details>
  </article>;
}

export default function NucleoManagerView({items,lastReadAt,onRefresh}:{items:readonly DevelopmentWorkstream[];lastReadAt:string|null;onRefresh:()=>void}){
  const [selectedId,setSelectedId]=useState("");
  const [selectedFrontId,setSelectedFrontId]=useState("");
  const heading=useRef<HTMLHeadingElement>(null);
  const detailHeading=useRef<HTMLHeadingElement>(null);
  const board=useMemo(()=>managerBoard(items),[items]);
  const selected=board.modules.find(group=>group.module.id===selectedId);
  const byId=useMemo(()=>new Map(items.map(item=>[item.id,item])),[items]);
  const open=(id:string)=>{setSelectedFrontId("");setSelectedId(id);requestAnimationFrame(()=>heading.current?.focus());};
  const selectedFront=(selected?selected.fronts:board.unassigned).find(item=>item.id===selectedFrontId);
  const openContext=(id:string)=>{setSelectedFrontId(id);requestAnimationFrame(()=>detailHeading.current?.focus());};
  const closeContext=()=>{const id=selectedFrontId;setSelectedFrontId("");requestAnimationFrame(()=>{(document.getElementById(`manager-context-${id}`)??heading.current)?.focus();});};
  return <section aria-label="Visão do gestor" className="min-w-0 space-y-4 text-slate-900">
    {selectedFrontId&&<div className="min-w-0 space-y-4">
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <Button type="button" variant="ghost" size="sm" className="mb-2 min-h-10 gap-2 px-1 text-blue-800" onClick={closeContext}><ArrowLeft className="h-4 w-4" aria-hidden="true"/> {selected?"Voltar às frentes":"Voltar aos módulos"}</Button>
          <p className="break-words text-xs font-semibold text-slate-500">{selected?moduleName(selected.module):"Sem módulo identificado"}{selectedFront?" / "+managerFrontCode(selectedFront):""}</p>
          <h2 ref={detailHeading} tabIndex={-1} className="mt-1 break-words text-2xl font-bold tracking-tight outline-none focus-visible:ring-2 focus-visible:ring-blue-600">{selectedFront?humanWorkName(selectedFront.code,selectedFront.title):"Frente indisponível nesta consulta"}</h2>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={onRefresh} className="min-h-10 gap-2 bg-white"><RefreshCw aria-hidden="true" className="h-4 w-4"/> Atualizar</Button>
      </header>
      {selectedFront?<FrontContext item={selectedFront} parent={selectedFront.parent_id?byId.get(selectedFront.parent_id):undefined}/>:<p role="status" className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-600">A frente não está disponível no recorte atual. Volte ao quadro para consultar os registros disponíveis.</p>}
    </div>}
    <div hidden={!!selectedFrontId} className="space-y-4">
    <header className="flex flex-wrap items-center justify-between gap-2">
      <div className="min-w-0">
        {selected&&<Button type="button" variant="ghost" size="sm" className="mb-1 min-h-10 gap-2 px-1 text-blue-800" onClick={()=>open("")}><ArrowLeft className="h-4 w-4" aria-hidden="true"/> Módulos</Button>}
        <h2 ref={heading} tabIndex={-1} className="break-words text-xl font-bold tracking-tight outline-none focus-visible:ring-2 focus-visible:ring-blue-600">{selected?moduleName(selected.module):"Visão do gestor"}</h2>
        {!selected&&<p className="mt-1 text-sm text-slate-500">Escolha um módulo para acompanhar as frentes.</p>}
      </div>
      <Button type="button" variant="outline" size="sm" onClick={onRefresh} className="min-h-10 gap-2 bg-white"><RefreshCw aria-hidden="true" className="h-4 w-4"/> Atualizar</Button>
    </header>
    {!selected?<>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5" aria-label="Módulos do Painel Central">
        {board.modules.map(({module,fronts})=><button key={module.id} type="button" onClick={()=>open(module.id)} className="min-h-24 min-w-0 rounded-xl border border-slate-200 bg-white p-3 text-left shadow-sm transition-colors hover:border-blue-400 hover:bg-blue-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600">
          {moduleName(module)!==module.code&&<p className="text-xs font-semibold tracking-wide text-blue-700">{module.code}</p>}
          <p className="mt-1 break-words font-semibold text-slate-900">{moduleName(module)}</p>
          <p className="mt-2 text-xs text-slate-500">{fronts.length} {fronts.length===1?"frente":"frentes"}</p>
        </button>)}
      </div>
      {board.modules.length===0&&<p className="text-sm text-slate-600">Nenhum módulo disponível nesta consulta.</p>}
      {board.unassigned.length>0&&<details className="rounded-xl border border-amber-200 bg-amber-50 p-3"><summary className="cursor-pointer text-sm font-semibold">Frentes sem módulo identificado ({board.unassigned.length})</summary><div className="mt-3 space-y-2">{board.unassigned.map(item=><FrontCard key={item.id} item={item} onOpenContext={openContext}/>)}</div></details>}
    </>:<>
      <div className="grid min-w-0 gap-3 md:grid-cols-2" aria-label="Quadro de frentes">
        {selected.fronts.map(item=><FrontCard key={item.id} item={item} onOpenContext={openContext}/>)}
      </div>
      {selected.fronts.length===0&&<p className="text-sm text-slate-600">Nenhuma frente cadastrada para este módulo na consulta. O módulo pode ter trabalho em andamento fora deste registro.</p>}
    </>}
    </div>
    <p className="text-xs text-slate-500">Consulta de registros existentes · {lastReadAt?dateLabel(lastReadAt):"sem data confirmada"}. Não altera situações ou dados.</p>
  </section>;
}
