import { useState, useEffect, useRef } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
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
 return <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="text-left text-muted-foreground"><th>Vencimento</th><th className="text-right">Total</th><th className="text-right">Pago</th>{showCredits&&<th className="text-right">Créditos</th>}{showCarry&&<th className="text-right">Transportado</th>}<th className="text-right">{review?'Saldo a conferir':'Em aberto'}</th></tr></thead><tbody>{cycles.map(c=><tr key={c.due_date} className="border-t"><td className="py-2">{dateLabel(c.due_date)} <span className="text-xs text-muted-foreground">({c.entries})</span></td><td className="text-right">{money(c.principal)}</td><td className="text-right">{money(c.paid)}</td>{showCredits&&<td className="text-right">{money(c.credit)}</td>}{showCarry&&<td className="text-right">{money(c.carried||'0.00')}</td>}<td className="text-right">{money(c.remaining)}</td></tr>)}</tbody></table></div>;
}

export function CreditCardsManagement({ openRequest = 0, hideTrigger = false }: { openRequest?: number; hideTrigger?: boolean }){
 const [open,setOpen]=useState(false);
 const [cards,setCards]=useState<CardView[]|null>(null);
 const [cardLinks,setCardLinks]=useState<CardInvoiceLink[]>([]);
 const [error,setError]=useState('');
 const [loading,setLoading]=useState(false);
 const [selected,setSelected]=useState<string|null>(null);
 const [form,setForm]=useState(empty);
 const [saving,setSaving]=useState(false);
 const [saveError,setSaveError]=useState('');
 const generation=useRef(0),busy=useRef(false);
 const initialRequest = useRef(openRequest);
 useEffect(() => { if (openRequest !== initialRequest.current) { initialRequest.current = openRequest; setOpen(true); } }, [openRequest]);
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
 useEffect(()=>{if(open)void load();else{generation.current++;setSelected(null);setSaveError('');}},[open]);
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
 return <>
  {!hideTrigger && <Button variant="outline" className="w-full justify-start gap-2" onClick={()=>setOpen(true)}><CreditCard className="h-4 w-4"/>Gestão dos cartões de crédito</Button>}
  <Dialog open={open} onOpenChange={v=>{if(!busy.current)setOpen(v);}}>
   <DialogContent className="max-w-4xl max-h-[90dvh] overflow-y-auto">
    <DialogHeader><DialogTitle>Cartões de crédito</DialogTitle><DialogDescription>Posição informada pelo banco e compromissos registrados são informações distintas. Limite não é saldo em caixa.</DialogDescription></DialogHeader>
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
     return <Card key={card.id}><CardContent className="p-4 space-y-3">
      <div className="flex flex-wrap justify-between items-center gap-2"><h3 className="font-semibold">{card.name}</h3><Button size="sm" variant="outline" disabled={saving} onClick={()=>{setSelected(card.id);setForm(empty());setSaveError('');}}>Registrar posição</Button></div>
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-sm">
       <div><p className="text-muted-foreground">Limite total</p><strong>{money(o?.total_limit??null)}</strong></div>
       <div><p className="text-muted-foreground">Disponível informado</p><strong>{money(o?.available_limit??null)}</strong></div>
       <div><p className="text-muted-foreground">Utilizado calculado</p><strong>{used}</strong></div>
       <div><p className="text-muted-foreground">Fatura informada</p><strong>{money(o?.observed_invoice_amount??null)}</strong><p>{o?.invoice_state==='open'?'Aberta':o?.invoice_state==='closed'?'Fechada':'Estado não informado'}</p></div>
       <div><p className="text-muted-foreground">Fechamento informado</p><strong>{dateLabel(o?.closing_date??null)}</strong></div>
       <div><p className="text-muted-foreground">Vencimento informado</p><strong>{dateLabel(o?.due_date??null)}</strong></div>
      </div>
      <p className="text-xs text-muted-foreground">{o?'Posição de '+dateLabel(o.observed_on)+' · '+o.source+' · não atualizada automaticamente pelos pagamentos.':'Sem posição bancária registrada.'}</p>
      {selected===card.id&&<form className="border rounded-md p-3 space-y-3" onSubmit={e=>{e.preventDefault();void save();}}>
       <p className="text-sm">Registre somente informações confirmadas desta posição. Campos vazios significam não informado; a observação anterior permanece no histórico.</p>
       <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {([{key:'observed_on',label:'Data da observação',type:'date'},{key:'source',label:'Fonte (ex.: tela do cartão)',type:'text'},{key:'total_limit',label:'Limite total (R$)',type:'text'},{key:'available_limit',label:'Limite disponível (R$)',type:'text'},{key:'observed_invoice_amount',label:'Valor informado da fatura (R$)',type:'text'},{key:'closing_date',label:'Data de fechamento',type:'date'},{key:'due_date',label:'Data de vencimento',type:'date'}] as const).map(f=><div key={f.key}><Label htmlFor={'card-'+f.key}>{f.label}</Label><Input id={'card-'+f.key} type={f.type} value={form[f.key]} disabled={saving} onChange={e=>setForm(v=>({...v,[f.key]:e.target.value}))}/></div>)}
        <div><Label htmlFor="card-state">Estado da fatura</Label><select id="card-state" className="w-full h-10 rounded-md border bg-background px-3" value={form.invoice_state} disabled={saving} onChange={e=>setForm(v=>({...v,invoice_state:e.target.value}))}><option value="unknown">Não informado</option><option value="open">Aberta</option><option value="closed">Fechada</option></select></div>
       </div>
       {saveError&&<p role="alert" className="text-sm text-destructive">{saveError}</p>}
       <div className="flex gap-2"><Button type="submit" disabled={saving}>{saving?'Registrando…':'Salvar posição'}</Button><Button type="button" variant="outline" disabled={saving} onClick={()=>setSelected(null)}>Cancelar</Button></div>
      </form>}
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
     </CardContent></Card>;
    })}
   </DialogContent>
  </Dialog>
 </>;
}
