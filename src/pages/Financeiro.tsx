import { BankAccountsManagement } from '@/components/financial/BankAccountsManagement';
import {PeriodClosingDialog} from '@/components/financial/PeriodClosingDialog';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import FinancialContextCentral from './FinancialContextCentral';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { Calendar } from '@/components/ui/calendar';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { MobileHeader } from '@/components/ui/mobile-header';
import { 
  FinancialDashboard, 
  FinancialEntriesList, 
  AccountsManager,
  CategoriesManager,
  ContactsManager,
  PricingManagerV2,
  ShopeeEconomicMotor,
  InvoicesManager,
  StatementImporter,
} from '@/components/financial';
import { ShopeeReceiptAssistDialog } from '@/components/financial/ShopeeReceiptAssistDialog';
import { GlobalFinancialSearchDialog } from '@/components/financial/GlobalFinancialSearchDialog';
import { CreditCardsManagement } from '@/components/financial/CreditCardsManagement';
import { MobileFinancialView } from '@/components/financial/MobileFinancialView';
import { useFinancial, EntryStatus } from '@/hooks/useFinancial';
import { Users, DollarSign, FileText, Upload } from 'lucide-react';
import { format, startOfMonth, endOfMonth } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { CalendarIcon, Calculator, LayoutDashboard, TrendingDown, TrendingUp, Wallet, Tag, ArrowRightLeft, ShoppingBag } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { SALES_CHANNELS } from '@/lib/salesChannels';
import { UncategorizedReviewDialog } from '@/components/financial/UncategorizedReviewDialog';
import { FinancialIntegrityDialog } from '@/components/financial/FinancialIntegrityDialog';
import { MarketplaceSettlementDialog } from '@/components/financial/MarketplaceSettlementDialog';
import { useIsMobile } from '@/hooks/use-mobile';
export default function Financeiro() {
  const [params] = useSearchParams();
  return params.get('central') === '1' ? <FinancialContextCentral /> : <BusinessFinanceiro />;
}

