import { FinancialInsightsNav } from './FinancialInsightsNav';
import { LedgerFocusBar } from './LedgerFocusBar';
import { allContacts, focusEntries } from '@/lib/financial/ledgerFocus';
import {ChannelReceivablesSection} from './MultichannelReceivables';
import {ChannelBreakdown} from './ChannelBreakdown';
import {businessDestination,businessView,type ChannelSelection} from '@/lib/financial/businessWorkspace';
import { BankingWorkspace } from './BankingWorkspace';
import { bankingDestination, cashPosition } from '@/lib/financial/bankingWorkspace';
import {SupplierCreditDialog} from './SupplierCreditDialog';
import {HistoricalPurchaseSettlementDialog, canRecognizeHistoricalPurchase} from './HistoricalPurchaseSettlementDialog';
import {remainingPrincipal,supplierCredit} from '@/lib/financial/supplierCredit';
import {payableStatementProjection,type CardInvoiceLink} from '@/lib/financial/cardInvoiceReconciliation';
import {StrategicAnalysisPanel} from './StrategicAnalysisPanel';
import {StrategicPositionPanel} from './StrategicPositionPanel';
import {PeriodClosingDialog} from '@/components/financial/PeriodClosingDialog';
import {StatementImporter} from './StatementImporter';
import {UncategorizedReviewDialog} from './UncategorizedReviewDialog';
import {FinancialIntegrityDialog} from './FinancialIntegrityDialog';
import { Link, useSearchParams } from 'react-router-dom';
import { COST_MANAGEMENT_PATH, costSimulationPath } from '@/lib/financial/costManagementNavigation';
import { FINANCE_CENTRAL_PATH } from '@/lib/financial/financialNavigation';
import { financialOriginLinks } from '@/lib/financial/originLinks';
import { useMemo, useState, useRef } from 'react';
import { useRealizedCash } from '@/hooks/useRealizedCash';
import { toast } from 'sonner';
import {validateEntryFields,financialOperationError,canEditPurchaseDueDate} from '@/lib/financial/formValidation';
import { format, parseISO, startOfMonth, endOfMonth } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import {
  Plus, Search, TrendingUp, TrendingDown, Wallet, Receipt, MoreVertical,
  Edit, Trash2, CheckCircle2, FileText, Tag, Users, ArrowLeft, CalendarIcon,
  DollarSign, ChevronRight, Filter, ArrowRightLeft, ShoppingBag,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, DropdownMenuSeparator } from '@/components/ui/dropdown-menu';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Calendar as CalendarComponent } from '@/components/ui/calendar';
import { cn, formatCurrency } from '@/lib/utils';
import {
  FinancialEntry, EntryStatus, getEntryStatus, FinancialCategory, FinancialAccount,
} from '@/hooks/useFinancial';
import { GlobalFinancialSearchDialog } from './GlobalFinancialSearchDialog';
import {EntryTemplatePicker} from './EntryTemplatePicker';
import { PaymentDialog } from './PaymentDialog';
import { AdvancedPaymentDialog } from './AdvancedPaymentDialog';
import { ContactPicker } from './FinancialEntryForm';
import {
  FinancialDashboard, CategoriesManager, ContactsManager, InvoicesManager,
} from './index';
import { SALES_CHANNELS, salesChannelLabel } from '@/lib/salesChannels';

interface Props {
  entries: FinancialEntry[];
  cardInvoiceLinks?:CardInvoiceLink[];
  categories: FinancialCategory[];
  accounts: FinancialAccount[];
  loading: boolean;
  readError?:string;
  filters: any;
  onPeriodChange: (start: Date | undefined, end: Date | undefined) => void;
  onCreateEntry: (data: any) => Promise<any>;
  onUpdateEntry: (id: string, data: any) => Promise<void>;
  onDeleteEntry: (id: string) => Promise<void>;
  onRegisterPayment: (id: string, value: number, accountId?: string, notes?: string, paymentDate?: string) => Promise<void>;
  onRefreshEntries?: () => void;
  onResetFilters: () => void;
  onSaveAccount: (data: any) => Promise<any>;
  onSaveCategory: (data: any) => Promise<any>;
}

type Section = 'resumo' | 'fluxo' | 'gestao' | 'receber' | 'pagar' | 'canais' | 'mais';
type SubSection = 'notas' | 'contas' | 'contatos' | 'categorias';

const STATUS_COLORS: Record<EntryStatus, string> = {
  atrasada: 'bg-destructive text-destructive-foreground',
  parcial: 'bg-amber-500 text-white',
  pago: 'bg-emerald-500 text-white',
  em_aberto: 'bg-blue-500 text-white',
};

const STATUS_LABELS: Record<EntryStatus, string> = {
  atrasada: 'Atrasada',
  parcial: 'Parcial',
  pago: 'Pago',
  em_aberto: 'Aberta',
};

