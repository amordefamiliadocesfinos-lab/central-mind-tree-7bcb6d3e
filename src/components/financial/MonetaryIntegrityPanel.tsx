import { useEffect, useState } from 'react';
import {MovementReviewDialog} from './MovementReviewDialog';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Link } from 'react-router-dom';
import {financialOriginLinks} from '@/lib/financial/originLinks';
import { Badge } from '@/components/ui/badge';
import { ScrollArea } from '@/components/ui/scroll-area';
import { analyzeFinancialIntegrity, prepareIntegrityEvidence, type IntegrityEntry, type IntegrityMovement, type IntegrityAccount, type IntegrityOrder, type IntegrityPurchase } from '@/lib/financial/integrityDiagnostics';

// Read only, ordered pagination; no partial result is presented as a complete scan.
async function readAll<T extends {id: string}>(table: string, columns: string, signal: AbortSignal): Promise<T[]> {
  const result: T[] = [];
  const ids = new Set<string>();
  let expected: number | null = null;
  const size = 500;
  for (let offset = 0; ; offset += size) {
    const { data, error, count } = await (supabase.from as any)(table).select(columns, { count: 'exact' }).order('id').range(offset, offset + size - 1).abortSignal(signal);
    if (error) throw error;
    if (!Array.isArray(data) || count == null || (expected !== null && count !== expected)) throw new Error('O conjunto mudou durante a leitura; atualize o diagnóstico.');
    expected = count;
    for (const row of data) {
      if (ids.has(row.id)) throw new Error('Leitura duplicada; atualize o diagnóstico.');
      ids.add(row.id); result.push(row);
    }
    if (result.length === expected) return result;
    if (data.length !== size || result.length > expected) throw new Error('Leitura incompleta; atualize o diagnóstico.');
  }
}
type Report = ReturnType<typeof analyzeFinancialIntegrity>;
export function MonetaryIntegrityPanel() {
  const [revision, setRevision] = useState(0);
  const [filter,setFilter]=useState<'all'|'material'|'residual'|'precision'|'mismatch'|'review'>('all');
  const [search,setSearch]=useState('');
  const [page,setPage]=useState(0);
  const [originEntry,setOriginEntry]=useState<IntegrityEntry|null>(null);
  const [sourceEntries,setSourceEntries]=useState<IntegrityEntry[]>([]);
  const [sourceMovements,setSourceMovements]=useState<IntegrityMovement[]>([]);
  const [sourcePurchases,setSourcePurchases]=useState<IntegrityPurchase[]>([]);
  const [sourceAccounts,setSourceAccounts]=useState<IntegrityAccount[]>([]);
  const [movementId,setMovementId]=useState<string|null>(null);
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [checkedAt, setCheckedAt] = useState('');
  const [copied,setCopied]=useState<{id:string;message:string}|null>(null);
  const copyEvidence=async(e:Report['entryFindings'][number])=>{
    try{await navigator.clipboard.writeText(prepareIntegrityEvidence(e,checkedAt).text);setCopied({id:e.id,message:'Conferência copiada. Nenhuma regularização foi realizada.'});}
    catch{setCopied({id:e.id,message:'Não foi possível copiar. Consulte os dados e as conferências nesta tela.'});}
  };
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setReport(null); setError('');setCopied(null);setPage(0);setOriginEntry(null);setSourceEntries([]);setSourceMovements([]);setSourcePurchases([]);setSourceAccounts([]);
    Promise.all([
      readAll<IntegrityEntry>('financial_entries','id,type,description,order_id,purchase_order_id,value:value::text,value_paid:value_paid::text,lifecycle_status,is_conciliated,import_source',controller.signal),
      readAll<IntegrityMovement>('financial_movements','id,entry_id,account_id,value:value::text,movement_date,notes',controller.signal),
      readAll<IntegrityAccount>('financial_accounts','id,name,initial_balance:initial_balance::text,current_balance:current_balance::text,balance_opening_date',controller.signal),
      readAll<IntegrityOrder>('orders','id,order_number,total_value:total_value::text,status,deleted_at',controller.signal),
      readAll<IntegrityPurchase>('purchase_orders','id,internal_purchase_number',controller.signal),
    ]).then(([entries,movements,accounts,orders,purchases]) => {
      if (controller.signal.aborted) return;
      setReport(analyzeFinancialIntegrity(entries,movements,accounts,orders,purchases));setSourceEntries(entries);setSourceMovements(movements);setSourcePurchases(purchases);setSourceAccounts(accounts); setCheckedAt(new Date().toLocaleString('pt-BR'));
    }).catch(err => { if (!controller.signal.aborted) setError(err?.message || 'Não foi possível concluir a leitura.'); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [revision]);
  const normalized=search.trim().toLocaleLowerCase('pt-BR');
  const filtered=(report?.entryFindings??[]).filter(e=>(filter==='all'||(filter==='material'&&e.materialAbove)||(filter==='residual'&&e.subcentOpen)||(filter==='precision'&&e.fractionalValue)||(filter==='mismatch'&&e.paidMismatch)||(filter==='review'&&e.requiresReview))&&(!normalized||[e.id,e.description,e.orderNumber,e.purchaseNumber,e.purchaseId,e.orderId].some(v=>v?.toLocaleLowerCase('pt-BR').includes(normalized))));
  const originMatches=normalized?sourceEntries.filter(e=>[e.id,e.description,e.purchase_order_id,sourcePurchases.find(p=>p.id===e.purchase_order_id)?.internal_purchase_number].some(v=>v?.toLocaleLowerCase('pt-BR').includes(normalized))).slice(0,20):[];
  return <div className="space-y-3">
    <div className="flex items-center justify-between gap-2">
      <p className="text-sm font-semibold">Diagnóstico monetário — somente leitura</p>
      <Button size="sm" variant="outline" disabled={loading} onClick={() => setRevision(r => r+1)}>Atualizar</Button>
    </div>
    <p className="text-xs text-muted-foreground">Escopo: registros visíveis à sessão, sem filtro de período. Leituras paginadas não são um snapshot transacional; confirme diferenças na fonte antes de regularizar. Nenhum valor é alterado aqui.</p>
    {loading && <p role="status">Consultando obrigações, movimentos, contas e pedidos…</p>}
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    {report && <ScrollArea className="h-[420px] rounded-md border p-3">
      <p className="text-xs text-muted-foreground">Consulta: {checkedAt} · {report.counts.entries} obrigações · {report.counts.movements} movimentos · {report.counts.accounts} contas · {report.counts.orders} pedidos</p>
      <div className="grid grid-cols-2 gap-2 my-3">
        <div className="rounded border p-2">Precisão fracionada <strong>{report.entryFindings.filter(e=>e.fractionalValue).length}</strong></div>
        <div className="rounded border p-2">Resíduos subcentavo <strong>{report.entryFindings.filter(e=>e.subcentOpen).length}</strong></div>
        <div className="rounded border p-2">Pago acima da obrigação <strong>{report.entryFindings.filter(e=>e.above).length}</strong><p className="text-xs">{report.entryFindings.filter(e=>e.materialAbove).length} ativos com diferença de pelo menos R$ 0,01</p></div>
        <div className="rounded border p-2">Pago ≠ movimentos <strong>{report.entryFindings.filter(e=>e.paidMismatch).length}</strong></div>
      </div>
      <h3 className="font-semibold text-sm mt-3">Saldos — reconstrução pelos movimentos visíveis</h3>
      {!!report.unknownMovementLinks && <p role="alert" className="text-xs text-destructive">{report.unknownMovementLinks} movimentos com vínculo ausente ou não visível; reconstrução incompleta.</p>}
      {report.accountFindings.map(a=><div key={a.id} className="border-b py-2 text-sm">
        <strong>{a.name}</strong> {a.hasDifference && <Badge variant="outline">Conferir</Badge>}
        <div className="break-all text-xs">Inicial: {a.initial} · Armazenado: {a.stored} · Reconstruído: {a.expected}</div>
        <div className="break-all text-xs">Diferença exata: {a.difference} · Em centavos: R$ {a.monetaryDifference}</div>
      </div>)}
      <p className="text-xs text-muted-foreground my-2">Diferença não comprova erro de caixa: pode decorrer de ajustes históricos ou visibilidade. Não recalcular saldo automaticamente.</p>
      <h3 className="font-semibold text-sm mt-3">Ocorrências por obrigação ({report.entryFindings.length})</h3>
      <div className="flex flex-wrap gap-2 my-2">{([['all','Todas'],['material','Excesso material'],['residual','Resíduos'],['precision','Precisão'],['mismatch','Pago ≠ movimentos'],['review','Revisão individual']] as const).map(([id,label])=><Button key={id} size="sm" variant={filter===id?'default':'outline'} aria-pressed={filter===id} onClick={()=>{setFilter(id);setPage(0);}}>{label}</Button>)}</div>
      <Input placeholder="Buscar compra, pedido, descrição ou ID" aria-label="Buscar ocorrência" value={search} onChange={e=>{setSearch(e.target.value);setPage(0);setOriginEntry(null);}}/>
      {!!originMatches.length&&<details className="border rounded p-2 my-2"><summary className="text-sm cursor-pointer">Consultar obrigação pela origem (inclusive sem divergência) · até 20 registros</summary>{originMatches.map(e=><Button className="w-full justify-start text-left whitespace-normal h-auto" key={e.id} size="sm" variant="ghost" onClick={()=>setOriginEntry(e)}>{sourcePurchases.find(p=>p.id===e.purchase_order_id)?.internal_purchase_number||e.description||e.id}</Button>)}</details>}
      {originEntry&&<div className="rounded border p-2 my-2 text-xs space-y-1"><strong>{sourcePurchases.find(p=>p.id===originEntry.purchase_order_id)?.internal_purchase_number||originEntry.description||originEntry.id}</strong><p>Obrigação: {originEntry.value} · Pago: {originEntry.value_paid??'Não informado'} · {originEntry.lifecycle_status}</p><p className="break-all">ID: {originEntry.id}</p>{financialOriginLinks(originEntry).map(l=><Button key={l.to} asChild size="sm" variant="outline"><Link to={l.to}>{l.label}</Link></Button>)}{sourceMovements.filter(m=>m.entry_id===originEntry.id).map(m=><div key={m.id} className="border-t py-1"><p>{m.movement_date} · R$ {m.value} · {sourceAccounts.find(a=>a.id===m.account_id)?.name||'Conta não identificada'}</p><Button size="sm" variant="outline" onClick={()=>setMovementId(m.id)}>Revisar movimento</Button></div>)}<Button size="sm" variant="ghost" onClick={()=>setOriginEntry(null)}>Fechar consulta</Button></div>}
      <p className="text-xs text-muted-foreground">{filtered.length} ocorrência(s) no filtro.</p>
      {filtered.slice(page*20,(page+1)*20).map(e=><div key={e.id} className="border-b py-3 text-sm">
        <div className="font-medium">{e.purchaseNumber || e.orderNumber || e.description || e.id}</div>
        <div className="text-xs break-all text-muted-foreground">{e.id} · {e.lifecycleStatus} · {e.type}</div>
        <div className="flex flex-wrap gap-1">{financialOriginLinks({order_id:e.orderId,purchase_order_id:e.purchaseId}).map(l=><Button key={l.to} asChild size="sm" variant="outline"><Link to={l.to}>{l.label}</Link></Button>)}</div>
        <div className="flex flex-wrap gap-1 my-1">{e.flags.map(flag=><Badge key={flag} variant="outline">{flag}</Badge>)}</div>
        <div className="text-xs break-all">Obrigação: {e.due} · Pago: {e.paid??'Não informado'} · Movimentos: {e.movementSum} · Resíduo: {e.residual}</div>
        {e.orderTotal != null && <div className="text-xs">Total do pedido: {e.orderTotal} · Estado: {e.orderStatus||'Não informado'}</div>}
        {e.importSource&&<p className="text-xs">Origem de importação: {e.importSource}</p>}
        {e.trace.length>0&&<details className="border rounded p-2 mt-2"><summary className="cursor-pointer">{e.trace.length} movimento(s) registrado(s) · {e.missingAccount} sem conta identificada</summary>{e.trace.map(m=><div key={m.id} className="border-t py-2 text-xs"><p>{m.movement_date||'Data não informada'} · R$ {m.value} · {m.accountName||'Conta não identificada'}</p>{m.notes&&<p>{m.notes}</p>}<Button size="sm" variant="outline" onClick={()=>setMovementId(m.id)}>Revisar movimento</Button></div>)}<p className="text-xs text-muted-foreground">Vínculos ou valores repetidos não comprovam duplicidade nem dinheiro recebido. Confira comprovantes antes de retificar.</p></details>}
        <details className="rounded border p-2 mt-2"><summary className="cursor-pointer text-xs font-medium">Preparar conferência de evidências</summary><ol className="list-decimal pl-5 text-xs space-y-1 my-2">{prepareIntegrityEvidence(e,checkedAt).steps.map(step=><li key={step}>{step}</li>)}</ol><Button size="sm" variant="outline" onClick={()=>copyEvidence(e)}>Copiar conferência</Button>{copied?.id===e.id&&<p role="status" className="text-xs mt-1">{copied.message}</p>}</details>
        <p className="text-xs text-muted-foreground">{e.requiresReview ? 'Revisão individual obrigatória; não normalizar automaticamente.' : 'Candidato à revisão de precisão; confirmar origem e evidência antes de corrigir.'}</p>
      </div>)}
      {!filtered.length && <p className="text-sm">Nenhuma ocorrência no filtro consultado.</p>}
      {filtered.length>20&&<div className="flex justify-between items-center gap-2"><Button size="sm" variant="outline" disabled={!page} onClick={()=>setPage(p=>p-1)}>Anterior</Button><span className="text-xs">{page+1} / {Math.ceil(filtered.length/20)}</span><Button size="sm" variant="outline" disabled={(page+1)*20>=filtered.length} onClick={()=>setPage(p=>p+1)}>Próxima</Button></div>}
      {!!report.unknownMovements.length&&<details className="border rounded p-2 mt-3"><summary className="cursor-pointer text-sm">Movimentos com vínculo incompleto ({report.unknownMovements.length})</summary>{report.unknownMovements.map(m=><div key={m.id} className="border-t py-2 text-xs break-all"><p>{m.movement_date} · R$ {m.value} · {m.id}</p><p>Obrigação: {m.entry_id} · Conta: {m.account_id||'Sem vínculo'}</p><Button size="sm" variant="outline" onClick={()=>setMovementId(m.id)}>Revisar movimento</Button></div>)}</details>}
    </ScrollArea>}
    {movementId&&<MovementReviewDialog movementId={movementId} onClose={()=>setMovementId(null)}/>}
  </div>;
}
