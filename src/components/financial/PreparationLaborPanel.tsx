import {useEffect,useState} from 'react';
import {useQuery,useQueryClient} from '@tanstack/react-query';
import {Link} from 'react-router-dom';
import {useAuth} from '@/contexts/AuthContext';
import {supabase} from '@/integrations/supabase/client';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {formatCurrency} from '@/lib/utils';
import {financialMonth} from '@/lib/economic-engine/b4Dispatch';
import {salaryCostReference,moneyCents,type SalaryTerm} from '@/lib/economic-engine/b8Monthly';
import {laborReference,validLaborPolicy,type LaborPolicy,type LaborObservation} from '@/lib/economic-engine/preparationLabor';
const db=supabase as any;
const monthNow=()=>new Date().toLocaleDateString('sv-SE',{timeZone:'America/Sao_Paulo'}).slice(0,7);
const money=(c:number|null)=>c===null?'Não apurado':formatCurrency(c/100);
type Rule={id:string;version:string;parameters:LaborPolicy};
async function readMonth(month:string,signal?:AbortSignal){
 const period=financialMonth(month+'-01');if(!period)throw Error('Competência inválida');
 const [obs,terms]=await Promise.all([db.rpc('ope_b3_labor_month',{p_month:period.start}).abortSignal(signal),db.rpc('list_financial_salary_terms').abortSignal(signal)]);
 if(obs.error||terms.error||!obs.data||!Array.isArray(obs.data.rows)||!Array.isArray(terms.data))throw Error('Fontes de preparação e remuneração indisponíveis');
 const rule=obs.data.rule as Rule|null;
 if(rule&&!validLaborPolicy(rule.parameters))throw Error('Política de preparo inválida');
 const forecast=salaryCostReference([],terms.data as SalaryTerm[],period).forecast;
 return {rule,forecast,report:laborReference(rule?.parameters??null,forecast,obs.data.rows as LaborObservation[])};
}
export function PreparationLaborPanel(){
 const {appUser}=useAuth(),manager=appUser?.role?.trim().toLocaleUpperCase('pt-BR')==='ADMINISTRADOR';
 const [month,setMonth]=useState(monthNow),[mode,setMode]=useState<LaborPolicy['mode']>('unset'),[contact,setContact]=useState(''),[hours,setHours]=useState(''),[fee,setFee]=useState(''),[saving,setSaving]=useState(false),[error,setError]=useState(''),[page,setPage]=useState(0);
 const q=useQuery({queryKey:['b3-labor',month],queryFn:({signal})=>readMonth(month,signal),enabled:manager&&/^\d{4}-(0[1-9]|1[0-2])$/.test(month),staleTime:60000});
 const client=useQueryClient(),data=q.data,report=data?.report,currentMonth=monthNow();
 useEffect(()=>{const p=data?.rule?.parameters;setMode(p?.mode??'unset');setContact(p?.mode==='salary'?p.contactId:'');setHours(p?.mode==='salary'?String(p.monthlyMinutes/60):'');setFee(p?.mode==='service'?(p.hourlyCents/100).toFixed(2):'');setError('');setPage(0);},[month,data?.rule?.id]);
 const minutes=Number(hours.replace(',','.'))*60;
 const hourlyCents=moneyCents(fee.trim().replace(',','.'));
 const draft:LaborPolicy=mode==='salary'?{mode,contactId:contact,monthlyMinutes:minutes}:mode==='service'?{mode,hourlyCents:hourlyCents??0}:{mode:'unset'};
 const salaryOptions=data?.forecast.filter(r=>r.cents!==null&&r.cents>0)??[];
 const allowed=validLaborPolicy(draft)&&(draft.mode!=='salary'||salaryOptions.some(r=>r.id===draft.contactId));
 const save=async()=>{
  if(!allowed||saving||month!==currentMonth)return;
  setSaving(true);setError('');
  try{
   const result=await db.rpc('ope_b3_set_labor_policy',{p_mode:draft.mode,p_contact_id:draft.mode==='salary'?draft.contactId:null,p_monthly_minutes:draft.mode==='salary'?draft.monthlyMinutes:null,p_hourly_cents:draft.mode==='service'?draft.hourlyCents:null});
   if(result.error)throw Error(result.error.message);
   await client.invalidateQueries({queryKey:['b3-labor']});
  }catch(e){setError(e instanceof Error?e.message:'Não foi possível salvar.');}finally{setSaving(false);}
 };
 if(!manager)return null;
 return <section className="rounded border p-3 space-y-3 text-sm" aria-label="Mão de obra de preparação">
  <div className="flex items-center justify-between gap-2"><h3 className="font-semibold">B3 · Mão de obra da preparação</h3><Button size="sm" variant="outline" disabled={q.isFetching} onClick={()=>q.refetch()}>Atualizar</Button></div>
  <p className="text-xs text-muted-foreground">Referência por atividade: reaproveita o tempo informado na última observação de cada pedido, inclusive de canais diferentes. Não presume quem executou nem transforma impressão/finalização em tempo trabalhado. A taxa é um parâmetro gerencial, não um pagamento.</p>
  <label className="block">Mês da preparação<Input className="max-w-xs" type="month" value={month} max={currentMonth} onChange={e=>setMonth(e.target.value)}/></label>
  {q.isFetching?<p role="status">Consultando tempos e fonte salarial…</p>:q.isError?<p role="alert" className="text-destructive">Consulta incompleta; custo não apurado.</p>:report&&data?<>
   <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
    <div className="border rounded p-2">Custo/hora · referência<strong className="block">{money(report.rateCents)}</strong></div>
    <div className="border rounded p-2">Tempo medido<strong className="block">{(report.totalSeconds/60).toLocaleString('pt-BR',{maximumFractionDigits:2})} min</strong><span className="text-xs">{report.measured}/{report.rows.length} observações com tempo</span></div>
    <div className="border rounded p-2">Subtotal amostral<strong className="block">{money(report.subtotal)}</strong><span className="text-xs">{report.valued}/{report.rows.length} valorizadas</span></div>
    <div className="border rounded p-2">Média por pedido observado<strong className="block">{money(report.averageCents)}</strong></div>
   </div>
   <p className="text-xs">Política: {data.rule?.version??'Não definida'}. {report.salary?'Fonte salarial: '+report.salary.name+' · '+money(report.salary.cents)+'/mês de previsão. A pessoa é referência de tarifa, não executor presumido.':''} Os valores usam o parâmetro vigente do mês como projeção gerencial, não alteram os registros históricos.</p>
   {report.aboveCapacity&&<p role="alert">Tempo amostral supera a capacidade mensal informada. Rever parâmetro/tempos; não é salário adicional.</p>}
   <p className="text-xs font-medium">Não somar ao B8: enquanto não houver atribuição pessoal comprovada e conciliação da folha, a estrutura salarial permanece preservada. Esta referência não compõe margem realizada.</p>
   <details className="border rounded p-2">
    <summary className="cursor-pointer font-medium">Configurar referência de mão de obra</summary>
    {month!==currentMonth?<p className="py-2">Somente a competência corrente pode ser ajustada; versões anteriores preservadas.</p>:<div className="space-y-2 pt-2">
     <label className="block">Origem do custo<select className="w-full max-w-md border rounded bg-background p-2" value={mode} onChange={e=>setMode(e.target.value as LaborPolicy['mode'])} disabled={saving}><option value="unset">Não definida</option><option value="salary">Salário fixo cadastrado / horas mensais</option><option value="service">Tarifa horária de serviço ou referência estimada</option></select></label>
     {mode==='salary'&&<>
      <label className="block">Remuneração de referência<select className="w-full max-w-md border rounded bg-background p-2" value={contact} onChange={e=>setContact(e.target.value)} disabled={saving}><option value="">Selecione cadastro salarial</option>{salaryOptions.map(r=><option key={r.id} value={r.id}>{r.name} · {money(r.cents)}/mês</option>)}</select></label>
      <label className="block">Horas de trabalho mensais previstas<Input className="max-w-xs" inputMode="decimal" value={hours} onChange={e=>setHours(e.target.value)} disabled={saving} placeholder="Horas, sem separador de milhares"/></label>
      <p className="text-xs">O valor mensal vem do cadastro salarial. Informe a jornada mensal de referência; não apenas horas dedicadas à separação de uma pessoa multifunção.</p>
     </>}
     {mode==='service'&&<label className="block">Tarifa de referência por hora (R$)<Input className="max-w-xs" inputMode="decimal" value={fee} onChange={e=>setFee(e.target.value)} disabled={saving} placeholder="Ex.: 20,00"/></label>}
     {error&&<p role="alert" className="text-destructive">{error}</p>}
     <Button size="sm" disabled={!allowed||saving} onClick={save}>{saving?'Salvando…':'Salvar parâmetro gerencial'}</Button>
    </div>}
   </details>
   <details className="border rounded p-2"><summary className="cursor-pointer font-medium">Referência por pedido ({report.rows.length})</summary>
    {report.rows.length===0?<p>Sem observação de preparação neste mês.</p>:<><div className="overflow-x-auto"><table className="w-full text-left text-xs"><thead><tr><th>Pedido / canal</th><th>Tempo</th><th>Custo ref.</th></tr></thead><tbody>{report.rows.slice(page*20,(page+1)*20).map(r=><tr key={r.id} className="border-t"><td className="py-1"><Link className="underline" to={'/operacoes?tab=orders&orderId='+encodeURIComponent(r.orderId)}>{r.reference}</Link> · {r.channel}</td><td>{r.measured?(r.seconds!/60).toLocaleString('pt-BR',{maximumFractionDigits:2})+' min':'Não medido'}</td><td>{money(r.cents)}</td></tr>)}</tbody></table></div>{report.rows.length>20&&<div className="flex gap-2 items-center"><Button size="sm" variant="outline" disabled={!page} onClick={()=>setPage(v=>v-1)}>Anterior</Button><span>{page+1}/{Math.ceil(report.rows.length/20)}</span><Button size="sm" variant="outline" disabled={(page+1)*20>=report.rows.length} onClick={()=>setPage(v=>v+1)}>Próxima</Button></div>}</>}
   </details>
  </>:null}
 </section>;
}
