import { scopeBusinessQuery } from '@/lib/financial/businessContext';
import {useEffect,useState} from 'react';
import {Dialog,DialogContent,DialogHeader,DialogTitle,DialogDescription} from '@/components/ui/dialog';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {supabase} from '@/integrations/supabase/client';
import {readFinancialPages} from '@/lib/financial/readFinancialPages';
import {moneyCents} from '@/lib/financial/manualMoney';
import {formatCurrency} from '@/lib/utils';

type Entry={id:string;type:string;account_id:string|null;value:string;value_paid:string;due_date:string;lifecycle_status:string;notes:string|null;account:{name:string;type:string}|null};
type Movement={id:string;entry_id:string;account_id:string|null;value:string;movement_date:string;notes:string|null};
type Group={ref:string;entries:Entry[];moves:Movement[];issues:string[]};
const marker=(notes:string|null)=>notes?.match(/^FIN-E3:transfer:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?=\s|$)/i)?.[1].toLowerCase();
const cents=(value:string)=>moneyCents(String(value).replace(/(\.\d*?)0+$/,'$1').replace(/\.$/,''));
function review(entries:Entry[],moves:Movement[]){
 const groups=new Map<string,Group>();
 const add=(ref:string)=>{let g=groups.get(ref);if(!g){g={ref,entries:[],moves:[],issues:[]};groups.set(ref,g);}return g;};
 for(const row of entries)add(marker(row.notes)||'Marcador inválido: '+row.id).entries.push(row);
 for(const row of moves)add(marker(row.notes)||'Marcador inválido: '+row.id).moves.push(row);
 for(const g of groups.values()){
  const debit=g.entries.filter(e=>e.type==='pagar'),credit=g.entries.filter(e=>e.type==='receber');
  if(g.ref.startsWith('Marcador inválido'))g.issues.push('Identificador inválido');
  if(debit.length!==1||credit.length!==1||g.entries.length!==2)g.issues.push('Par de obrigações incompleto ou repetido');
  if(g.moves.length!==2)g.issues.push('Par de movimentos incompleto ou repetido');
  if(g.entries.some(e=>e.lifecycle_status!=='active'))g.issues.push('Obrigação fora do estado ativo');
  if(g.entries.some(e=>!e.account_id||!e.account||e.account.type==='cartao')||new Set(g.entries.map(e=>e.account_id)).size!==2)g.issues.push('Contas distintas não confirmadas');
  const values=[...g.entries.map(e=>cents(e.value)),...g.moves.map(m=>cents(m.value))];
  if(values.some(v=>v===null||v===0)||new Set(values).size!==1)g.issues.push('Valores divergentes ou inválidos');
  if(g.entries.some(e=>cents(e.value_paid)!==cents(e.value)||cents(e.value_paid)===null))g.issues.push('Quitação acumulada não coincide com obrigação');
  if(g.entries.some(e=>g.moves.filter(m=>m.entry_id===e.id&&m.account_id===e.account_id).length!==1)||g.moves.some(m=>!g.entries.some(e=>e.id===m.entry_id&&e.account_id===m.account_id)))g.issues.push('Vínculo obrigação/movimento divergente');
  if(new Set(g.moves.map(m=>m.movement_date)).size!==1)g.issues.push('Datas de movimento não coincidem');
 }
 return [...groups.values()].sort((a,b)=>Number(!!b.issues.length)-Number(!!a.issues.length)||a.ref.localeCompare(b.ref));
}
export function TransferReviewDialog({onClose,initialReference=''}:{onClose:()=>void;initialReference?:string}){
 const [groups,setGroups]=useState<Group[]|null>(null),[error,setError]=useState(''),[revision,setRevision]=useState(0);
 const [search,setSearch]=useState(initialReference),[onlyIssues,setOnlyIssues]=useState(false),[page,setPage]=useState(0);
 useEffect(()=>{
  const c=new AbortController();setGroups(null);setError('');setPage(0);
  const db=supabase as any;
  const all=<T extends {id:string}>(q:any)=>readFinancialPages<T>((from,to)=>q.order('id').range(from,to).abortSignal(c.signal),c.signal);
  Promise.all([
   all<Entry>(scopeBusinessQuery(db.from('financial_entries').select('id,type,account_id,value:value::text,value_paid:value_paid::text,due_date,lifecycle_status,notes,account:financial_accounts!financial_entries_account_id_fkey(name,type)',{count:'exact'})).ilike('notes','FIN-E3:transfer:%')),
   all<Movement>(scopeBusinessQuery(db.from('financial_movements').select('id,entry_id,account_id,value:value::text,movement_date,notes',{count:'exact'})).ilike('notes','FIN-E3:transfer:%'))
  ]).then(([entries,moves])=>{if(!c.signal.aborted)setGroups(review(entries,moves));}).catch(()=>{if(!c.signal.aborted)setError('Conferência indisponível ou leitura incompleta. Consulte novamente.');});
  return()=>c.abort();
 },[revision]);
 const visible=(groups??[]).filter(g=>(!onlyIssues||g.issues.length>0)&&g.ref.includes(search.trim().toLowerCase()));
 return <Dialog open onOpenChange={v=>{if(!v)onClose();}}><DialogContent className="max-w-3xl max-h-[85vh] overflow-y-auto">
 <DialogHeader><DialogTitle>Conferir transferências internas</DialogTitle><DialogDescription>Todos os períodos e contas visíveis à sessão, somente registros com marcador FIN-E3. Não confirma a transferência bancária, não altera saldos nem regulariza registros automaticamente.</DialogDescription></DialogHeader>
 <div className="flex flex-wrap gap-2"><Input value={search} placeholder="Referência da transferência" aria-label="Referência da transferência" onChange={e=>{setSearch(e.target.value);setPage(0);}}/><Button size="sm" variant={onlyIssues?'default':'outline'} aria-pressed={onlyIssues} onClick={()=>{setOnlyIssues(v=>!v);setPage(0);}}>Somente divergências</Button><Button size="sm" variant="outline" onClick={()=>setRevision(v=>v+1)}>Atualizar</Button></div>
 {error&&<p role="alert" className="text-destructive text-sm">{error}</p>}
 {!groups&&!error&&<p role="status">Consultando referências de transferências…</p>}
 {groups&&<><p className="text-sm">{groups.length} referências · {groups.filter(g=>g.issues.length).length} para revisão · {visible.length} no filtro.</p><p className="text-xs text-muted-foreground">Leitura não transacional. Transferências antigas sem marcador ou registros não visíveis não são cobertos. Ausência de divergência no par não comprova conciliação.</p>
 {!visible.length&&<p>Nenhuma referência localizada neste filtro.</p>}
 {visible.slice(page*15,(page+1)*15).map(g=><details key={g.ref} className="rounded border p-3 text-sm space-y-2"><summary className="cursor-pointer break-all">{g.issues.length?'Revisar':'Par registrado compatível'} · {g.entries.find(e=>e.type==='pagar')?.account?.name||'Origem não confirmada'} → {g.entries.find(e=>e.type==='receber')?.account?.name||'Destino não confirmado'} · {g.entries.length&&cents(g.entries[0].value)!==null?formatCurrency(cents(g.entries[0].value)!/100):'Valor não confirmado'}</summary>
 <p className="text-xs break-all">Referência: {g.ref}</p>
 {g.issues.map(issue=><p key={issue} className="text-destructive text-xs">{issue}</p>)}
 {g.entries.map(e=><p key={e.id} className="text-xs break-all">{e.type} · {e.account?.name||e.account_id||'Sem conta'} · valor {e.value} · pago {e.value_paid} · obrigação {e.id}</p>)}
 {g.moves.map(m=><p key={m.id} className="text-xs break-all">Movimento {m.id} · {m.movement_date} · valor {m.value} · obrigação {m.entry_id}</p>)}
 </details>)}
 {visible.length>15&&<div className="flex justify-between items-center"><Button size="sm" variant="outline" disabled={!page} onClick={()=>setPage(p=>p-1)}>Anterior</Button><span>{page+1} / {Math.ceil(visible.length/15)}</span><Button size="sm" variant="outline" disabled={(page+1)*15>=visible.length} onClick={()=>setPage(p=>p+1)}>Próxima</Button></div>}</>}
 </DialogContent></Dialog>;
}
