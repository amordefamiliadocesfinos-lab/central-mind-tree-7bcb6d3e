import {useState,useEffect} from 'react';
import {useQuery,useQueryClient} from '@tanstack/react-query';
import {Link} from 'react-router-dom';
import {supabase} from '@/integrations/supabase/client';
import {useAuth} from '@/contexts/AuthContext';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {formatCurrency} from '@/lib/utils';
import {readFinancialPages} from '@/lib/financial/readFinancialPages';
import {materialReferenceCoverage,type MaterialConfig,type MaterialLine} from '@/lib/economic-engine/materialReferenceCoverage';
import {PREPARATION_PRINT_ENGINE,PREPARATION_PRINT_RULE,resolvePrintReference,currentPrintDate,type PrintPolicyRow} from '@/lib/economic-engine/presentationDefaults';
import type {Acquisition} from '@/lib/financial/industrialEvidence';

const db=supabase as any;
type Purchase=Acquisition&{order:(NonNullable<Acquisition['order']>&{internal_purchase_number?:string|null})|null};
const queryKey=['ope-b2b3-material-references'];
const money=(n:number)=>n.toLocaleString('pt-BR',{style:'currency',currency:'BRL',minimumFractionDigits:2,maximumFractionDigits:6});
export function MaterialReferenceCostManagementPanel(){
 const {appUser}=useAuth(),client=useQueryClient();
 const admin=appUser?.role?.trim().toLocaleUpperCase('pt-BR')==='ADMINISTRADOR';
 const [draft,setDraft]=useState(''),[saving,setSaving]=useState(false),[error,setError]=useState('');
 const [expanded,setExpanded]=useState(false);
 const q=useQuery({queryKey,queryFn:async({signal})=>{
  const all=<T extends {id:string}>(query:any)=>readFinancialPages<T>((a,b)=>query.order('id').range(a,b).abortSignal(signal),signal);
  const configurations=await all<MaterialConfig>(db.from('economic_cost_configurations').select('id,block,code',{count:'exact'}).eq('is_active',true).in('block',['B2','B3']));
  const lines:MaterialLine[]=[];
  for(let i=0;i<configurations.length;i+=50){
   lines.push(...await all<MaterialLine>(db.from('economic_cost_configuration_components').select('id,configuration_id,component_product_id,component_variant_id,component:products!economic_cost_configuration_component_component_product_id_fkey(id,name,unit,cost,is_active,variation_mode,deleted_at),component_variant:product_variants!economic_cost_configuration_component_component_variant_id_fkey(id,variant_name,unit,cost_override,is_active,product_id)',{count:'exact'}).in('configuration_id',configurations.slice(i,i+50).map(x=>x.id))));
  }
  const ids=[...new Set(lines.map(x=>x.component_product_id))],purchases:Purchase[]=[];
  for(let i=0;i<ids.length;i+=50){
   purchases.push(...await all<Purchase>(db.from('purchase_order_items').select('id,product_id,variant_id,unit_price,conversion_factor,stock_unit_label,presentation_snapshot,order:purchase_orders!purchase_order_items_purchase_order_id_fkey(status,billing_status,billed_at,internal_purchase_number)',{count:'exact'}).in('product_id',ids.slice(i,i+50))));
  }
  const rows=await all<PrintPolicyRow>(db.from('economic_rule_versions').select('id,rule_version,effective_from,effective_to,parameters',{count:'exact'}).eq('engine_key',PREPARATION_PRINT_ENGINE).eq('rule_key',PREPARATION_PRINT_RULE).eq('marketplace','all').eq('status','active'));
  return {configurations:configurations.length,components:lines.length,materials:materialReferenceCoverage(configurations,lines,purchases,new Date().toISOString()),purchases,rate:resolvePrintReference(rows,currentPrintDate())};
 }});
 const rate=q.data?.rate;
 useEffect(()=>{setDraft(rate?String(rate.cents/100).replace('.',','):'');},[rate?.id,rate?.cents]);
 async function setRate(unset=false){
  if(!admin||saving||q.isLoading||q.isError)return;
  setError('');
  const value=draft.trim().replace(',','.'),cents=Math.round(Number(value)*100);
  if(!unset&&(!/^\d+(?:\.\d{1,2})?$/.test(value)||!Number.isSafeInteger(cents)||cents<1||cents>100000000)){setError('Informe o valor estimado em reais, maior que zero, com até duas casas decimais.');return;}
  setSaving(true);
  try{
   const r=await db.rpc('ope_b3_set_print_reference',{p_cents_per_print:unset?null:cents});
   if(r.error)throw r.error;
   await client.invalidateQueries({queryKey});
  }catch(e:any){setError(e?.message??'Não foi possível ajustar a referência.');}
  finally{setSaving(false);}
 }
 return <section className="rounded-xl border bg-card p-4 space-y-3 text-sm">
  <div className="flex items-center justify-between gap-2"><h3 className="font-semibold">B2/B3 · Referências de materiais e impressão</h3><Button variant="outline" size="sm" onClick={()=>void q.refetch()} disabled={q.isFetching||saving}>Atualizar</Button></div>
  <p className="text-xs text-muted-foreground">Compra recebida e faturada com identidade/unidade compatíveis tem prioridade; sem compra válida, o custo cadastral é estimativa. Nenhum valor nesta consulta é custo de lote, baixa ou margem realizada.</p>
  {q.isLoading&&<p>Consultando configurações e compras…</p>}
  {q.isError&&<p role="alert" className="text-destructive">Consulta incompleta. Atualize para tentar novamente.</p>}
  {q.data&&!q.isError&&<>
   <p>{q.data.configurations} configurações ativas · {q.data.components} componentes · {q.data.materials.length} materiais distintos</p>
   <div className="grid grid-cols-3 gap-2">{(['documental','estimativa','pendente'] as const).map(s=><div key={s} className="rounded border p-2"><p className="text-xs">{s==='documental'?'Compra válida':s==='estimativa'?'Estimativa cadastral':'Sem referência'}</p><strong>{q.data!.materials.filter(m=>m.state===s).length}</strong></div>)}</div>
   <Button variant="outline" size="sm" onClick={()=>setExpanded(v=>!v)}>{expanded?'Recolher materiais':'Conferir materiais e fontes'}</Button>
   {expanded&&<div className="overflow-x-auto"><table className="w-full text-left text-xs"><thead><tr>{['Material','Bloco / usos','Referência unitária','Fonte'].map(h=><th key={h} className="p-2">{h}</th>)}</tr></thead><tbody>{q.data.materials.map(m=><tr key={m.key} className="border-t"><td className="p-2">{m.name}</td><td className="p-2">{m.blocks} · {m.uses}</td><td className="p-2 whitespace-nowrap">{m.unitCost===null?'Não apurado':money(m.unitCost)+' / '+m.unit}</td><td className="p-2">{m.state==='documental'?('Compra '+(q.data!.purchases.find(p=>p.id===m.sourceId)?.order?.internal_purchase_number??'recebida e faturada')):m.state==='estimativa'?'Cadastro · estimado':'Sem compra ou estimativa'}</td></tr>)}</tbody></table></div>}
   <div className="flex flex-wrap gap-2"><Button asChild variant="outline" size="sm"><Link to="/operacoes?tab=products">Produtos e custos</Link></Button><Button asChild variant="outline" size="sm"><Link to="/operacoes?tab=purchases">Compras</Link></Button></div>
   <div className="rounded border p-3 space-y-2"><h4 className="font-medium">Impressão de etiqueta de expedição · B3</h4>
    <p>Referência por impressão: <strong>{rate?formatCurrency(rate.cents/100):'Não apurado'}</strong>{rate?' · desde '+rate.effectiveFrom:''}</p>
    <p className="text-xs text-muted-foreground">Uma impressão estimada por pedido com padrão de duas folhas A4. A tinta não é lançada como litros nem confundida com o valor da compra do frasco. Retirada, ausência de padrão ou pedido com observação real não ganham consumo presumido.</p>
    {admin&&<div className="space-y-2"><label className="block">Valor estimado por impressão (R$)<Input aria-label="Valor estimado por impressão (R$)" inputMode="decimal" value={draft} onChange={e=>setDraft(e.target.value)} disabled={saving}/></label><div className="flex flex-wrap gap-2"><Button size="sm" disabled={saving} onClick={()=>void setRate()}>Salvar estimativa</Button><Button size="sm" variant="outline" disabled={saving||!rate} onClick={()=>void setRate(true)}>Deixar não apurado</Button></div></div>}
    {error&&<p role="alert" className="text-destructive">{error}</p>}
   </div>
  </>}
 </section>;
}
