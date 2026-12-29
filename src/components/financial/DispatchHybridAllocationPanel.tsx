import {useEffect,useMemo,useState} from 'react';
import {useQueryClient} from '@tanstack/react-query';
import {toast} from 'sonner';
import {useAuth} from '@/contexts/AuthContext';
import {useDispatchHybrid,updateDispatchAllocationPolicy,linkDispatchExpenseRoute} from '@/hooks/useDispatchHybrid';
import type {DispatchPolicy} from '@/lib/economic-engine/b4Hybrid';
import {formatCurrency} from '@/lib/utils';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
const money=(n:number|null)=>n===null?'Não apurado':formatCurrency(n/100);
const sourceLabel={observed_packaging:'Embalagem observada',matrix_estimate:'Estimativa B3',envelope_estimate:'Envelope — espessura estimada',family_estimate:'Estimativa de cubagem pela família',policy_estimate:'Estimativa gerencial',unknown:'Cubagem pendente'};
export function DispatchHybridAllocationPanel({month}:{month:string}){
 const {appUser}=useAuth();const manager=appUser?.role?.trim().toLocaleUpperCase('pt-BR')==='ADMINISTRADOR';
 const query=useDispatchHybrid(month);const client=useQueryClient();const data=query.data;const report=data?.report;
 const [fixed,setFixed]=useState('30'),[depth,setDepth]=useState('5'),[fallback,setFallback]=useState('');
 const [saving,setSaving]=useState(false),[routeEdit,setRouteEdit]=useState<Record<string,string>>({});
 const [search,setSearch]=useState(''),[page,setPage]=useState(0);
 const isCurrent=month===new Date().toLocaleDateString('sv-SE',{timeZone:'America/Sao_Paulo'}).slice(0,7);
 useEffect(()=>{if(data?.policy){setFixed(String(data.policy.parameters.fixedPct));setDepth(String(data.policy.parameters.envelopeDepthCm??''));setFallback(String(data.policy.parameters.fallbackOrderLiters??''));}setRouteEdit({});setPage(0);},[data?.policy?.id,month]);
 const refresh=()=>client.invalidateQueries({queryKey:['dispatch-hybrid']});
 const handleSave=async()=>{
  setSaving(true);
  try{if(!fixed.trim())throw Error('Informe o percentual por pedido.');const policy:DispatchPolicy={fixedPct:Number(fixed),envelopeDepthCm:depth.trim()?Number(depth):null,fallbackOrderLiters:fallback.trim()?Number(fallback):null};
   await updateDispatchAllocationPolicy(policy);await refresh();toast.success('Política gerencial atualizada.');}
  catch(e){toast.error(e instanceof Error?e.message:'Não foi possível ajustar o rateio.');}finally{setSaving(false);}
 };
 const handleRoute=async(id:string,value:string)=>{setSaving(true);try{await linkDispatchExpenseRoute(id,value||null);await refresh();setRouteEdit(p=>{const n={...p};delete n[id];return n;});toast.success('Vínculo gerencial da viagem atualizado.');}catch(e){toast.error(e instanceof Error?e.message:'Não foi possível vincular a viagem.');}finally{setSaving(false);}};
 const rows=useMemo(()=>report?[...report.month.rows.map(r=>({...r,pool:'Mensal',poolId:'month'})),...report.routeGroups.flatMap(g=>g.pool.rows.map(r=>({...r,pool:data?.routeChoices.find(x=>x.id===g.routeId)?.name??'Viagem',poolId:g.routeId})))]:[],[report,data?.routeChoices]);
 const filtered=rows.filter(r=>[r.reference,r.channel,r.account,r.pool].join(' ').toLocaleLowerCase('pt-BR').includes(search.trim().toLocaleLowerCase('pt-BR')));
 const accounts=useMemo(()=>{const groups=new Map<string,{account:string;channel:string;orders:Set<string>;cents:number;withValue:boolean}>();
  for(const r of rows){const key=r.channel+'|'+r.account;const g=groups.get(key)??{account:r.account,channel:r.channel,orders:new Set<string>(),cents:0,withValue:false};g.orders.add(r.id);if(r.amountCents!==null){g.cents+=r.amountCents;g.withValue=true;}groups.set(key,g);}
  return [...groups.values()].sort((a,b)=>a.channel.localeCompare(b.channel)||a.account.localeCompare(b.account));},[rows]);
 return <section className="rounded border p-3 space-y-3 text-sm">
  <div className="flex items-center justify-between gap-2"><h4 className="font-semibold">Rateio gerencial automático · B4</h4><Button size="sm" variant="outline" disabled={query.isFetching} onClick={()=>query.refetch()}>Atualizar</Button></div>
  <p className="text-xs text-muted-foreground">Referência gerencial, não lançamento nem custo realizado. Viagem: somente despesa vinculada explicitamente à rota concluída com paradas comprovadas. Demais despesas sem vínculo: pool mensal pela competência, data de transação importada ou emissão explícita, e finalização da separação como aproximação da expedição. O pagamento da fatura não repete a despesa no rateio; caixa é exibido separadamente.</p>
  {query.isFetching?<p role="status">Consultando despesas, pedidos e cubagem B3…</p>:query.isError?<p role="alert">Não foi possível conferir a base do rateio. Nenhum custo será presumido.</p>:!data?.policy||!report?<p>Política de rateio não disponível no período. Não apurado.</p>:<>
   <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-2">
    <div className="border rounded p-2">Despesa registrada no mês<strong className="block">{report.totalCents?money(report.totalCents):'Não apurado'}</strong></div>
    <div className="border rounded p-2">Já vinculado a pedido/bloco<strong className="block">{report.explicitlyAssociatedCents?money(report.explicitlyAssociatedCents):'Sem vínculo'}</strong></div>
    <div className="border rounded p-2">Rateio gerencial calculado<strong className="block">{report.allocatedCents?money(report.allocatedCents):'Não apurado'}</strong></div>
    <div className="border rounded p-2">Saldo não distribuído<strong className="block">{report.totalCents?money(report.pendingCents):'Não apurado'}</strong></div>
   </div>
   {data.expenseCoverage&&<p className="text-xs text-muted-foreground">Fontes de data no mês: {data.expenseCoverage.sourceCounts.competence} competência · {data.expenseCoverage.sourceCounts.import_transaction} transação importada · {data.expenseCoverage.sourceCounts.issue} emissão. {data.expenseCoverage.undatedCount>0?data.expenseCoverage.undatedCount+' despesa(s) sem data econômica (todos os períodos), '+money(data.expenseCoverage.undatedCents)+', fora do rateio. ':''}{data.expenseCoverage.invalidCount>0?data.expenseCoverage.invalidCount+' registro(s) de valor inválido; revisar origem.':''}</p>}
   <p>Mensal: {report.month.eligible} pedidos elegíveis · {report.month.uncertain} modalidade(s) a confirmar · {report.month.measured} cubagem por embalagem observada · {report.month.estimated} estimadas · {report.month.unknown} pendentes.</p>
   <p className="text-xs text-muted-foreground">Política {data.policy.rule_version}: {data.policy.parameters.fixedPct}% por pedido, {100-data.policy.parameters.fixedPct}% por cubagem. Quando necessário, a cubagem usa referência proporcional da mesma família física, sem gravar embalagens. Se faltam pesos volumétricos ou elegibilidade, a parte variável permanece não distribuída. As estimativas podem ser corrigidas; pedidos retirados e cancelados são excluídos.</p>
   {manager&&isCurrent&&<details className="rounded border p-2 space-y-2"><summary className="cursor-pointer font-medium">Ajustar metodologia (gestão)</summary>
     <p className="text-xs">A nova versão vale a partir do mês atual. Meses anteriores não são reescritos. Espessura do envelope 20×30 é uma estimativa editável; a referência genérica por pedido é opcional, não medida física.</p>
     <div className="grid sm:grid-cols-3 gap-2">
       <label>% por pedido<Input type="number" min={0} max={100} step={1} value={fixed} onChange={e=>setFixed(e.target.value)}/></label>
       <label>Espessura estimada envelope (cm)<Input type="number" min={0.01} step="any" value={depth} onChange={e=>setDepth(e.target.value)} placeholder="Não estimar"/></label>
       <label>Cubagem estimada se desconhecida (L/pedido)<Input type="number" min={0.01} step="any" value={fallback} onChange={e=>setFallback(e.target.value)} placeholder="Manter pendente"/></label>
     </div>
     <Button size="sm" disabled={saving} onClick={()=>void handleSave()}>Salvar metodologia</Button>
   </details>}
   {manager&&data.expenseOptions.length>0&&<details className="rounded border p-2 space-y-2"><summary className="cursor-pointer font-medium">Vincular despesa a viagem comprovada (opcional)</summary>
     <p className="text-xs">Somente quando existir evidência da viagem. Sem vínculo, a despesa permanece no rateio mensal. Não altera o lançamento financeiro.</p>
     {!data.routeChoices.length&&<p>Nenhuma viagem concluída disponível.</p>}
     {data.expenseOptions.map(e=>{const selection=routeEdit[e.id]??e.routeId??'';return <div key={e.id} className="border rounded p-2 space-y-1"><p>{e.description} · {money(e.cents)} · {e.date}</p><div className="flex gap-2"><select className="min-w-0 flex-1 rounded border bg-background p-1" aria-label={'Viagem: '+e.description} value={selection} onChange={e2=>setRouteEdit(v=>({...v,[e.id]:e2.target.value}))}><option value="">Pool mensal</option>{data.routeChoices.map(r=><option key={r.id} value={r.id}>{r.name}</option>)}</select><Button size="sm" disabled={saving||selection===(e.routeId??'')} onClick={()=>void handleRoute(e.id,selection)}>Salvar</Button></div></div>;})}
   </details>}
   {report.routeGroups.map(g=><p key={g.routeId}>Viagem {data.routeChoices.find(r=>r.id===g.routeId)?.name??g.routeId}: {money(g.pool.totalCents)} registrados · {g.pool.eligible} pedidos · {money(g.pool.pendingCents)} pendente.</p>)}
   <h5 className="font-medium">Por canal e conta</h5>
   <div className="overflow-x-auto"><table className="w-full text-left text-xs"><thead><tr><th>Canal</th><th>Conta</th><th>Pedidos</th><th>Rateio provisório</th></tr></thead><tbody>{accounts.map(a=><tr className="border-t" key={a.channel+'|'+a.account}><td>{a.channel}</td><td>{a.account}</td><td>{a.orders.size}</td><td>{a.withValue?money(a.cents):'Não apurado'}</td></tr>)}</tbody></table></div>
   <h5 className="font-medium">Por pedido / pool</h5>
   <Input value={search} placeholder="Buscar pedido, conta ou canal" onChange={e=>{setSearch(e.target.value);setPage(0);}}/>
   <div className="overflow-x-auto"><table className="w-full text-left text-xs"><thead><tr><th>Pedido</th><th>Pool</th><th>Cubagem</th><th>Base</th><th>Variável</th><th>Referência</th></tr></thead><tbody>{filtered.slice(page*20,page*20+20).map(r=><tr key={r.id+'|'+r.poolId} className="border-t"><td>{r.reference}<br/>{r.account}</td><td>{r.pool}</td><td>{r.cubage.liters===null?'Pendente':r.cubage.liters.toLocaleString('pt-BR',{maximumFractionDigits:3})+' L'}<br/>{sourceLabel[r.cubage.source]}</td><td>{money(r.fixedCents)}</td><td>{money(r.variableCents)}</td><td>{money(r.amountCents)}</td></tr>)}</tbody></table></div>
   {filtered.length>20&&<div className="flex items-center gap-2"><Button size="sm" variant="outline" disabled={!page} onClick={()=>setPage(p=>p-1)}>Anterior</Button><span>{page+1}/{Math.ceil(filtered.length/20)}</span><Button size="sm" variant="outline" disabled={(page+1)*20>=filtered.length} onClick={()=>setPage(p=>p+1)}>Próxima</Button></div>}
  </>}
 </section>;
}
