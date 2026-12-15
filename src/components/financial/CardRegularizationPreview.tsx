import { scopeBusinessQuery } from '@/lib/financial/businessContext';
import {useEffect,useState,useRef} from 'react';
import {supabase} from '@/integrations/supabase/client';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {buildCardRegularizationPlan,type ExistingObligation,type RegularizationLine} from '@/lib/financial/cardRegularizationPlan';
type Plan=ReturnType<typeof buildCardRegularizationPlan>;
const names={date:'Corrigir vencimento (preservar data de compra)',matched:'Já corresponde',manual_candidate:'Possível lançamento manual existente',review:'Exige conferência de vínculo/identidade',unmatched:'Sem candidato nesta consulta'};
const money=(c:number|null)=>c===null?'Valor inválido':(c/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
export function CardRegularizationPreview({accountId,lines}:{accountId:string;lines:readonly RegularizationLine[]}){
 const [due,setDue]=useState('');const [plan,setPlan]=useState<Plan|null>(null);const [error,setError]=useState('');const [busy,setBusy]=useState(false);const request=useRef(0);
 useEffect(()=>{request.current++;setPlan(null);setError('');setBusy(false);},[accountId,lines,due]);
 const load=async()=>{
  const token=++request.current;setBusy(true);setError('');setPlan(null);
  try{
   buildCardRegularizationPlan(lines,[],accountId,due);
   if(!/^[0-9a-f-]{36}$/i.test(accountId))throw Error('Conta inválida.');
   const values=[...new Set(lines.filter(l=>l.type==='saida'&&l.status==='not_found'&&l.amount!==null&&l.amount>0).map(l=>(l.amount!/100).toFixed(2)))];
   const found:ExistingObligation[]=[];
   for(let i=0;i<values.length;i+=40){
    const {data,error,count}=await scopeBusinessQuery((supabase as any).from('financial_entries').select('id,description,value:value::text,account_id,due_date,category_id,purchase_order_id,order_id,import_hash,import_source,value_paid:value_paid::text,payment_date,is_conciliated,lifecycle_status,type',{count:'exact'})).eq('type','pagar').eq('lifecycle_status','active').is('import_hash',null).is('import_source',null).eq('value_paid',0).is('payment_date',null).in('value',values.slice(i,i+40)).or('account_id.eq.'+accountId+',and(account_id.is.null,purchase_order_id.not.is.null)');
    if(error||count!==(data||[]).length)throw Error('Conferência dos candidatos incompleta.');
    found.push(...((data||[]) as ExistingObligation[]));
   }
   if(token===request.current)setPlan(buildCardRegularizationPlan(lines,found,accountId,due));
  }catch(e){if(token===request.current)setError(e instanceof Error?e.message:'Não foi possível conferir.');}
  finally{if(token===request.current)setBusy(false);}
 };
 return <section className="rounded border p-3 space-y-3">
  <strong>Planejamento da regularização da fatura — somente leitura</strong>
  <p className="text-xs text-muted-foreground">Informe o vencimento confirmado no documento. A conferência não cria, aprova, vincula nem altera lançamentos. Candidatos precisam ser validados no fluxo oficial.</p>
  <div className="flex flex-wrap gap-2"><Input aria-label="Vencimento confirmado da fatura" type="date" value={due} onChange={e=>setDue(e.target.value)} className="w-48"/><Button variant="outline" disabled={!due||busy} onClick={load}>{busy?'Conferindo…':'Conferir regularização'}</Button></div>
  {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
  {plan&&<><p className="text-sm">{plan.length} despesas · {plan.filter(p=>p.kind==='date').length} vencimentos a revisar · {plan.filter(p=>p.kind==='manual_candidate').length} possíveis registros manuais existentes.</p>
    <div className="space-y-2">{plan.filter(p=>p.kind!=='matched').map((p,i)=><div key={p.hash+':'+i} className="border-t pt-2 text-sm">
      <p className="font-medium">{p.description} · {money(p.amount)}</p><p>Origem {p.sourceDate} · {names[p.kind]}</p>
      {p.kind==='date'&&<p>Vencimento atual {p.previousDueDate} → proposto {p.confirmedDueDate}</p>}
      {p.candidates.map(e=><p key={e.id} className="text-xs text-muted-foreground">{e.description} · {e.due_date} · {e.purchase_order_id?'Obrigação de compra':'Lançamento existente'} · {e.id}</p>)}
    </div>)}</div>
  </>}
 </section>;
}