export function MobileFinancialView({
  entries, cardInvoiceLinks=[], categories, accounts, filters, loading, readError,
  onPeriodChange, onCreateEntry, onUpdateEntry, onDeleteEntry, onRegisterPayment,
  onSaveAccount, onSaveCategory, onRefreshEntries, onResetFilters,
}: Props) {
  const [periodCloseOpen,setPeriodCloseOpen]=useState(false);
  const [importMode,setImportMode]=useState<'statement'|'collection'|null>(null);
  const [importRevision,setImportRevision]=useState(0);
  const [categoryReviewOpen,setCategoryReviewOpen]=useState(false);
  const [integrityOpen,setIntegrityOpen]=useState(false);
  const [globalSearchOpen,setGlobalSearchOpen]=useState(false);
  const [params,setParams]=useSearchParams();
  const {tab,channel}=businessView(params);
  const section:Section=tab==='dashboard'?'resumo':tab==='receber'||tab==='pagar'||tab==='canais'||tab==='fluxo'||tab==='gestao'?tab:'mais';
  const setSection=(next:Section,selected?:ChannelSelection)=>{
    const target=businessDestination(params,next==='resumo'?'dashboard':next,selected);
    setParams(target);
    window.scrollTo(0,0);
  };
  const openChannel=(selected:ChannelSelection)=>setSection('canais',selected);
  const subSection=tab==='contas'||tab==='notas'||tab==='contatos'||tab==='categorias'?tab:null;
  const registered = cashPosition(accounts).total;
  const origin = useRef<string | null>(null);
  const setSubSection=(next:SubSection|null)=>{
    if(next) {
      origin.current = params.toString();
      setParams(businessDestination(params,next));
    } else if (origin.current !== null) {
      setParams(new URLSearchParams(origin.current));
      origin.current = null;
    }
    else setSection('mais');
    window.scrollTo(0,0);
  };
  const openCards = () => {
    origin.current = params.toString();
    setParams(bankingDestination(params, 'cartoes'));
    window.scrollTo(0, 0);
  };
  const [quickTransfer, setQuickTransfer] = useState(false);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<EntryStatus | 'all'>('all');
  const [channelFilter, setChannelFilter] = useState('all');
  const [channelAccountFilter, setChannelAccountFilter] = useState('all');
  const [formOpen, setFormOpen] = useState(false);
  const submitting=useRef(false);
  const [saving,setSaving]=useState(false);
  const [formError,setFormError]=useState('');
  const [needsReview,setNeedsReview]=useState(false);
  const [editing, setEditing] = useState<FinancialEntry | null>(null);
  const purchaseProtected = Boolean(editing?.purchase_order_id);
  const dueDateEditable = canEditPurchaseDueDate(editing);
  const [creditEntry,setCreditEntry]=useState<FinancialEntry|null>(null);
  const [historyEntry,setHistoryEntry]=useState<FinancialEntry|null>(null);
  const [paymentEntry, setPaymentEntry] = useState<FinancialEntry | null>(null);
  const [advancedEntry,setAdvancedEntry]=useState<FinancialEntry|null>(null);
  const [linkedContact,setLinkedContact]=useState<{id:string;name:string}|undefined>();
  const [formType, setFormType] = useState<'pagar' | 'receber'>('receber');

  // Quick form
  const [form, setForm] = useState({

    value: '',
    due_date: format(new Date(), 'yyyy-MM-dd'),
    description: '',
    category_id: '',
    account_id: '',
    notes: '',
    sales_channel: '', marketplace_account: '',
  });

  const resetForm = () => {
    setFormError('');setNeedsReview(false);
    setForm({

      value: '',
      due_date: format(new Date(), 'yyyy-MM-dd'),
      description: '',
      category_id: '',
      account_id: '',
      notes: '',
      sales_channel: '', marketplace_account: '',
    });
    setEditing(null);
    setLinkedContact(undefined);
  };

  const openCreate = (type: 'pagar' | 'receber') => {
    resetForm();
    setFormType(type);
    setFormOpen(true);
  };

  const openEdit = (entry: FinancialEntry) => {
    setFormError('');setNeedsReview(false);
    setEditing(entry);
    setLinkedContact(entry.contact?.id?entry.contact:entry.contact_id?{id:entry.contact_id,name:'Contato já vinculado (nome indisponível)'}:undefined);
    setFormType(entry.type);
    setForm({

      value: String(entry.value),
      due_date: entry.due_date?.slice(0, 10) || format(new Date(), 'yyyy-MM-dd'),
      description: entry.description || '',
      category_id: entry.category_id || '',
      account_id: entry.account_id || '',
      notes: entry.notes || '',
      sales_channel: entry.sales_channel || '', marketplace_account: entry.marketplace_account || '',
    });
    setFormOpen(true);
  };

  const submitForm = async () => {
    if(submitting.current||needsReview)return;
    setFormError('');
    const validation=validateEntryFields(form.description,form.value,form.due_date,purchaseProtected?editing?.value:undefined);
    if(validation.error){setFormError(validation.error);return;}
    const value=validation.amount;
    const payload: any = {
      type: formType,
      description: form.description,
      contact_id: linkedContact?.id || null,
      value,
      due_date: form.due_date,
      issue_date: form.due_date,
      competence_date: form.due_date,
      category_id: form.category_id || null,
      account_id: form.account_id || null,
      notes: form.notes || null,
      sales_channel: form.sales_channel || null, marketplace_account: form.marketplace_account || null,
    };
    if (editing) {
      // Editing must not silently replace the original issue/competence dates.
      delete payload.issue_date;
      delete payload.competence_date;
    }
    submitting.current=true;setSaving(true);
    try {
      if (editing) await onUpdateEntry(editing.id, payload);
      else await onCreateEntry(payload);
      setFormOpen(false);
      resetForm();
    } catch (error) {
      setFormError(financialOperationError(error));setNeedsReview(true);
    } finally {submitting.current=false;setSaving(false);}
  };

  // Filtered entries
  const [focusByType, setFocusByType] = useState({ pagar: allContacts, receber: allContacts });
  const focus = section === 'pagar' || section === 'receber' ? focusByType[section] : allContacts;
  const matching = useMemo(() => {
    let list = entries;
    if (section === 'receber') list = list.filter(e => e.type === 'receber');
    if (section === 'pagar') list = list.filter(e => e.type === 'pagar');
    if (statusFilter !== 'all') list = list.filter(e => getEntryStatus(e) === statusFilter);
    if (channelFilter !== 'all') list = list.filter(e => e.sales_channel === channelFilter);
    if (channelAccountFilter !== 'all') list = list.filter(e => e.marketplace_account === channelAccountFilter);
    if (search.trim()) {
      const q = search.toLowerCase();
      list = list.filter(e =>
        e.description?.toLowerCase().includes(q) ||
        e.contact?.name?.toLowerCase().includes(q) ||
        e.document_number?.toLowerCase().includes(q),
      );
    }
    return [...list].sort((a, b) => (a.due_date < b.due_date ? -1 : 1));
  }, [entries, section, statusFilter, channelFilter, channelAccountFilter, search]);
  const visibleEntries = useMemo(() => focusEntries(matching, focus), [matching, focus]);
  const scoped = section === 'pagar' || section === 'receber';
  const totalRows = scoped ? visibleEntries : entries;
  const localFilter = scoped && Boolean(focus.contact || focus.linked || search.trim() ||
    statusFilter !== 'all' || channelFilter !== 'all' || channelAccountFilter !== 'all');
  const channelAccounts = Array.from(new Set(entries.map(e => e.marketplace_account).filter(Boolean))) as string[];
  const upcomingEntries = useMemo(() => [...entries].filter(e => !e.card_statement_consolidated && getEntryStatus(e) !== 'pago')
    .sort((a, b) => (a.due_date < b.due_date ? -1 : 1)).slice(0, 8), [entries]);


  const cash = useRealizedCash(filters, entries);
  // Totals
  const totals = useMemo(() => {
    let entradas = 0, saidas = 0, recebido = 0, pago = 0, receberAberto=0, pagarAberto=0;
    const cardProjection=payableStatementProjection(totalRows.filter(e=>e.type==='pagar'),cardInvoiceLinks,{
      startDate:filters.startDate?format(filters.startDate,'yyyy-MM-dd'):undefined,
      endDate:filters.endDate?format(filters.endDate,'yyyy-MM-dd'):undefined,
      dateBasis:filters.dateBasis,
      channelFiltered:Boolean(localFilter||filters.salesChannel||filters.marketplaceAccount),
    });
    for(const e of totalRows.filter(e=>e.type==='receber')){
      entradas+=e.value;recebido+=e.value_paid;receberAberto+=remainingPrincipal(e);
    }
    for(const e of cardProjection.entries){
      saidas+=e.value;pago+=e.value_paid;pagarAberto+=remainingPrincipal(e);
    }
    const carried=cardProjection.carry.cents/100;
    saidas+=carried;pagarAberto+=carried;
    return {
      entradas, saidas, recebido, pago, receberAberto, pagarAberto,
      resultado: entradas - saidas,
      saldo: recebido - pago,
    };
  }, [totalRows,localFilter,cardInvoiceLinks,filters.startDate,filters.endDate,filters.dateBasis,filters.salesChannel,filters.marketplaceAccount]);

  const periodLabel = filters.startDate && filters.endDate
    ? `${format(filters.startDate, 'dd/MM', { locale: ptBR })} – ${format(filters.endDate, 'dd/MM', { locale: ptBR })}`
    : 'Período';

  // === Sub-pages (full-screen overlays) ===
  if (subSection) {
    return (
      <div className="min-h-screen bg-background pb-20">
        <div className="sticky top-0 z-10 bg-background/95 backdrop-blur border-b">
          <div className="flex items-center gap-2 p-3">
            <Button variant="ghost" size="icon" aria-label="Voltar à área anterior" onClick={() => setSubSection(null)}>
              <ArrowLeft className="h-5 w-5" />
            </Button>
            <h2 className="font-semibold text-base">
              {subSection === 'notas' && 'Notas Fiscais'}
              {subSection === 'contas' && 'Caixas, bancos e cartões'}
              {subSection === 'contatos' && 'Clientes/Forn.'}
              {subSection === 'categorias' && 'Categorias'}
            </h2>
          </div>
        </div>
        <div className="p-3">
          {subSection === 'notas' && <InvoicesManager />}
          {subSection === 'contas' && (
            <BankingWorkspace
              accounts={accounts} categories={categories} importRevision={importRevision}
              quickTransfer={quickTransfer}
              onQuickTransferConsumed={() => setQuickTransfer(false)}
              onSave={onSaveAccount}
              onChanged={onRefreshEntries}
              startDate={filters.startDate}
              endDate={filters.endDate}
              onPeriodChange={onPeriodChange}
            />
          )}
          {subSection === 'contatos' && <ContactsManager />}
          {subSection === 'categorias' && (
            <CategoriesManager categories={categories} onSave={onSaveCategory} />
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#f5f7fb] pb-24 dark:bg-background">
      {/* Sticky header: title + period */}
      <div className="sticky top-0 z-10 bg-background/95 backdrop-blur border-b">
        <div className="flex items-center justify-between px-3 py-2.5 gap-2">
          <div className="min-w-0">
            <Link to={FINANCE_CENTRAL_PATH} className="flex items-center gap-1 text-xs text-muted-foreground"><ArrowLeft size={14}/> Central Financeira</Link>
            <h1 className="text-lg font-semibold tracking-tight">Financeiro <span className="text-xs font-normal text-muted-foreground">· Amor de Família</span></h1>
            {(section==='resumo'||section==='receber'||section==='pagar'||section==='gestao')&&<Popover>
              <PopoverTrigger asChild>
                <button className="text-xs text-muted-foreground inline-flex items-center gap-1 active:opacity-60">
                  <CalendarIcon className="h-3 w-3" /> {periodLabel}
                </button>
              </PopoverTrigger>
              <PopoverContent className="w-auto p-0 pointer-events-auto" align="start">
                <CalendarComponent
                  mode="range"
                  selected={{ from: filters.startDate, to: filters.endDate }}
                  onSelect={(r) => onPeriodChange(r?.from, r?.to)}
                  locale={ptBR}
                />
                <div className="p-2 border-t flex justify-end">
                  <Button size="sm" variant="ghost" onClick={() => {
                    onPeriodChange(startOfMonth(new Date()), endOfMonth(new Date()));
                  }}>
                    Este mês
                  </Button>
                </div>
              </PopoverContent>
            </Popover>}
          </div>
          <Button size="icon" variant="outline" onClick={()=>setGlobalSearchOpen(true)} aria-label="Pesquisar em todos os períodos"><Search className="h-4 w-4"/></Button>
        </div>
      </div>
      {section!=='canais'&&section!=='fluxo'&&(filters.salesChannel||filters.marketplaceAccount||(filters.dateBasis&&filters.dateBasis!=='due_date'))&&
        <Button variant="outline" size="sm" className="mx-3 mt-2 h-auto max-w-[92%] whitespace-normal" onClick={onResetFilters}>
          Filtros ativos · {[filters.salesChannel&&salesChannelLabel(filters.salesChannel),filters.marketplaceAccount,filters.dateBasis==='payment_date'?'Quitação':filters.dateBasis==='competence_date'?'Competência':''].filter(Boolean).join(' · ')} × Limpar
        </Button>}
      {globalSearchOpen && <GlobalFinancialSearchDialog open={globalSearchOpen} onOpenChange={setGlobalSearchOpen}/>}
      {section!=='canais'&&section!=='fluxo'&&(loading||readError)&&<div role={readError?'alert':'status'} className="px-3 pt-3 text-sm text-muted-foreground">{readError||'Consultando lançamentos…'} {readError&&<Button size="sm" variant="outline" onClick={onRefreshEntries}>Consultar novamente</Button>}</div>}

      {/* Section content */}
      {periodCloseOpen&&<PeriodClosingDialog open={periodCloseOpen} onOpenChange={setPeriodCloseOpen}/>}
      {importMode&&<StatementImporter open initialMode={importMode} onOpenChange={open=>{if(!open)setImportMode(null);}}
        accounts={accounts} categories={categories} onImported={()=>{onRefreshEntries?.();setImportRevision(r=>r+1);}}/>}
      {categoryReviewOpen&&<UncategorizedReviewDialog open={categoryReviewOpen} onOpenChange={setCategoryReviewOpen} categories={categories} onChanged={onRefreshEntries}/>}
      {integrityOpen&&<FinancialIntegrityDialog open={integrityOpen} onOpenChange={setIntegrityOpen} onChanged={onRefreshEntries}/>}

      {section==='canais'&&<main className="min-w-0 px-3 pt-3">
        <ChannelReceivablesSection selection={channel} onSelect={openChannel} onRefresh={onRefreshEntries}
          onOpenAccounts={()=>setSubSection('contas')} onImport={setImportMode}
          simulationPath={costSimulationPath('shopee')} importRevision={importRevision}/>
      </main>}
      {section === 'resumo' && (
        <>
          {!loading&&!readError&&<>
            <button type="button" className="mx-3 mt-3 block w-[calc(100%-1.5rem)] rounded-xl border bg-card p-4 text-left [overflow-wrap:anywhere]" onClick={() => setSubSection('contas')}>
              <span className="block text-sm text-muted-foreground">Saldo registrado · caixas e bancos</span>
              <strong className="block text-2xl tabular-nums">{registered == null ? 'Indisponível' : formatCurrency(registered)}</strong>
            </button>
            <ResumoView totals={totals} cash={cash}/>
          </>}
          <section aria-label="Operações rápidas" className="space-y-2 px-3 pt-3">
            <h2 className="text-sm font-semibold">Novo lançamento</h2>
            <div className="grid grid-cols-3 gap-2">
            <Button variant="outline" aria-label="Nova conta a receber" className="h-auto min-h-14 flex-col gap-1 text-xs" onClick={() => openCreate('receber')}><TrendingUp className="h-4 w-4 text-emerald-600" /> Receber</Button>
            <Button variant="outline" aria-label="Nova conta a pagar" className="h-auto min-h-14 flex-col gap-1 text-xs" onClick={() => openCreate('pagar')}><TrendingDown className="h-4 w-4 text-red-500" /> Pagar</Button>
            <Button variant="outline" className="h-auto min-h-14 flex-col gap-1 text-xs" onClick={() => { setQuickTransfer(true); setSubSection('contas'); }}><ArrowRightLeft className="h-4 w-4 text-blue-600" /> Transferir</Button>

            </div>
          </section>
          <div className="mt-2 grid grid-cols-2 gap-2 px-3">
            <Button variant="outline" className="min-h-11 px-1 text-xs" onClick={()=>setSubSection('contas')}><Wallet/>Caixas e bancos</Button>
            <Button variant="outline" className="min-h-11 px-1 text-xs" onClick={openCards}>Cartões e faturas</Button>
          </div>
          {!loading&&!readError&&<div className="p-3">
            <ChannelBreakdown entries={entries} onOpen={openChannel} onUnassigned={()=>setSection('receber')}/>
          </div>}
          <div className="mx-3 mb-4"><FinancialInsightsNav /></div>
        </>
      )}

      {(section === 'fluxo' || section === 'gestao') && <main className="min-w-0 space-y-3 p-3">
        <FinancialInsightsNav />
        {section === 'fluxo' ? <StrategicPositionPanel refreshToken={entries}/> : <>
          <h2 className="font-semibold">Indicadores do período</h2>
          <Button variant="outline" onClick={() => setSection('resumo')}>Ver saldo e vencimentos</Button>
          <StrategicAnalysisPanel cash={cash}/>
        </>}
      </main>}

      {section === 'mais' && (
        <div className="space-y-4 pb-3">
          <section aria-label="Contas, cartões e cadastros" className="space-y-2">
            <h2 className="px-3 pt-3 text-sm font-semibold">Contas, cartões e cadastros</h2>

            <div className="grid gap-2 px-3">
              <Button variant="outline" className="min-h-11 justify-start" onClick={()=>setPeriodCloseOpen(true)}>Fechamento financeiro</Button>
              <Button asChild variant="outline" className="min-h-11 justify-start"><Link to={COST_MANAGEMENT_PATH}>Gestão de custos B1–B9</Link></Button>
              <Button asChild variant="outline" className="min-h-11 justify-start"><Link to={costSimulationPath('manual')}>Precificação manual</Link></Button>
            </div>
            <MaisView onOpen={setSubSection} />
          </section>
          <section aria-label="Importações e conferência financeira" className="px-3 space-y-2">
            <h3 className="text-sm font-semibold">Importar e conferir</h3>
            <Button variant="outline" className="w-full justify-start" onClick={()=>setImportMode('statement')}>Importar extrato / fatura</Button>
            <Button variant="outline" className="w-full justify-start" onClick={()=>setCategoryReviewOpen(true)}>Revisar lançamentos sem categoria</Button>
            <Button variant="outline" className="w-full justify-start" onClick={()=>setIntegrityOpen(true)}>Revisar integridade e integrações</Button>
          </section>
        </div>
      )}

      {!loading&&!readError&&(section === 'receber' || section === 'pagar' || section === 'resumo') && (
        <>
          {/* Quick totals strip (always visible on list sections) */}
          {(section === 'receber' || section === 'pagar') && (
            <div className="px-3 pt-3 grid grid-cols-2 gap-2">
              <MiniStat
                label={section === 'receber' ? 'A receber' : 'A pagar'}
                value={section === 'receber' ? totals.receberAberto : totals.pagarAberto}
                tone={section === 'receber' ? 'positive' : 'negative'}
              />
              <MiniStat
                label={section === 'receber' ? 'Recebido acumulado' : 'Pago acumulado'}
                value={section === 'receber' ? totals.recebido : totals.pago}
                tone="muted"
              />
            </div>
          )}

          {section === 'resumo' && (
            <div className="px-3">
              <h3 className="text-sm font-semibold text-muted-foreground mb-2 px-1">
                Próximos vencimentos
              </h3>
            </div>
          )}

          {/* Search + status filter */}
          {(section === 'receber' || section === 'pagar') && (
            <div className="px-3 pt-3 space-y-2">
              <LedgerFocusBar type={section} entries={entries.filter(e => e.type === section)} value={focus}
                onChange={next => setFocusByType(current => ({ ...current, [section]: next }))} />
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                  placeholder="Buscar descrição, contato..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="pl-9 h-11"
                />
              </div>
              <div className="flex gap-1.5 overflow-x-auto pb-1 -mx-3 px-3 scrollbar-none">
                {(['all', 'em_aberto', 'atrasada', 'parcial', 'pago'] as const).map(s => (
                  <button
                    key={s}
                    onClick={() => setStatusFilter(s)}
                    className={cn(
                      'shrink-0 px-3 py-1.5 rounded-full text-xs font-medium border transition-colors',
                      statusFilter === s
                        ? 'bg-primary text-primary-foreground border-primary'
                        : 'bg-card text-muted-foreground border-border',
                    )}
                  >
                    {s === 'all' ? 'Todos' : STATUS_LABELS[s as EntryStatus]}
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-2"><Select value={channelFilter} onValueChange={setChannelFilter}><SelectTrigger className="h-10"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">Todos os canais</SelectItem>{SALES_CHANNELS.map(c => <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>)}</SelectContent></Select><Select value={channelAccountFilter} onValueChange={setChannelAccountFilter}><SelectTrigger className="h-10"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">Todas as lojas</SelectItem>{channelAccounts.map(a => <SelectItem key={a} value={a}>{a}</SelectItem>)}</SelectContent></Select></div>
            </div>
          )}

          {/* A home mostra somente três compromissos; mais cinco seguem disponíveis. */}
          <div className="px-3 py-3 space-y-2">
            {section === 'resumo' ? (
              <section aria-label="Agenda compacta" className="space-y-2">
                {upcomingEntries.length === 0 ? <p className="rounded-lg border p-3 text-sm text-muted-foreground">Nenhum compromisso pendente no período consultado.</p> :
                  upcomingEntries.slice(0, 3).map((entry: FinancialEntry) => (
                <EntryCard key={entry.id} entry={entry}
                  onEdit={() => openEdit(entry)}
                  onDelete={async()=>{try{await onDeleteEntry(entry.id);toast.success('Obrigação excluída.');}catch(e){toast.error(e instanceof Error?e.message:'Exclusão não confirmada.');}}}
                  onPay={() => setPaymentEntry(entry)}
                  onCredit={onRefreshEntries?()=>setCreditEntry(entry):undefined}
                  onHistory={onRefreshEntries?()=>setHistoryEntry(entry):undefined}
                />
              ))}
                {upcomingEntries.length > 3 && <details className="rounded-lg border bg-card">
                  <summary className="cursor-pointer p-3 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Ver mais {upcomingEntries.length - 3} compromisso(s)</summary>
                  <div className="space-y-2 border-t p-3">{upcomingEntries.slice(3).map((entry: FinancialEntry) => (
                <EntryCard key={entry.id} entry={entry}
                  onEdit={() => openEdit(entry)}
                  onDelete={async()=>{try{await onDeleteEntry(entry.id);toast.success('Obrigação excluída.');}catch(e){toast.error(e instanceof Error?e.message:'Exclusão não confirmada.');}}}
                  onPay={() => setPaymentEntry(entry)}
                  onCredit={onRefreshEntries?()=>setCreditEntry(entry):undefined}
                  onHistory={onRefreshEntries?()=>setHistoryEntry(entry):undefined}
                />
              ))}</div>
                </details>}
              </section>
            ) : visibleEntries.length === 0 ? (
              <div className="text-center py-10 text-sm text-muted-foreground">Nenhum lançamento.</div>
            ) : visibleEntries.map((entry: FinancialEntry) => (
                <EntryCard key={entry.id} entry={entry}
                  onEdit={() => openEdit(entry)}
                  onDelete={async()=>{try{await onDeleteEntry(entry.id);toast.success('Obrigação excluída.');}catch(e){toast.error(e instanceof Error?e.message:'Exclusão não confirmada.');}}}
                  onPay={() => setPaymentEntry(entry)}
                  onCredit={onRefreshEntries?()=>setCreditEntry(entry):undefined}
                  onHistory={onRefreshEntries?()=>setHistoryEntry(entry):undefined}
                />
              ))}
          </div>
        </>
      )}

      {(section === 'receber' || section === 'pagar') && (
        <button type="button"
          onClick={() => openCreate(section)}
          className="fixed bottom-20 right-4 z-30 h-14 w-14 rounded-full bg-primary text-primary-foreground shadow-lg shadow-primary/30 flex items-center justify-center active:scale-95 transition-transform"
          aria-label={section === 'receber' ? 'Nova conta a receber' : 'Nova conta a pagar'}>
          <Plus className="h-6 w-6" />
        </button>
      )}

      {/* Bottom navigation */}
      <nav className="fixed bottom-0 inset-x-0 z-20 bg-background/95 backdrop-blur border-t pb-[env(safe-area-inset-bottom)]">
        <div className="grid grid-cols-5 h-16">
          <NavBtn icon={<Wallet className="h-5 w-5" />} label="Resumo" active={section==='resumo'} onClick={() => setSection('resumo')} />
          <NavBtn icon={<TrendingUp className="h-5 w-5" />} label="Receber" active={section==='receber'} onClick={() => { setSection('receber'); setStatusFilter('all'); }} />
          <NavBtn icon={<TrendingDown className="h-5 w-5" />} label="Pagar" active={section==='pagar'} onClick={() => { setSection('pagar'); setStatusFilter('all'); }} />
          <NavBtn icon={<ShoppingBag className="h-5 w-5" />} label="Canais" active={section==='canais'} onClick={() => openChannel(channel)} />
          <NavBtn icon={<MoreVertical className="h-5 w-5" />} label="Mais" active={section==='mais'} onClick={() => setSection('mais')} />
        </div>
      </nav>


      {/* Quick entry form (sheet) */}
      <Sheet open={formOpen} onOpenChange={(o) => { if(submitting.current)return;setFormOpen(o); if (!o) resetForm(); }}>
        <SheetContent side="bottom" className="h-[92vh] rounded-t-2xl p-0 flex flex-col">
          <SheetHeader className="px-4 pt-4 pb-2 border-b">
            <SheetTitle className="text-left flex items-center gap-2">
              {editing ? 'Editar lançamento' : formType === 'receber' ? 'Nova conta a receber' : 'Nova conta a pagar'}
            </SheetTitle>
          </SheetHeader>
          <div className="flex-1 overflow-y-auto p-4 space-y-3">
            {purchaseProtected && <p role="note" className="rounded-md border p-3 text-sm text-muted-foreground">Compra vinculada: tipo e valor protegidos. O administrador pode corrigir o vencimento de parcela em aberto, sem baixa ou conciliação; a data anterior fica no histórico.</p>}
            {formError&&<p role="alert" className="rounded border border-destructive p-2 text-sm text-destructive">{formError}</p>}
            {!editing&&!needsReview&&<EntryTemplatePicker entries={entries} categories={categories} type={formType} onApply={t=>setForm(f=>({...f,description:t.description,category_id:t.category_id}))}/>}
            {/* Type toggle */}
            <div className="grid grid-cols-2 gap-2">
              <button
                disabled={purchaseProtected}
                onClick={() => {setFormType('receber');setForm(f=>({...f,category_id:''}));}}
                className={cn(
                  'h-12 rounded-lg border-2 font-semibold text-sm flex items-center justify-center gap-2 transition-colors',
                  formType === 'receber' ? 'border-emerald-500 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' : 'border-border text-muted-foreground',
                )}
              >
                <TrendingUp className="h-4 w-4" /> A receber
              </button>
              <button
                disabled={purchaseProtected}
                onClick={() => {setFormType('pagar');setForm(f=>({...f,category_id:''}));}}
                className={cn(
                  'h-12 rounded-lg border-2 font-semibold text-sm flex items-center justify-center gap-2 transition-colors',
                  formType === 'pagar' ? 'border-rose-500 bg-rose-500/10 text-rose-700 dark:text-rose-300' : 'border-border text-muted-foreground',
                )}
              >
                <TrendingDown className="h-4 w-4" /> A pagar
              </button>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs">Valor *</Label>
              <Input
                type="text"
                inputMode="decimal"
                placeholder="0,00"
                readOnly={purchaseProtected}
                value={form.value}
                onChange={(e) => setForm(f => ({ ...f, value: e.target.value }))}
                className="h-14 text-2xl font-bold text-center"
              />
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs">Descrição *</Label>
              <Input
                placeholder="Ex.: Venda mesa de jantar"
                value={form.description}
                onChange={(e) => setForm(f => ({ ...f, description: e.target.value }))}
                className="h-11"
              />
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs">{formType==='pagar'?'Fornecedor':'Cliente'} vinculado</Label>
              <ContactPicker type={formType} value={linkedContact} onChange={setLinkedContact}/>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1.5">
                <Label className="text-xs">Vencimento</Label>
                <Input
                  type="date"
                  readOnly={!dueDateEditable}
                  value={form.due_date}
                  onChange={(e) => setForm(f => ({ ...f, due_date: e.target.value }))}
                  className="h-11"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">Categoria</Label>
                <Select value={form.category_id} onValueChange={(v) => setForm(f => ({ ...f, category_id: v }))}>
                  <SelectTrigger className="h-11"><SelectValue placeholder="Selecione" /></SelectTrigger>
                  <SelectContent>
                    {categories.filter(c => c.is_active && (c.type === formType || c.type === 'ambos')).map(c => (
                      <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs">Conta</Label>
              <Select value={form.account_id} onValueChange={(v) => setForm(f => ({ ...f, account_id: v }))}>
                <SelectTrigger className="h-11"><SelectValue placeholder="Caixa / banco" /></SelectTrigger>
                <SelectContent>
                  {accounts.map(a => (
                    <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="grid grid-cols-2 gap-2"><div className="space-y-1.5"><Label className="text-xs">Canal</Label><Select value={form.sales_channel || 'none'} onValueChange={v => setForm(f => ({ ...f, sales_channel: v === 'none' ? '' : v }))}><SelectTrigger className="h-11"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="none">Não se aplica</SelectItem>{SALES_CHANNELS.map(c => <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>)}</SelectContent></Select></div><div className="space-y-1.5"><Label className="text-xs">Conta do canal</Label><Input className="h-11" value={form.marketplace_account} onChange={e => setForm(f => ({ ...f, marketplace_account: e.target.value }))} placeholder="Ex.: Shopee Viviane" /></div></div>

            <div className="space-y-1.5">
              <Label className="text-xs">Observações</Label>
              <Textarea
                rows={2}
                value={form.notes}
                onChange={(e) => setForm(f => ({ ...f, notes: e.target.value }))}
              />
            </div>
          </div>
          <div className="p-3 border-t bg-background flex gap-2 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            <Button variant="outline" className="flex-1 h-12" disabled={saving} onClick={() => setFormOpen(false)}>
              Cancelar
            </Button>
            <Button className="flex-1 h-12 font-semibold" disabled={saving||needsReview} onClick={submitForm}>
              {saving?'Salvando...':editing ? 'Salvar' : 'Adicionar'}
            </Button>
          </div>
        </SheetContent>
      </Sheet>

      {historyEntry&&<HistoricalPurchaseSettlementDialog entry={historyEntry} onClose={()=>setHistoryEntry(null)} onApplied={()=>onRefreshEntries?.()}/>}
      {creditEntry&&<SupplierCreditDialog entry={creditEntry} onClose={()=>setCreditEntry(null)} onApplied={()=>onRefreshEntries?.()}/>}
      {/* Payment dialog */}
      {paymentEntry && (
        <PaymentDialog
          open={!!paymentEntry}
          onOpenChange={(o) => !o && setPaymentEntry(null)}
          entry={paymentEntry}
          accounts={accounts}
          onAdvanced={()=>{setAdvancedEntry(paymentEntry);setPaymentEntry(null);}}
          onConfirm={async (value, accountId, notes, paymentDate) => {
            await onRegisterPayment(paymentEntry.id, value, accountId, notes, paymentDate);
            setPaymentEntry(null);
          }}
        />
      )}
      {advancedEntry&&<AdvancedPaymentDialog open={!!advancedEntry} onOpenChange={v=>{if(!v)setAdvancedEntry(null);}}
        entries={[advancedEntry]} accounts={accounts} categories={categories} isPartial={false}
        onConfirm={onRegisterPayment} onUpdateEntry={onUpdateEntry}/>}
    </div>
  );
}

// ============ Sub-components ============

function NavBtn({ icon, label, active, onClick }: { icon: React.ReactNode; label: string; active: boolean; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      aria-current={active?'page':undefined}
      className={cn(
        'flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors active:scale-95',
        active ? 'text-primary' : 'text-muted-foreground',
      )}
    >
      {icon}
      <span>{label}</span>
    </button>
  );
}

function MiniStat({ label, value, tone }: { label: string; value: number; tone: 'positive' | 'negative' | 'muted' }) {
  return (
    <Card className="p-3">
      <div className="text-[11px] text-muted-foreground">{label}</div>
      <div className={cn(
        'text-base font-bold tabular-nums leading-tight mt-0.5',
        tone === 'positive' && 'text-emerald-600 dark:text-emerald-400',
        tone === 'negative' && 'text-rose-600 dark:text-rose-400',
      )}>
        {formatCurrency(value)}
      </div>
    </Card>
  );
}

function ResumoView({ totals, cash }: { totals: any; cash: ReturnType<typeof useRealizedCash> }) {
  return (
    <div className="p-3 space-y-3">
      {/* Saldo hero */}
      <Card className={cn(
        'p-4 border-l-4',
        totals.resultado >= 0 ? 'border-l-emerald-500' : 'border-l-rose-500',
      )}>
        <div className="text-xs text-muted-foreground uppercase tracking-wide">Diferença nominal do período</div>
        <div className={cn(
          'text-2xl font-bold tabular-nums mt-1 [overflow-wrap:anywhere]',
          totals.resultado >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400',
        )}>
          {formatCurrency(totals.resultado)}
        </div>
        <div className="text-[11px] text-muted-foreground mt-1">
          Variação de caixa (inclui transferências): <span className="font-medium text-foreground">{cash.report ? formatCurrency(cash.report.net) : cash.loading ? 'Consultando…' : 'Indisponível'}</span>
          {cash.error && <p role="alert">{cash.error}</p>}
        </div>
      </Card>

      {/* Grid */}
      <div className="grid grid-cols-2 gap-2">
        <Card className="p-3">
          <div className="flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400">
            <TrendingUp className="h-3.5 w-3.5" />
            <span className="text-[11px] font-medium uppercase">Obrigações a receber</span>
          </div>
          <div className="text-lg font-bold tabular-nums mt-1">{formatCurrency(totals.entradas)}</div>
          <div className="text-[10px] text-muted-foreground">Recebido no caixa: {cash.report ? formatCurrency(cash.report.incoming) : '—'}</div>
        </Card>
        <Card className="p-3">
          <div className="flex items-center gap-1.5 text-rose-600 dark:text-rose-400">
            <TrendingDown className="h-3.5 w-3.5" />
            <span className="text-[11px] font-medium uppercase">Obrigações a pagar</span>
          </div>
          <div className="text-lg font-bold tabular-nums mt-1">{formatCurrency(totals.saidas)}</div>
          <div className="text-[10px] text-muted-foreground">Pago no caixa: {cash.report ? formatCurrency(cash.report.outgoing) : '—'}</div>
        </Card>
      </div>
    </div>
  );
}

function MaisView({ onOpen }: { onOpen: (s: SubSection) => void }) {
  const items: { id: SubSection; icon: React.ReactNode; label: string; hint: string }[] = [
    { id: 'notas', icon: <FileText className="h-5 w-5" />, label: 'Notas Fiscais', hint: 'Emitir, validar e baixar' },
    { id: 'contas', icon: <Wallet className="h-5 w-5" />, label: 'Caixas, bancos e cartões', hint: 'Saldos, extratos e faturas' },
    { id: 'contatos', icon: <Users className="h-5 w-5" />, label: 'Clientes e Fornecedores', hint: 'Cadastro e histórico' },
    { id: 'categorias', icon: <Tag className="h-5 w-5" />, label: 'Categorias', hint: 'Plano de contas' },
  ];
  return (
    <div className="px-3 space-y-2">
      <p className="text-xs text-muted-foreground">Selecione um cadastro ou consulta.</p>
      {items.map(i => (
        <button
          key={i.id}
          onClick={() => onOpen(i.id)}
          className="w-full flex items-center gap-3 p-4 rounded-lg bg-card border active:bg-muted/60 transition-colors text-left"
        >
          <div className="h-10 w-10 rounded-lg bg-primary/10 text-primary flex items-center justify-center shrink-0">
            {i.icon}
          </div>
          <div className="flex-1 min-w-0">
            <div className="font-semibold text-sm">{i.label}</div>
            <div className="text-xs text-muted-foreground">{i.hint}</div>
          </div>
          <ChevronRight className="h-4 w-4 text-muted-foreground" />
        </button>
      ))}
    </div>
  );
}

function EntryCard({
  entry, onEdit, onDelete, onPay,onCredit,onHistory,
}: {
  entry: FinancialEntry;
  onEdit: () => void;
  onDelete: () => void;
  onPay: () => void;
  onCredit?:()=>void;
  onHistory?:()=>void;
}) {
  const status = getEntryStatus(entry);
  const isReceber = entry.type === 'receber';
  const managed=!!entry.card_statement_consolidated;
  const remaining = remainingPrincipal(entry);
  return (
    <Card className={cn(
      'p-3 border-l-4 active:bg-muted/30 transition-colors',
      isReceber ? 'border-l-emerald-500' : 'border-l-rose-500',
    )}>
      <div className="flex items-start gap-2">
        <div className="flex-1 min-w-0" onClick={managed?undefined:onEdit}>
          <div className="flex items-center gap-1.5 mb-0.5">
            <Badge className={cn('text-[9px] py-0 h-4 px-1.5', STATUS_COLORS[status])}>
              {managed?'Integrada à fatura':Number(entry.value_historical_settlement??0)>0?(entry.type==='receber'?'Histórico marketplace':'Quitada por histórico'):supplierCredit(entry)>0?'Liquidada por crédito':STATUS_LABELS[status]}
            </Badge>
            <span className="text-[10px] text-muted-foreground">
              Vence {format(parseISO(entry.due_date), 'dd/MM', { locale: ptBR })}
            </span>
          </div>
          <div className="text-sm font-semibold truncate">{entry.description || 'Sem descrição'}</div>
          {entry.contact?.name && (
            <div className="text-xs text-muted-foreground truncate">{entry.contact.name}</div>
          )}
          {(entry.sales_channel || entry.marketplace_account) && <div className="text-[11px] text-muted-foreground">{salesChannelLabel(entry.sales_channel)}{entry.marketplace_account ? ` · ${entry.marketplace_account}` : ''}</div>}
          <div className={cn(
            'text-lg font-bold tabular-nums mt-1',
            isReceber ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400',
          )}>
            {isReceber ? '+' : '−'} {formatCurrency(entry.value)}
          </div>
          {Number(entry.value_historical_settlement??0)>0&&<p className="text-xs text-muted-foreground">{entry.type==='receber'?'Liberação anterior ao corte · não conciliada no banco':'Quitação histórica · sem nova movimentação'}</p>}
                          {supplierCredit(entry)>0&&<p className="text-xs text-muted-foreground">Caixa {formatCurrency(entry.value_paid)} · Crédito {formatCurrency(supplierCredit(entry))}</p>}
          {entry.value_paid > 0 && status !== 'pago' && (
            <div className="text-[10px] text-muted-foreground">
              Pago {formatCurrency(entry.value_paid)} • Resta {formatCurrency(remaining)}
            </div>
          )}
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0">
              <MoreVertical className="h-4 w-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-48 bg-popover z-50">
            {status !== 'pago' && !managed && (
              <DropdownMenuItem onClick={onPay}>
                <CheckCircle2 className="h-4 w-4 mr-2" /> Registrar pagamento
              </DropdownMenuItem>
            )}
            {onHistory&&(canRecognizeHistoricalPurchase(entry)||Number(entry.value_historical_settlement??0)>0)&&<DropdownMenuItem onClick={onHistory}>{Number(entry.value_historical_settlement??0)>0?'Reverter quitação histórica':'Regularizar quitação histórica'}</DropdownMenuItem>}
            {status!=='pago'&&!managed&&entry.type==='pagar'&&entry.purchase_order_id&&onCredit&&<DropdownMenuItem onClick={onCredit}>Compensar crédito do fornecedor</DropdownMenuItem>}
            {financialOriginLinks(entry).map(link=><DropdownMenuItem key={link.to} asChild><Link to={link.to}>{link.label}</Link></DropdownMenuItem>)}
            {!managed&&<DropdownMenuItem onClick={onEdit}>
              <Edit className="h-4 w-4 mr-2" /> Editar
            </DropdownMenuItem>}
            <DropdownMenuSeparator />
            {!managed&&<DropdownMenuItem
              className="text-destructive focus:text-destructive"
              onClick={() => { if (confirm('Excluir este lançamento?')) onDelete(); }}
            >
              <Trash2 className="h-4 w-4 mr-2" /> Excluir
            </DropdownMenuItem>}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </Card>
  );
}
