import { useMemo, useRef, useState } from "react";
import { ArrowLeft, ChevronRight, RefreshCw } from "lucide-react";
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
  return <div><p className="text-xs font-semibold text-slate-600">{label}</p><p className="mt-1 whitespace-pre-wrap break-words text-sm text-slate-800">{field(value)}</p></div>;
}
function FrontCard({item,parent}:{item:DevelopmentWorkstream;parent?:DevelopmentWorkstream}){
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
      <h5 className="text-xs font-semibold text-slate-700">Resumo da frente</h5>
      {description&&<p className="break-words text-sm text-slate-700">{description.length>300?description.slice(0,300)+"…":description}{description.length>300&&<span className="block text-xs text-slate-500">Trecho da descrição registrada.</span>}</p>}
      <p className="text-xs text-slate-500">Última atualização: {dateLabel(item.updated_at)}</p>
      <ContextField label="Próxima ação registrada" value={compactAction||(action?"Consulte o contexto completo para conferir o registro e as condições.":"")}/>
      <details className="rounded-lg border border-slate-200 p-2">
        <summary className="min-h-10 cursor-pointer py-2 text-sm font-semibold text-blue-800">Contexto completo da frente</summary>
        <div className="space-y-3 pb-2">
          <ContextField label="Título original" value={item.title}/>
          {parent&&parent.kind!=="modulo"&&<ContextField label="Frente principal" value={parent.code+" — "+humanWorkName(parent.code,parent.title)}/>}
          <ContextField label="Situação registrada" value={humanNucleusState(item.status)}/>
          <ContextField label="Responsável declarado" value={item.specialist}/>
          <ContextField label="Descrição integral" value={item.description}/>
          <ContextField label="Registro integral da evolução e próxima ação" value={item.next_action}/>
          <ContextField label="Critério de aceite" value={item.acceptance_criteria}/>
          <ContextField label="Impedimento registrado" value={item.blocker}/>
          <ContextField label="Evidência declarada" value={humanNucleusState(item.evidence_state)}/>
          <ContextField label="Nota de evidência" value={item.evidence_note}/>
        </div>
      </details>
    </div>
  </details>;
}

export default function NucleoManagerView({items,lastReadAt,onRefresh}:{items:readonly DevelopmentWorkstream[];lastReadAt:string|null;onRefresh:()=>void}){
  const [selectedId,setSelectedId]=useState("");
  const heading=useRef<HTMLHeadingElement>(null);
  const board=useMemo(()=>managerBoard(items),[items]);
  const selected=board.modules.find(group=>group.module.id===selectedId);
  const byId=useMemo(()=>new Map(items.map(item=>[item.id,item])),[items]);
  const open=(id:string)=>{setSelectedId(id);requestAnimationFrame(()=>heading.current?.focus());};
  return <section aria-label="Visão do gestor" className="min-w-0 space-y-4 text-slate-900">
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
      {board.unassigned.length>0&&<details className="rounded-xl border border-amber-200 bg-amber-50 p-3"><summary className="cursor-pointer text-sm font-semibold">Frentes sem módulo identificado ({board.unassigned.length})</summary><div className="mt-3 space-y-2">{board.unassigned.map(item=><FrontCard key={item.id} item={item} parent={item.parent_id?byId.get(item.parent_id):undefined}/>)}</div></details>}
    </>:<>
      <div className="grid min-w-0 grid-cols-1 gap-3 lg:grid-cols-3" aria-label="Quadro de frentes">
        {columns.map(column=>{
          const fronts=selected.fronts.filter(item=>managerColumn(item.status)===column.key);
          return <section key={column.key} className={"min-w-0 rounded-xl border p-3 "+column.style}>
            <h3 className="mb-3 flex items-center gap-2 text-sm font-bold text-slate-800"><span aria-hidden="true" className={"h-2.5 w-2.5 shrink-0 rounded-full "+column.dot}/>{column.label}<span className="ml-auto tabular-nums text-slate-600">{fronts.length}</span></h3>
            <div className="space-y-2">{fronts.map(item=><FrontCard key={item.id} item={item} parent={item.parent_id?byId.get(item.parent_id):undefined}/>)}</div>
            {fronts.length===0&&<p className="text-xs text-slate-500">Nenhuma frente.</p>}
          </section>;
        })}
      </div>
      {selected.fronts.length===0&&<p className="text-sm text-slate-600">Nenhuma frente cadastrada para este módulo na consulta. O módulo pode ter trabalho em andamento fora deste registro.</p>}
    </>}
    <p className="text-xs text-slate-500">Consulta de registros existentes · {lastReadAt?dateLabel(lastReadAt):"sem data confirmada"}. Não altera situações ou dados.</p>
  </section>;
}
