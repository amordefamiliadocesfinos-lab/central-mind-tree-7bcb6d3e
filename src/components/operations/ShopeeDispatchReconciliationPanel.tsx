import {useState} from 'react';
import {supabase} from '@/integrations/supabase/client';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';

type Row={reference:string;state:'ready'|'review'|'waiting'|'excluded'|'already_finalized'|'finalized';reason:string;sourceStatus?:string;observedAt?:string;shortages?:Array<{required:number;available:number}>};
type Report={automaticActive:boolean;count:number;results:Row[]};
const db=supabase as any;
const captions:Record<Row['state'],string>={ready:'Elegível',review:'Revisar',waiting:'Aguardar envio',excluded:'Excluído',already_finalized:'Já finalizado',finalized:'Finalizado'};
function refsFrom(value:string){
 const list=value.trim().toUpperCase().split(/[\s,;]+/).filter(Boolean);
 if(list.length>100||list.some(x=>!/^PED-\d+$/.test(x))||new Set(list).size!==list.length)throw Error('Informe até 100 referências PED únicas separadas por vírgula ou espaço.');
 return list;
}
async function consult(refs:string[]|null,apply:boolean):Promise<Report>{
 const q=await db.rpc('ope_shopee_dispatch_reconcile',{p_references:refs,p_apply:apply});
 if(q.error)throw Error(q.error.message);
 if(!q.data||!Array.isArray(q.data.results))throw Error('Resposta de conciliação não confirmada.');
 return q.data as Report;
}
export function ShopeeDispatchReconciliationPanel({onReconciled}:{onReconciled?:()=>Promise<void>}){
 const [expanded,setExpanded]=useState(false),[draft,setDraft]=useState(''),[preview,setPreview]=useState<Report|null>(null),[explicit,setExplicit]=useState<string[]|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[progress,setProgress]=useState(''),[filter,setFilter]=useState(''),[done,setDone]=useState(false);
 const ready=preview?.results.filter(r=>r.state==='ready'&&explicit?.includes(r.reference)).map(r=>r.reference)??[];
 const load=async(all=false)=>{
  if(busy)return;setBusy(true);setError('');setDone(false);setPreview(null);setExplicit(null);setProgress('');
  try{
   const refs=all?null:refsFrom(draft);
   if(!all&&!refs?.length)throw Error('Informe as referências exatas que deseja conferir.');
   const result=await consult(refs,false);setPreview(result);setExplicit(refs);
  }catch(e){setError(e instanceof Error?e.message:'Falha na consulta');}finally{setBusy(false);}
 };
 const apply=async()=>{
  if(busy||done||!ready.length||!explicit)return;
  if(!window.confirm('Finalizar fisicamente apenas '+ready.length+' pedidos elegíveis desta lista, baixando o estoque pelo fluxo canônico?'))return;
  setBusy(true);setError('');setDone(true);
  let results:Row[]=[];const excluded=preview!.results.filter(r=>!ready.includes(r.reference));let active=preview!.automaticActive;
  try{
   // Small confirmed batches; one failed request can never authorize a blind retry.
   for(let i=0;i<ready.length;i+=10){
    setProgress('Conferindo e finalizando '+Math.min(i+10,ready.length)+' de '+ready.length+' pedidos…');
    const r=await consult(ready.slice(i,i+10),true);
    results.push(...r.results);active=r.automaticActive;
    setPreview({automaticActive:active,count:explicit.length,results:[...results,...excluded]});
   }
   setProgress('Concluído: '+results.filter(r=>r.state==='finalized').length+' finalizados; '+results.filter(r=>r.state!=='finalized').length+' não alterados.');
  }catch(e){setError((e instanceof Error?e.message:'Processamento não confirmado')+'. Consulte novamente a lista antes de tentar outros pedidos.');setProgress('Resultados confirmados: '+results.filter(r=>r.state==='finalized').length+'.');}
  finally{setBusy(false);await onReconciled?.();}
 };
 const setActive=async(active:boolean)=>{
  if(busy)return;
  if(!window.confirm(active?'Retomar a finalização automática de novos pedidos com envio comprovado?':'Pausar a finalização automática de novos pedidos?'))return;
  setBusy(true);setError('');
  try{const q=await db.rpc('ope_shopee_dispatch_set_active',{p_active:active});if(q.error)throw Error(q.error.message);setPreview(p=>p?{...p,automaticActive:active}:p);setDone(true);}
  catch(e){setError(e instanceof Error?e.message:'Ação não confirmada');}finally{setBusy(false);}
 };
 return <section className="rounded border p-3 space-y-2 text-sm">
  <Button type="button" variant="outline" size="sm" onClick={()=>setExpanded(x=>!x)}>{expanded?'Ocultar':'Conferir'} envios Shopee e finalização automática</Button>
  {expanded&&<div className="space-y-3">
   <p className="font-medium">Finalização da Shopee · gestão</p>
   <p className="text-xs text-muted-foreground">Consulta o último envio da fonte oficial e o saldo/identidade físicos. Novos pedidos comprovados são finalizados automaticamente pelo mecanismo de saída já existente. Histórico exige lista explícita e confirmação; não repete baixa nem altera pagamento. Sem envio ou saldo suficiente, permanece para revisão.</p>
   <Button type="button" variant="outline" size="sm" disabled={busy} onClick={()=>void load(true)}>Consultar fila atual (somente leitura)</Button>
   <label className="block">Recuperação histórica: referências exatas dos pedidos
    <textarea aria-label="Referências exatas dos pedidos" className="block w-full min-h-20 rounded border bg-background p-2" placeholder="PED-00001, PED-00002…" value={draft} disabled={busy} onChange={e=>{setDraft(e.target.value);setPreview(null);setExplicit(null);setProgress('');setDone(false);}}/>
   </label>
   <Button size="sm" variant="outline" disabled={busy||!draft.trim()} onClick={()=>void load()}>Validar lista antes de finalizar</Button>
   {preview&&<>
    <div className="flex flex-wrap items-center gap-2"><p>Automação prospectiva: <strong>{preview.automaticActive?'Ativa':'Pausada'}</strong></p><Button variant="outline" size="sm" disabled={busy} onClick={()=>void setActive(!preview.automaticActive)}>{preview.automaticActive?'Pausar':'Retomar'}</Button></div>
    <p>Lista: {preview.count} · mostrados {preview.results.length} · elegíveis {preview.results.filter(r=>r.state==='ready').length} · finalizados nesta consulta {preview.results.filter(r=>r.state==='finalized').length}</p>
    {!done&&explicit&&ready.length>0&&<Button disabled={busy} size="sm" onClick={()=>void apply()}>Finalizar somente {ready.length} elegíveis desta lista</Button>}
    <Input placeholder="Filtrar resultado" value={filter} onChange={e=>setFilter(e.target.value)}/>
    <div className="max-h-64 overflow-auto"><table className="w-full text-xs text-left"><thead><tr><th>Pedido</th><th>Shopee</th><th>Estado</th><th>Motivo</th></tr></thead><tbody>{preview.results.filter(r=>[r.reference,r.sourceStatus,r.reason].join(' ').toLowerCase().includes(filter.toLowerCase())).map(r=><tr key={r.reference} className="border-t"><td className="p-1">{r.reference}</td><td className="p-1">{r.sourceStatus??'—'}</td><td className="p-1">{captions[r.state]??r.state}</td><td className="p-1">{r.reason}</td></tr>)}</tbody></table></div>
   </>}
   {progress&&<p role="status">{progress}</p>}
   {error&&<p role="alert" className="text-destructive">{error}</p>}
  </div>}
 </section>;
}
