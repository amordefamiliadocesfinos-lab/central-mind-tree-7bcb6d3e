import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
const db = supabase as any;
/** Vínculo canônico por linha de BOM. Não altera componente padrão. */
export function BomGroupSelector({ componentId }: { componentId: string }) {
  const [groups, setGroups] = useState<Array<{id: string; name: string}>>([]);
  const [groupId, setGroupId] = useState('');
  const [status, setStatus] = useState('');
  useEffect(() => {
    let active = true;
    void Promise.all([
      db.from('supply_groups').select('id,name').eq('is_active', true).order('name'),
      db.from('bom_supply_group_links').select('supply_group_id').eq('bom_component_id', componentId).maybeSingle(),
    ]).then(([g, l]) => {
      if (!active) return;
      if (g.error || l.error) { setStatus('Vínculo ainda não disponível'); return; }
      setGroups(g.data ?? []); setGroupId(l.data?.supply_group_id ?? '');
    });
    return () => { active = false; };
  }, [componentId]);
  const save = async (value: string) => {
    setStatus('');
    const result = value
      ? await db.from('bom_supply_group_links').upsert({ bom_component_id: componentId, supply_group_id: value }, { onConflict: 'bom_component_id' })
      : await db.from('bom_supply_group_links').delete().eq('bom_component_id', componentId);
    if (result.error) { setStatus(result.error.message); return; }
    setGroupId(value); setStatus('Grupo salvo');
  };
  return <div className="space-y-1">
    <select aria-label="Grupo canônico da linha BOM" className="max-w-[230px] rounded border bg-background p-1 text-xs"
      value={groupId} onChange={e => void save(e.target.value)}>
      <option value="">Sem substituições</option>
      {groups.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}
    </select>
    {status && <span className="block text-xs text-muted-foreground">{status}</span>}
  </div>;
}
