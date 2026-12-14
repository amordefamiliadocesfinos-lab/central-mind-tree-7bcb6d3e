import {remainingPrincipal,settledPrincipal,supplierCredit} from '@/lib/financial/supplierCredit';
import { BUSINESS_FINANCIAL_CONTEXT_ID, businessFinancialRow } from '@/lib/financial/businessContext';
import { useState, useEffect, useCallback, useRef } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { startOfMonth, endOfMonth, format, isBefore, startOfDay, parseISO, addDays, addWeeks, addMonths, addYears, isWeekend } from 'date-fns';
import { buildRecurrenceDueDates } from '@/lib/financial/recurrence';
import {isManualDeletionCandidate} from '@/lib/financial/integrityDiagnostics';
import { readFinancialPages } from '@/lib/financial/readFinancialPages';
import { requirePositiveMoney, validateManualPayment } from '@/lib/financial/manualMoney';
import { confirmedLegacyReceipt } from '@/lib/financial/paymentReadback';
import { executeExternalCrmFact } from '@/lib/crm/externalFactExecutor';

export interface FinancialCategory {
  id: string;
  name: string;
  type: 'pagar' | 'receber' | 'ambos';
  color: string;
  is_active: boolean;
}

export interface FinancialAccount {
  id: string;
  name: string;
  type: 'caixa' | 'banco' | 'cartao';
  initial_balance: number;
  current_balance: number;
  bank_name?: string;
  agency?: string;
  account_number?: string;
  is_active: boolean;
}

export interface FinancialEntry {
  id: string;
  type: 'pagar' | 'receber';
  description: string;
  value: number;
  value_paid: number;
  value_supplier_credit?: number;
  value_historical_settlement?: number;
  lifecycle_status?: string;
  due_date: string;
  payment_date?: string;
  category_id?: string;
  account_id?: string;
  contact_id?: string;
  order_id?: string;
  purchase_order_id?: string | null;
  production_origin?: { closing_id: string } | null;
  document_number?: string;
  notes?: string;
  is_conciliated: boolean;
  conciliated_at?: string;
  created_at: string;
  updated_at: string;
  category?: FinancialCategory;
  account?: FinancialAccount;
  contact?: { id: string; name: string };
  sales_channel?: string;
  marketplace_account?: string;
  payment_method?: string;
  // Recurrence fields
  recurrence_type?: string;
  recurrence_day?: number;
  recurrence_end_date?: string;
  recurrence_use_business_days?: boolean;
  parent_entry_id?: string;
  original_due_date?: string;
  issue_date?: string;
  competence_date?: string;
  recurrence_series_id?: string;
  recurrence_sequence?: number;
}

export interface FinancialMovement {
  id: string;
  entry_id: string;
  account_id?: string;
  value: number;
  movement_date: string;
  notes?: string;
  created_by?: string;
  created_at: string;
  account?: FinancialAccount;
}

export type EntryStatus = 'atrasada' | 'parcial' | 'pago' | 'em_aberto';

export interface FinancialSummary {
  total_open: number;
  total_overdue: number;
  total_paid: number;
  count_open: number;
  count_overdue: number;
  count_paid: number;
  count_partial: number;
}

export interface FinancialFilters {
  type?: 'pagar' | 'receber';
  status?: EntryStatus | 'all';
  startDate?: Date;
  endDate?: Date;
  categoryId?: string;
  accountId?: string;
  salesChannel?: string;
  marketplaceAccount?: string;
  dateBasis?: 'due_date' | 'competence_date' | 'payment_date';
  search?: string;
}

export function getEntryStatus(entry: FinancialEntry): EntryStatus {
  const today = startOfDay(new Date());
  // Use parseISO to respect local timezone (avoids UTC shift for YYYY-MM-DD strings)
  const dueDate = startOfDay(parseISO(entry.due_date));

  const settled=settledPrincipal(entry);
  if (settled >= entry.value) {
    return 'pago';
  }
  if (settled > 0 && settled < entry.value) {
    return 'parcial';
  }
  if (isBefore(dueDate, today) && settled < entry.value) {
    return 'atrasada';
  }
  return 'em_aberto';
}

