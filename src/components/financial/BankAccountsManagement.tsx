import {useEffect,useRef,useState} from 'react';
import {Landmark} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {Card,CardContent} from '@/components/ui/card';
import {Dialog,DialogContent,DialogHeader,DialogTitle,DialogDescription} from '@/components/ui/dialog';
import {Input} from '@/components/ui/input';
import {Label} from '@/components/ui/label';
import {supabase} from '@/integrations/supabase/client';
import {moneyCents} from '@/lib/financial/manualMoney';
import {formatCurrency} from '@/lib/utils';
type Observation={id:string;observed_on:string;source:string;observed_balance:string;cutoff_kind:'end_of_day'|'intraday';recorded_at:string};
type BankAccount={id:string;name:string;current_balance:string|null;balance_opening_date:string|null;observation:Observation|null;internal_at_date:string|null;difference:string|null;comparison_status:string;observation_count:number;history:Observation[]};
const money=(v:string|null)=>v===null?'Não informado':formatCurrency(Number(v),{maxDecimals:2});
const day=(v:string|null)=>v?v.split('-').reverse().join('/'):'Não informado';
const empty=()=>({date:'',source:'',balance:'',cutoff:'end_of_day' as 'end_of_day'|'intraday'});
const labels:Record<string,string>={no_observation:'Sem posição bancária registrada.',intraday:'Posição parcial: sem comparação automática com saldo de fim do dia.',no_baseline:'Data anterior à abertura ou saldo de abertura indisponível.',ledger_drift:'Saldo interno inconsistente ou movimento sem data/origem válida. Confira o extrato antes de comparar.',comparable:'Comparação com os movimentos registrados até o fim do mesmo dia, recalculada na consulta.'};
export function BankAccountsManagement({ openRequest = 0 }: { openRequest?: number }){
 const [open,setOpen]=useState(false),[accounts,setAccounts]=useState<BankAccount[]|null>(null),[error,setError]=useState(''),[loading,setLoading]=useState(false),[selected,setSelected]=useState<string|null>(null),[form,setForm]=useState(empty),[saving,setSaving]=useState(false),[saveError,setSaveError]=useState('');
 const generation=useRef(0),busy=useRef(false);
 const initialRequest = useRef(openRequest);
 useEffect(() => { if (openRequest !== initialRequest.current) { initialRequest.current = openRequest; setOpen(true); } }, [openRequest]);
 const load=async()=>{
  const request=++generation.current;setLoading(true);setAccounts(null);setError('');
  try{const {data,error}=await (supabase.rpc as any)('list_fin_bank_account_management');if(error||!Array.isArray(data))throw Error(error?.message||'Consulta incompleta.');if(request===generation.current)setAccounts(data);}
  catch(e){if(request===generation.current)setError(e instanceof Error?e.message:'Não foi possível consultar contas.');}
  finally{if(request===generation.current)setLoading(false);}
 };
 useEffect(()=>{if(open)void load();else{generation.current++;setSelected(null);setSaveError('');}},[open]);
 const save=async()=>{
  if(!selected||busy.current)return;
  setSaveError('');busy.current=true;setSaving(true);
  try{
   const raw=form.balance.trim(),negative=raw.startsWith('-'),cents=moneyCents(negative?raw.slice(1):raw);
   if(cents===null)throw Error('Informe o saldo em centavos, inclusive zero ou negativo quando comprovado.');
   if(!form.date||!form.source.trim())throw Error('Informe data e fonte.');
   const {data,error}=await (supabase.rpc as any)('record_fin_bank_account_observation',{p_account_id:selected,p_observed_on:form.date,p_source:form.source.trim(),p_observed_balance:(negative?-cents:cents)/100,p_cutoff_kind:form.cutoff});
   if(error||typeof data!=='string')throw Error(error?.message||'Gravação não confirmada. Consulte o histórico antes de repetir.');
   setSelected(null);await load();
  }catch(e){setSaveError(e instanceof Error?e.message:'Gravação não confirmada.');}
  finally{busy.current=false;setSaving(false);}
 };
 return <><Button variant="outline" className="w-full justify-start gap-2" onClick={()=>setOpen(true)}><Landmark className="h-4 w-4"/>Gestão das contas bancárias</Button>
 <Dialog open={open} onOpenChange={v=>{if(!busy.current)setOpen(v)}}>
  <DialogContent className="max-w-4xl max-h-[90dvh] overflow-y-auto">
   <DialogHeader><DialogTitle>Gestão das contas bancárias</DialogTitle><DialogDescription>Saldo informado pelo banco não altera o caixa nem comprova conciliação de cada movimento. Compare apenas saldos finais da mesma data.</DialogDescription></DialogHeader>
   {loading&&<p role="status">Consultando contas…</p>}
   {error&&<div role="alert" className="text-destructive text-sm">{error} <Button variant="outline" size="sm" onClick={load}>Consultar novamente</Button></div>}
   {accounts?.length===0&&<p>Nenhuma conta bancária ativa encontrada.</p>}
   {accounts?.map(a=><Card key={a.id}><CardContent className="p-4 space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">{a.name}</h3><Button variant="outline" size="sm" disabled={saving} onClick={()=>{setSelected(a.id);setForm(empty());setSaveError('');}}>Registrar posição</Button></div>
    <div className="grid grid-cols-2 gap-3 text-sm">
     <div><p className="text-muted-foreground">Saldo registrado atual</p><strong>{money(a.current_balance)}</strong></div>
     <div><p className="text-muted-foreground">Saldo informado pelo banco</p><strong>{money(a.observation?.observed_balance??null)}</strong></div>
     <div><p className="text-muted-foreground">Saldo interno na mesma data</p><strong>{money(a.internal_at_date)}</strong></div>
     <div><p className="text-muted-foreground">Diferença (banco − Core)</p><strong>{money(a.difference)}</strong></div>
    </div>
    <p className="text-xs text-muted-foreground">Abertura: {day(a.balance_opening_date)}. {a.observation?'Posição: '+day(a.observation.observed_on)+' · '+a.observation.source+' · '+(a.observation.cutoff_kind==='end_of_day'?'Fim do dia':'Parcial')+'.':''}</p>
    <p className="text-xs">{labels[a.comparison_status]??'Comparação indisponível.'}</p>
    {a.difference!==null&&Number(a.difference)!==0&&<p role="status" className="text-sm font-medium text-amber-700 dark:text-amber-400">Divergência para conferência. Não gera ajuste automático. Diferença exata: {a.difference}</p>}
    {selected===a.id&&<form className="border rounded-md p-3 space-y-3" onSubmit={e=>{e.preventDefault();void save();}}>
     <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
      <div><Label htmlFor="bank-date">Data da observação</Label><Input id="bank-date" type="date" value={form.date} disabled={saving} onChange={e=>setForm(v=>({...v,date:e.target.value}))}/></div>
      <div><Label htmlFor="bank-balance">Saldo informado (R$)</Label><Input id="bank-balance" inputMode="decimal" value={form.balance} disabled={saving} onChange={e=>setForm(v=>({...v,balance:e.target.value}))}/></div>
      <div><Label htmlFor="bank-source">Fonte</Label><Input id="bank-source" value={form.source} maxLength={500} disabled={saving} onChange={e=>setForm(v=>({...v,source:e.target.value}))}/></div>
      <div><Label htmlFor="bank-cutoff">Tipo de posição</Label><select id="bank-cutoff" className="w-full h-10 border rounded-md bg-background px-2" value={form.cutoff} disabled={saving} onChange={e=>setForm(v=>({...v,cutoff:e.target.value as typeof v.cutoff}))}><option value="end_of_day">Saldo final do dia (extrato)</option><option value="intraday">Consulta parcial</option></select></div>
     </div>
     <p className="text-xs">Use saldo final somente para dia já encerrado. Posições parciais são preservadas, sem comparação automática.</p>
     {saveError&&<p role="alert" className="text-sm text-destructive">{saveError}</p>}
     <div className="flex gap-2"><Button type="submit" disabled={saving}>{saving?'Registrando…':'Salvar posição'}</Button><Button type="button" variant="outline" disabled={saving} onClick={()=>setSelected(null)}>Cancelar</Button></div>
    </form>}
    {a.observation_count>0&&<details className="rounded-md border p-2"><summary className="cursor-pointer text-sm font-medium">Histórico de posições ({a.observation_count})</summary><p className="text-xs text-muted-foreground">Até 30 registros mais recentes.</p>{a.history.map(o=><div key={o.id} className="border-t py-2 text-sm"><div className="flex justify-between gap-2"><span>{day(o.observed_on)}</span><strong>{money(o.observed_balance)}</strong></div><p className="text-xs break-words">{o.source} · {o.cutoff_kind==='end_of_day'?'Fim do dia':'Parcial'}</p></div>)}</details>}
   </CardContent></Card>)}
  </DialogContent>
 </Dialog></>;
}
