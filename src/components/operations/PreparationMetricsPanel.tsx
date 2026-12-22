import {useEffect,useState} from 'react';
import {supabase} from '@/integrations/supabase/client';
import {Button} from '@/components/ui/button';
import {preparationMetrics,type PreparationMetricOrder} from '@/lib/economic-engine/preparationMetrics';
import type {Acquisition} from '@/lib/financial/industrialEvidence';
import {formatCurrency} from '@/lib/utils';
import type {PreparationObservation} from '@/lib/economic-engine/preparationEvidence';
const db=supabase as any;
const fmt=(n:number|null)=>n===null?'Sem amostra':n.toLocaleString('pt-BR',{maximumFractionDigits:3});
export function PreparationMetricsPanel({orders,scopeLabel="Pedidos carregados e filtrados nesta Separação, sem limite de data adicional. Não é um censo da empresa."}:{orders:PreparationMetricOrder[];scopeLabel?:string}){
 const [result,setResult]=useState<ReturnType<typeof preparationMetrics>|null>(null);
 const [loading,setLoading]=useState(false),[error,setError]=useState(''),[refresh,setRefresh]=useState(0);
 const scopeKey=JSON.stringify(orders.map(o=>({id:o.id,channel:o.channel})).sort((a,b)=>a.id.localeCompare(b.id)));
 useEffect(()=>{let alive=true;setResult(null);setError('');setLoading(true);
  (async()=>{try{
   const scope=JSON.parse(scopeKey) as PreparationMetricOrder[];
   const ids=[...new Set(scope.map(o=>o.id))],rows:PreparationObservation[]=[];
   for(let i=0;i<ids.length;i+=50){
    // Stable pagination. Read every revision in this bounded order set; aggregate latest once.
    for(let offset=0;;offset+=200){
     const q=await db.from('order_preparation_observations').select('id,order_id,revision,observed_at,volume_count,preparation_seconds,materials,notes').in('order_id',ids.slice(i,i+50)).order('id').range(offset,offset+199);
     if(q.error)throw q.error;if(!Array.isArray(q.data))throw Error('Resposta incompleta');
     rows.push(...q.data);if(q.data.length<200)break;if(!alive)return;
    }
   }
   const latest=new Map<string,PreparationObservation>();
   for(const row of rows)if(!latest.has(row.order_id)||latest.get(row.order_id)!.revision<row.revision)latest.set(row.order_id,row);
   const products=[...new Set([...latest.values()].flatMap(o=>o.materials.map(m=>m.product_id)))],purchases:Acquisition[]=[];
   for(let i=0;i<products.length;i+=50){
    for(let offset=0;;offset+=200){
     const q=await db.from('purchase_order_items').select('id,product_id,variant_id,unit_price,conversion_factor,stock_unit_label,presentation_snapshot,order:purchase_orders!purchase_order_items_purchase_order_id_fkey(status,billing_status,billed_at)').in('product_id',products.slice(i,i+50)).order('id').range(offset,offset+199);
     if(q.error)throw q.error;if(!Array.isArray(q.data))throw Error('Aquisições incompletas');
     purchases.push(...q.data);if(q.data.length<200)break;if(!alive)return;
    }
   }
   if(alive)setResult(preparationMetrics(scope,rows,purchases));
  }catch(e:any){if(alive)setError(e?.message??'Consulta não concluída');}finally{if(alive)setLoading(false);}})();
  return()=>{alive=false};
 },[scopeKey,refresh]);
 return <section className="rounded-lg border p-3 space-y-3 text-sm">
 <div className="flex justify-between items-center"><h3 className="font-semibold">Métricas amostrais da preparação</h3><Button variant="outline" size="sm" onClick={()=>setRefresh(x=>x+1)} disabled={loading}>Atualizar</Button></div>
 <p className="text-xs text-muted-foreground">Escopo: {scopeLabel} Apenas a última revisão de cada pedido. Tempos positivos medidos; ritmo por hora de preparação medida, não produtividade de toda a jornada ou por funcionário.</p>
 {loading&&<p>Consultando observações…</p>}{error&&<p role="alert" className="text-destructive">Consulta incompleta: {error}</p>}
 {result&&<><div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
 <div><p>Cobertura</p><strong>{result.total.observed}/{result.total.orders} pedidos</strong></div>
 <div><p>Minutos/pedido</p><strong>{fmt(result.total.averageMinutes)}</strong><p className="text-xs">{result.total.timeSamples} amostras</p></div>
 <div><p>Pedidos/hora medida</p><strong>{fmt(result.total.ordersPerMeasuredHour)}</strong></div>
 <div><p>Volumes/pedido</p><strong>{fmt(result.total.averageVolumes)}</strong><p className="text-xs">{result.total.volumeSamples} amostras</p></div></div>
 <p>Referência média dos materiais declarados: <strong>{result.total.averageDeclaredMaterialReference===null?'Sem amostra valorizada':formatCurrency(result.total.averageDeclaredMaterialReference)}</strong> · {result.total.valuedMaterialSamples}/{result.total.materialSamples} observações de materiais com todas as linhas valorizadas. Não é custo completo B3.</p>
 {result.channels.map(c=><div key={c.channel} className="border-t pt-2"><strong>{c.channel}</strong> · {c.observed}/{c.orders} observados · {fmt(c.averageMinutes)} min/pedido · {fmt(c.ordersPerMeasuredHour)} pedidos/hora medida ({c.timeSamples} tempos)</div>)}
 <h4 className="font-semibold">Materiais — consumo nas amostras que declararam uso</h4>
 {!result.materials.length&&<p>Sem amostra de materiais.</p>}
 {result.materials.map(m=><p key={m.key}>{m.block} · {m.label}: {fmt(m.perObservedOrder)} {m.unit}/pedido ({m.samples} amostras); {fmt(m.perPairedVolume)} {m.unit}/volume ({m.pairedSamples} amostras com volumes).</p>)}
 <p className="text-xs text-muted-foreground">Ausência de material na observação não significa consumo zero. Não alterar padrões automaticamente. Fita em rolos permanece na unidade registrada; conversão em cm exige medida validada.</p></>}
 </section>;
}
