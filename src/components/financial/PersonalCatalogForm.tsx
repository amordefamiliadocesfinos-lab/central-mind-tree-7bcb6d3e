import {useEffect,useRef,useState} from 'react';
import {createPersonalCatalogItem,readPersonalCategories,type PersonalCategory} from '@/lib/financial/personalCatalogApi';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {Label} from '@/components/ui/label';

export function PersonalCatalogForm({contextId,onChanged}:{contextId:string;onChanged:()=>void}){
 const [kind,setKind]=useState<'account'|'category'>('account');
 const [name,setName]=useState('');
 const [type,setType]=useState('banco');
 const [bank,setBank]=useState('');
 const [amount,setAmount]=useState('');
 const [date,setDate]=useState('');
 const [busy,setBusy]=useState(false);
 const [notice,setNotice]=useState('');
 const [categories,setCategories]=useState<PersonalCategory[]|null>(null);
 const [categoryError,setCategoryError]=useState(false);
 const [revision,setRevision]=useState(0);
 const request=useRef<{id:string;payload:string}|null>(null),inFlight=useRef(false),alive=useRef(true);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;}},[]);
 useEffect(()=>{
  const controller=new AbortController();
  setCategories(null);setCategoryError(false);
  readPersonalCategories(contextId,controller.signal).then(v=>{if(!controller.signal.aborted)setCategories(v);})
   .catch(()=>{if(!controller.signal.aborted)setCategoryError(true);});
  return()=>controller.abort();
 },[contextId,revision]);
 async function submit(e:React.FormEvent){
  e.preventDefault();
  if(inFlight.current)return;
  const decimal=amount.trim().replace(',','.');
  if(kind==='account'&&type!=='cartao'&&(!/^-?\d{1,12}(\.\d{1,2})?$/.test(decimal)||!date)){
   setNotice('Informe o saldo inicial real e a data a partir da qual os movimentos serão contabilizados.');return;
  }
  const args=kind==='category'?{p_name:name.trim(),p_type:type}:{p_name:name.trim(),p_type:type,p_bank:type==='caixa'?null:bank.trim()||null,p_initial:type==='cartao'?'0':decimal,p_opening:type==='cartao'?null:date};
  const payload=JSON.stringify({kind,contextId,args});
  if(request.current&&request.current.payload!==payload){setNotice('Há uma tentativa ainda não confirmada. Repita os dados anteriores antes de iniciar outro cadastro.');return;}
  if(!request.current)request.current={id:crypto.randomUUID(),payload};
  inFlight.current=true;setBusy(true);setNotice('');
  try{
   await createPersonalCatalogItem(kind,contextId,request.current.id,args);
   request.current=null;
   if(alive.current){setNotice('Cadastro confirmado.');setName('');setBank('');setAmount('');setDate('');setRevision(x=>x+1);onChanged();}
  }catch(error){
   const code=(error as {code?:string})?.code;
   if(code&&['22023','23505','42501'].includes(code)){request.current=null;if(alive.current)setNotice(code==='23505'?'Cadastro em conflito ou já existente. Atualize a lista e confira o registro.':code==='42501'?'Cadastro não autorizado para este contexto.':'Confira os dados informados.');}
   else if(alive.current)setNotice('Não foi possível confirmar. Repita a mesma solicitação; não crie um segundo registro.');
  }finally{inFlight.current=false;if(alive.current)setBusy(false);}
 }
 return <section className="mt-4 space-y-3 border-t pt-4">
  <h3 className="font-medium">Cadastros pessoais</h3>
  <p className="text-xs text-muted-foreground">O titular ou o administrador financeiro autorizado pode cadastrar. Nenhuma concessão ao agente é criada. Não informe senhas, números completos de cartão ou códigos de segurança.</p>
  <form className="space-y-3" onSubmit={submit}>
   <fieldset disabled={busy} className="space-y-3">
    <Label>Cadastro<select className="mt-1 block w-full rounded border bg-background p-2" value={kind} onChange={e=>{const k=e.target.value as 'account'|'category';setKind(k);setType(k==='account'?'banco':'pagar');}}><option value="account">Conta, caixa ou cartão</option><option value="category">Categoria</option></select></Label>
    <Label>Nome<Input required maxLength={120} value={name} onChange={e=>setName(e.target.value)}/></Label>
    <Label>Tipo<select className="mt-1 block w-full rounded border bg-background p-2" value={type} onChange={e=>setType(e.target.value)}>{(kind==='account'?[['banco','Banco'],['caixa','Caixa'],['cartao','Cartão']]:[['pagar','Despesa'],['receber','Receita'],['ambos','Ambos']]).map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></Label>
    {kind==='account'&&type!=='caixa'&&<Label>Instituição (opcional)<Input maxLength={120} value={bank} onChange={e=>setBank(e.target.value)}/></Label>}
    {kind==='account'&&type!=='cartao'&&<>
     <Label>Saldo inicial verificado (R$)<Input required inputMode="decimal" value={amount} onChange={e=>setAmount(e.target.value)}/></Label>
     <Label>Primeira data de movimentos ainda não incluídos nesse saldo<Input required type="date" value={date} onChange={e=>setDate(e.target.value)}/></Label>
     <p className="text-xs text-muted-foreground">Use o saldo imediatamente anterior a essa data. A abertura não gera lançamento ou movimento.</p>
    </>}
    {kind==='account'&&type==='cartao'&&<p className="text-xs text-muted-foreground">Somente cadastro do cartão, com saldo contábil inicial zero. Faturas, compras anteriores e limites serão tratados no fluxo próprio; zero não confirma ausência de dívida.</p>}
    <Button type="submit" disabled={busy}>{busy?'Registrando…':'Cadastrar'}</Button>
   </fieldset>
  </form>
  {notice&&<p role="status" className="text-sm">{notice}</p>}
  <h4 className="text-sm font-medium">Categorias registradas</h4>
  {categoryError?<p role="alert" className="text-sm text-destructive">Não foi possível confirmar a lista.</p>:categories===null?<p className="text-sm">Consultando…</p>:categories.length===0?<p className="text-sm text-muted-foreground">Nenhuma categoria cadastrada.</p>:<ul className="divide-y">{categories.map(c=><li key={c.id} className="py-1 text-sm">{c.name} · {c.type}{!c.is_active?' · inativa':''}</li>)}</ul>}
 </section>;
}
