import {useEffect,useRef,useState} from 'react';
import {Pencil} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {supabase} from '@/integrations/supabase/client';

type Opening={initial_balance:string;balance_opening_date:string};
const money=new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'});

export function PersonalOpeningEdit({contextId,accountId,accountName,refreshing,onChanged}:{contextId:string;accountId:string;accountName:string;refreshing:boolean;onChanged:()=>void}){
 const [open,setOpen]=useState(false),[original,setOriginal]=useState<Opening|null>(null),[amount,setAmount]=useState(''),[date,setDate]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false);
 const [revision,setRevision]=useState(0);
 const running=useRef(false),alive=useRef(true);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;}},[]);
 useEffect(()=>{
  if(!open)return;
  const controller=new AbortController();
  setOriginal(null);setNotice('');
  const db=supabase as any;
  void (async()=>{try{
   const {data,error}=await db.from('financial_accounts').select('id,context_id,initial_balance:initial_balance::text,balance_opening_date').eq('id',accountId).eq('context_id',contextId).eq('is_active',true).abortSignal(controller.signal).maybeSingle();
   if(controller.signal.aborted)return;
   if(error||data?.id!==accountId||data.context_id!==contextId||typeof data.initial_balance!=='string'||!data.balance_opening_date)throw Error();
   setOriginal(data);setAmount(data.initial_balance.replace('.',','));setDate(data.balance_opening_date);
  }catch{if(!controller.signal.aborted)setNotice('Não foi possível consultar a abertura da conta.');}})();
  return()=>controller.abort();
 },[open,contextId,accountId,revision]);
 async function save(e:React.FormEvent){
  e.preventDefault();
  if(!original||running.current||refreshing)return;
  const decimal=amount.trim().replace(',','.');
  if(!/^-?\d{1,12}(\.\d{1,2})?$/.test(decimal)||!date){setNotice('Informe o saldo inicial e a data válidos.');return;}
  setBusy(true);running.current=true;setNotice('');
  try{
   const {data,error}=await (supabase as any).rpc('fin_mc_personal_edit_opening_v1',{p_context:contextId,p_account:accountId,p_expected_initial:original.initial_balance,p_expected_opening:original.balance_opening_date,p_initial:decimal,p_opening:date});
   if(error)throw error;
   if(!data||data.context_id!==contextId||data.account_id!==accountId||data.opening_date!==date||Number(data.initial_balance)!==Number(decimal)||typeof data.current_balance!=='string'||!Number.isFinite(Number(data.current_balance))||typeof data.changed!=='boolean')throw Error();
   if(alive.current){setOpen(false);setNotice('Abertura salva. Saldo registrado: '+money.format(Number(data.current_balance))+'.');onChanged();}
  }catch(error){
   if(alive.current){
    const code=(error as {code?:string})?.code;
    setNotice(code==='42501'?'Edição não autorizada para esta conta.':code==='40001'?'A abertura mudou. Atualize e confira os dados.':code==='22023'?'Confira a data e o saldo: a abertura não pode excluir movimentos registrados nem encobrir divergências.':'Não foi possível confirmar. Confira a abertura antes de repetir.');
   }
  }finally{running.current=false;if(alive.current)setBusy(false);}
 }
 return <div className="w-full space-y-2 sm:w-auto">
  {!open?<Button type="button" variant="outline" size="sm" disabled={refreshing} aria-label={'Editar abertura de '+accountName} onClick={()=>setOpen(true)}><Pencil className="mr-1 h-3.5 w-3.5" aria-hidden="true"/>Editar</Button>:<form onSubmit={save} className="space-y-2 rounded-md border p-3">
   <p className="text-xs font-medium">Editar abertura</p>
   {original?<fieldset disabled={busy||refreshing} className="space-y-2">
    <label className="block text-xs">Saldo inicial (R$)<Input required inputMode="decimal" value={amount} onChange={e=>setAmount(e.target.value)}/></label>
    <label className="block text-xs">Data de abertura<Input required type="date" value={date} onChange={e=>setDate(e.target.value)}/></label>
    <p className="text-xs text-muted-foreground">Saldo imediatamente anterior à data. Nenhum lançamento será criado.</p>
    <Button type="submit" size="sm" disabled={busy||refreshing}>{busy?'Salvando…':'Salvar'}</Button>
   </fieldset>:!notice?<p className="text-xs">Consultando…</p>:null}
   <div className="flex flex-wrap gap-2"><Button type="button" variant="ghost" size="sm" disabled={busy} onClick={()=>{setOpen(false);setNotice('');}}>Cancelar</Button><Button type="button" variant="ghost" size="sm" disabled={busy} onClick={()=>setRevision(v=>v+1)}>Atualizar</Button></div>
  </form>}
  {notice&&<p role="status" className="text-xs text-muted-foreground">{notice}</p>}
 </div>;
}
