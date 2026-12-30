import {useState,useRef} from 'react';
import {Button} from '@/components/ui/button';
import {formatCurrency} from '@/lib/utils';
import {mercadoPagoCreditTokens,readMercadoPagoCredits,type MercadoPagoCreditRow} from '@/lib/financial/mercadoPagoExistingCredit';

const reasons:Record<string,string>={
 no_credit:'Aguardando entrada bancária registrada',official_net_missing:'Líquido oficial ainda não identificado',receipt_protected:'Recebível protegido ou incompatível',ambiguous_credit:'Mais de um crédito para a operação',bank_not_confirmed:'Conta bancária da loja não confirmada',credit_protected:'Crédito incompatível, vinculado ou protegido',exact_bank_credit:'Operação, conta e valor exatos',changed_since_preview:'Dados mudaram; confira novamente',protected_conflict:'Conflito protegido; nenhuma alteração'
};
const money=(n:number|undefined)=>typeof n==='number'?formatCurrency(n/100):'—';
export function MercadoPagoExistingCredit({shop,busy,onBusyChange,onImported}:{shop:string;busy:boolean;onBusyChange:(busy:boolean)=>void;onImported:()=>void}){
 const [rows,setRows]=useState<MercadoPagoCreditRow[]|null>(null),[error,setError]=useState(''),[applied,setApplied]=useState(0);
 const running=useRef(false);
 async function run(apply:boolean){
  if(!shop||busy||running.current)return;
  running.current=true;onBusyChange(true);setError('');
  try{
   const res=await readMercadoPagoCredits({p_shop:shop,p_bank:null},apply?mercadoPagoCreditTokens(rows??[]):null);
   setRows(res.rows);setApplied(res.applied);
   if(apply)onImported();
  }catch(e){setError((e instanceof Error?e.message:String(e))+(apply?' Confira os recebíveis antes de repetir.':''));if(apply){setRows(null);onImported();}}
  finally{running.current=false;onBusyChange(false);}
 }
 const eligible=(rows??[]).filter(r=>r.status==='eligible');
 return <div className="border-t pt-3 space-y-2">
  <h5 className="font-semibold">Conciliação com créditos registrados</h5>
  <p className="text-xs text-muted-foreground">Concilia somente movimento bancário existente pela operação Mercado Pago, conta confirmada e líquido exato. Preserva o movimento e não cria caixa; casos ambíguos permanecem em revisão.</p>
  <Button variant="outline" disabled={!shop||busy} onClick={()=>void run(false)}>Conferir créditos registrados</Button>
  {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
  {rows&&<><p className="text-sm">{eligible.length} crédito(s) identificado(s) · {applied} conciliado(s) nesta execução · {rows.filter(r=>r.status==='awaiting').length} aguardando crédito · {rows.filter(r=>r.status==='review').length} em revisão</p>
   {rows.length>0&&<div className="max-h-48 overflow-auto"><table className="w-full text-xs text-left"><thead><tr>{['Pedido','Líquido','Crédito registrado','Situação'].map(x=><th key={x} className="p-1">{x}</th>)}</tr></thead><tbody>{rows.map(r=><tr key={r.entry_id} className="border-t"><td className="p-1">{r.order_number}</td><td>{money(r.net_cents)}</td><td>{money(r.credit_cents)} {r.credit_date??''}</td><td>{r.status==='applied'?'Conciliado · ':r.status==='eligible'?'Identificado · ':''}{reasons[r.reason]??r.reason}</td></tr>)}</tbody></table></div>}
   {eligible.length>0&&<Button disabled={busy} onClick={()=>void run(true)}>Conciliar {eligible.length} crédito(s) identificado(s)</Button>}
  </>}
 </div>;
}
