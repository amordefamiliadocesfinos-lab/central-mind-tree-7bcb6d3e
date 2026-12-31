import { CardPurchases } from './CardPurchases';
import { useState, useEffect, useRef } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { CreditCard } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { moneyCents } from '@/lib/financial/manualMoney';
import { formatCurrency as sharedFormatCurrency } from '@/lib/utils';
import { partitionCardCycles } from '@/lib/financial/cardCycleGroups';
import {readExistingCardInvoiceLinks} from '@/lib/financial/cardInvoiceSource';
import {projectCardManagementCycles,type CardInvoiceLink} from '@/lib/financial/cardInvoiceReconciliation';
const formatCurrency = (value:number) => sharedFormatCurrency(value,{maxDecimals:2});

type Observation = { observed_on:string;source:string;total_limit:string|null;available_limit:string|null;observed_invoice_amount:string|null;invoice_state:string;closing_date:string|null;due_date:string|null };
type Cycle={due_date:string;entries:number;principal:string;paid:string;credit:string;remaining:string;carried?:string;invoiceLinked?:boolean};
type CardView={id:string;name:string;observation:Observation|null;cycles:Cycle[]};
const dateLabel=(v:string|null)=>v?v.split('-').reverse().join('/'):'Não informado';
const money=(v:string|null)=>v===null?'Não informado':formatCurrency(Number(v));
const amount=(v:string,signed=false)=>{
  if(!v.trim())return null;
  const negative=signed&&v.trim().startsWith('-');
  const cents=moneyCents(negative?v.trim().slice(1):v);
  if(cents===null)throw Error('Informe valores monetários em centavos, sem arredondamento.');
  return (negative?-cents:cents)/100;
};
const empty=()=>({observed_on:'',source:'',total_limit:'',available_limit:'',observed_invoice_amount:'',invoice_state:'unknown',closing_date:'',due_date:''});

function CycleTable({cycles,review=false}:{cycles:Cycle[];review?:boolean}){
 const showCarry=cycles.some(c=>Number(c.carried||0)>0);
 const showCredits=cycles.some(c=>Number(c.credit||0)>0);
 const columns: [string, (cycle: Cycle) => string][] = [
  ['Total', c => c.principal],
  ['Pago', c => c.paid],
 ];
 if (showCredits) columns.push(['Créditos', c => c.credit]);
 if (showCarry) columns.push(['Transportado', c => c.carried || '0.00']);
 columns.push([review ? 'Saldo a conferir' : 'Em aberto', c => c.remaining]);
 return <>
  <div className="divide-y sm:hidden">
   {cycles.map(c => <div key={c.due_date} className="space-y-2 py-2 text-sm">
    <p className="font-medium">Vence em {dateLabel(c.due_date)} · {c.entries} {c.entries === 1 ? 'item' : 'itens'}</p>
    <dl className="space-y-1">
     {columns.map(([title, getValue]) => <div key={title} className="flex flex-wrap justify-between gap-x-2 last:font-semibold">
      <dt>{title}</dt><dd className="tabular-nums">{money(getValue(c))}</dd>
     </div>)}
    </dl>
   </div>)}
  </div>
  <div className="hidden overflow-x-auto sm:block">
   <table className="w-full whitespace-nowrap text-sm">
    <thead><tr className="text-left text-muted-foreground"><th>Vencimento</th>
      {columns.map(([title]) => <th key={title} className="pl-3 text-right">{title}</th>)}
    </tr></thead>
    <tbody>{cycles.map(c => <tr key={c.due_date} className="border-t">
     <td className="py-2">{dateLabel(c.due_date)} <span className="text-xs text-muted-foreground">({c.entries})</span></td>
     {columns.map(([title, getValue]) => <td key={title} className="pl-3 text-right">{money(getValue(c))}</td>)}
    </tr>)}</tbody>
   </table>
  </div>
 </>;
}

