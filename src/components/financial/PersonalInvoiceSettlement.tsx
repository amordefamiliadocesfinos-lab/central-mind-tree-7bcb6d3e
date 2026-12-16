import {useEffect,useRef,useState} from 'react';
import {supabase} from '@/integrations/supabase/client';
import {readFinancialPages} from '@/lib/financial/readFinancialPages';
import {signedCents,type BankReview} from '@/lib/financial/personalBankImport';
import {allocationTotal,compositeEnabled,compositeGroup,compositeReceipt,verifyCardGroup,type Allocation} from '@/lib/financial/personalComposite';
type Account={id:string;name:string;type:string;balance:number};
type Entry={id:string;context_id:string;account_id:string;description:string;value:string;value_paid:string;value_supplier_credit:string;value_historical_settlement:string;due_date:string;import_transaction_date:string;is_conciliated:boolean;order_id:string|null;purchase_order_id:string|null;external_freight_purchase_order_id:string|null};
const db=supabase as any;
const money=(c:number)=>(c/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const remaining=(x:Entry)=>signedCents(x.value)-signedCents(x.value_paid);
export function PersonalInvoiceSettlement({contextId,bank,accounts,row,source,refreshing,onDone}:{contextId:string;bank:string;accounts:readonly Account[];row:BankReview;source:{name:string;fileType:'csv'|'ofx'|'pdf';digest:string};refreshing:boolean;onDone:(r:{balance:number;replayed:boolean;groupId:string})=>void}){
 const cards=accounts.filter(a=>a.type==='cartao');
 const [card,setCard]=useState(''),[entries,setEntries]=useState<Entry[]>([]),[amounts,setAmounts]=useState<Record<string,string>>({}),[enabled,setEnabled]=useState(false),[busy,setBusy]=useState(false),[confirm,setConfirm]=useState(false),[notice,setNotice]=useState('');
 const epoch=useRef(0),running=useRef(false);
 useEffect(()=>{let live=true;db.rpc('fin_mc_composite_status_v1',{p_context:contextId}).then(({data,error}:any)=>{if(live)setEnabled(!error&&compositeEnabled(data,contextId));}).catch(()=>{if(live)setEnabled(false);});return()=>{live=false;epoch.current++;};},[contextId]);
 useEffect(()=>{const {data:{subscription}}=supabase.auth.onAuthStateChange(e=>{if(e==='SIGNED_OUT'||e==='SIGNED_IN'||e==='USER_UPDATED'){epoch.current++;running.current=false;setEnabled(false);setBusy(false);setCard('');setEntries([]);setAmounts({});setConfirm(false);}});return()=>subscription.unsubscribe();},[]);
 async function load(id:string){
  if(running.current||refreshing)return;const e=++epoch.current;setCard(id);setEntries([]);setAmounts({});setConfirm(false);setNotice('');
  if(!id||!enabled)return;running.current=true;setBusy(true);
  try{
   const scope=await db.rpc('fin_mc_import_scope_v1',{p_context:contextId,p_account:id,p_kind:'card'});
   if(scope.error||scope.data?.authorization_confirmed!==true||scope.data?.context_id!==contextId||scope.data?.account_id!==id||scope.data?.kind!=='card')throw Error('Cartão não autorizado.');
   const all=await readFinancialPages<Entry>((from,to)=>db.from('financial_entries').select('id,context_id,account_id,description,value:value::text,value_paid:value_paid::text,value_supplier_credit:value_supplier_credit::text,value_historical_settlement:value_historical_settlement::text,due_date,import_transaction_date,is_conciliated,order_id,purchase_order_id,external_freight_purchase_order_id',{count:'exact'}).eq('context_id',contextId).eq('account_id',id).eq('lifecycle_status','active').eq('type','pagar').eq('import_source','extrato_cartao').order('id').range(from,to));
   if(all.some(x=>x.context_id!==contextId||x.account_id!==id))throw Error('Compra fora do contexto.');
   const valid=all.filter(x=>!x.is_conciliated&&!x.order_id&&!x.purchase_order_id&&!x.external_freight_purchase_order_id&&x.import_transaction_date&&x.import_transaction_date<=row.fact.movement_date&&signedCents(x.value_supplier_credit)===0&&signedCents(x.value_historical_settlement)===0&&remaining(x)>0);
   if(e===epoch.current){setEntries(valid);if(!valid.length)setNotice('Nenhuma compra aberta compatível. Para repetir um recibo já quitado, consulte o histórico.');}
  }catch(err){if(e===epoch.current)setNotice(err instanceof Error?err.message:'Compras não confirmadas.');}finally{if(e===epoch.current){running.current=false;setBusy(false);}}
 }
 let allocations:Allocation[]=[],total=0,valid=false;
 try{allocations=entries.filter(x=>amounts[x.id]?.trim()).map(x=>({entry_id:x.id,amount:(signedCents(amounts[x.id].replace(',','.'))/100).toFixed(2)}));total=allocationTotal(allocations);valid=total===row.cents&&allocations.length<=300&&allocations.every(x=>signedCents(x.amount)<=remaining(entries.find(e=>e.id===x.entry_id)!));}catch{/* partial input */}
 async function commit(){
  if(running.current||refreshing||!enabled||!card||!valid||!confirm||row.review!=='card'||row.fact.type!=='pagar')return;
  const e=epoch.current;running.current=true;setBusy(true);setNotice('');
  try{
   const {data,error}=await db.rpc('fin_mc_settle_card_invoice_v1',{p_context:contextId,p_bank:bank,p_card:card,p_file_name:source.name,p_file_type:source.fileType,p_digest:source.digest,p_external:row.fact.external_id,p_description:row.fact.description,p_amount:row.fact.value,p_date:row.fact.movement_date,p_allocations:allocations});
   if(error)throw error;const r=compositeReceipt(data),balance=signedCents(r.balance_after);
   if(!r.replayed&&signedCents(r.balance_before)-balance!==row.cents)throw Error('Recibo com variação divergente.');
   const [status,account]=await Promise.all([db.rpc('fin_mc_composite_status_v1',{p_context:contextId,p_group:r.group_id}),db.from('financial_accounts').select('id,context_id,current_balance:current_balance::text').eq('context_id',contextId).eq('id',bank).maybeSingle()]);
   if(status.error||account.error||account.data?.id!==bank||account.data?.context_id!==contextId||signedCents(account.data.current_balance)!==balance)throw Error('Recibo recebido, contraprova não confirmada. Confira antes de repetir.');
   verifyCardGroup(compositeGroup(status.data,contextId,r.group_id),bank,card,row,allocations);
   if(e===epoch.current){setConfirm(false);onDone({balance,replayed:r.replayed,groupId:r.group_id});}
  }catch(err){if(e===epoch.current){setConfirm(false);setNotice((err as {code?:string})?.code==='23505'?'Possível duplicidade ou grupo revertido. Confira o histórico.':err instanceof Error?err.message:'Operação não confirmada. Preserve a seleção e confira antes de repetir.');}}
  finally{if(e===epoch.current){running.current=false;setBusy(false);}}
 }
 return <div className="space-y-2 rounded border p-2 text-xs"><p className="font-medium">Quitar compras existentes · {money(row.cents)}</p>
 {!enabled?<p>Contrato de quitação ainda indisponível neste contexto. Nenhum dado será gravado.</p>:row.fact.type!=='pagar'?<p>Crédito/estorno exige tratamento específico.</p>:<>
 <p>Selecione o cartão e informe a parcela paga de cada compra. A soma deve coincidir com a saída bancária. Não cria nova despesa.</p>
 <label className="block">Cartão<select className="w-full rounded border bg-background p-1" disabled={busy||refreshing} value={card} onChange={e=>void load(e.target.value)}><option value="">Selecione</option>{cards.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
 {entries.map(x=><label key={x.id} className="block rounded border p-1">{x.description} · venc. {x.due_date} · aberto {money(remaining(x))}<input className="block w-full rounded border bg-background p-1" inputMode="decimal" placeholder="Valor pago (R$)" value={amounts[x.id]||''} disabled={busy||refreshing} onChange={e=>{setAmounts(a=>({...a,[x.id]:e.target.value}));setConfirm(false);}}/></label>)}
 <p>Alocado: {money(total)} de {money(row.cents)}</p><label className="block"><input type="checkbox" checked={confirm} disabled={busy||refreshing||!valid} onChange={e=>setConfirm(e.target.checked)}/> Conferi o pagamento, o cartão e as compras selecionadas.</label>
 <button type="button" className="rounded border px-2 py-1 disabled:opacity-50" disabled={busy||refreshing||!valid||!confirm} onClick={()=>void commit()}>Confirmar quitação</button></>}
 {notice&&<p role="alert">{notice}</p>}</div>;
}
