import {useEffect,useState} from 'react';
import {useQueryClient} from '@tanstack/react-query';
import {useAuth} from '@/contexts/AuthContext';
import {toast} from 'sonner';
import {useCapitalMonthly,saveCapitalPolicy} from '@/hooks/useCapitalMonthly';
import {useStructuralMonthly} from '@/hooks/useStructuralMonthly';
import {allocateCapital} from '@/lib/economic-engine/b9Monthly';
import {moneyCents} from '@/lib/economic-engine/b8Monthly';
import {formatCurrency} from '@/lib/utils';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
const money=(c:number|null)=>c===null?'Não apurado':formatCurrency(c/100);
const parse=(s:string,precision:number)=>{const v=s.trim().replace(',','.');return !v?null:new RegExp('^\\d+(?:\\.\\d{1,'+precision+'})?$').test(v)?Number(v):NaN;};
const labels:Record<string,string>={purchase:'Compra recebida e faturada',catalog_estimate:'Estimativa cadastral',production_estimate:'Estimativa por fabricação registrada',missing:'Sem referência',identity_review:'Identidade a revisar'};
const productionReasons:Record<string,string>={production_fact_unavailable:'Sem fabricação confirmada única',production_fact_review:'Fato corrigido/revertido ou quantidade inválida',production_unit_review:'Unidade de saída a conferir',production_output_review:'Entrada física da produção a conferir',production_consumption_pending:'Consumo aplicado pendente',production_intermediate_pending:'Custo de intermediário pendente',production_material_review:'Material ou referência de compra/cadastro pendente',production_consumption_review:'Consumo e movimento divergentes',production_process_review:'Processos ou remuneração a conferir'};
export function CapitalMonthlyPanel({initialMonth}:{initialMonth:string}){
 const {appUser}=useAuth(),manager=appUser?.role?.trim().toLocaleUpperCase('pt-BR')==='ADMINISTRADOR';
 const [month,setMonth]=useState(initialMonth),[rate,setRate]=useState(''),[reserve,setReserve]=useState(''),[saving,setSaving]=useState(false),[page,setPage]=useState(0),[onlyPending,setOnlyPending]=useState(true);
 const currentMonth=new Date().toLocaleDateString('sv-SE',{timeZone:'America/Sao_Paulo'}).slice(0,7);
 const q=useCapitalMonthly(month,manager),client=useQueryClient(),d=q.data,report=d?.report,latest=report?.latest;
 const revenue=useStructuralMonthly(month,manager&&report?.monthlyCost!==null&&report?.monthlyCost!==undefined);
 const allocation=report?.monthlyCost!=null&&revenue.data?.report?allocateCapital(report.monthlyCost,revenue.data.report.rows):null;
 useEffect(()=>{setMonth(initialMonth);setPage(0);},[initialMonth]);
 useEffect(()=>{setRate(d?.policy?.monthlyRatePercent?.toString().replace('.',',')??'');setReserve(d?.policy?.operatingReserve?.toString().replace('.',',')??'');setPage(0);},[d?.rule?.id,month]);
 const rows=(d?.latestDetail??[]).filter(r=>!onlyPending||['missing','identity_review'].includes(r.source));
 const save=async()=>{setSaving(true);try{await saveCapitalPolicy({driver:'commercial_revenue',monthlyRatePercent:parse(rate,4),operatingReserve:parse(reserve,2)});await client.invalidateQueries({queryKey:['capital-monthly']});toast.success('Política de capital atualizada.');}catch(e){toast.error(e instanceof Error?e.message:'Não foi possível atualizar.');}finally{setSaving(false);}};
 if(!manager)return <p className="text-xs text-muted-foreground">B9 disponível à gestão empresarial.</p>;
 return <section className="border rounded p-3 space-y-3 text-sm">
 <div className="flex justify-between gap-2"><h4 className="font-semibold">B9 · Capital de giro empregado</h4><Button size="sm" variant="outline" onClick={()=>q.refetch()} disabled={q.isFetching}>Atualizar</Button></div>
 <label className="block">Mês da competência<Input type="month" className="max-w-xs" max={currentMonth} value={month} onChange={e=>{setMonth(e.target.value);setPage(0);}}/></label>
 <p className="text-xs text-muted-foreground">Referência gerencial: estoque a custo referencial + recebíveis comerciais em aberto − fornecedores de compras recebidas/faturadas + reserva operacional opcional. Não inclui saldo bancário inteiro, limite de cartão, ativo fixo ou empréstimo. Juros efetivos permanecem no Financeiro; não somar esta oportunidade de capital ao mesmo custo financeiro.</p>
 {q.isFetching?<p role="status">Consultando posições de capital…</p>:q.isError?<p role="alert" className="text-destructive">Não foi possível conferir as fontes de capital.</p>:!d||!report?<p>Não apurado.</p>:<>
 <p className="text-xs">{d.scheduled?'Captura diária programada; consulta atualiza o dia corrente.':'Captura automática ao abrir o mês corrente; agendamento diário não confirmado.'} Nenhuma posição retroativa é inventada.</p>
 <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-2">
 <div className="border rounded p-2">Estoque · compras / referência<strong className="block">{money(latest?.position.purchase??null)}</strong></div>
 <div className="border rounded p-2">Estoque · estimativas<strong className="block">{money(latest?.position.estimate??null)}</strong>{latest?.summary.productionPositions!==undefined&&<span className="text-xs">Inclui {money(moneyCents(latest.summary.stockProductionEstimate))} de fabricação registrada.</span>}</div>
 <div className="border rounded p-2">Recebíveis vinculados<strong className="block">{money(latest?.position.receivables??null)}</strong></div>
 <div className="border rounded p-2">Fornecedores vinculados<strong className="block">{money(latest?.position.suppliers??null)}</strong></div>
 </div>
 {latest&&<p className="text-xs">Posição de {latest.date} · {latest.summary.stockPositions} posições de estoque, {latest.summary.sealedPositions} fechadas, {latest.summary.purchasePositions} com compra, {latest.summary.estimatePositions} com estimativa{latest.summary.productionPositions!==undefined?' ('+latest.summary.productionPositions+' de fabricação)':''}, {latest.summary.missingPositions} a revisar. {latest.summary.receivableReview} recebíveis a revisar ({money(moneyCents(latest.summary.receivableReviewValue))}) e {latest.summary.supplierReview} obrigações a revisar ({money(moneyCents(latest.summary.supplierReviewValue))}). Valores sem evidência não são presumidos zero.</p>}
 <p className="text-xs text-muted-foreground">A estimativa de fabricação usa o último fato confirmado por identidade, consumos aplicados, entrada/saídas físicas conciliadas, referências atuais de compra/cadastro e remuneração dos processos registrados. É referência gerencial do estoque, não custo histórico do lote em estoque, margem realizada ou nova apropriação de folha. Nenhuma perda não medida é presumida zero. Intermediários sem custo comprovável ficam pendentes.</p>
 <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-2">
 <div className="border rounded p-2">Capital líquido da última posição<strong className="block">{money(latest?.position.net??null)}</strong><span className="text-xs">{latest?.position.complete?'Referência com cobertura':'Subtotal parcial'}</span></div>
 <div className="border rounded p-2">Média das posições observadas<strong className="block">{money(report.average)}</strong><span className="text-xs">{report.observedDays}/{report.elapsed} dias decorridos · {report.completeDays} com cobertura</span></div>
 <div className="border rounded p-2">Projeção mensal indicativa<strong className="block">{money(report.indicative)}</strong><span className="text-xs">Não realizado; pode usar base parcial.</span></div>
 <div className="border rounded p-2">Custo de capital mensal · referência<strong className="block">{money(report.monthlyCost)}</strong><span className="text-xs">{report.complete?'Mês com cobertura':'Mês ou evidência incompletos'}</span></div>
 </div>
 <p className="text-xs">Taxa mensal: {d.policy?.monthlyRatePercent==null?'Não definida':d.policy.monthlyRatePercent.toLocaleString('pt-BR',{maximumFractionDigits:4})+'%'}. Reserva operacional: {d.policy?.operatingReserve==null?'Não incluída':formatCurrency(d.policy.operatingReserve)}. Custo de capital usa o saldo médio positivo; saldo negativo é exibido, não produz custo negativo.</p>
 {d.rule&&month===currentMonth&&<details className="border rounded p-2"><summary className="cursor-pointer font-medium">Ajustar parâmetros de capital (gestão)</summary>
 <p className="text-xs my-2">Vigência a partir da competência atual, sem alterar posições capturadas, despesas, estoque ou versões anteriores. Campos vazios deixam taxa não definida ou reserva não incluída.</p>
 <div className="grid sm:grid-cols-2 gap-2"><label>Taxa de referência mensal (%)<Input value={rate} inputMode="decimal" onChange={e=>setRate(e.target.value)} placeholder="Sem taxa definida"/></label><label>Reserva operacional opcional (R$)<Input value={reserve} inputMode="decimal" onChange={e=>setReserve(e.target.value)} placeholder="Não incluída"/></label></div>
 <Button size="sm" className="mt-2" onClick={()=>void save()} disabled={saving}>Salvar parâmetros</Button></details>}
 <p className="text-xs">Rateio B9: {allocation?.allocated!=null?money(allocation.allocated)+' distribuídos':'Pendente de mês completo, taxa e receita comparável'}. {allocation?.pendingCount?allocation.pendingCount+' pedidos sem base comparável.':''} Não divide saldo entre apenas os pedidos conhecidos.</p>
 {allocation&&allocation.allocated!==null&&<details className="border rounded p-2"><summary>Distribuição por pedido</summary><div className="max-h-64 overflow-auto"><table className="text-xs w-full text-left"><thead><tr><th>Pedido</th><th>Canal / conta</th><th>B9 referência</th></tr></thead><tbody>{allocation.rows.map(r=><tr key={r.id} className="border-t"><td>{r.reference}</td><td>{r.channel} · {r.account}</td><td>{money(r.amountCents)}</td></tr>)}</tbody></table></div></details>}
 <details className="border rounded p-2"><summary className="cursor-pointer">Histórico diário de posições</summary><div className="overflow-x-auto"><table className="w-full text-left text-xs"><thead><tr><th>Dia</th><th>Estoque ref.</th><th>Recebíveis</th><th>Fornecedores</th><th>Capital líquido</th><th>Cobertura</th></tr></thead><tbody>{report.rows.map(r=><tr key={r.date} className="border-t"><td>{r.date}</td><td>{money(r.position.stock)}</td><td>{money(r.position.receivables)}</td><td>{money(r.position.suppliers)}</td><td>{money(r.position.net)}</td><td>{r.position.complete?'Referência':'Parcial'}</td></tr>)}</tbody></table></div></details>
 {latest&&<details className="border rounded p-2"><summary className="cursor-pointer">Evidências do estoque na última posição</summary>
 <label className="flex items-center gap-2 mt-2"><input type="checkbox" checked={onlyPending} onChange={e=>{setOnlyPending(e.target.checked);setPage(0);}}/> Apenas pendências</label>
 <div className="overflow-x-auto"><table className="w-full text-left text-xs"><thead><tr><th>Identidade</th><th>Saldo</th><th>Fonte</th><th>Referência</th></tr></thead><tbody>{rows.slice(page*20,page*20+20).map(r=><tr key={r.key} className="border-t"><td>{r.name}{r.variant?' · '+r.variant:''}<br/>{r.location} · {r.kind==='sealed'?'Lacrado convertido':'Estoque'}</td><td>{r.quantity??'Não apurado'} {r.unit??''}</td><td>{labels[r.source]??r.source}{r.purchaseId&&<span title={r.purchaseId}> · compra vinculada</span>}{r.productionReason&&r.source==='missing'&&<span className="block">{productionReasons[r.productionReason]??'Fabricação a conferir'}</span>}{r.source==='production_estimate'&&<span className="block" title={r.productionFactId??undefined}>Fato de {r.productionOccurredAt?new Date(r.productionOccurredAt).toLocaleDateString('pt-BR',{timeZone:'America/Sao_Paulo'}):'data não informada'} · {r.productionDocumentaryLines}/{r.productionMaterialLines} materiais com compra. {r.productionLegacyUnit?'Unidade cadastral atual, entrada física confirmada.':''}</span>}</td><td>{r.value==null?'Não apurado':formatCurrency(r.value)}{r.source==='production_estimate'&&r.unitCost!=null&&<span className="block text-muted-foreground">R$ {r.unitCost.toLocaleString('pt-BR',{maximumFractionDigits:6,minimumFractionDigits:4})}/{r.unit}</span>}</td></tr>)}</tbody></table></div>
 {rows.length>20&&<div className="flex gap-2 items-center"><Button size="sm" variant="outline" disabled={!page} onClick={()=>setPage(p=>p-1)}>Anterior</Button>{page+1}/{Math.ceil(rows.length/20)}<Button size="sm" variant="outline" disabled={(page+1)*20>=rows.length} onClick={()=>setPage(p=>p+1)}>Próxima</Button></div>}
 </details>}
 </>}
 </section>;
}
