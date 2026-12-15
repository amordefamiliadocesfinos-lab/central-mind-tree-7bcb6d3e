import { useMemo, useState } from "react";
import { generalKnowledge } from "@/lib/nucleo/generalKnowledge";

export default function NucleoGeneralKnowledge() {
  const [query,setQuery]=useState("");
  const [category,setCategory]=useState("Todas");
  const categories=["Todas","Diretrizes","Métodos","Aprendizados","Problemas superados","Avisos gerais"];
  const normalize=(s:string)=>s.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
  const entries=useMemo(()=>generalKnowledge.filter(e=>(category==="Todas"||e.category===category)&&normalize([e.title,e.summary,e.scope,e.status,e.category].join(" ")).includes(normalize(query.trim()))),[query,category]);
  return <section id="nucleo-conhecimento-geral" aria-label="Conhecimento e Diretrizes Gerais" className="mx-auto max-w-[1580px] space-y-4 px-4 py-4">
    <div className="rounded-2xl border bg-white p-4 sm:p-6">
      <h2 className="text-xl font-semibold">Conhecimento e Diretrizes Gerais</h2>
      <p className="mt-2 text-sm text-muted-foreground">Orientações transversais e experiências reutilizáveis. Consulte a fonte original e a situação de autoridade antes de aplicar. O índice não concede autorização.</p>
      <label className="mt-4 block text-sm font-medium" htmlFor="kdg-search">Pesquisar conhecimento</label>
      <input id="kdg-search" className="mt-1 w-full rounded-lg border bg-background px-3 py-2" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Título, assunto ou aplicação"/>
      <div className="mt-3 flex flex-wrap gap-2" aria-label="Categorias">
        {categories.map(c=><button type="button" key={c} aria-pressed={category===c} onClick={()=>setCategory(c)} className={`rounded-full border px-3 py-2 text-sm ${category===c?"bg-blue-100 text-blue-900":"bg-white"}`}>{c}</button>)}
      </div>
      <p className="mt-3 text-sm text-muted-foreground" role="status">{entries.length} de {generalKnowledge.length} registros no índice inicial.</p>
      <div className="mt-3 grid gap-3 md:grid-cols-2">
        {entries.map(e=><article key={e.id} className="min-w-0 space-y-2 rounded-xl border p-4">
          <p className="text-xs font-medium text-muted-foreground">{e.category} · {e.scope}</p>
          <h3 className="font-semibold">{e.title}</h3>
          <p className="text-xs font-medium">{e.status}</p>
          <p className="text-sm">{e.summary}</p>
          <a href={e.source} target="_blank" rel="noopener noreferrer" className="inline-block text-sm text-blue-700 underline">Consultar fonte e histórico</a>
        </article>)}
      </div>
      {!entries.length&&<p className="py-4 text-sm">Nenhum registro corresponde à busca.</p>}
      <p className="mt-4 text-xs text-muted-foreground">Curadoria inicial versionada no GitHub. As fichas FM, documentos e decisões originais permanecem nas áreas competentes. Atualizações seguem revisão no repositório.</p>
    </div>
  </section>;
}
