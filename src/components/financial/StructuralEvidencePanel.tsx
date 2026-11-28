import {useEffect,useState} from 'react';
import {format,startOfMonth,endOfMonth} from 'date-fns';
import {supabase} from '@/integrations/supabase/client';
import {formatCurrency} from '@/lib/utils';
import {Button} from '@/components/ui/button';
import {structuralCandidates,incidentEvidence} from '@/lib/financial/structuralEvidence';
import type {FinancialFilters} from '@/hooks/useFinancial';
export function StructuralEvidencePanel({filters}:{filters:FinancialFilters}){
 const start=format(filters.startDate||startOfMonth(new Date()),'yyyy-MM-dd'),end=format(filters.endDate||endOfMonth(new Date()),'yyyy-MM-dd');
 const [data,setData]=useState<{structure:ReturnType<typeof structuralCandidates>;incidents:ReturnType<typeof incidentEvidence>}|null>(null);
 const [error,setError]=useState('');const [revision,setRevision]=useState(0);
 useEffect(()=>{let cancelled=false;setData(null);setError('');
 async function all(q:any){let rows:any[]=[],expected:number|null=null;for(let i=0;;i+=500){const r=await q.order('id').range(i,i+499);if(r.error||r.count==null||(expected!==null&&r.count!==expected))throw Error('Leitura incompleta ou alterada');expected=r.count;rows.push(...(r.data||[]));if(rows.length===expected)return rows;if(r.data?.length!==500||rows.length>expected!)throw Error('Leitura incompleta');}}
 const db=supabase as any;
 Promise.all([all(db.from('financial_entries').select('id,value,value_paid,category:financial_categories(name),order_id,purchase_order_id,notes',{count:'exact'}).eq('type','pagar').eq('lifecycle_status','active').gte('due_date',start).lte('due_date',end)),all(db.from('economic_financial_attributions').select('id,financial_entry_id,incident_id',{count:'exact'})),all(db.from('production_closing_financial_entries').select('id,financial_entry_id',{count:'exact'})),all(db.from('operational_incidents').select('id,status,incident_type',{count:'exact'}))]).then(([e,a,p,i])=>{if(!cancelled)setData({structure:structuralCandidates(e,new Set([...a,...p].map(x=>x.financial_entry_id))),incidents:incidentEvidence(i,a)});}).catch(e=>{if(!cancelled)setError(e.message||'Falha na consulta')});return()=>{cancelled=true;};
 },[start,end,revision]);
 return <section className="rounded border p-3 space-y-3"><div className="flex justify-between"><h3 className="font-semibold">Estrutura e ocorrências econômicas</h3><Button size="sm" variant="outline" onClick={()=>setRevision(r=>r+1)}>Atualizar</Button></div><p className="text-xs">Candidatos estruturais por vencimento: {start} a {end}. Não aplica filtros de canal ou conta. Classificação por categoria é provisória; não é rateio nem custo homologado.</p>{error&&<p role="alert">{error}</p>}{!data&&!error&&<p>Consultando…</p>}{data&&<><div className="space-y-1">{data.structure.map(g=><details key={g.name} className="border rounded p-2"><summary>{g.name} · devido {formatCurrency(g.due)} · pago acumulado {formatCurrency(g.paid)}</summary>{g.ids.map(id=><p key={id} className="text-xs break-all">{id}</p>)}</details>)}</div><p>Subtotal candidato: {formatCurrency(data.structure.reduce((s,g)=>s+g.due,0))}. Absorção pendente de metodologia aprovada.</p><h4 className="font-medium">Ocorrências — todos os períodos</h4>{data.incidents.groups.map(g=><p key={g.type+g.status} className="text-sm">{g.type} · {g.status}: {g.count}</p>)}<p>{data.incidents.withoutAttribution} de {data.incidents.count} sem atribuição econômica registrada. Não significa perda zero.</p></>}</section>;
}
