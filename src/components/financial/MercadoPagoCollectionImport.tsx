import {useEffect,useRef,useState} from 'react';
import {supabase} from '@/integrations/supabase/client';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {Label} from '@/components/ui/label';
import {Select,SelectContent,SelectItem,SelectTrigger,SelectValue} from '@/components/ui/select';
import {formatCurrency} from '@/lib/utils';
import {collectionExportDate,parseMercadoPagoCollection,type CollectionRow} from '@/lib/financial/mercadoPagoCollection';
import {readFinancialPages} from '@/lib/financial/readFinancialPages';
import {MercadoPagoExistingCredit} from './MercadoPagoExistingCredit';
import {reconcileMercadoPagoCredits} from '@/lib/financial/mercadoPagoExistingCredit';

type Shop={id:string;name:string};
type Result={operation_id:string;status:string;reason:string;order_number?:string;entry_id?:string;old_cents?:number;net_cents?:number;old_due?:string;release_date?:string;token?:string};
type Batch={p_shop:string;p_file:string;p_sha:string;p_date:string;p_rows:CollectionRow[]};
const statuses:Record<string,string>={eligible:'Atualizar',unchanged:'Já atualizado',updated:'Atualizado',review:'Revisar',not_found:'Pedido não localizado',preserved:'Preservado'};
const reasons:Record<string,string>={exact_identity:'Identidade exata',no_order:'Sem pedido com identidade exata',ambiguous_identity:'Identidade ambígua ou de outra loja',invalid_row:'Relatório não confirma pagamento regular sem devolução',duplicate_report:'Operação/venda repetida no arquivo',duplicate_operation:'Operação ou venda já pertence a outro pedido',identity_conflict:'Identificadores oficiais divergentes',multiple_payments:'Mais de uma operação possível para o pedido',no_active_receivable:'Sem recebível ativo único',receipt_protected:'Histórico, baixa, vínculo ou crédito existente preservado',stale_report:'Relatório não é posterior à evidência existente',already_current:'Líquido e data já registrados',changed_since_preview:'Dados mudaram; releia o arquivo',source_unavailable:'Dados inconsistentes',bank_fact:'Movimento bancário já cadastrado; usar conciliação existente'};
const money=(c?:number)=>typeof c==='number'?formatCurrency(c/100):'—';
const br=(d?:string)=>d?d.split('-').reverse().join('/'):'—';