export function useFinancial() {
  const [entries, setEntries] = useState<FinancialEntry[]>([]);
  const [categories, setCategories] = useState<FinancialCategory[]>([]);
  const [accounts, setAccounts] = useState<FinancialAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [readError,setReadError]=useState('');
  const entryRequest=useRef<AbortController|null>(null);
  const [filters, setFilters] = useState<FinancialFilters>({
    startDate: startOfMonth(new Date()),
    endDate: endOfMonth(new Date()),
    status: 'all',
  });

  const latestFilters=useRef(filters);
  latestFilters.current=filters;
  const fetchCategories = useCallback(async () => {
    const { data, error } = await supabase
      .from('financial_categories')
      .select('*').eq('context_id', BUSINESS_FINANCIAL_CONTEXT_ID)
      .eq('is_active', true)
      .order('name');

    if (!error && data) {
      setCategories(data as FinancialCategory[]);
    }
  }, []);

  const fetchAccounts = useCallback(async () => {
    const { data, error } = await supabase
      .from('financial_accounts')
      .select('*').eq('context_id', BUSINESS_FINANCIAL_CONTEXT_ID)
      .eq('is_active', true)
      .order('name');

    if (!error && data) {
      setAccounts(data as FinancialAccount[]);
    }
  }, []);

  const fetchEntries = useCallback(async (customFilters?: FinancialFilters) => {
    entryRequest.current?.abort();
    const controller=new AbortController();entryRequest.current=controller;
    setLoading(true);setReadError('');setEntries([]);
    const activeFilters = customFilters || latestFilters.current;
    latestFilters.current=activeFilters;
    try {
    const data=await readFinancialPages(async(from,to)=>{

    let query = supabase
      .from('financial_entries')
      .select(`
        *,
        category:financial_categories!financial_entries_category_id_fkey(*),
        account:financial_accounts!financial_entries_account_id_fkey(*),
        contact:contacts(id, name),
        production_origin:production_closing_financial_entries!production_closing_financial_entries_financial_entry_id_fkey(closing_id)
      `,{count:'exact'}).eq('context_id', BUSINESS_FINANCIAL_CONTEXT_ID)
      .eq('lifecycle_status','active')
      .order('due_date', { ascending: true }).order('id');

    if (activeFilters.type) {
      query = query.eq('type', activeFilters.type);
    }

    const dateColumn = activeFilters.dateBasis || 'due_date';
    if (activeFilters.startDate) {
      query = query.gte(dateColumn, format(activeFilters.startDate, 'yyyy-MM-dd'));
    }

    if (activeFilters.endDate) {
      query = query.lte(dateColumn, format(activeFilters.endDate, 'yyyy-MM-dd'));
    }

    if (activeFilters.categoryId) {
      query = query.eq('category_id', activeFilters.categoryId);
    }

    if (activeFilters.accountId) {
      query = query.eq('account_id', activeFilters.accountId);
    }
    if (activeFilters.salesChannel) query = query.eq('sales_channel', activeFilters.salesChannel);
    if (activeFilters.marketplaceAccount) query = query.eq('marketplace_account', activeFilters.marketplaceAccount);

    if (activeFilters.search) {
      query = query.ilike('description', `%${activeFilters.search}%`);
    }

    const response=await query.range(from,to).abortSignal(controller.signal);
    return {...response,data:response.data as unknown as FinancialEntry[]|null};
    },controller.signal);
    if(controller.signal.aborted)return;
    const filteredData=activeFilters.status&&activeFilters.status!=='all'?data.filter(e=>getEntryStatus(e)===activeFilters.status):data;
    setEntries(filteredData);
    }catch(e){if(!controller.signal.aborted)setReadError(e instanceof Error?e.message:'Leitura financeira indisponível.');}
    finally{if(!controller.signal.aborted)setLoading(false);}
  }, []);

  const createEntry = async (entry: Omit<FinancialEntry, 'id' | 'value_paid' | 'is_conciliated' | 'created_at' | 'updated_at'> & { saveAndPay?: boolean }) => {
    requirePositiveMoney(entry.value);
    const recurrenceSeriesId = entry.recurrence_type ? crypto.randomUUID() : null;
    const { data, error } = await supabase
      .from('financial_entries')
      .insert(businessFinancialRow({
        type: entry.type,
        description: entry.description,
        value: entry.value,
        due_date: entry.due_date,
        payment_date: entry.payment_date,
        category_id: entry.category_id,
        account_id: entry.account_id,
        contact_id: entry.contact_id,
        order_id: entry.order_id,
        document_number: entry.document_number,
        notes: entry.notes,
        sales_channel: entry.sales_channel,
        marketplace_account: entry.marketplace_account,
        payment_method: entry.payment_method,
        recurrence_type: entry.recurrence_type,
        recurrence_day: entry.recurrence_day,
        recurrence_end_date: entry.recurrence_end_date,
        recurrence_use_business_days: entry.recurrence_use_business_days,
        issue_date: entry.issue_date,
        competence_date: entry.competence_date,
        original_due_date: entry.due_date,
        recurrence_series_id: recurrenceSeriesId,
        recurrence_sequence: recurrenceSeriesId ? 0 : null,
      }) as any)
      .select()
      .single();

    if (error) {
      console.error('Error creating entry:', error);
      throw error;
    }

    // If saveAndPay is true, register a full payment
    if (entry.saveAndPay && data) {
      await registerPayment(data.id, entry.value, entry.account_id);
    }

    if (data && entry.recurrence_type && entry.recurrence_end_date && recurrenceSeriesId) {
      const dueDates = buildRecurrenceDueDates(entry.due_date, {
        recurrence_type: entry.recurrence_type,
        recurrence_day: entry.recurrence_day,
        recurrence_end_date: entry.recurrence_end_date,
        recurrence_use_business_days: entry.recurrence_use_business_days,
      });
      const occurrences = dueDates.map((due, index) => ({
        type: entry.type, description: entry.description, value: entry.value,
        due_date: due, original_due_date: due,
        issue_date: entry.issue_date || null, competence_date: due,
        category_id: entry.category_id || null, account_id: entry.account_id || null,
        contact_id: entry.contact_id || null, order_id: entry.order_id || null,
        document_number: entry.document_number || null, notes: entry.notes || null,
        recurrence_type: entry.recurrence_type, recurrence_day: entry.recurrence_day || null,
        recurrence_end_date: entry.recurrence_end_date,
        recurrence_use_business_days: !!entry.recurrence_use_business_days,
        recurrence_series_id: recurrenceSeriesId, recurrence_sequence: index + 1,
        parent_entry_id: data.id,
      }));
      if (occurrences.length) {
        const { error: recurrenceError } = await supabase.from('financial_entries').insert(occurrences.map(businessFinancialRow) as any);
        if (recurrenceError) throw recurrenceError;
      }
    }


    fetchEntries();
    return data;
  };

  const updateEntry = async (id: string, updates: Partial<FinancialEntry>) => {
    // Whitelist all editable fields so form edits are not silently dropped
    const payload: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };
    const editable: (keyof FinancialEntry)[] = [
      'type', 'description', 'value', 'due_date', 'payment_date',
      'category_id', 'account_id', 'contact_id', 'order_id',
      'document_number', 'notes',
      'sales_channel', 'marketplace_account', 'payment_method',
      'recurrence_type', 'recurrence_day', 'recurrence_end_date', 'recurrence_use_business_days',
      'issue_date', 'competence_date',
    ];
    for (const key of editable) {
      if (key in updates) payload[key] = updates[key] as unknown;
    }

    const { error } = await supabase
      .from('financial_entries')
      .update(payload as any).eq('context_id', BUSINESS_FINANCIAL_CONTEXT_ID)
      .eq('id', id);

    if (error) {
      console.error('Error updating entry:', error);
      throw error;
    }

    await syncRecurrenceSeries(id);

    fetchEntries();
  };

  /**
   * Consolida a recorrência de um lançamento existente: quando a regra está ativa,
   * (re)gera as ocorrências futuras da série sem tocar nas já pagas.
   */
  const syncRecurrenceSeries = async (id: string) => {
    const { data: row, error } = await supabase
      .from('financial_entries')
      .select('*').eq('context_id', BUSINESS_FINANCIAL_CONTEXT_ID)
      .eq('id', id)
      .maybeSingle();
    if (error || !row) return;

    const entry = row as any;
    // Editar uma ocorrência filha não regenera a série.
    if (entry.parent_entry_id) return;
    if (!entry.recurrence_type || !entry.recurrence_end_date) return;

    let seriesId: string = entry.recurrence_series_id;
    if (!seriesId) {
      seriesId = crypto.randomUUID();
      await supabase
        .from('financial_entries')
        .update({ recurrence_series_id: seriesId, recurrence_sequence: 0 } as any).eq('context_id', BUSINESS_FINANCIAL_CONTEXT_ID)
        .eq('id', id);
    }

    // Remove ocorrências futuras ainda não pagas para reaplicar a regra atual.
    await supabase
      .from('financial_entries')
      .delete().eq('context_id', BUSINESS_FINANCIAL_CONTEXT_ID)
      .eq('parent_entry_id', id)
      .eq('value_paid', 0)
      .is('payment_date', null);

    const { data: remaining } = await supabase
      .from('financial_entries')
      .select('due_date').eq('context_id', BUSINESS_FINANCIAL_CONTEXT_ID)
      .eq('parent_entry_id', id);
    const existingDates = new Set((remaining || []).map((r: any) => r.due_date));

    const dueDates = buildRecurrenceDueDates(entry.due_date, entry).filter(d => !existingDates.has(d));
    if (!dueDates.length) return;

    const occurrences = dueDates.map((due, index) => ({
      type: entry.type, description: entry.description, value: entry.value,
      due_date: due, original_due_date: due,
      issue_date: entry.issue_date || null, competence_date: due,
      category_id: entry.category_id || null, account_id: entry.account_id || null,
      contact_id: entry.contact_id || null, order_id: entry.order_id || null,
      document_number: entry.document_number || null, notes: entry.notes || null,
      recurrence_type: entry.recurrence_type, recurrence_day: entry.recurrence_day || null,
      recurrence_end_date: entry.recurrence_end_date,
      recurrence_use_business_days: !!entry.recurrence_use_business_days,
      recurrence_series_id: seriesId, recurrence_sequence: index + 1,
      parent_entry_id: id,
    }));

    const { error: insertError } = await supabase.from('financial_entries').insert(occurrences.map(businessFinancialRow) as any);
    if (insertError) console.error('Error generating recurrence occurrences:', insertError);
  };


  const deleteEntry = async (id: string) => {
    // A deletion of financial_entries cascades to movements and allocated order links.
    // Only a manual unpaid obligation with no known origin/history may be removed here.
    const {data:current,error:readError}=await supabase.from('financial_entries')
      .select('id,value_paid,payment_date,is_conciliated,lifecycle_status,order_id,purchase_order_id,parent_entry_id,recurrence_series_id,updated_at').eq('context_id', BUSINESS_FINANCIAL_CONTEXT_ID)
      .eq('id',id).maybeSingle();
    if(readError||!current)throw Error('Não foi possível confirmar a obrigação; nenhuma exclusão executada.');
    if(!isManualDeletionCandidate(current))throw Error('Obrigação com histórico, origem ou recorrência protegida. Use a revisão financeira ou a rotina de origem.');
    const [moves,links,production,children]=await Promise.all([
      supabase.from('financial_movements').select('id').eq('context_id', BUSINESS_FINANCIAL_CONTEXT_ID).eq('entry_id',id).limit(1),
      (supabase.from as any)('financial_order_links').select('id').eq('financial_entry_id',id).limit(1),
      supabase.from('production_closing_financial_entries').select('financial_entry_id').eq('financial_entry_id',id).limit(1),
      supabase.from('financial_entries').select('id').eq('context_id', BUSINESS_FINANCIAL_CONTEXT_ID).eq('parent_entry_id',id).limit(1),
    ]);
    if([moves,links,production,children].some(r=>r.error||!Array.isArray(r.data)||r.data.length>0))throw Error('Há histórico ou vínculo financeiro, ou a consulta não foi confirmada. Nenhuma exclusão executada.');
    const {data,error}=await supabase.from('financial_entries').delete().eq('context_id', BUSINESS_FINANCIAL_CONTEXT_ID).eq('id',id)
      .eq('updated_at',current.updated_at).eq('value_paid',0).eq('lifecycle_status','active').eq('is_conciliated',false)
      .is('payment_date',null).is('order_id',null).is('purchase_order_id',null).is('parent_entry_id',null).is('recurrence_series_id',null).select('id').maybeSingle();
    if(error||!data)throw Error('Exclusão não confirmada. Atualize e confira a obrigação antes de repetir.');
    fetchEntries();
  };

  const registerPayment = async (entryId: string, value: number, accountId?: string, notes?: string, paymentDate?: string) => {
    if (!accountId) throw new Error('Selecione a conta financeira da baixa.');
    const { data: current, error: currentError } = await supabase
      .from('financial_entries')
      .select('*').eq('context_id', BUSINESS_FINANCIAL_CONTEXT_ID)
      .eq('id', entryId)
      .single();
    if (currentError) throw currentError;
    if(current.lifecycle_status!=='active')throw new Error('A obrigação não está ativa.');
    const payment=validateManualPayment(value,current.value,settledPrincipal(current as unknown as FinancialEntry));
    const {data:account,error:accountError}=await supabase.from('financial_accounts').select('id,is_active').eq('context_id', BUSINESS_FINANCIAL_CONTEXT_ID).eq('id',accountId).maybeSingle();
    if(accountError)throw accountError;
    if(!account?.is_active)throw new Error('Selecione uma conta financeira ativa.');
    const movementDate = paymentDate || format(new Date(), 'yyyy-MM-dd');
    const { error } = await supabase
      .from('financial_movements')
      .insert(businessFinancialRow({
        entry_id: entryId,
        account_id: accountId,
        value:payment.amount,
        movement_date: movementDate,
        notes,
      }));

    if (error) {
      console.error('Error registering payment:', error);
      throw error;
    }

    const fullyPaid = payment.fullyPaid;

    // Update payment_date if fully paid
    if (fullyPaid) {
      const {error:dateError}=await supabase
        .from('financial_entries')
        .update({ payment_date: movementDate }).eq('context_id', BUSINESS_FINANCIAL_CONTEXT_ID)
        .eq('id', entryId);
      if(dateError){fetchEntries();fetchAccounts();throw new Error('Movimento registrado, mas a data de quitação não foi confirmada. Confira antes de repetir.');}
    }

    // F6-I: o Financeiro produz o fato; somente o motor canônico F5 decide/materializa CRM.
    if (fullyPaid && current.type === 'receber' && current.contact_id && current.order_id) {
      try {
        const {data:row,error:readbackError}=await supabase.from('financial_entries').select('id,type,lifecycle_status,value,value_paid,payment_date,contact_id,order_id').eq('context_id', BUSINESS_FINANCIAL_CONTEXT_ID).eq('id',entryId).maybeSingle();
        const fact=readbackError?null:confirmedLegacyReceipt(row,{entryId,contactId:current.contact_id,orderId:current.order_id,date:movementDate,value:current.value});
        if(!fact)console.warn('F6-I: quitação persistida não confirmada; fato CRM não emitido.');
        else {
        const factResult = await executeExternalCrmFact({
          source:'frontend',eventType:'payment_confirmed',
          timestamp:new Date(fact.metadata.paymentDate+'T12:00:00').toISOString(),
          ...fact,
        });
        if (factResult.status !== 'applied') {
          console.warn('F6-I: payment_confirmed não materializado no CRM', factResult);
        }
        }
      } catch (factError) {
        // A baixa financeira já aconteceu; não desfazer o fato financeiro por falha de projeção CRM.
        console.error('F6-I: falha ao materializar payment_confirmed no CRM', factError);
      }
    }

    fetchEntries();
    fetchAccounts();
  };

  const registerBatchPayment = async (payments: { id: string; value: number; accountId?: string }[]) => {
    for (const payment of payments) {
      await registerPayment(payment.id, payment.value, payment.accountId);
    }
  };

  const conciliateEntry = async (id: string) => {
    const { error } = await supabase
      .from('financial_entries')
      .update({
        is_conciliated: true,
        conciliated_at: new Date().toISOString(),
      }).eq('context_id', BUSINESS_FINANCIAL_CONTEXT_ID)
      .eq('id', id);

    if (error) {
      console.error('Error conciliating entry:', error);
      throw error;
    }

    fetchEntries();
  };

  const getSummary = useCallback((type: 'pagar' | 'receber'): FinancialSummary => {
    const typeEntries = entries.filter(e => e.type === type);
    const realizedEntries = typeEntries.filter(e => Number(e.value_paid || 0) > 0);
    
    return {
      total_open: typeEntries.filter(e => getEntryStatus(e) === 'em_aberto').reduce((sum, e) => sum + remainingPrincipal(e), 0),
      total_overdue: typeEntries.filter(e => getEntryStatus(e) === 'atrasada').reduce((sum, e) => sum + remainingPrincipal(e), 0),
      // Resultado realizado inclui somente baixas efetivas, inclusive parciais.
      total_paid: realizedEntries.reduce((sum, e) => sum + Number(e.value_paid || 0), 0),
      count_open: typeEntries.filter(e => getEntryStatus(e) === 'em_aberto').length,
      count_overdue: typeEntries.filter(e => getEntryStatus(e) === 'atrasada').length,
      count_paid: typeEntries.filter(e => getEntryStatus(e) === 'pago').length,
      count_partial: typeEntries.filter(e => getEntryStatus(e) === 'parcial').length,
    };
  }, [entries]);

  const getDashboardSummary = useCallback(() => {
    const pagar = getSummary('pagar');
    const receber = getSummary('receber');

    const sumBy = (type: 'pagar' | 'receber', field: 'value' | 'value_paid') =>
      entries.filter(e => e.type === type).reduce((sum, e) => sum + Number(e[field] || 0), 0);

    // Caixa real do período: tudo que foi efetivamente pago/recebido,
    // incluindo pagamentos parciais (antes só lançamentos 100% quitados entravam).
    const recebido = sumBy('receber', 'value_paid');
    const pago = sumBy('pagar', 'value_paid');
    const previstoEntradas = sumBy('receber', 'value');
    const previstoSaidas = sumBy('pagar', 'value');

    return {
      pagar,
      receber,
      totalEntradas: recebido,
      totalSaidas: pago,
      saldo: recebido - pago,
      previstoEntradas,
      previstoSaidas,
      abertoEntradas: Math.max(0, previstoEntradas - recebido),
      abertoSaidas: entries.filter(e=>e.type==='pagar').reduce((sum,e)=>sum+remainingPrincipal(e),0),
      totalAccountsBalance: accounts.reduce((sum, a) => sum + a.current_balance, 0),
    };
  }, [getSummary, accounts, entries]);


  // Export to CSV
  const exportToCSV = useCallback((type?: 'pagar' | 'receber') => {
    if(loading||readError)return;
    const dataToExport = type ? entries.filter(e => e.type === type) : entries;
    
    const headers = ['Descrição', 'Tipo', 'Valor', 'Valor Pago', 'Crédito fornecedor', 'Saldo restante', 'Vencimento', 'Status', 'Categoria', 'Conta'];
    const rows = dataToExport.map(e => [
      e.description,
      e.type === 'pagar' ? 'A Pagar' : 'A Receber',
      e.value.toFixed(2),
      e.value_paid.toFixed(2),
      supplierCredit(e).toFixed(2),
      remainingPrincipal(e).toFixed(2),
      format(parseISO(e.due_date), 'dd/MM/yyyy'),
      getEntryStatus(e),
      e.category?.name || '',
      e.account?.name || '',
    ]);

    const csv = [headers.join(';'), ...rows.map(r => r.join(';'))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `financeiro_${format(new Date(), 'yyyy-MM-dd')}.csv`;
    link.click();
  }, [entries,loading,readError]);

  // Create/Update Category
  const saveCategory = async (category: Partial<FinancialCategory> & { name: string; type: string }) => {
    if (category.id) {
      await supabase.from('financial_categories').update(category).eq('context_id', BUSINESS_FINANCIAL_CONTEXT_ID).eq('id', category.id);
    } else {
      await supabase.from('financial_categories').insert(businessFinancialRow(category));
    }
    fetchCategories();
  };

  // Create/Update Account
  const saveAccount = async (account: Partial<FinancialAccount> & { name: string; type: string }) => {
    if (account.id) {
      await supabase.from('financial_accounts').update(account).eq('context_id', BUSINESS_FINANCIAL_CONTEXT_ID).eq('id', account.id);
    } else {
      await supabase.from('financial_accounts').insert(businessFinancialRow({
        ...account,
        current_balance: account.initial_balance || 0,
      }));
    }
    fetchAccounts();
  };

  useEffect(() => {
    fetchCategories();fetchAccounts();fetchEntries();
    return()=>entryRequest.current?.abort();
  }, []);

  return {
    entries,
    categories,
    accounts,
    loading,
    readError,
    filters,
    setFilters,
    fetchEntries,
    createEntry,
    updateEntry,
    deleteEntry,
    registerPayment,
    registerBatchPayment,
    conciliateEntry,
    getSummary,
    getDashboardSummary,
    exportToCSV,
    saveCategory,
    saveAccount,
    fetchAccounts,
    getEntryStatus,
  };
}