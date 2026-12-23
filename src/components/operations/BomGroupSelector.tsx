import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
const db = supabase as any;
type Effective = { selection_mode: 'automatic' | 'fixed' | 'explicit'; configured_group_id: string | null; effective_group_id: string | null; eligible_group_ids: string[] };
const AUTO = '__automatic', FIXED = '__fixed';
/** One canonical effective-group view serves the recipe and production writer. */
export function BomGroupSelector({ componentId }: { componentId: string }) {
  const [groups, setGroups] = useState<Array<{id: string; name: string}>>([]);
  const [effective, setEffective] = useState<Effective | null>(null);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const load = async () => {
    const [g, l] = await Promise.all([
      db.from('supply_groups').select('id,name').eq('is_active', true).order('name'),
      db.from('effective_bom_supply_groups').select('selection_mode,configured_group_id,effective_group_id,eligible_group_ids').eq('bom_component_id', componentId).single(),
    ]);
    if (g.error || l.error) throw Error(g.error?.message || l.error?.message);
    return { groups: g.data ?? [], effective: l.data as Effective };
  };
  useEffect(() => {
    let active = true;
    setEffective(null); setStatus('');
    void load().then(r => { if (active) { setGroups(r.groups); setEffective(r.effective); } })
      .catch(() => { if (active) setStatus('Vínculo ainda não disponível; nenhum grupo foi alterado.'); });
    return () => { active = false; };
  }, [componentId]);
  const save = async (value: string) => {
    setBusy(true);setStatus('');
    try {
      const result = value === AUTO
        ? await db.from('bom_supply_group_links').delete().eq('bom_component_id', componentId)
        : await db.from('bom_supply_group_links').upsert({ bom_component_id: componentId, supply_group_id: value === FIXED ? null : value }, { onConflict: 'bom_component_id' });
      if (result.error) throw Error(result.error.message);
      const r = await load();setGroups(r.groups);setEffective(r.effective);setStatus('Grupo salvo');
    } catch (e) { setStatus(e instanceof Error ? e.message : 'Erro ao salvar'); }
    finally { setBusy(false); }
  };
  const value = effective?.selection_mode === 'explicit' ? effective.configured_group_id! : effective?.selection_mode === 'fixed' ? FIXED : AUTO;
  const label = groups.find(g => g.id === effective?.effective_group_id)?.name;
  const eligible = groups.filter(g => effective?.eligible_group_ids.includes(g.id));
  return <div className="space-y-1">
    <select aria-label="Grupo canônico da linha BOM" className="max-w-[230px] rounded border bg-background p-1 text-xs"
      value={value} disabled={!effective || busy} onChange={e => void save(e.target.value)}>
      <option value={AUTO}>Automático pelo grupo funcional</option>
      <option value={FIXED}>Insumo fixo (sem substituição)</option>
      {effective?.selection_mode === 'explicit' && !eligible.some(g => g.id === value) && <option value={value}>Grupo anterior indisponível</option>}
      {eligible.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}
    </select>
    {effective && <span className="block text-xs text-muted-foreground">{label ? 'Grupo efetivo: '+label : effective.selection_mode==='fixed' ? 'Insumo fixo' : effective.eligible_group_ids.length > 1 ? 'Escolha o grupo correto; até lá, usa a receita padrão.' : 'Sem grupo elegível; usa a receita padrão.'}</span>}
    {status && <span role="status" className="block text-xs text-muted-foreground">{status}</span>}
  </div>;
}
