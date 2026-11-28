import {useEffect,useState} from 'react';
import {format} from 'date-fns';
import {supabase} from '@/integrations/supabase/client';
import {Button} from '@/components/ui/button';
import {formatCurrency} from '@/lib/utils';
import {strategicPosition,type PositionAccount,type PositionEntry} from '@/lib/financial/strategicPosition';
export function StrategicPositionPanel({refreshToken}:{refreshToken:unknown}){
 const [revision,setRevision]=useState(0);
 const [report,setReport]=useState<ReturnType<typeof strategicPosition>|null>(null);
 const [error,setError]=useState('');
 const [checked,setChecked]=useState('');
 const [loading,setLoading]=useState(true);
 useEffect(()=>{
  const controller=new AbortController();setReport(null);setError('');setLoading(true);
  async function read<T>(table:string,columns:string,filter:string,value:string):Promise<T[]>{
   const rows:T[]=[];let expected:number|null=null;
   for(let offset=0;;offset+=500){
    const {data,error,count}=await (supabase.from as any)(table).select(columns,{count:'exact'}).eq(filter,value).order('id').range(offset,offset+499).abortSignal(controller.signal);
    if(error||!data||count===null||(expected!==null&&expected!==count))throw Error('Leitura incompleta ou alterada.');
    expected=count;rows.push(...data);
    if(rows.length===count)return rows;
    if(data.length!==500||rows.length>count)throw Error('Leitura incompleta.');
   }
  }
  Promise.all([read<PositionAccount>('financial_accounts','id,type,current_balance,is_active','is_active','true'),read<PositionEntry>('financial_entries','id,type,value,value_paid,due_date','lifecycle_status','active')]).then(([a,e])=>{if(!controller.signal.aborted){setReport(strategicPosition(a,e,format(new Date(),'yyyy-MM-dd')));setChecked(new Date().toLocaleString('pt-BR'));}}).catch(e=>{if(!controller.signal.aborted)setError(e.message||'Falha na consulta.');}).finally(()=>{if(!controller.signal.aborted)setLoading(false);});
  return()=>controller.abort();
 },[revision,refreshToken]);
 return <section className="rounded-lg border p-3 space-y-3"><div className="flex items-center justify-between gap-2"><h3 className="font-semibold">Posição financeira atual</h3><Button variant="outline" size="sm" disabled={loading} onClick={()=>setRevision(r=>r+1)}>Atualizar</Button></div>
 <p className="text-xs text-muted-foreground">Todas as contas e obrigações ativas visíveis, independente do período e filtros do painel. Saldos registrados, não confirmados por extrato.</p>
 {loading&&<p role="status">Consultando posição atual…</p>}{error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
 {report&&<><div className="grid grid-cols-2 lg:grid-cols-4 gap-2">{[{label:'Caixas e bancos',value:report.cash},{label:'A receber — saldo aberto',value:report.receivable},{label:'A pagar — saldo aberto',value:report.payable},{label:'A pagar até hoje',value:report.duePayable},{label:'A receber até hoje',value:report.dueReceivable},{label:'Caixa após pagar vencidos e hoje',value:report.afterDue}].map(x=><div key={x.label} className="rounded border p-2"><p className="text-xs text-muted-foreground">{x.label}</p><strong>{formatCurrency(x.value)}</strong></div>)}</div><p className="text-sm">Cobertura dos compromissos até hoje: {report.coverage===null?'Sem compromissos exigíveis':report.coverage.toFixed(2)+'×'}</p><p className="text-xs text-muted-foreground">Saldo registrado em cartões (fora da disponibilidade): {formatCurrency(report.card)}. Cobertura gerencial, não índice contábil de liquidez. Consulta: {checked}. Não representa patrimônio nem lucro.</p></>}
 </section>;
}