function BusinessFinanceiro() {
  const isMobile = useIsMobile();
  const [receiptAssistOpen,setReceiptAssistOpen]=useState(false);
  const [receiptInitial,setReceiptInitial]=useState<{shop:string;date:string;amount:string}|null>(null);
  const [periodCloseOpen,setPeriodCloseOpen]=useState(false);
  const [globalSearchOpen,setGlobalSearchOpen]=useState(false);
  const [activeTab, setActiveTab] = useState('dashboard');
  const [quickAction, setQuickAction] = useState<'receber' | 'pagar' | 'contas' | null>(null);
  const openQuickAction = (target: 'receber' | 'pagar' | 'contas') => {
    setActiveTab(target);
    setQuickAction(target);
  };
  const [importerOpen, setImporterOpen] = useState(false);
  const [reviewImportedOpen, setReviewImportedOpen] = useState(false);
  const [integrityOpen, setIntegrityOpen] = useState(false);
  const [settlementOpen, setSettlementOpen] = useState(false);
  const [pagarStatus, setPagarStatus] = useState<EntryStatus | 'all'>('all');
  const [receberStatus, setReceberStatus] = useState<EntryStatus | 'all'>('all');
  const [pagarSearch, setPagarSearch] = useState('');
  const [receberSearch, setReceberSearch] = useState('');
  
  const {
    entries,
    categories,
    accounts,
    loading,
    readError,
    fetchAccounts,
    filters,
    setFilters,
    fetchEntries,
    createEntry,
    updateEntry,
    deleteEntry,
    registerPayment,
    conciliateEntry,
    exportToCSV,
    saveAccount,
    saveCategory,
    getDashboardSummary,
  } = useFinancial();


  const handleDateRangeChange = (start: Date | undefined, end: Date | undefined) => {
    const newFilters = {
      ...filters,
      startDate: start || startOfMonth(new Date()),
      endDate: end || endOfMonth(new Date()),
    };
    setFilters(newFilters);
    fetchEntries(newFilters);
  };

  const applyGlobalFilter = (updates: Partial<typeof filters>) => {
    const next = { ...filters, ...updates };
    setFilters(next); fetchEntries(next);
  };
  const channelAccounts = Array.from(new Set(entries.map(e => e.marketplace_account).filter(Boolean))) as string[];

  if (isMobile) {
    return (
      <MobileFinancialView
        entries={entries}
        categories={categories}
        accounts={accounts}
        loading={loading}
        readError={readError}
        filters={filters}
        onPeriodChange={handleDateRangeChange}
        onCreateEntry={createEntry}
        onUpdateEntry={updateEntry}
        onDeleteEntry={deleteEntry}
        onRegisterPayment={registerPayment}
        onRefreshEntries={() => {fetchEntries();fetchAccounts();}}
        onSaveAccount={saveAccount}
        onSaveCategory={saveCategory}
      />
    );
  }

  return (
    <div className="min-h-screen bg-background">
      <MobileHeader title="Financeiro" showBack />

      <div className="container mx-auto p-4 space-y-4">
        <header className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-3 md:p-4" aria-label="Início do Financeiro">
          <div className="min-w-0">
            <h1 className="text-xl font-semibold">Financeiro — visão executiva</h1>
            <p className="text-sm text-muted-foreground">Operações, compromissos e análise financeira com fontes distintas.</p>
            <p className="mt-1 text-xs font-medium text-muted-foreground">Financeiro empresarial atual · outros contextos ainda não habilitados</p>
          </div>
          <Button variant="outline" className="min-h-11" onClick={()=>setGlobalSearchOpen(true)}>Pesquisar lançamentos em todos os períodos</Button>
        </header>
        {receiptAssistOpen && <ShopeeReceiptAssistDialog open={receiptAssistOpen} onOpenChange={setReceiptAssistOpen} initial={receiptInitial} onChanged={() => {fetchEntries();fetchAccounts();}}/>}
      {globalSearchOpen && <GlobalFinancialSearchDialog open={globalSearchOpen} onOpenChange={setGlobalSearchOpen}/>}

        {periodCloseOpen&&<PeriodClosingDialog open={periodCloseOpen} onOpenChange={setPeriodCloseOpen}/>}
        <section aria-label="Operações rápidas" className="space-y-2">
          <h2 className="text-sm font-semibold">Operações do dia a dia</h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <Button variant="outline" className="min-h-12 justify-start gap-2" onClick={() => openQuickAction('receber')}><TrendingUp className="h-5 w-5 text-emerald-600" /> Receber · nova conta</Button>
            <Button variant="outline" className="min-h-12 justify-start gap-2" onClick={() => openQuickAction('pagar')}><TrendingDown className="h-5 w-5 text-red-500" /> Pagar · nova conta</Button>
            <Button variant="outline" className="min-h-12 justify-start gap-2" onClick={() => openQuickAction('contas')}><ArrowRightLeft className="h-5 w-5 text-blue-600" /> Transferir entre contas</Button>
          </div>
          <details className="rounded-lg border bg-card">
            <summary className="cursor-pointer p-3 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Operações de marketplace e repasses</summary>
            <div className="grid gap-2 border-t p-3 sm:grid-cols-2">



          <Button variant="outline" className="h-auto py-3 justify-start gap-2" onClick={() => setSettlementOpen(true)}><ShoppingBag className="h-5 w-5 text-orange-600" /> Preparar repasse</Button>
          <Button variant="outline" className="h-auto py-3 justify-start gap-2" onClick={()=>{setReceiptInitial(null);setReceiptAssistOpen(true);}}><ShoppingBag className="h-4 w-4 text-orange-600"/> Recebimento Shopee</Button>
            </div>
          </details>
        </section>
        {/* Filtro temporal sempre visível; filtros operacionais avançados sob demanda. */}
        <section aria-label="Período e filtros financeiros" className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-medium">Período</span>
          <Popover>
            <PopoverTrigger asChild>
              <Button variant="outline" className="justify-start text-left font-normal">
                <CalendarIcon className="mr-2 h-4 w-4" />
                {filters.startDate && filters.endDate ? (
                  <>
                    {format(filters.startDate, "dd/MM/yyyy", { locale: ptBR })} -{' '}
                    {format(filters.endDate, "dd/MM/yyyy", { locale: ptBR })}
                  </>
                ) : (
                  <span>Selecionar período</span>
                )}
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-auto p-0" align="start">
              <Calendar
                mode="range"
                selected={{
                  from: filters.startDate,
                  to: filters.endDate,
                }}
                onSelect={(range) => {
                  handleDateRangeChange(range?.from, range?.to);
                }}
                locale={ptBR}
              />
            </PopoverContent>
          </Popover>
          
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              const start = startOfMonth(new Date());
              const end = endOfMonth(new Date());
              handleDateRangeChange(start, end);
            }}
          >
            Este mês
          </Button>
        </div>
        <details className="rounded-lg border bg-card">
          <summary className="cursor-pointer p-3 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Mais filtros, importação e conferência</summary>
          <div className="flex flex-wrap items-center gap-2 border-t p-3">
          <Select value={filters.dateBasis || 'due_date'} onValueChange={v => applyGlobalFilter({ dateBasis: v as any })}><SelectTrigger className="w-[190px]"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="due_date">Por vencimento</SelectItem><SelectItem value="competence_date">Por competência</SelectItem><SelectItem value="payment_date">Por data de quitação</SelectItem></SelectContent></Select>
          <Select value={filters.salesChannel || 'all'} onValueChange={v => applyGlobalFilter({ salesChannel: v === 'all' ? undefined : v, marketplaceAccount: undefined })}><SelectTrigger className="w-[190px]"><SelectValue placeholder="Todos os canais" /></SelectTrigger><SelectContent><SelectItem value="all">Todos os canais</SelectItem>{SALES_CHANNELS.map(c => <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>)}</SelectContent></Select>
          <Select value={filters.marketplaceAccount || 'all'} onValueChange={v => applyGlobalFilter({ marketplaceAccount: v === 'all' ? undefined : v })}><SelectTrigger className="w-[190px]"><SelectValue placeholder="Todas as lojas" /></SelectTrigger><SelectContent><SelectItem value="all">Todas as contas do canal</SelectItem>{channelAccounts.map(a => <SelectItem key={a} value={a}>{a}</SelectItem>)}</SelectContent></Select>

          <Button variant="outline" size="sm" onClick={() => setIntegrityOpen(true)} className="ml-auto">Revisar integrações</Button>
          <Button variant="outline" size="sm" onClick={() => setReviewImportedOpen(true)}>Revisar sem categoria</Button>
          <Button variant="outline" size="sm" onClick={() => setImporterOpen(true)} className="gap-2">
            <Upload className="h-4 w-4" /> Importar Extrato
          </Button>
          </div>
        </details>
        <div className="grid gap-2 sm:grid-cols-3" aria-label="Acessos frequentes">
          <CreditCardsManagement/>
          <BankAccountsManagement/>
          <Button variant="outline" onClick={()=>setImporterOpen(true)} className="min-h-11 gap-2"><Upload className="h-4 w-4"/> Importar extrato</Button>
        </div>
        <details className="rounded-lg border bg-card">
          <summary className="cursor-pointer p-3 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Fechamento e ferramentas adicionais</summary>
          <div className="border-t p-3"><Button variant="outline" onClick={()=>setPeriodCloseOpen(true)}>Fechamento financeiro</Button></div>
        </details>
        </section>

        <StatementImporter
          open={importerOpen}
          onOpenChange={setImporterOpen}
          accounts={accounts}
          categories={categories}
          onImported={() => {fetchEntries();fetchAccounts();}}
        />
        <UncategorizedReviewDialog open={reviewImportedOpen} onOpenChange={setReviewImportedOpen} categories={categories} onChanged={() => {fetchEntries();fetchAccounts();}} />
        <FinancialIntegrityDialog open={integrityOpen} onOpenChange={setIntegrityOpen} onChanged={() => {fetchEntries();fetchAccounts();}} />
        <MarketplaceSettlementDialog open={settlementOpen} onOpenChange={setSettlementOpen} onChanged={() => {fetchEntries();fetchAccounts();}} onOpenAccounts={()=>{setSettlementOpen(false);setActiveTab('contas');}} onInspectReceipt={initial=>{setReceiptInitial(initial);setSettlementOpen(false);setReceiptAssistOpen(true);}} />

        {readError&&<div role="alert" className="rounded border p-3 text-sm text-destructive">{readError} <Button variant="outline" size="sm" onClick={()=>fetchEntries()}>Consultar novamente</Button></div>}
        <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-3">
          <nav aria-label="Navegar no Financeiro por finalidade" className="rounded-xl border bg-card p-3 space-y-2">
            <h2 className="text-sm font-semibold">O que você precisa fazer?</h2>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              <Button type="button" variant={activeTab === "dashboard" ? "default" : "outline"} aria-pressed={activeTab === "dashboard"} onClick={() => setActiveTab("dashboard")} className="min-h-11 justify-start gap-2"><LayoutDashboard className="h-4 w-4"/> Visão geral</Button>
              <Button type="button" variant={activeTab === "receber" ? "default" : "outline"} aria-pressed={activeTab === "receber"} onClick={() => setActiveTab("receber")} className="min-h-11 justify-start gap-2"><TrendingUp className="h-4 w-4"/> Lançamentos a receber</Button>
              <Button type="button" variant={activeTab === "pagar" ? "default" : "outline"} aria-pressed={activeTab === "pagar"} onClick={() => setActiveTab("pagar")} className="min-h-11 justify-start gap-2"><TrendingDown className="h-4 w-4"/> Lançamentos a pagar</Button>
              <Button type="button" variant={activeTab === "contas" ? "default" : "outline"} aria-pressed={activeTab === "contas"} onClick={() => setActiveTab("contas")} className="min-h-11 justify-start gap-2"><Wallet className="h-4 w-4"/> Caixas e bancos</Button>
              <Button type="button" variant="outline" onClick={() => setImporterOpen(true)} className="min-h-11 justify-start gap-2"><Upload className="h-4 w-4"/> Importar extrato</Button>
              <Button type="button" variant="outline" onClick={() => setIntegrityOpen(true)} className="min-h-11 justify-start gap-2"><FileText className="h-4 w-4"/> Conferir integridade e integrações</Button>
            </div>
            <p className="text-xs text-muted-foreground">Cartões de crédito e contas bancárias: acessos frequentes acima. Importação e conferência mantêm suas validações existentes.</p>
          </nav>
          <details className="rounded-lg border bg-card">
            <summary className="cursor-pointer p-3 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Todas as áreas: notas fiscais, cadastros, valores e Motor Shopee</summary>
          <div className="border-t p-2">
          <TabsList className="flex h-auto w-full flex-wrap justify-start gap-1">
            <TabsTrigger value="dashboard" className="gap-2">
              <LayoutDashboard className="h-4 w-4" />
              {!isMobile && "Dashboard"}
            </TabsTrigger>
            <TabsTrigger value="receber" className="gap-2">
              <TrendingUp className="h-4 w-4" />
              {!isMobile && "A Receber"}
            </TabsTrigger>
            <TabsTrigger value="pagar" className="gap-2">
              <TrendingDown className="h-4 w-4" />
              {!isMobile && "A Pagar"}
            </TabsTrigger>
            {!isMobile && (
              <>
                <TabsTrigger value="notas" className="gap-2">
                  <FileText className="h-4 w-4" />
                  Nota Fiscal
                </TabsTrigger>
                <TabsTrigger value="contas" className="gap-2">
                  <Wallet className="h-4 w-4" />
                  Caixas/Bancos
                </TabsTrigger>
                <TabsTrigger value="contatos" className="gap-2">
                  <Users className="h-4 w-4" />
                  Clientes/Forn.
                </TabsTrigger>
                <TabsTrigger value="categorias" className="gap-2">
                  <Tag className="h-4 w-4" />
                  Categorias
                </TabsTrigger>
                <TabsTrigger value="valores" className="gap-2">
                  <DollarSign className="h-4 w-4" />
                  Valores
                </TabsTrigger>
                <TabsTrigger value="motor-shopee" className="gap-2">
                  <Calculator className="h-4 w-4" />
                  Motor Shopee
                </TabsTrigger>
              </>
            )}
          </TabsList>
          </div>
          </details>

          {isMobile && (
            <TabsList className="grid w-full grid-cols-4">
              <TabsTrigger value="notas" className="gap-2">
                <FileText className="h-4 w-4" />
              </TabsTrigger>
              <TabsTrigger value="contas" className="gap-2">
                <Wallet className="h-4 w-4" />
              </TabsTrigger>
              <TabsTrigger value="categorias" className="gap-2">
                <Tag className="h-4 w-4" />
              </TabsTrigger>
              <TabsTrigger value="valores" className="gap-2">
                <DollarSign className="h-4 w-4" />
              </TabsTrigger>
            </TabsList>
          )}

          <TabsContent value="dashboard">
            <FinancialDashboard entries={entries} accounts={accounts} summary={getDashboardSummary()} filters={filters} entriesUnavailable={loading||!!readError} />
          </TabsContent>


          <TabsContent value="receber">
            {loading||readError?<p role="status" className="p-3 text-sm text-muted-foreground">{loading?'Consultando lançamentos…':'Lançamentos indisponíveis.'}</p>:<FinancialEntriesList
              entries={entries}
              type="receber"
              quickCreate={quickAction === "receber"}
              onQuickCreateConsumed={() => setQuickAction(null)}
              categories={categories}
              accounts={accounts}
              loading={loading}
              onCreateEntry={createEntry}
              onUpdateEntry={updateEntry}
              onDeleteEntry={deleteEntry}
              onRegisterPayment={registerPayment}
              onRefreshEntries={()=>{fetchEntries();fetchAccounts();}}
              onConciliate={conciliateEntry}
              onExport={() => exportToCSV('receber')}
              statusFilter={receberStatus}
              onStatusFilterChange={setReceberStatus}
              searchQuery={receberSearch}
              onSearchChange={setReceberSearch}
            />}
          </TabsContent>

          <TabsContent value="pagar">
            {loading||readError?<p role="status" className="p-3 text-sm text-muted-foreground">{loading?'Consultando lançamentos…':'Lançamentos indisponíveis.'}</p>:<FinancialEntriesList
              entries={entries}
              type="pagar"
              quickCreate={quickAction === "pagar"}
              onQuickCreateConsumed={() => setQuickAction(null)}
              categories={categories}
              accounts={accounts}
              loading={loading}
              onCreateEntry={createEntry}
              onUpdateEntry={updateEntry}
              onDeleteEntry={deleteEntry}
              onRegisterPayment={registerPayment}
              onRefreshEntries={()=>{fetchEntries();fetchAccounts();}}
              onConciliate={conciliateEntry}
              onExport={() => exportToCSV('pagar')}
              statusFilter={pagarStatus}
              onStatusFilterChange={setPagarStatus}
              searchQuery={pagarSearch}
              onSearchChange={setPagarSearch}
            />}
          </TabsContent>

          <TabsContent value="contas">
            <AccountsManager 
              quickTransfer={quickAction === 'contas'}
              onQuickTransferConsumed={() => setQuickAction(null)}
              accounts={accounts} 
              onSave={saveAccount}
              onChanged={()=>{fetchEntries();fetchAccounts();}} 
              startDate={filters.startDate}
              endDate={filters.endDate}
              onPeriodChange={handleDateRangeChange}
            />
          </TabsContent>

          <TabsContent value="contatos">
            <ContactsManager />
          </TabsContent>

          <TabsContent value="categorias">
            <CategoriesManager categories={categories} onSave={saveCategory} />
          </TabsContent>

          <TabsContent value="valores">
            <PricingManagerV2 />
          </TabsContent>

          <TabsContent value="motor-shopee">
            <ShopeeEconomicMotor />
          </TabsContent>

          <TabsContent value="notas">
            <InvoicesManager />
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
}
