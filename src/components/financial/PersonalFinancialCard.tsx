import { useEffect, useState } from 'react';
import { PersonalBankImport } from './PersonalBankImport';
import { PersonalCardImport } from './PersonalCardImport';
import { PersonalTransferReview } from './PersonalTransferReview';
import { PersonalCompositeHistory } from './PersonalCompositeHistory';
import { PersonalCatalogForm } from './PersonalCatalogForm';
import { UserRound } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { readPersonalContexts, readSelectedContextPosition } from '@/lib/financial/contextPositionSource';
import { defaultPersonalContextId, type PersonalContext } from '@/lib/financial/personalContextCatalog';

const money=new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'});
const localDay=()=>{const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');};
type Result=Awaited<ReturnType<typeof readSelectedContextPosition>>;
export type PersonalFinanceSection = 'overview' | 'bank-import' | 'card-import' | 'transfers' | 'history' | 'catalog';
export function PersonalFinancialCard({contextId,section='overview'}:{contextId?:string;section?:PersonalFinanceSection}={}){
 const [contexts,setContexts]=useState<PersonalContext[]|null>(null);
 const [selected,setSelected]=useState('');
 const [result,setResult]=useState<Result|null>(null);
 const [error,setError]=useState('');
 const [loading,setLoading]=useState(false);
 const [revision,setRevision]=useState(0);
 const [positionRevision,setPositionRevision]=useState(0);
 const [importNotice,setImportNotice]=useState('');
 useEffect(()=>{
  let active=true;
  const sub=supabase.auth.onAuthStateChange((event)=>{
   if(active&&(event==='SIGNED_OUT'||event==='SIGNED_IN'||event==='USER_UPDATED')){
    setContexts(null);setSelected('');setResult(null);setError('');setImportNotice('');setRevision(v=>v+1);
   }
  });
  return ()=>{active=false;sub.data.subscription.unsubscribe();};
 },[]);
 useEffect(()=>{
  const controller=new AbortController();
  setContexts(null);setSelected('');setResult(null);setError('');setLoading(false);setImportNotice('');
  readPersonalContexts(controller.signal).then(rows=>{if(!controller.signal.aborted){setContexts(rows);setSelected(contextId ? (rows.some(c=>c.id===contextId)?contextId:'') : defaultPersonalContextId(rows));}})
   .catch(()=>{if(!controller.signal.aborted)setError('Não foi possível consultar os contextos pessoais autorizados.');});
  return ()=>controller.abort();
 },[revision,contextId]);
 useEffect(()=>{
  const controller=new AbortController();
  setResult(prev=>prev?.contextId===selected?prev:null);setLoading(false);
  if(!selected||!contexts?.some(c=>c.id===selected))return ()=>controller.abort();
  setError('');setLoading(true);
  readSelectedContextPosition(selected,localDay(),controller.signal,true)
   .then(data=>{if(!controller.signal.aborted&&data.contextId===selected)setResult(data);})
   .catch(()=>{if(!controller.signal.aborted)setError('Não foi possível confirmar a posição financeira pessoal.');})
   .finally(()=>{if(!controller.signal.aborted)setLoading(false);});
  return ()=>controller.abort();
 },[selected,contexts,revision,positionRevision]);
 const selectedAuthorized=Boolean(selected&&contexts?.some(c=>c.id===selected));
 const sectionTitles:Record<PersonalFinanceSection,string>={overview:'Visão geral pessoal','bank-import':'Importar e conciliar extratos','card-import':'Importar compras de cartão','transfers':'Conferir transferências','history':'Histórico e reversões','catalog':'Lançamentos e cadastros'};
 const visible=selectedAuthorized&&result?.contextId===selected?result.position:null;
 return <article className="rounded-xl border bg-card p-5 sm:col-span-2">
  <UserRound className="mb-3 h-7 w-7 text-primary" aria-hidden="true"/>
  <h2 className="font-semibold">{contextId?sectionTitles[section]:'Pessoal'}</h2>
  <p className="mt-1 text-sm text-muted-foreground">Receitas, despesas e compromissos individuais</p>
  {contextId&&contexts&&!contexts.some(c=>c.id===contextId)&&<p role="alert" className="mt-3 text-sm text-destructive">Contexto não autorizado ou indisponível nesta sessão.</p>}
 {error?<p role="alert" className="mt-3 text-sm text-destructive">{error}</p>:contexts===null?<p role="status" className="mt-3 text-sm text-muted-foreground">Conferindo contextos autorizados…</p>:contexts.length===0?<p className="mt-3 text-sm text-muted-foreground">Nenhum contexto pessoal ativo autorizado. Cadastro ainda não habilitado.</p>:contextId?<p className="mt-3 text-sm font-medium text-[#174ea6]">{contexts.find(c=>c.id===selected)?.name || 'Contexto não selecionado'}</p>:<label className="mt-3 block text-sm">Operação pessoal<select className="mt-1 block w-full rounded-md border bg-background p-2" value={selected} onChange={e=>{setResult(null);setImportNotice('');setSelected(e.target.value);}}>
    <option value="">Selecione o contexto</option>{contexts.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}
  </select></label>}
  {importNotice&&<p role="status" className="mt-3 text-sm">{importNotice}</p>}
  {loading&&<p role="status" className="mt-3 text-sm">Consultando posição registrada…</p>}
  {visible&&!error&&section==='overview'&&<div className="mt-4 space-y-3">
   <p className="text-xs text-muted-foreground">Posição registrada no contexto selecionado; não é confirmação de saldo bancário. Cartões não compõem a disponibilidade.</p>
   <dl className="grid grid-cols-2 gap-2">
    {([['Disponibilidade registrada',visible.cash],['A pagar',visible.payable],['A receber',visible.receivable],['Vencido a pagar',visible.overduePayable]] as const).map(([label,value])=><div key={label} className="rounded-lg border p-3"><dt className="text-xs text-muted-foreground">{label}</dt><dd className="mt-1 font-semibold">{money.format(value)}</dd></div>)}
   </dl>
   <h3 className="text-sm font-medium">Contas e cartões ativos</h3>
   {visible.accountDetails.length===0?<p className="text-sm text-muted-foreground">Nenhuma conta registrada.</p>:<ul className="divide-y">{visible.accountDetails.map(a=><li className="flex justify-between gap-2 py-2 text-sm" key={a.id}><span>{a.name} ({a.type})</span><span>{money.format(a.balance)}</span></li>)}</ul>}
  </div>}
  {visible&&!error&&(!contextId||section==='bank-import')&&<PersonalBankImport key={'bank-import:'+selected} contextId={selected} accounts={visible.accountDetails} refreshing={loading} onReconciled={r=>{setImportNotice('Conciliação confirmada: '+(r.replayed?'recibo existente':r.mode==='movement'?'evidência vinculada sem nova baixa':'baixa de obrigação existente')+'. Saldo registrado: '+money.format(r.balance/100)+'.');setPositionRevision(v=>v+1);}} onImported={r=>{setImportNotice('Recibo confirmado: '+r.newCount+' novos fatos. Saldo registrado: '+money.format(r.balance/100)+'.');setPositionRevision(v=>v+1);}}/>}
  {visible&&!error&&(!contextId||section==='card-import')&&<PersonalCardImport key={'card-import:'+selected} contextId={selected} accounts={visible.accountDetails} refreshing={loading} onImported={n=>{setImportNotice('Recibo confirmado: '+n+' compras novas de cartão. Caixa preservado.');setPositionRevision(v=>v+1);}}/>}
  {visible&&!error&&(!contextId||section==='transfers')&&<PersonalTransferReview key={'transfer-review:'+selected} contextId={selected} accounts={visible.accountDetails} refreshing={loading} onDone={id=>{setImportNotice('Transferência confirmada: '+id);setPositionRevision(v=>v+1);}}/>}
  {visible&&!error&&(!contextId||section==='history')&&<PersonalCompositeHistory key={'composite-history:'+selected} contextId={selected} accounts={visible.accountDetails} refreshing={loading} revision={positionRevision} onDone={id=>{setImportNotice('Reversão confirmada: '+id);setPositionRevision(v=>v+1);}}/>}
  {selectedAuthorized&&(!contextId||section==='catalog')&&<PersonalCatalogForm key={'catalog:'+selected} contextId={selected} onChanged={()=>setPositionRevision(v=>v+1)}/>}
  {!contextId&&<button type="button" className="mt-4 text-sm font-medium underline underline-offset-4" onClick={()=>{setResult(null);setSelected('');setContexts(null);setRevision(v=>v+1);}}>Atualizar contextos</button>}
 </article>;
}