export function MercadoPagoCollectionImport({onBusyChange,onImported}:{onBusyChange:(busy:boolean)=>void;onImported:()=>void}){
 const [autoMessage,setAutoMessage]=useState('');
 const [shops,setShops]=useState<Shop[]>([]),[shop,setShop]=useState(''),[file,setFile]=useState<File|null>(null),[exportDate,setExportDate]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[batch,setBatch]=useState<Batch|null>(null),[results,setResults]=useState<Result[]>([]);
 const running=useRef(false);
 useEffect(()=>{let active=true;void readFinancialPages<Shop>((from,to)=>(supabase as any).from('channel_accounts').select('id,name',{count:'exact'}).eq('platform_id','d4c36799-b1cd-43e5-b9fa-0ab310e45b41').eq('is_active',true).order('id').range(from,to)).then(rows=>{if(active)setShops(rows.sort((a,b)=>a.name.localeCompare(b.name)));},()=>{if(active)setError('Não foi possível consultar as lojas Mercado Livre.');});return()=>{active=false};},[]);
 const invalidate=()=>{setBatch(null);setResults([]);setError('');setAutoMessage('');};
 const run=async(apply:boolean)=>{
  if(running.current||!file||!shop||!exportDate)return;
  running.current=true;setBusy(true);onBusyChange(true);setError('');
  try{
   let input=batch;
   if(!apply){
    if(file.size>5*1024*1024)throw Error('Reduza o período do relatório para até 5 MB.');
    const bytes=await file.arrayBuffer(),digest=await crypto.subtle.digest('SHA-256',bytes);
    const sha=Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,'0')).join('');
    input={p_shop:shop,p_file:file.name,p_sha:sha,p_date:exportDate,p_rows:parseMercadoPagoCollection(new TextDecoder('utf-8',{fatal:true}).decode(bytes))};
   }
   if(!input)throw Error('Leia o relatório primeiro.');
   const tokens=apply?Object.fromEntries(results.filter(r=>r.status==='eligible'&&r.token).map(r=>[r.operation_id,r.token])):null;
   if(apply&&!Object.keys(tokens??{}).length)return;
   const {data,error:rpcError}=await (supabase.rpc as any)('fin_rc01_ml_collection_v1',{...input,p_tokens:tokens});
   if(rpcError||data?.contract!=='fin-rc01-ml-collection-v1'||!Array.isArray(data.rows)||data.rows.length!==input.p_rows.length)throw Error(rpcError?.message??'Retorno não confirmado.');
   setBatch(apply?null:input);setResults(data.rows);
   if(apply){
    try{const credit=await reconcileMercadoPagoCredits({p_shop:shop,p_bank:null});setAutoMessage(credit.applied>0?credit.applied+' crédito(s) existente(s) conciliado(s), sem novo caixa.':'');}
    catch{setAutoMessage('Recebíveis atualizados. A conferência de créditos existentes não foi concluída; use Conferir créditos registrados.');}
    onImported();
   }
  }catch(e){setBatch(null);setError((e instanceof Error?e.message:String(e))+(apply?' Atualize o Financeiro e releia antes de repetir.':''));if(apply)onImported();}
  finally{running.current=false;setBusy(false);onBusyChange(false);}
 };
 const eligible=results.filter(r=>r.status==='eligible');
 return <section className="rounded border p-3 space-y-3">
  <h4 className="font-semibold">Relatório de vendas Mercado Pago</h4>
  <p className="text-sm text-muted-foreground">Selecione a loja e o CSV collection. Identificação automática pelo número da operação/venda ou envio/rastreio exato. Corrige somente recebíveis existentes em aberto; não importa extrato, não cria crédito nem dá baixa.</p>
  <div className="grid sm:grid-cols-2 gap-3"><div><Label>Loja Mercado Livre</Label><Select value={shop} disabled={busy} onValueChange={v=>{setShop(v);invalidate();}}><SelectTrigger><SelectValue placeholder="Selecione a loja do relatório"/></SelectTrigger><SelectContent>{shops.map(s=><SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}</SelectContent></Select></div>
  <div><Label>CSV Mercado Pago</Label><Input type="file" accept=".csv,text/csv" disabled={busy} onChange={e=>{const f=e.target.files?.[0]??null;setFile(f);setExportDate(f?collectionExportDate(f.name):'');invalidate();}}/></div>
  <div><Label>Data de exportação do relatório</Label><Input type="date" value={exportDate} disabled={busy||!!(file&&collectionExportDate(file.name))} onChange={e=>{setExportDate(e.target.value);invalidate();}}/></div></div>
  <Button variant="outline" disabled={busy||!file||!shop||!exportDate} onClick={()=>void run(false)}>{busy?'Processando…':'Identificar recebíveis'}</Button>
  {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
  {results.length>0&&<><p className="text-sm font-semibold">{eligible.length} atualização(ões) disponíveis · {results.filter(r=>r.status==='updated').length} atualizada(s) · {results.filter(r=>r.status==='unchanged').length} já atualizada(s) · {results.filter(r=>!['eligible','updated','unchanged'].includes(r.status)).length} preservada(s)/em revisão</p>
   <div className="max-h-80 overflow-auto"><table className="w-full text-sm text-left"><thead><tr>{['Pedido / operação','Saldo anterior','Líquido oficial','Liberação','Situação'].map(h=><th key={h} className="p-2">{h}</th>)}</tr></thead><tbody>{results.map((r,i)=><tr className="border-t" key={i}><td className="p-2">{r.order_number??'—'}<div className="text-xs text-muted-foreground">{r.operation_id}</div></td><td>{money(r.old_cents)}<div className="text-xs">{br(r.old_due)}</div></td><td>{money(r.net_cents)}</td><td>{br(r.release_date)}</td><td>{statuses[r.status]??r.status}<div className="text-xs text-muted-foreground">{reasons[r.reason]??r.reason}</div></td></tr>)}</tbody></table></div>
   {batch&&eligible.length>0&&<div className="space-y-2"><p className="text-sm">Líquido das atualizações: {money(eligible.reduce((sum,r)=>sum+(r.net_cents??0),0))}. Liberação informada pelo relatório não é entrada bancária comprovada.</p><Button disabled={busy} onClick={()=>void run(true)}>Atualizar {eligible.length} recebíveis identificados</Button></div>}
  </>}
  {autoMessage&&<p role="status" className="text-sm">{autoMessage}</p>}
  {shop&&<MercadoPagoExistingCredit key={shop} shop={shop} busy={busy} onBusyChange={value=>{setBusy(value);onBusyChange(value);}} onImported={onImported}/>}
 </section>;
}
