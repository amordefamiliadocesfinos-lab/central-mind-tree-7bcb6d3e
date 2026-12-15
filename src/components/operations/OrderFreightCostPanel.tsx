import { scopeBusinessQuery } from '@/lib/financial/businessContext';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { commercialCashAccounts, commercialAccountLabel, type CommercialAccount } from '@/lib/financial/commercialAccounts';
import { ORDER_LOGISTICS_EXPENSE_MARKER, upsertOrderLogisticsExpense, type OrderLogisticsExpenseStatus } from '@/lib/financial/orderLogisticsExpense';
import { FreightMarginSummary } from './FreightMarginSummary';
import type { Order } from '@/hooks/useOrders';

type Expense = { id: string; value: number; value_paid: number | null; due_date: string; account_id: string | null; is_conciliated: boolean | null; lifecycle_status: string };

export function OrderFreightCostPanel({ order }: { order: Order }) {
  const [expense, setExpense] = useState<Expense | null>(null);
  const [accounts, setAccounts] = useState<CommercialAccount[]>([]);
  const [amount, setAmount] = useState('');
  const [status, setStatus] = useState<OrderLogisticsExpenseStatus>('pendente');
  const [accountId, setAccountId] = useState('');
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const [saving, setSaving] = useState(false);
  const inFlight = useRef(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    void (async () => {
      try {
        const [costResult, accountResult] = await Promise.all([
          scopeBusinessQuery(supabase.from('financial_entries').select('id,value,value_paid,due_date,account_id,is_conciliated,lifecycle_status'))
            .eq('order_id', order.id).eq('type', 'pagar').ilike('notes', '%' + ORDER_LOGISTICS_EXPENSE_MARKER + '%'),
          scopeBusinessQuery(supabase.from('financial_accounts').select('id,name,type')).eq('is_active', true).order('name'),
        ]);
        if (costResult.error) throw costResult.error;
        if (accountResult.error) throw accountResult.error;
        if ((costResult.data || []).length > 1) throw new Error('Mais de um custo logístico vinculado. Confira no Financeiro.');
        if (!active) return;
        const existing = (costResult.data?.[0] ?? null) as Expense | null;
        setExpense(existing);
        setAccounts(commercialCashAccounts(accountResult.data || []));
        setAmount(existing ? String(existing.value) : '');
        setStatus('pendente');
        setAccountId(existing?.account_id ?? '');
        setDate(existing?.due_date ?? new Date().toISOString().slice(0, 10));
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : 'Não foi possível consultar o custo logístico.');
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, [order.id, revision]);

  const charged = Number(order.shipping_amount ?? 0);
  const protectedExpense = Boolean(expense && (expense.lifecycle_status !== 'active' || expense.is_conciliated || Number(expense.value_paid || 0) > 0));
  const proposedCost = amount.trim() && Number.isFinite(Number(amount)) && Number(amount) > 0 ? Number(amount) : null;
  const valid = proposedCost != null && Math.abs(proposedCost * 100 - Math.round(proposedCost * 100)) < 0.000001 &&
    Boolean(date) && (status !== 'pago' || accounts.some(a => a.id === accountId));

  const saveCost = async () => {
    if (loading || error || protectedExpense || !valid || proposedCost == null || inFlight.current) return;
    inFlight.current = true;
    setSaving(true);
    try {
      await upsertOrderLogisticsExpense({
        orderId: order.id, orderNumber: order.order_number,
        amount: proposedCost, status,
        accountId: status === 'pago' ? accountId : null,
        paymentDate: status === 'pago' ? date : null,
        dueDate: status === 'pendente' ? date : null,
      });
      toast.success('Custo logístico registrado. Valor da venda preservado.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Não foi possível registrar o custo. Confira antes de repetir.');
    } finally {
      setLoading(true);
      setRevision(n => n + 1);
      inFlight.current = false;
      setSaving(false);
    }
  };

  return (
    <section className="space-y-3 rounded-lg border p-3">
      <h3 className="font-semibold">Frete e margem logística</h3>
      <p className="text-xs text-muted-foreground">Registre o custo efetivo da etiqueta mesmo após o cliente pagar. Este controle é independente da edição comercial do pedido.</p>
      {loading ? <p className="text-sm text-muted-foreground">Consultando custo vinculado...</p> :
        error ? <div className="space-y-2"><p role="alert" className="text-sm text-destructive">{error}</p><Button variant="outline" size="sm" onClick={() => setRevision(n => n + 1)}>Consultar novamente</Button></div> :
        <>
          <FreightMarginSummary charged={charged} cost={expense?.lifecycle_status === 'active' ? Number(expense.value) : null} />
          {protectedExpense ? <p className="text-xs text-muted-foreground">
            {expense?.lifecycle_status !== 'active' ? 'Despesa cancelada: confira o histórico no Financeiro.' : 'Despesa já paga, parcialmente paga ou conciliada. O histórico está preservado; eventuais retificações devem ser feitas no Financeiro.'}
          </p> :
            <>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div><Label>Custo efetivo da etiqueta (R$)</Label><Input type="number" min="0.01" step="0.01" value={amount} placeholder="Informe o custo real" onChange={e => setAmount(e.target.value)} disabled={saving} /></div>
                <div><Label>Situação do custo</Label><Select value={status} onValueChange={v => setStatus(v as OrderLogisticsExpenseStatus)} disabled={saving}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="pendente">A pagar</SelectItem><SelectItem value="pago">Já pago</SelectItem></SelectContent></Select></div>
                {status === 'pago' && <div><Label>Conta que pagou o frete</Label><Select value={accountId} onValueChange={setAccountId} disabled={saving}><SelectTrigger><SelectValue placeholder="Selecione" /></SelectTrigger><SelectContent>{accounts.map(a => <SelectItem key={a.id} value={a.id}>{commercialAccountLabel(a)}</SelectItem>)}</SelectContent></Select></div>}
                <div><Label>{status === 'pago' ? 'Data real do pagamento' : 'Vencimento'}</Label><Input type="date" value={date} onChange={e => setDate(e.target.value)} disabled={saving} /></div>
              </div>
              {proposedCost != null && proposedCost !== (expense ? Number(expense.value) : null) && <div><p className="mb-1 text-xs font-medium">Prévia do novo custo</p><FreightMarginSummary charged={charged} cost={proposedCost} /></div>}
              <Button type="button" variant="outline" onClick={() => void saveCost()} disabled={!valid || saving || loading}>{saving ? 'Registrando...' : 'Salvar somente custo do frete'}</Button>
            </>}
        </>}
    </section>
  );
}