export function CreditCardsManagement({ accounts, onPay, onImport, refreshRevision }: {
 accounts: {id:string; type:string; is_active:boolean}[];
 onPay: (id:string) => void;
 onImport: (id:string) => void;
 refreshRevision: number;
}){
 const [cards,setCards]=useState<CardView[]|null>(null);
 const [cardLinks,setCardLinks]=useState<CardInvoiceLink[]>([]);
 const [error,setError]=useState('');
 const [loading,setLoading]=useState(false);
 const [selected,setSelected]=useState<string|null>(null);
 const [form,setForm]=useState(empty);
 const drafts=useRef(new Map<string,ReturnType<typeof empty>>());
 function openPosition(id:string){
  if(selected===id)return;
  if(selected)drafts.current.set(selected,form);
  setForm(drafts.current.get(id)??empty());
  drafts.current.delete(id);
  setSaveError('');
  setSelected(id);
 }
 const [saving,setSaving]=useState(false);
 const [saveError,setSaveError]=useState('');
 const generation=useRef(0),busy=useRef(false);
 const load=async()=>{
   const request=++generation.current;setLoading(true);setError('');setCards(null);
   try{
    const [response,links]=await Promise.all([
      (supabase.rpc as any)('list_fin_credit_card_management'),
      readExistingCardInvoiceLinks(),
    ]);
    if(response.error||!Array.isArray(response.data))throw Error(response.error?.message||'Consulta incompleta.');
    if(request===generation.current){
      setCards(response.data as CardView[]);
      setCardLinks(links);
    }
   }catch(e){if(request===generation.current)setError(e instanceof Error?e.message:'Não foi possível consultar cartões.');}
   finally{if(request===generation.current)setLoading(false);}
 };
 useEffect(()=>{void load();return ()=>{generation.current++;};},[refreshRevision]);
 const save=async()=>{
  if(busy.current||!selected)return;
  setSaveError('');busy.current=true;setSaving(true);
  try{
   const total=amount(form.total_limit),available=amount(form.available_limit,true),invoice=amount(form.observed_invoice_amount);
   if(!form.observed_on||!form.source.trim())throw Error('Informe data e fonte da observação.');
   if(total===null&&available===null&&invoice===null&&!form.closing_date&&!form.due_date)throw Error('Informe pelo menos um dado do cartão.');
   const {data,error}=await (supabase.rpc as any)('record_fin_credit_card_observation',{
    p_account_id:selected,p_observed_on:form.observed_on,p_source:form.source.trim(),
    p_total_limit:total,p_available_limit:available,p_observed_invoice_amount:invoice,
    p_invoice_state:form.invoice_state,p_closing_date:form.closing_date||null,p_due_date:form.due_date||null
   });
   if(error||typeof data!=='string')throw Error(error?.message||'Registro não confirmado. Consulte antes de repetir.');
   setSelected(null);await load();
  }catch(e){setSaveError(e instanceof Error?e.message:'Registro não confirmado.');}
  finally{busy.current=false;setSaving(false);}
 };
 return <section className="min-w-0 space-y-3" aria-label="Cartões de crédito">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div><h2 className="text-xl font-semibold">Cartões e faturas</h2>
      <p className="text-sm text-muted-foreground">Última posição de cada cartão. O período selecionado orienta a consulta de compras para pagamento.</p></div>
      <Button variant="outline" disabled={loading||saving} onClick={load}>Atualizar</Button>
    </div>
    {loading&&<p role="status" className="text-sm">Consultando cartões…</p>}
    {error&&<div role="alert" className="text-sm text-destructive">{error} <Button variant="outline" size="sm" onClick={load}>Consultar novamente</Button></div>}
    {cards?.length===0&&<p className="text-sm text-muted-foreground">Nenhum cartão ativo encontrado.</p>}
    {cards?.map(card=>{
     const o=card.observation;
     const cycles=projectCardManagementCycles(card.cycles,cardLinks,card.id);
     const carriedCycles=cycles.filter(c=>Number(c.carried||0)>0);
     const {open:openCycles,paid:paidCycles,review:reviewCycles}=partitionCardCycles(cycles.filter(c=>!Number(c.carried||0)));
     const statementLinks=cardLinks.filter(l=>l.cardId===card.id);
     const used=o?.total_limit!=null&&o?.available_limit!=null?formatCurrency(Number(o.total_limit)-Number(o.available_limit)):'Não informado';
     const active=accounts.some(a=>a.id===card.id&&a.is_active&&a.type==='cartao');
     const pct=o?.total_limit!=null && Number(o.total_limit)>0 && o.available_limit!=null
       ? (Number(o.total_limit)-Number(o.available_limit))*100/Number(o.total_limit) : null;
     return <Card className="min-w-0" key={card.id}><CardContent className="min-w-0 space-y-3 p-4 [overflow-wrap:anywhere]">
      <div className="flex flex-wrap items-center justify-between gap-2">
       <h3 className="flex items-center gap-2 text-lg font-semibold"><CreditCard className="size-5 shrink-0 text-blue-600"/>{card.name}</h3>
       <div className="flex flex-wrap gap-2">
        <Button variant="outline" disabled={!active||saving} onClick={()=>onImport(card.id)}>Importar fatura</Button>
        <Button className="bg-blue-700 text-white hover:bg-blue-800" disabled={!active||saving} onClick={()=>onPay(card.id)}>Conferir e pagar</Button>
       </div>
      </div>
      {pct!=null&&Number.isFinite(pct)&&<div>
       <div className="mb-1 text-xs text-muted-foreground">{pct.toLocaleString('pt-BR',{maximumFractionDigits:1})}% do limite utilizado</div>
       <div className="h-2 overflow-hidden rounded-full bg-muted"><div className={pct>100?'h-full bg-amber-600':'h-full bg-blue-600'} style={{width:Math.max(0,Math.min(100,pct))+'%'}}/></div>
      </div>}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-sm">
       <div><p className="text-muted-foreground">Limite total</p><strong>{money(o?.total_limit??null)}</strong></div>
       <div><p className="text-muted-foreground">Disponível informado</p><strong>{money(o?.available_limit??null)}</strong></div>
       <div><p className="text-muted-foreground">Utilizado calculado</p><strong>{used}</strong></div>
       <div><p className="text-muted-foreground">Fatura informada</p><strong>{money(o?.observed_invoice_amount??null)}</strong><p>{o?.invoice_state==='open'?'Aberta':o?.invoice_state==='closed'?'Fechada':'Estado não informado'}</p></div>
       <div><p className="text-muted-foreground">Fechamento informado</p><strong>{dateLabel(o?.closing_date??null)}</strong></div>
       <div><p className="text-muted-foreground">Vencimento informado</p><strong>{dateLabel(o?.due_date??null)}</strong></div>
      </div>
      <p className="text-xs text-muted-foreground">{o?'Posição de '+dateLabel(o.observed_on)+' · '+o.source+' · não atualizada automaticamente pelos pagamentos.':'Sem posição bancária registrada.'}</p>
      <Button size="sm" variant="outline" aria-expanded={selected===card.id} disabled={saving||selected===card.id} onClick={()=>openPosition(card.id)}>
       {selected===card.id?'Posição em edição':drafts.current.has(card.id)?'Retomar rascunho':'Registrar posição'}
      </Button>
      {selected===card.id&&<form aria-label={`Registrar posição de ${card.name}`} className="min-w-0 border rounded-md p-3 space-y-3" onSubmit={e=>{e.preventDefault();void save();}}>
       <p className="text-sm">Data da observação e fonte são obrigatórias. Informe também um limite, valor da fatura, fechamento ou vencimento. Campos vazios significam não informado; a observação anterior permanece no histórico.</p>
       <p className="text-xs text-muted-foreground">Ao trocar de cartão aqui, você pode retomar o rascunho. Sair da tela ou recarregar a página descarta os rascunhos.</p>
       <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {([{key:'observed_on',label:'Data da observação',type:'date'},{key:'source',label:'Fonte (ex.: tela do cartão)',type:'text'},{key:'total_limit',label:'Limite total (R$)',type:'text'},{key:'available_limit',label:'Limite disponível (R$)',type:'text'},{key:'observed_invoice_amount',label:'Valor informado da fatura (R$)',type:'text'},{key:'closing_date',label:'Data de fechamento',type:'date'},{key:'due_date',label:'Data de vencimento',type:'date'}] as const).map(f=><div className="min-w-0" key={f.key}><Label htmlFor={'card-'+f.key}>{f.label}</Label><Input id={'card-'+f.key} type={f.type}
          className="min-w-0 max-w-full text-base sm:text-sm"
          aria-required={f.key==='observed_on'||f.key==='source'}
          inputMode={f.key==='total_limit'||f.key==='observed_invoice_amount'?'decimal':undefined}
          value={form[f.key]} disabled={saving} onChange={e=>setForm(v=>({...v,[f.key]:e.target.value}))}/></div>)}
        <div><Label htmlFor="card-state">Estado da fatura</Label><select id="card-state" className="w-full h-10 rounded-md border bg-background px-3" value={form.invoice_state} disabled={saving} onChange={e=>setForm(v=>({...v,invoice_state:e.target.value}))}><option value="unknown">Não informado</option><option value="open">Aberta</option><option value="closed">Fechada</option></select></div>
       </div>
       {saveError&&<p role="alert" className="text-sm text-destructive">{saveError}</p>}
       <div className="grid grid-cols-1 gap-2 sm:flex sm:flex-wrap"><Button type="submit" disabled={saving}>{saving?'Registrando…':'Salvar posição'}</Button><Button type="button" variant="outline" disabled={saving} onClick={()=>{setSelected(null);setForm(empty());setSaveError('');}}>Cancelar</Button></div>
      </form>}
      <CardPurchases cardId={card.id} linkedDates={statementLinks.map(link => link.dueDate)}/>
      <details className="rounded-lg border p-3">
       <summary className="cursor-pointer text-sm font-semibold">Faturas e compras por vencimento · {openCycles.length} em aberto{carriedCycles.length?` · ${carriedCycles.length} com saldo transportado`:''}{reviewCycles.length?` · ${reviewCycles.length} para revisar`:''}</summary>
       <div className="mt-3 space-y-3">
      {statementLinks.map(l=><section key={l.bankEntryId} className="rounded-md border p-3 space-y-1">
        <h4 className="text-sm font-medium">Fatura {dateLabel(l.dueDate)} — pagamento bancário existente</h4>
        <p className="text-xs text-muted-foreground">Fatura oficial {formatCurrency(l.statementCents/100)} · pago {formatCurrency(l.bankPaidCents/100)} · saldo transferido para {dateLabel(l.nextDueDate)}: {formatCurrency(l.carriedCents/100)}.</p>
        <p className="text-xs text-muted-foreground">Nenhuma baixa individual ou segunda saída bancária. Créditos aplicados ao ciclo seguinte: {formatCurrency(l.creditCents/100)}. Diferenças documentais em centavos permanecem para conferência.</p>
      </section>)}
      {carriedCycles.length>0&&<section className="rounded-md border border-amber-500/40 p-2 space-y-2">
       <h4 className="text-sm font-medium">Faturas parcialmente pagas com saldo transferido</h4>
       <CycleTable cycles={carriedCycles}/>
      </section>}
      <h4 className="text-sm font-medium">Compromissos em aberto por vencimento</h4>
      {openCycles.length===0?<p className="text-sm text-muted-foreground">Nenhum compromisso em aberto registrado neste recorte. Isso não comprova ausência de dívida no banco.</p>:<CycleTable cycles={openCycles}/>}
      {reviewCycles.length>0&&<section className="rounded-md border border-amber-500/50 p-2 space-y-2">
       <h4 className="text-sm font-medium">Divergências para conferência ({reviewCycles.length})</h4>
       <p className="text-xs">Saldo negativo indica excesso de baixa registrado no ciclo; não representa dívida negativa nem crédito bancário confirmado. Confira os lançamentos e movimentos antes de corrigir.</p>
       <CycleTable cycles={reviewCycles} review/>
      </section>}
      {paidCycles.length>0&&<details className="rounded-md border p-2">
       <summary className="cursor-pointer text-sm font-medium">Ciclos quitados ({paidCycles.length})</summary>
       <div className="pt-2"><CycleTable cycles={paidCycles}/></div>
      </details>}
      <p className="text-xs text-muted-foreground">Inclui obrigações abertas e ciclos quitados dos últimos 90 dias. Valores registrados podem divergir da fatura bancária.</p>
       </div>
      </details>
     </CardContent></Card>;
    })}
 </section>;
}
