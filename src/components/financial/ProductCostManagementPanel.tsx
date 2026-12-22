import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { readFinancialPages } from '@/lib/financial/readFinancialPages';
import { ProductCostMarginIntelligenceContent } from '@/components/operations/ProductCostMarginIntelligenceDialog';
import { Button } from '@/components/ui/button';

export function ProductCostManagementPanel(){
  const [productId,setProductId]=useState('');
  const [refresh,setRefresh]=useState(0);
  const query=useQuery({
    queryKey:['cost-management-product-catalog'],
    queryFn:({signal})=>readFinancialPages<{id:string;name:string}>((from,to)=>supabase.from('products')
      .select('id,name',{count:'exact'}).eq('is_active',true).is('deleted_at',null)
      .order('id').range(from,to).abortSignal(signal),signal),
  });
  const options=[...(query.data??[])].sort((a,b)=>a.name.localeCompare(b.name,'pt-BR')||a.id.localeCompare(b.id));
  return <section className="rounded border p-3 space-y-3">
    <h3 className="font-semibold">B1 · Custos e margens por produto</h3>
    <p className="text-xs text-muted-foreground">A mesma consulta de Produtos e Estoque. O editor de custos e composição permanece no cadastro original. Margem bruta referencial, não margem líquida realizada.</p>
    {query.isError?<div role="alert" className="text-sm">Catálogo indisponível. <Button size="sm" variant="outline" onClick={()=>query.refetch()}>Tentar novamente</Button></div>:query.isLoading?<p role="status">Consultando produtos…</p>:<>
      <label className="text-sm block max-w-md">Produto ativo
        <select className="block w-full h-10 rounded-md border bg-background px-2" value={productId} onChange={e=>setProductId(e.target.value)}><option value="">Selecione um produto</option>{options.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select>
      </label>
      {productId&&options.some(p=>p.id===productId)&&<><Button variant="outline" size="sm" onClick={()=>setRefresh(x=>x+1)}>Atualizar referências</Button><ProductCostMarginIntelligenceContent key={productId} productId={productId} active refreshToken={refresh}/></>}
    </>}
  </section>;
}
