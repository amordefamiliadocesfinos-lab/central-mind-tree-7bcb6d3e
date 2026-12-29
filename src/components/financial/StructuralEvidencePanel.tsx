import {StructuralMonthlyPanel} from './StructuralMonthlyPanel';
import {LossEconomicEvidencePanel} from './LossEconomicEvidencePanel';
import { scopeBusinessQuery } from '@/lib/financial/businessContext';
import {useEffect,useState} from 'react';
import {format,startOfMonth,endOfMonth} from 'date-fns';
import {supabase} from '@/integrations/supabase/client';
import {formatCurrency} from '@/lib/utils';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {readFinancialPages} from '@/lib/financial/readFinancialPages';
import {structuralCandidates,incidentReview,structuralAbsorptionScenario,type IncidentReviewRow} from '@/lib/financial/structuralEvidence';
import type {FinancialFilters} from '@/hooks/useFinancial';
export function StructuralEvidencePanel({filters}:{filters:FinancialFilters}){
 const start=format(filters.startDate||startOfMonth(new Date()),'yyyy-MM-dd'),end=format(filters.endDate||endOfMonth(new Date()),'yyyy-MM-dd');
 const [data,setData]=useState<{structure:ReturnType<typeof structuralCandidates>;incidents:ReturnType<typeof incidentReview>}|null>(null);
 const [error,setError]=useState(''),[revision,setRevision]=useState(0),[revenue,setRevenue]=useState('');
 const [status,setStatus]=useState('open'),[page,setPage]=useState(0);
 useEffect(()=>{
 const controller=new AbortController();setData(null);setError('');setPage(0);setRevenue('');
 const db=supabase as any;
 const all=(q:any)=>readFinancialPages<any>((from,to)=>q.order('id').range(from,to).abortSignal(controller.signal),controller.signal);
 Promise.all([
 all(scopeBusinessQuery(db.from('financial_entries').select('id,value,value_paid,category:financial_categories!financial_entries_category_id_fkey(name),order_id,purchase_order_id,notes',{count:'exact'})).eq('type','pagar').eq('lifecycle_status','active').gte('due_date',start).lte('due_date',end)),
 all(db.from('economic_financial_attributions').select('id,financial_entry_id,incident_id',{count:'exact'})),
 all(db.from('production_closing_financial_entries').select('id,financial_entry_id',{count:'exact'})),
 all(db.from('operational_incidents').select('id,status,incident_type,area,title,source_type,source_id,source_item_id,unit,expected_quantity,applied_quantity,pending_quantity,created_at,product:products!operational_incidents_product_id_fkey(name),variant:product_variants!operational_incidents_variant_id_fkey(variant_name)',{count:'exact'}))
 ]).then(([e,a,p,i])=>{if(!controller.signal.aborted)setData({structure:structuralCandidates(e,new Set([...a,...p].map(x=>x.financial_entry_id))),incidents:incidentReview(i as IncidentReviewRow[],a)});}).catch(e=>{if(!controller.signal.aborted)setError(e.message||'Falha na consulta')});
 return()=>controller.abort();
 },[start,end,revision]);
 const subtotal=data?.structure.reduce((s,g)=>s+g.due,0)??0;
 const base=/^\d+(?:[.,]\d{1,2})?$/.test(revenue.trim())?Number(revenue.trim().replace(',','.')):NaN;
 const scenario=data&&data.structure.length?structuralAbsorptionScenario(subtotal,base):null;
 const rows=(data?.incidents.rows??[]).filter(r=>status==='all'||r.status===status).sort((a,b)=>b.created_at.localeCompare(a.created_at)||a.id.localeCompare(b.id));
 const size=20;
 const statusLabel=(v:string)=>v==='open'?'Aberta':v==='resolved'?'Resolvida':v;
 const typeLabel=(v:string)=>v==='material_shortage'?'Falta de material':v==='stock_shortage'?'Falta de estoque':v;
 return <section className="rounded border p-3 space-y-3">
 <div className="flex justify-between"><h3 className="font-semibold">Estrutura e ocorrências econômicas</h3><Button size="sm" variant="outline" onClick={()=>setRevision(r=>r+1)}>Atualizar</Button></div>
 <LossEconomicEvidencePanel incidents={data?.incidents.rows}/>
 <StructuralMonthlyPanel initialMonth={start.slice(0,7)}/>
 <p className="text-xs">Comparativo estrutural por vencimento: {start} a {end}. Não aplica filtros de canal ou conta. Classificação por categoria é provisória; não é rateio nem custo homologado.</p>
 {error&&<p role="alert">{error}</p>}{!data&&!error&&<p role="status">Consultando…</p>}
 {data&&<>
 <div className="space-y-1">{data.structure.map(g=><details key={g.name} className="border rounded p-2"><summary>{g.name} · devido {formatCurrency(g.due)} · pago acumulado {formatCurrency(g.paid)} · {g.ids.length} obrigação(ões)</summary>{g.ids.map(id=><p key={id} className="text-xs break-all">{id}</p>)}</details>)}</div>
 <p>Subtotal candidato: {data.structure.length?formatCurrency(subtotal):'Não identificado'}. Base de vencimento apenas comparativa; não é o pool por competência.</p>
 <div className="rounded border p-3 space-y-2">
 <h4 className="font-medium">Simular absorção pela receita</h4>
 <p className="text-xs text-muted-foreground">Hipótese de planejamento, sem gravação. Usa apenas o subtotal candidato por vencimento, não a despesa integral por competência. Informe uma receita hipotética positiva para o mesmo período, sem separador de milhares. Não é margem, rateio aprovado, custo real nem indicador persistido.</p>
 <label className="text-sm" htmlFor="structural-revenue-scenario">Receita hipotética (R$)</label>
 <Input id="structural-revenue-scenario" inputMode="decimal" value={revenue} onChange={e=>setRevenue(e.target.value)} placeholder="Ex.: 10000,00"/>
 {scenario?<p className="text-sm">Nesta hipótese: <strong>{scenario.perHundred.toLocaleString('pt-BR',{maximumFractionDigits:2})}%</strong> da receita informada, ou {formatCurrency(scenario.perHundred)} por R$ 100 de receita. Não aplicar ao custo de produto automaticamente.</p>:<p className="text-xs">Sem resultado: informe base positiva válida e confira o subtotal candidato.</p>}
 </div>
 <h4 className="font-medium">Ocorrências — todos os períodos</h4>
 <p className="text-sm">{data.incidents.count} ocorrências · {data.incidents.open} abertas · {data.incidents.resolved} resolvidas · {data.incidents.withoutAttribution} sem vínculo de atribuição econômica.</p>
 {data.incidents.groups.map(g=><p key={JSON.stringify([g.type,g.status])} className="text-sm">{typeLabel(g.type)} · {statusLabel(g.status)}: {g.count}</p>)}
 <p className="text-xs text-muted-foreground">A falta de material/estoque não prova perda, e resolução operacional não prova recuperação econômica. Quantidades de unidades diferentes não são somadas. A presença de atribuição não comprova valor válido ou cobertura integral.</p>
 <div className="flex flex-wrap gap-1">{[{id:'open',label:'Abertas'},{id:'resolved',label:'Resolvidas'},{id:'all',label:'Todas'}].map(s=><Button key={s.id} variant={status===s.id?'default':'outline'} size="sm" aria-pressed={status===s.id} onClick={()=>{setStatus(s.id);setPage(0);}}>{s.label}</Button>)}</div>
 {!rows.length&&<p className="text-sm">Nenhuma ocorrência visível neste filtro.</p>}
 <div className="space-y-1">{rows.slice(page*size,(page+1)*size).map(r=><details key={r.id} className="rounded border p-2 text-sm">
 <summary><strong>{r.product?.name||'Produto não identificado'}{r.variant?' · '+r.variant.variant_name:''}</strong> · {typeLabel(r.incident_type)} · {statusLabel(r.status)}</summary>
 <p>{r.title} · {r.area} · {r.created_at}</p>
 <p>Esperada: {r.expected_quantity??'Não registrada'} · aplicada: {r.applied_quantity??'Não registrada'} · pendente: {r.pending_quantity??'Não registrada'} · unidade: {r.unit||'Não registrada'}</p>
 <p>{r.attributionCount? r.attributionCount+' vínculo(s) de atribuição — valor não validado':'Impacto econômico não apurado — sem atribuição vinculada'}</p>
 <p className="text-xs break-all">Origem: {r.source_type||'Não informada'} · {r.source_id||'Sem ID'} · item {r.source_item_id||'Sem ID'}</p>
 <p className="text-xs break-all">Ocorrência: {r.id}</p>
 </details>)}</div>
 {rows.length>size&&<div className="flex justify-between items-center"><Button size="sm" variant="outline" disabled={!page} onClick={()=>setPage(p=>p-1)}>Anterior</Button><span>{page+1} / {Math.ceil(rows.length/size)}</span><Button size="sm" variant="outline" disabled={(page+1)*size>=rows.length} onClick={()=>setPage(p=>p+1)}>Próxima</Button></div>}
 </>}
 </section>;
}
