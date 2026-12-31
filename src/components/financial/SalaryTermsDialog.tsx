import { FinancialDialogContent as DialogContent } from './FinancialDialogContent';
import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Dialog, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { formatCurrency } from '@/lib/utils';
import { moneyCents } from '@/lib/financial/manualMoney';

type Term = {
  contact_id: string; contact_name: string; employee_user_id: string | null; employee_name: string | null;
  revision: number; mode: 'fixed' | 'production'; monthly_amount: number | null;
  effective_from: string | null; currently_effective: boolean;
};
const modality = (t: Term) => t.mode === 'fixed' ? 'Fixo — ' + formatCurrency(Number(t.monthly_amount)) + '/mês' : 'Por produção';
const dateLabel = (d: string | null) => d ? d.split('-').reverse().join('/') : 'Vigência não definida';

export function SalaryTermsDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const [rows, setRows] = useState<Term[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<Term | null>(null);
  const [mode, setMode] = useState<Term['mode']>('production');
  const [monthly, setMonthly] = useState('');
  const [effective, setEffective] = useState('');
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  async function load() {
    setLoading(true); setError('');
    try {
      const { data, error } = await (supabase.rpc as any)('list_financial_salary_terms');
      if (error) throw error;
      setRows((data || []) as Term[]);
    } catch (e: any) {
      setRows([]);
      setError(e?.code === '42501' ? 'Configuração salarial disponível apenas ao administrador.' : 'Não foi possível consultar as definições salariais. Confira a implantação e tente novamente.');
    } finally { setLoading(false); }
  }
  useEffect(() => { if (open) void load(); }, [open]);
  const latest = rows.filter((r, i) => rows.findIndex(t => t.contact_id === r.contact_id) === i);
  const edit = (t: Term) => {
    setEditing(t); setMode(t.mode); setMonthly(t.monthly_amount == null ? '' : String(t.monthly_amount));
    setEffective(t.effective_from || ''); setNotice('');
  };
  const cents = moneyCents(monthly);
  const valid = !!effective && (mode === 'production' || (cents !== null && cents > 0));
  async function save() {
    if (!editing || !valid || saving) return;
    setSaving(true); setNotice('');
    try {
      const { error } = await (supabase.rpc as any)('record_financial_salary_terms', {
        p_contact_id: editing.contact_id, p_expected_revision: editing.revision, p_mode: mode,
        p_monthly_amount: mode === 'fixed' ? cents! / 100 : null, p_effective_from: effective,
      });
      if (error) throw error;
      setEditing(null);
      await load();
      setNotice('Definição registrada. Nenhuma obrigação ou pagamento foi gerado.');
    } catch (e: any) {
      setNotice(e?.message?.includes('salary_terms_revision_changed')
        ? 'Houve uma alteração neste cadastro. Recarregue antes de editar.'
        : 'Não foi possível confirmar o registro. Consulte novamente antes de repetir.');
    } finally { setSaving(false); }
  }
  return <Dialog open={open} onOpenChange={v => { if (!saving) { setEditing(null); setNotice(''); onOpenChange(v); } }}>
    <DialogContent className="max-w-xl">
      <DialogHeader><DialogTitle>Remuneração</DialogTitle><DialogDescription>Definições dos contatos salariais existentes, conectados aos operadores de Produção. Não gera folha, despesa ou pagamento.</DialogDescription></DialogHeader>
      {loading ? <p>Carregando definições...</p> : error ? <div role="alert" className="space-y-2"><p>{error}</p><Button variant="outline" onClick={() => void load()}>Consultar novamente</Button></div> :
      <div className="space-y-2">
        {latest.map(t => {
          const current = rows.find(r => r.contact_id === t.contact_id && r.currently_effective);
          return <div key={t.contact_id} className="rounded-lg border p-3 space-y-1">
            <div className="flex items-start justify-between gap-2"><strong>{t.contact_name}</strong><Button size="sm" variant="outline" disabled={saving} onClick={() => edit(t)}>Editar</Button></div>
            <p className="text-xs text-muted-foreground">{t.employee_name || 'Operador não vinculado'}</p>
            <p className="text-sm">{modality(t)} · {dateLabel(t.effective_from)}</p>
            {!current ? <p className="text-xs text-muted-foreground">Sem vigência confirmada em curso</p> : current.revision !== t.revision ? <p className="text-xs">Em vigor: {modality(current)} desde {dateLabel(current.effective_from)}</p> : <p className="text-xs">Em vigor</p>}
            {rows.filter(r => r.contact_id === t.contact_id).length > 1 && <details className="text-xs text-muted-foreground"><summary>Histórico das definições</summary>{rows.filter(r => r.contact_id === t.contact_id).map(r => <p key={r.revision}>V{r.revision} — {modality(r)} — {dateLabel(r.effective_from)}</p>)}</details>}
          </div>;
        })}
      </div>}
      {editing && <div className="rounded-lg border p-3 space-y-3">
        <strong>{editing.contact_name}</strong>
        <Label>Modalidade</Label>
        <Select value={mode} onValueChange={v => setMode(v as Term['mode'])} disabled={saving}><SelectTrigger><SelectValue/></SelectTrigger><SelectContent><SelectItem value="fixed">Salário fixo</SelectItem><SelectItem value="production">Por produção</SelectItem></SelectContent></Select>
        {mode === 'fixed' && <div><Label htmlFor="salary-monthly">Valor mensal (R$)</Label><Input id="salary-monthly" inputMode="decimal" value={monthly} onChange={e => setMonthly(e.target.value)} disabled={saving}/></div>}
        <div><Label htmlFor="salary-effective">Vigência a partir de</Label><Input id="salary-effective" type="date" value={effective} onChange={e => setEffective(e.target.value)} disabled={saving}/></div>
        <p className="text-xs text-muted-foreground">A divisão quinzenal será definida na apuração. Esta alteração preserva o histórico e não recalcula fechamentos anteriores.</p>
        <div className="flex gap-2"><Button disabled={!valid || saving} onClick={() => void save()}>{saving ? 'Salvando...' : 'Salvar definição'}</Button><Button variant="outline" disabled={saving} onClick={() => setEditing(null)}>Cancelar</Button></div>
      </div>}
      {notice && <p role="status" className="text-sm">{notice} <Button size="sm" variant="ghost" onClick={() => {setEditing(null); void load();}}>Atualizar</Button></p>}
    </DialogContent>
  </Dialog>;
}
