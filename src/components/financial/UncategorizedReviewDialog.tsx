import { scopeBusinessQuery } from '@/lib/financial/businessContext';
import { useEffect, useState, useRef } from 'react';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { FinancialCategory } from '@/hooks/useFinancial';
import { supabase } from '@/integrations/supabase/client';
import { formatCurrency } from '@/lib/utils';
import { toast } from 'sonner';
import { reviewCategoryOrigin } from '@/lib/financial/categorySuggestion';

interface Props { open: boolean; onOpenChange: (open: boolean) => void; categories: FinancialCategory[]; onChanged?: () => void; }
interface ReviewEntry { id: string; description: string; value: number; due_date: string; type: 'pagar' | 'receber'; import_file_name?: string | null; import_source?: string | null; purchase_order_id?: string | null; order_id?: string | null; notes?: string | null; sales_channel?: string | null; marketplace_account?: string | null; order?: { channel: string; channel_account_id: string | null; status: string; operational_status: string | null; deleted_at: string | null } | null; purchase?: {status:string|null}|null; }

export function UncategorizedReviewDialog({ open, onOpenChange, categories, onChanged }: Props) {
  const [entries, setEntries] = useState<ReviewEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [total, setTotal] = useState(0);
  const [scope, setScope] = useState('all');
  const [saving, setSaving] = useState<string | null>(null);
  const busy = useRef(false);
  const [selected, setSelected] = useState<string[]>([]);
  const load = async () => {
    setLoading(true); setFailed(false); setSelected([]);
    const { data, error, count } = await scopeBusinessQuery(supabase.from('financial_entries')
      .select('id,description,value,due_date,type,import_file_name,import_source,purchase_order_id,order_id,notes,sales_channel,marketplace_account,order:orders!financial_entries_order_id_fkey(channel,channel_account_id,status,operational_status,deleted_at),purchase:purchase_orders!financial_entries_purchase_order_id_fkey(status)', { count: 'exact' }))
      .eq('lifecycle_status','active').is('category_id', null)
      .order('due_date', { ascending: false }).order('id').limit(300);
    if (error) { setFailed(true); setEntries([]); setTotal(0); toast.error('Erro ao carregar lançamentos sem categoria'); }
    else { setEntries((data as unknown as ReviewEntry[]) || []); setTotal(count ?? data?.length ?? 0); }
    setLoading(false);
  };
  useEffect(() => { if (open) load(); }, [open]);
  const originReview=(entry:ReviewEntry)=>reviewCategoryOrigin(entry,categories);
  const batchSuggestion=(entry:ReviewEntry)=>{const review=originReview(entry);return review.state==='linked'?review.suggestion:null;};
  const visible=entries.filter(e=>scope==='all'||(scope==='imported'?Boolean(e.import_source):scope==='suggested'?Boolean(originReview(e).suggestion):originReview(e).state===scope));
  const eligible = visible.flatMap(entry => {
    const suggestion = batchSuggestion(entry);
    return suggestion ? [{entry,suggestion}] : [];
  });
  const chosen = eligible.filter(item => selected.includes(item.entry.id));
  const groups = chosen.reduce<Record<string,{name:string;count:number}>>((acc,{suggestion}) => {
    const group = acc[suggestion.id] ?? {name:suggestion.name,count:0};
    group.count++; acc[suggestion.id] = group; return acc;
  },{});
  const saveCategory = async (entry: ReviewEntry, categoryId: string) => {
    if (!categories.some(c => c.id === categoryId && c.is_active && (c.type === entry.type || c.type === 'ambos'))) return false;
    const original=originReview(entry);
    if(original.state==='review')return false;
    // Re-read authoritative linked origin immediately before updating. This is a
    // legacy row update, not an atomic cross-table writer.
    let fresh={...entry};
    if(entry.purchase_order_id){
      const {data,error}=await supabase.from('purchase_orders').select('status').eq('id',entry.purchase_order_id).maybeSingle();
      if(error||!data)return false;
      fresh={...fresh,purchase:data};
    }
    if(entry.order_id){
      const {data,error}=await supabase.from('orders').select('channel,channel_account_id,status,operational_status,deleted_at').eq('id',entry.order_id).maybeSingle();
      if(error||!data)return false;
      fresh={...fresh,order:data as ReviewEntry['order']};
    }
    const current=originReview(fresh);
    if(current.state==='review'||current.state!==original.state||current.suggestion?.id!==original.suggestion?.id)return false;
    const {data:category,error:categoryError}=await scopeBusinessQuery(supabase.from('financial_categories').select('id,type,is_active')).eq('id',categoryId).maybeSingle();
    if(categoryError||!category?.is_active||![entry.type,'ambos'].includes(category.type))return false;
    let query = scopeBusinessQuery(supabase.from('financial_entries').update({ category_id: categoryId }))
      .eq('id',entry.id).eq('type',entry.type).eq('lifecycle_status','active').is('category_id',null);
    // Compare the observed origin fields; never overwrite a categorized or changed row.
    for (const field of ['purchase_order_id','order_id','notes','sales_channel','marketplace_account'] as const) {
      const value = entry[field];
      query = value == null ? query.is(field,null) : query.eq(field,value);
    }
    const {data,error} = await query.select('id,category_id').maybeSingle();
    return !error && data?.id === entry.id && data.category_id === categoryId;
  };
  const categorize = async (entry: ReviewEntry, categoryId: string) => {
    if (busy.current || loading || failed) return;
    busy.current = true; setSaving(entry.id);
    try {
      if (!await saveCategory(entry,categoryId)) {
        toast.error('Categoria não confirmada. Atualizando a revisão.'); await load(); return;
      }
      setEntries(current => current.filter(item => item.id !== entry.id));
      setSelected(current => current.filter(id => id !== entry.id));
      setTotal(current => Math.max(0,current-1));
      onChanged?.();
    } catch {
      toast.error('Resultado da gravação não confirmado. Atualizando a revisão.'); await load();
    } finally { busy.current = false; setSaving(null); }
  };
  const confirmBatch = async () => {
    if (busy.current || loading || failed || !chosen.length) return;
    busy.current = true; setSaving('batch');
    const accepted = new Set<string>();
    try {
      // Existing row-level update, bounded concurrency and no automatic retries.
      for (let index=0;index<chosen.length;index+=4) {
        const results = await Promise.allSettled(chosen.slice(index,index+4).map(async ({entry,suggestion}) =>
          ({id:entry.id,confirmed:await saveCategory(entry,suggestion.id)})));
        for (const result of results) if (result.status === 'fulfilled' && result.value.confirmed) accepted.add(result.value.id);
      }
      if (accepted.size === chosen.length) toast.success(accepted.size+' categorias confirmadas.');
      else toast.warning(accepted.size+' confirmadas; '+(chosen.length-accepted.size)+' sem confirmação. Revise a lista atualizada.');
      setSelected([]);
      await load();
      onChanged?.();
    } finally { busy.current = false; setSaving(null); }
  };
  return <Dialog open={open} onOpenChange={value => { if (!busy.current) onOpenChange(value); }}><DialogContent className="max-w-3xl max-h-[85vh] overflow-y-auto">
    <DialogHeader><DialogTitle>Revisar lançamentos sem categoria</DialogTitle><DialogDescription>Sugestões por origem vinculada. Confira cada categoria antes de confirmar. Nenhuma classificação é gravada automaticamente.</DialogDescription></DialogHeader>
    <div className="flex flex-wrap items-center gap-2"><Badge variant="secondary">{loading ? 'Carregando' : failed ? 'Consulta indisponível' : total + ' pendentes'}</Badge>
      <Select value={scope} disabled={!!saving} onValueChange={value => {setScope(value);setSelected([]);}}><SelectTrigger className="w-[190px]"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">Todos</SelectItem><SelectItem value="suggested">Com sugestão</SelectItem><SelectItem value="imported">Importados</SelectItem><SelectItem value="linked">Origem vinculada</SelectItem><SelectItem value="individual">Revisão individual</SelectItem><SelectItem value="review">Integridade pendente</SelectItem></SelectContent></Select>
      <Button size="sm" variant="outline" disabled={loading || !!saving} onClick={load}>Atualizar</Button>
    </div>
    {!loading&&!failed&&<p className="text-xs text-muted-foreground">Neste recorte: {entries.filter(e=>originReview(e).state==='linked').length} com origem vinculada · {entries.filter(e=>originReview(e).state==='individual').length} revisão individual · {entries.filter(e=>originReview(e).state==='review').length} integridade pendente.</p>}
    {total > entries.length && !loading && <p className="text-xs text-muted-foreground">Exibindo até 300 registros. Atualize após revisar para carregar os próximos.</p>}
    {!loading && !failed && eligible.length > 0 && <section className="rounded-lg border p-3 space-y-2" aria-label="Classificação assistida em lote">
      <p className="text-sm font-medium">{eligible.length} sugestões de origem vinculada neste filtro</p>
      <p className="text-xs text-muted-foreground">Selecione e confira as linhas. Somente a categoria será alterada; nenhum pagamento ou movimento será criado.</p>
      <div className="flex flex-wrap gap-2"><Button size="sm" variant="outline" disabled={!!saving} onClick={()=>setSelected(eligible.map(item=>item.entry.id))}>Selecionar sugestões visíveis</Button><Button size="sm" variant="ghost" disabled={!!saving||!chosen.length} onClick={()=>setSelected([])}>Limpar seleção</Button></div>
      {chosen.length>0&&<div className="space-y-2"><p className="text-sm">{Object.values(groups).map(g=>g.name+": "+g.count).join(" · ")}</p><Button size="sm" disabled={!!saving} onClick={confirmBatch}>{saving==='batch'?'Confirmando…':'Confirmar '+chosen.length+' categorias selecionadas'}</Button></div>}
    </section>}
    <div className="space-y-2">{!loading && !failed && visible.map(entry => {
      const review=originReview(entry),suggestion=review.suggestion;
      return <div key={entry.id} className="grid gap-2 rounded-lg border p-3 sm:grid-cols-[1fr_auto_220px] sm:items-center">
        <div><div className="flex items-center gap-2">{batchSuggestion(entry)&&<Checkbox aria-label={'Selecionar sugestão para '+entry.description} checked={selected.includes(entry.id)} disabled={!!saving} onCheckedChange={checked=>setSelected(current=>checked===true?[...new Set([...current,entry.id])]:current.filter(id=>id!==entry.id))}/>}<p className="font-medium">{entry.description}</p></div><p className="text-xs text-muted-foreground">{entry.due_date} · {entry.type === 'pagar' ? 'A pagar' : 'A receber'}{entry.import_source ? ' · Importado' : ''}</p><p className="text-xs text-muted-foreground">{review.reason}</p>{suggestion && <p className="text-xs text-muted-foreground">Sugestão: {suggestion.name} — {suggestion.reason}</p>}</div>
        <span className="font-medium">{formatCurrency(Number(entry.value))}</span>
        <div className="space-y-1">
          {suggestion && <Button variant="outline" size="sm" className="w-full" disabled={!!saving} onClick={() => categorize(entry,suggestion.id)}>Confirmar sugestão</Button>}
          <Select disabled={!!saving||review.state==='review'} onValueChange={value => categorize(entry,value)}><SelectTrigger><SelectValue placeholder="Escolher categoria" /></SelectTrigger><SelectContent>{categories.filter(category => category.is_active && (category.type === entry.type || category.type === 'ambos')).map(category => <SelectItem key={category.id} value={category.id}>{category.name}</SelectItem>)}</SelectContent></Select>
        </div>
      </div>;
    })}</div>
    {!loading && !failed && visible.length === 0 && <p className="py-8 text-center text-muted-foreground">{total === 0 ? 'Nenhum lançamento ativo sem categoria.' : 'Nenhum registro neste filtro entre os carregados.'}</p>}
    {failed && <p role="alert" className="text-sm text-destructive">Não foi possível consultar os lançamentos. Tente atualizar.</p>}
    <div className="flex justify-end"><Button variant="outline" disabled={!!saving} onClick={() => onOpenChange(false)}>Fechar</Button></div>
  </DialogContent></Dialog>;
}
