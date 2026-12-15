import { scopeBusinessQuery } from '@/lib/financial/businessContext';
import {useEffect,useState} from 'react';
import {supabase} from '@/integrations/supabase/client';
import {Dialog,DialogContent,DialogHeader,DialogTitle,DialogDescription} from '@/components/ui/dialog';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {previewMovementRectification} from '@/lib/financial/integrityDiagnostics';
type Fact={id:string;entry_id:string;account_id:string|null;value:string;movement_date:string;notes:string|null;created_at:string;
 entry:{id:string;type:string;description:string;value:string;value_paid:string;due_date:string;payment_date:string|null;lifecycle_status:string;is_conciliated:boolean}|null;
 account:{id:string;name:string;is_active:boolean}|null};
const kinds=[{id:'correction',label:'Corrigir valor registrado'},{id:'complement',label:'Pagamento ou recebimento adicional'},{id:'reversal',label:'Estorno de liquidação'},{id:'refund',label:'Devolução comercial'},{id:'classification',label:'Reclassificação sem movimento de caixa'}] as const;
type Kind=typeof kinds[number]['id'];
export function MovementReviewDialog({movementId,onClose}:{movementId:string;onClose:()=>void}){
 const [fact,setFact]=useState<Fact|null>(null);
 const [error,setError]=useState(''),[loading,setLoading]=useState(true);
 const [kind,setKind]=useState<Kind>('correction'),[corrected,setCorrected]=useState(''),[reason,setReason]=useState(''),[evidence,setEvidence]=useState('');
 const [copyStatus,setCopyStatus]=useState('');
 useEffect(()=>{
  const c=new AbortController();
  setFact(null);setLoading(true);setError('');
  Promise.resolve(scopeBusinessQuery(supabase.from('financial_movements').select('id,entry_id,account_id,value:value::text,movement_date,notes,created_at,entry:financial_entries!financial_movements_entry_id_fkey(id,type,description,value:value::text,value_paid:value_paid::text,due_date,payment_date,lifecycle_status,is_conciliated),account:financial_accounts!financial_movements_account_id_fkey(id,name,is_active)')).eq('id',movementId).abortSignal(c.signal).maybeSingle()).then(({data,error})=>{
   if(c.signal.aborted)return;
   if(error||!data){setError('Não foi possível confirmar o movimento original.');return;}
   setFact(data as unknown as Fact);
  },()=>{if(!c.signal.aborted)setError('Consulta indisponível.');}).finally(()=>{if(!c.signal.aborted)setLoading(false);});
  return()=>c.abort();
 },[movementId]);
 const entry=fact?.entry;
 let preview:ReturnType<typeof previewMovementRectification>|null=null,problem='';
 if(fact&&kind==='correction'&&corrected.trim()){
  try{
   if(!entry)throw Error('Obrigação não visível à sessão.');
   preview=previewMovementRectification({value:fact.value,type:entry.type,lifecycle_status:entry.lifecycle_status,is_conciliated:entry.is_conciliated,account_id:fact.account_id,account_active:fact.account?.is_active===true},corrected);
  }catch(e){problem=e instanceof Error?e.message:'Valor não verificável.';}
 }
 const eligible=Boolean(entry&&entry.lifecycle_status==='active'&&!entry.is_conciliated&&fact?.account_id&&fact.account?.is_active&&['pagar','receber'].includes(entry.type));
 const canCopy=Boolean(fact&&reason.trim()&&evidence.trim()&&(kind!=='correction'||preview));
 const copy=async()=>{
  if(!canCopy||!fact)return;
  const text=['REVISÃO FINANCEIRA — NÃO EXECUTADA', 'Movimento: '+fact.id,'Obrigação: '+fact.entry_id,'Conta: '+(fact.account?.name??'não identificada')+' / '+(fact.account_id??'sem vínculo'),'Data efetiva registrada: '+fact.movement_date,'Valor original exato: '+fact.value,'Natureza informada: '+kinds.find(k=>k.id===kind)?.label,'Motivo: '+reason.trim(),'Referência da evidência (não verificada): '+evidence.trim(),...((kind==='reversal'||kind==='refund')?['Direção inversa: '+(entry?.type==='receber'?'saída':entry?.type==='pagar'?'entrada':'não confirmada'),'Principal e saldo reversível não comprovados; não calcular pelo valor original.']:[]),...(preview?['Valor proposto: '+preview.corrected,'Delta do movimento: '+preview.movementDelta,'Impacto hipotético na conta: '+preview.accountDelta]:[]),'Consulta preparatória; nenhuma alteração, autorização ou validação de evidência.'].join('\n');
  try{await navigator.clipboard.writeText(text);setCopyStatus('Resumo copiado. Nenhum registro foi alterado.');}catch{setCopyStatus('Não foi possível copiar. Confira os campos e referências nesta tela.');}
 };
 return <Dialog open onOpenChange={v=>{if(!v)onClose();}}><DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto space-y-2">
  <DialogHeader><DialogTitle>Revisar movimento financeiro</DialogTitle><DialogDescription>Preserve o fato registrado. Prepare a revisão com a natureza e a evidência corretas; a gravação D1 ainda não está ativada.</DialogDescription></DialogHeader>
  {loading&&<p role="status">Consultando o movimento original…</p>}{error&&<p role="alert" className="text-destructive">{error}</p>}
  {fact&&<>
   <div className="rounded border p-3 space-y-1 text-sm">
    <strong>{entry?.description||'Obrigação não visível'}</strong>
    <p>Valor do movimento (exato): R$ {fact.value} · Data: {fact.movement_date}</p>
    <p>Conta: {fact.account?.name||'Não identificada'} · {entry?.type==='receber'?'Entrada':entry?.type==='pagar'?'Saída':'Tipo não confirmado'}</p>
    {entry&&<><p>Obrigação: R$ {entry.value} · Pago acumulado: R$ {entry.value_paid}</p><p>Vencimento: {entry.due_date} · Quitação: {entry.payment_date||'Não registrada'}</p><p>{entry.lifecycle_status} · {entry.is_conciliated?'Conciliação registrada':'Sem conciliação registrada'}</p></>}
    <p className="text-xs break-all">Movimento: {fact.id} · Obrigação: {fact.entry_id}</p>
    {fact.notes&&<p className="text-xs">Observações originais: {fact.notes}</p>}
   </div>
   <label className="flex flex-col gap-1 text-sm">Natureza da revisão<select className="rounded border bg-background p-2" value={kind} onChange={e=>{setKind(e.target.value as Kind);setCopyStatus('');}}>{kinds.map(k=><option key={k.id} value={k.id}>{k.label}</option>)}</select></label>
   {kind==='correction'?<>
    <p className="text-xs text-muted-foreground">Somente correção de valor comprovado, na data e conta originais. Não é pagamento adicional nem alteração do valor devido.</p>
    {!eligible&&<p role="alert" className="text-sm text-destructive">Fora do recorte candidato D1: confira obrigação, conciliação e conta antes de retificar.</p>}
    <label className="flex flex-col gap-1 text-sm">Valor correto conforme comprovante (R$)<Input inputMode="decimal" value={corrected} disabled={!eligible} onChange={e=>{setCorrected(e.target.value);setCopyStatus('');}} placeholder="Informe o valor comprovado"/></label>
    {problem&&<p role="alert" className="text-sm text-destructive">{problem}</p>}
    {preview&&<div className="rounded border p-2 text-sm"><p>Diferença exata no movimento: R$ {preview.movementDelta}</p><p>Impacto hipotético no saldo da conta: R$ {preview.accountDelta}</p><p className="text-xs text-muted-foreground">Prévia sobre o registro legado, não altera principal, saldo ou conciliação e não comprova o fato.</p></div>}
   </>:<p className="text-sm text-muted-foreground">{kind==='complement'?'Novo fato financeiro comprovado, não retificação de movimento anterior.':kind==='reversal'?'Fato inverso comprovado, com possível reabertura do principal. Não excluir o histórico.':kind==='refund'?'Restituição comercial comprovada, sem reabrir automaticamente a obrigação original.':'Classificação não altera caixa; encaminhe à rotina competente.'} Fora do escritor D1 inicial.</p>}
   {(kind==='reversal'||kind==='refund')&&<div className="rounded border p-2 text-xs space-y-1"><p>Direção do movimento inverso: {entry?.type==='receber'?'saída':entry?.type==='pagar'?'entrada':'não confirmada'}.</p><p>O valor original não comprova saldo reversível nem principal disponível. É necessário conferir reversões anteriores, componentes da baixa e vínculos de origem antes de calcular qualquer valor.</p><p>Nenhuma baixa, estorno ou devolução é executada nesta revisão.</p></div>}
   <label className="flex flex-col gap-1 text-sm">Motivo<Input value={reason} onChange={e=>{setReason(e.target.value);setCopyStatus('');}}/></label>
   <label className="flex flex-col gap-1 text-sm">Referência do comprovante ou evidência<Input value={evidence} onChange={e=>{setEvidence(e.target.value);setCopyStatus('');}}/></label>
   <p className="text-xs text-muted-foreground">Preparação temporária, sem gravar solicitação ou validar documento. A revisão pode ser copiada para encaminhamento à autoridade competente.</p>
   <div className="flex flex-wrap justify-end gap-2"><Button variant="outline" onClick={onClose}>Fechar</Button><Button disabled={!canCopy} onClick={copy}>Copiar revisão</Button></div>
   {copyStatus&&<p role="status" className="text-sm">{copyStatus}</p>}
  </>}
 </DialogContent></Dialog>;
}
