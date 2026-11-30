import {useState} from 'react';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import type {FinancialEntry,FinancialCategory} from '@/hooks/useFinancial';
import {entryTemplates,type EntryTemplate} from '@/lib/financial/entryTemplates';

export function EntryTemplatePicker({entries,categories,type,onApply}:{entries:FinancialEntry[];categories:FinancialCategory[];type:'pagar'|'receber';onApply:(template:EntryTemplate)=>void}){
 const [search,setSearch]=useState('');
 const templates=entryTemplates(entries,categories,type);
 return <details className="rounded border p-2 space-y-2"><summary className="cursor-pointer text-sm font-medium">Usar lançamento anterior como modelo</summary>
 <p className="text-xs text-muted-foreground">Reaproveita somente descrição e categoria de lançamentos comuns carregados neste recorte. Informe o valor e confira as datas. Não copia pagamentos, recorrência, documentos ou vínculos de origem.</p>
 <Input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Buscar descrição" aria-label="Buscar modelo de lançamento"/>
 <div className="max-h-40 overflow-y-auto space-y-1">{templates.filter(t=>t.description.toLocaleLowerCase('pt-BR').includes(search.toLocaleLowerCase('pt-BR'))).map(t=><Button key={t.id} type="button" variant="outline" className="h-auto w-full justify-start text-left whitespace-normal" onClick={()=>onApply(t)}>{t.description}</Button>)}</div>
 {!templates.length&&<p className="text-xs text-muted-foreground">Nenhum modelo elegível neste recorte.</p>}
 </details>;
}
