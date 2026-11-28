import {useEffect,useState} from 'react';
import {supabase} from '@/integrations/supabase/client';
import {formatCurrency} from '@/lib/utils';
import {productionEvidence} from '@/lib/financial/industrialEvidence';
import {Button} from '@/components/ui/button';
export function IndustrialEvidencePanel(){
 const [rows,setRows]=useState<any[]>([]);const [error,setError]=useState('');const [loading,setLoading]=useState(false);
 const load=async()=>{setLoading(true);setError('');setRows([]);try{
 const {data,error}=await (supabase.from as any)('production_facts').select('id,quantity,status,occurred_at,product:products(name),consumptions:production_fact_consumptions(id,quantity_consumed,quantity_applied,adjustment_status),processes:production_fact_process_entries(id,total_value)').eq('status','confirmed').order('occurred_at',{ascending:false}).limit(25);
 if(error)throw error;setRows((data||[]).map((f:any)=>({...f,evidence:productionEvidence(f,f.consumptions||[],f.processes||[])})));
 }catch(e:any){setError(e.message||'Falha na consulta');}finally{setLoading(false);}};
 useEffect(()=>{void load();},[]);
 return <section className="rounded border p-3 space-y-2"><h3 className="font-semibold">Evidências industriais — últimos 25 fatos confirmados</h3><p className="text-xs text-muted-foreground">Mão de obra apontada por fato; não é pagamento nem custo completo. Consumo aplicado não comprova custo de lote. Não soma fechamentos novamente.</p><Button size="sm" variant="outline" disabled={loading} onClick={load}>Atualizar</Button>{loading&&<p>Consultando…</p>}{error&&<p role="alert">{error}</p>}<div className="max-h-80 overflow-auto">{rows.map(r=><div key={r.id} className="border-t py-2 text-sm"><strong>{r.product?.name||r.id}</strong><p>{r.occurred_at} · {r.quantity} unidades</p><p>Mão de obra apontada: {r.evidence?.labor==null?'Não apurada':formatCurrency(r.evidence.labor)} · por unidade: {r.evidence?.laborPerUnit==null?'—':r.evidence.laborPerUnit.toFixed(4)}</p><p>Consumos: {r.evidence?.consumptions??'—'} · pendentes: {r.evidence?.pending??'—'}</p><p className="text-xs break-all">Fato: {r.id}</p></div>)}</div><p className="text-xs">Custo real de materiais, embalagem e fabricação por lote permanece pendente de atribuição de aquisição e consumo. Nenhuma regularização automática.</p></section>;
}
