import { scopeBusinessQuery, businessFinancialRow } from './businessContext';
import { supabase } from '@/integrations/supabase/client';

const LOGISTICS_MARKER = 'FIN-F17:order-logistics';
const CANONICAL_CATEGORY = 'Fretes / Logística';

export type OrderLogisticsExpenseStatus = 'pago' | 'pendente';

export interface OrderLogisticsExpenseInput {
  orderId: string;
  orderNumber?: string | null;
  amount: number;
  status: OrderLogisticsExpenseStatus;
  accountId?: string | null;
  paymentDate?: string | null;
  dueDate?: string | null;
  providerLabel?: string | null;
}

async function ensureLogisticsCategory() {
  const { data: existing, error } = await scopeBusinessQuery(supabase
    .from('financial_categories')
    .select('id,name,type'))
    .eq('is_active', true)
    .in('type', ['pagar', 'ambos'])
    .order('name');

  if (error) throw error;

  const aliases = new Set([
    'fretes / logística',
    'fretes/logística',
    'fretes',
    'logística',
    'logistica',
    'transporte',
  ]);

  const match = (existing || []).find((category) =>
    aliases.has(String(category.name || '').trim().toLocaleLowerCase('pt-BR')),
  );
  if (match) return match.id;

  const { data: created, error: createError } = await supabase
    .from('financial_categories')
    .insert(businessFinancialRow({
      name: CANONICAL_CATEGORY,
      type: 'pagar',
      is_active: true,
      color: '#f97316',
    }))
    .select('id')
    .single();

  if (createError) throw createError;
  return created.id;
}

export async function upsertOrderLogisticsExpense(input: OrderLogisticsExpenseInput) {
  const amount = Number(input.amount || 0);
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error('Informe um custo de frete maior que zero.');
  }
  if (input.status === 'pago' && !input.accountId) {
    throw new Error('Selecione a conta que pagou o frete.');
  }

  if (Math.abs(amount * 100 - Math.round(amount * 100)) > 0.000001) throw new Error('Informe o custo logístico em centavos.');
  if (input.status === 'pago') {
    const {data: account,error} = await scopeBusinessQuery(supabase.from('financial_accounts').select('id')).eq('id',input.accountId!).eq('is_active',true).in('type',['banco','caixa']).maybeSingle();
    if(error || !account) throw new Error('Selecione uma conta bancária ou caixa ativo. Compra de frete no cartão deve ser registrada como despesa de cartão, sem baixa de caixa.');
  }
  const categoryId = await ensureLogisticsCategory();
  const today = new Date().toISOString().slice(0, 10);
  const dueDate = input.status === 'pago'
    ? (input.paymentDate || today)
    : (input.dueDate || today);
  const provider = input.providerLabel?.trim();
  const description = `Frete Pedido ${input.orderNumber || input.orderId.slice(0, 8)}${provider ? ` — ${provider}` : ''}`;
  const notes = `${LOGISTICS_MARKER} · custo logístico real vinculado ao Pedido`;

  const { data: existing, error: existingError } = await scopeBusinessQuery(supabase
    .from('financial_entries')
    .select('id,value,value_paid,account_id,payment_date,lifecycle_status,is_conciliated'))
    .eq('order_id', input.orderId)
    .eq('type', 'pagar')
    .ilike('notes', `%${LOGISTICS_MARKER}%`)
    .order('created_at', { ascending: true })
    .maybeSingle();

  if (existingError) throw existingError;

  let entryId = existing?.id as string | undefined;

  if (existing) {
    if(existing.lifecycle_status !== 'active') throw new Error('Despesa logística cancelada: confira o histórico antes de registrar novamente.');
    if(existing.is_conciliated) throw new Error('Despesa logística conciliada: preserve o histórico.');
    if(Number(existing.value_paid)>0 && Number(existing.value_paid)<Number(existing.value)) throw new Error('Despesa com baixa parcial: conclua pelo Financeiro.');
    if (Number(existing.value_paid || 0) > 0 && Math.abs(Number(existing.value) - amount) > 0.005) {
      throw new Error('O custo logístico deste Pedido já possui pagamento e não pode ter o valor alterado automaticamente.');
    }

    if (Number(existing.value_paid || 0) === 0) {
      const { error: updateError } = await scopeBusinessQuery(supabase
        .from('financial_entries')
        .update({
          description,
          value: amount,
          due_date: dueDate,
          original_due_date: dueDate,
          competence_date: dueDate,
          category_id: categoryId,
          account_id: input.status === 'pago' ? input.accountId : null,
          notes,
          updated_at: new Date().toISOString(),
        } as any))
        .eq('id', existing.id).eq('value_paid',0).eq('lifecycle_status','active').eq('is_conciliated',false).select('id').single();
      if (updateError) throw updateError;
    }
  } else {
    const { data: created, error: createError } = await supabase
      .from('financial_entries')
      .insert(businessFinancialRow({
        type: 'pagar',
        description,
        value: amount,
        due_date: dueDate,
        original_due_date: dueDate,
        competence_date: dueDate,
        order_id: input.orderId,
        category_id: categoryId,
        account_id: input.status === 'pago' ? input.accountId : null,
        notes,
      } as any))
      .select('id')
      .single();

    if (createError) throw createError;
    entryId = created.id;
  }

  if (!entryId || input.status !== 'pago') {
    return { entryId, movementCreated: false };
  }

  const { data: movement, error: movementLookupError } = await scopeBusinessQuery(supabase
    .from('financial_movements')
    .select('id,value,account_id,movement_date'))
    .eq('entry_id', entryId)
    .limit(1)
    .maybeSingle();

  if (movementLookupError) throw movementLookupError;
  if (movement) {
    if(Number(movement.value)!==amount || movement.account_id!==input.accountId || movement.movement_date!==(input.paymentDate||today)) throw new Error('Pagamento logístico existente diverge dos dados informados. Confira no Financeiro.');
    return { entryId, movementCreated: false };
  }
  if(existing && Number(existing.value_paid)>0) throw new Error('Saldo pago sem movimento correspondente. Confira no Financeiro.');

  const { error: movementError } = await supabase
    .from('financial_movements')
    .insert(businessFinancialRow({
      entry_id: entryId,
      account_id: input.accountId,
      value: amount,
      movement_date: input.paymentDate || today,
      notes: `${LOGISTICS_MARKER} · pagamento do custo logístico`,
    }));
  if (movementError) throw movementError;

  return { entryId, movementCreated: true };
}

export const ORDER_LOGISTICS_EXPENSE_MARKER = LOGISTICS_MARKER;
