import { useMemo } from 'react';
import { Link2 } from 'lucide-react';
import type { FinancialEntry } from '@/hooks/useFinancial';
import { allContacts, contactChoices, type LedgerFocus } from '@/lib/financial/ledgerFocus';
import { Button } from '@/components/ui/button';

interface Props {
  type: 'pagar' | 'receber';
  entries: FinancialEntry[];
  value: LedgerFocus;
  onChange: (focus: LedgerFocus) => void;
}

export function LedgerFocusBar({ type, entries, value, onChange }: Props) {
  const choices = useMemo(() => contactChoices(entries), [entries]);
  const payable = type === 'pagar';
  return <div className="flex min-w-0 flex-wrap items-center gap-2">
    <select aria-label={payable ? 'Fornecedor' : 'Cliente'} value={value.contact}
      className="h-10 min-w-0 max-w-full flex-1 truncate rounded-md border bg-background px-2 text-sm md:max-w-xs"
      onChange={e => onChange({ ...value, contact: e.target.value })}>
      <option value="">{payable ? 'Todos os fornecedores' : 'Todos os clientes'}</option>
      {value.contact && !choices.some(c => c.id === value.contact) &&
        <option value={value.contact}>Contato fora dos filtros</option>}
      {choices.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}
    </select>
    <Button type="button" className="min-h-10 px-2 text-xs" variant={value.linked ? 'default' : 'outline'}
      aria-pressed={value.linked} onClick={() => onChange({ ...value, linked: !value.linked })}>
      <Link2 className="h-4 w-4" />{payable ? 'Com compra' : 'Com pedido'}
    </Button>
    {(value.linked || value.contact) && <Button type="button" variant="link" size="sm"
      onClick={() => onChange(allContacts)}>Limpar vínculo</Button>}
  </div>;
}
