import { useMemo, useRef, useState } from "react";
import NucleoExpectedResult from "@/components/nucleo/NucleoExpectedResult";
import { ArrowLeft, ChevronRight, Maximize2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { humanWorkName, humanNucleusState } from "@/lib/nucleo/humanLanguageV1";
import { explicitNextActionExcerpt } from "@/lib/nucleo/managerActionV13";
import { managerBoard, managerColumn, managerFrontCode, type ManagerColumn } from "@/lib/nucleo/managerBoardV1";
import type { DevelopmentWorkstream } from "@/lib/nucleo/development.types";

const columns: {key:ManagerColumn;label:string;style:string;dot:string}[]=[
  {key:"desenvolvida",label:"Desenvolvida",style:"border-emerald-200 bg-emerald-50/70",dot:"bg-emerald-600"},
  {key:"execucao",label:"Em execução",style:"border-blue-200 bg-blue-50/70",dot:"bg-blue-600"},
  {key:"a_fazer",label:"A fazer",style:"border-slate-200 bg-slate-50",dot:"bg-slate-500"},
];
const moduleName=(item:DevelopmentWorkstream)=>item.code==="CRM"?"CRM":humanWorkName(item.code,item.title);
const field=(value:string)=>value.trim()||"Não registrado.";
const dateLabel=(value:string)=>{const date=new Date(value);return Number.isNaN(date.getTime())?"Não informada":date.toLocaleString("pt-BR");};
function ContextField({label,value}:{label:string;value:string}){
  return <div><p className="text-xs font-semibold text-slate-600">{label}</p><p className="mt-1 whitespace-pre-wrap break-words [overflow-wrap:anywhere] text-sm leading-relaxed text-slate-800">{field(value)}</p></div>;
}
function FrontCard({item,onOpenContext}:{item:DevelopmentWorkstream;onOpenContext:(id:string)=>void}){
  const action=item.next_action.trim();
  const excerpt=explicitNextActionExcerpt(action);
  const compactAction=excerpt&&excerpt.length<=480?excerpt:!excerpt&&action.length<=220&&!/[\r\n]/.test(action)?action:"";
  const description=item.description.trim();
  return <details className="min-w-0 rounded-xl border border-slate-200 bg-white shadow-sm">
    <summary className="min-h-12 cursor-pointer list-none rounded-xl p-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 [&::-webkit-details-marker]:hidden">
      <div className="flex min-w-0 items-center gap-2">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold tabular-nums text-slate-500">{managerFrontCode(item)}</p>
          <h4 className="mt-0.5 break-words text-sm font-semibold text-slate-900">{humanWorkName(item.code,item.title)}</h4>
          {item.status==="em_validacao"&&<span className="mt-1 inline-block rounded bg-amber-100 px-1.5 py-0.5 text-xs font-medium text-amber-900">Em validação</span>}
          {item.status==="bloqueado"&&<span className="mt-1 inline-block rounded bg-rose-100 px-1.5 py-0.5 text-xs font-medium text-rose-900">Bloqueada</span>}
        </div>
        <ChevronRight aria-hidden="true" className="h-4 w-4 shrink-0 text-slate-500"/>
      </div>
    </summary>
    <div className="space-y-3 border-t border-slate-100 p-3">
      <NucleoExpectedResult item={item} compact/>
      <h5 className="text-xs font-semibold text-slate-700">Resumo da frente</h5>
      {description&&<p className="break-words text-sm text-slate-700">{description.length>300?description.slice(0,300)+"…":description}{description.length>300&&<span className="block text-xs text-slate-500">Trecho da descrição registrada.</span>}</p>}
      <p className="text-xs text-slate-500">Última atualização: {dateLabel(item.updated_at)}</p>
      <ContextField label="Próxima ação registrada" value={compactAction||(action?"Consulte o contexto completo para conferir o registro e as condições.":"")}/>
      <Button id={`manager-context-${item.id}`} type="button" variant="outline" className="min-h-10 h-auto w-full justify-between gap-2 whitespace-normal text-left text-blue-800" onClick={()=>onOpenContext(item.id)}>
        Contexto completo da frente <Maximize2 aria-hidden="true" className="h-4 w-4 shrink-0"/>
      </Button>
    </div>
  </details>;
}

function FrontContext({item,parent}:{item:DevelopmentWorkstream;parent?:DevelopmentWorkstream}){
  const action=explicitNextActionExcerpt(item.next_action.trim());
  return <article aria-label="Contexto completo da frente" className="min-w-0 space-y-5">
    <NucleoExpectedResult item={item}/>
    <div className="rounded-xl border border-blue-200 bg-blue-50 p-4 sm:p-5">
      <ContextField label="Próxima ação registrada" value={action||(item.next_action.trim()?"Consulte o registro integral da evolução e próxima ação abaixo.":"")}/>
    </div>
    <section className="min-w-0 space-y-4 rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
      <h3 className="text-base font-semibold">Identificação e resumo</h3>
      <div className="grid gap-4 sm:grid-cols-2">
        <ContextField label="Título original" value={item.title}/>
        {parent&&parent.kind!=="modulo"&&<ContextField label="Frente principal" value={parent.code+" — "+humanWorkName(parent.code,parent.title)}/>}
        <ContextField label="Situação registrada" value={humanNucleusState(item.status)}/>
        <ContextField label="Responsável declarado" value={item.specialist}/>
        <ContextField label="Última atualização" value={dateLabel(item.updated_at)}/>
      </div>
      <ContextField label="Descrição integral" value={item.description}/>
    </section>
    <section className="min-w-0 space-y-3 rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
      <h3 className="text-base font-semibold">Evolução e histórico</h3>
      <ContextField label="Registro integral da evolução e próxima ação" value={item.next_action}/>
    </section>
    <section className="min-w-0 space-y-4 rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
      <h3 className="text-base font-semibold">Critérios, impedimentos e evidências</h3>
      <ContextField label="Critério de aceite" value={item.acceptance_criteria}/>
      <ContextField label="Impedimento registrado" value={item.blocker}/>
      <ContextField label="Evidência declarada" value={humanNucleusState(item.evidence_state)}/>
      <ContextField label="Nota de evidência" value={item.evidence_note}/>
      <p className="text-xs text-slate-500">Fontes e referências são preservadas no texto original dos registros.</p>
    </section>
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
          <Button type="button" variant="ghost" size="sm" className="mb-2 min-h-10 gap-2 px-1 text-blue-800" onClick={closeContext}><ArrowLeft className="h-4 w-4" aria-hidden="true"/> {selected?"Voltar ao quadro":"Voltar aos módulos"}</Button>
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
      <div className="grid min-w-0 grid-cols-1 gap-3 lg:grid-cols-3" aria-label="Quadro de frentes">
        {columns.map(column=>{
          const fronts=selected.fronts.filter(item=>managerColumn(item.status)===column.key);
          return <section key={column.key} className={"min-w-0 rounded-xl border p-3 "+column.style}>
            <h3 className="mb-3 flex items-center gap-2 text-sm font-bold text-slate-800"><span aria-hidden="true" className={"h-2.5 w-2.5 shrink-0 rounded-full "+column.dot}/>{column.label}<span className="ml-auto tabular-nums text-slate-600">{fronts.length}</span></h3>
            <div className="space-y-2">{fronts.map(item=><FrontCard key={item.id} item={item} onOpenContext={openContext}/>)}</div>
            {fronts.length===0&&<p className="text-xs text-slate-500">Nenhuma frente.</p>}
          </section>;
        })}
      </div>
      {selected.fronts.length===0&&<p className="text-sm text-slate-600">Nenhuma frente cadastrada para este módulo na consulta. O módulo pode ter trabalho em andamento fora deste registro.</p>}
    </>}
    </div>
    <p className="text-xs text-slate-500">Consulta de registros existentes · {lastReadAt?dateLabel(lastReadAt):"sem data confirmada"}. Não altera situações ou dados.</p>
  </section>;
}
