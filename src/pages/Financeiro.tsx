import '@/styles/financialNucleoDesktop.css';
import '@/styles/financialIllustratedOverview.css';
import { FinancialIllustratedOverview } from '@/components/financial/FinancialIllustratedOverview';
import { BankAccountsManagement } from '@/components/financial/BankAccountsManagement';
import {PeriodClosingDialog} from '@/components/financial/PeriodClosingDialog';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { FINANCE_CENTRAL_PATH, isFinancialCentral } from '@/lib/financial/financialNavigation';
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
import { CalendarIcon, Calculator, LayoutDashboard, TrendingDown, TrendingUp, Wallet, Tag, ArrowRightLeft, ShoppingBag, BarChart3, BadgeCheck, Coins, Sparkles } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { SALES_CHANNELS } from '@/lib/salesChannels';
import { UncategorizedReviewDialog } from '@/components/financial/UncategorizedReviewDialog';
import { FinancialIntegrityDialog } from '@/components/financial/FinancialIntegrityDialog';
import { MarketplaceSettlementDialog } from '@/components/financial/MarketplaceSettlementDialog';
import { useIsMobile } from '@/hooks/use-mobile';
export default function Financeiro() {
  const [params] = useSearchParams();
  return isFinancialCentral(params.toString()) ? <FinancialContextCentral /> : <BusinessFinanceiro />;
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
    <div className="financeiro-nucleo min-h-screen bg-[#f6f9ff] text-[#202124]">
      <MobileHeader title="Financeiro" showBack backTo={FINANCE_CENTRAL_PATH} />

      <main className="financeiro-nucleo-main mx-auto max-w-[1580px] space-y-4 px-4 py-5">
        <header className="financeiro-nucleo-hero finux05-hero flex flex-wrap items-center justify-between gap-4 rounded-[24px] border border-[#e1e6ee] bg-white p-5 shadow-[0_10px_28px_-20px_rgba(60,64,67,0.35)]" aria-label="Início do Financeiro">
          <div className="min-w-0">
            <div className="flex items-center gap-3"><span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#e8f0fe] text-[#1a73e8]"><Wallet className="h-5 w-5" /></span><div><h1 className="text-2xl font-semibold tracking-tight text-[#202124]">Financeiro</h1><p className="text-xs font-medium text-[#174ea6]">Visão executiva · Painel Central</p></div></div>
            <p className="text-sm text-muted-foreground">Recebimentos, pagamentos e compromissos em uma visão clara, ilustrativa e operacional.</p>
            <p className="mt-1 text-xs font-medium text-muted-foreground">Amor de Família · Financeiro empresarial</p>
            <Link to={FINANCE_CENTRAL_PATH} className="mt-2 inline-flex text-sm font-medium text-[#174ea6] underline underline-offset-4">Trocar operação · Central Financeira</Link>
          </div>
          <div className="finux05-hero-right"><div className="finux05-hero-art" aria-hidden="true"><span className="finux05-hero-bubble one"><Coins size={27}/></span><span className="finux05-hero-bubble two"><BarChart3 size={47}/></span><span className="finux05-hero-bubble three"><BadgeCheck size={28}/></span><span className="finux05-hero-spark"><Sparkles size={22}/></span></div><Button variant="outline" className="min-h-11 rounded-full border-[#d5dce7] bg-white px-5 text-[#174ea6] hover:bg-[#e8f0fe]" onClick={()=>setGlobalSearchOpen(true)}>Pesquisar lançamentos em todos os períodos</Button></div>
        </header>
        {receiptAssistOpen && <ShopeeReceiptAssistDialog open={receiptAssistOpen} onOpenChange={setReceiptAssistOpen} initial={receiptInitial} onChanged={() => {fetchEntries();fetchAccounts();}}/>}
      {globalSearchOpen && <GlobalFinancialSearchDialog open={globalSearchOpen} onOpenChange={setGlobalSearchOpen}/>}

        {periodCloseOpen&&<PeriodClosingDialog open={periodCloseOpen} onOpenChange={setPeriodCloseOpen}/>}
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
        <Tabs value={activeTab} onValueChange={setActiveTab} className="financeiro-nucleo-tabs finux05-shell space-y-3">
          <nav aria-label="Navegar no Financeiro por finalidade" className="financeiro-nucleo-nav rounded-[22px] border border-[#e1e6ee] bg-white p-4 shadow-[0_10px_28px_-20px_rgba(60,64,67,0.22)] space-y-3">
            <h2 className="text-sm font-semibold text-[#202124]">Áreas do Financeiro</h2>
            <div className="financeiro-nucleo-nav-grid grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              <Button type="button" variant={activeTab === "dashboard" ? "default" : "outline"} aria-pressed={activeTab === "dashboard"} onClick={() => setActiveTab("dashboard")} className="financeiro-nucleo-nav-action min-h-11 justify-start gap-2"><LayoutDashboard className="h-4 w-4"/> Visão geral</Button>
              <Button type="button" variant={activeTab === "receber" ? "default" : "outline"} aria-pressed={activeTab === "receber"} onClick={() => setActiveTab("receber")} className="financeiro-nucleo-nav-action min-h-11 justify-start gap-2"><TrendingUp className="h-4 w-4"/> Lançamentos a receber</Button>
              <Button type="button" variant={activeTab === "pagar" ? "default" : "outline"} aria-pressed={activeTab === "pagar"} onClick={() => setActiveTab("pagar")} className="financeiro-nucleo-nav-action min-h-11 justify-start gap-2"><TrendingDown className="h-4 w-4"/> Lançamentos a pagar</Button>
              <Button type="button" variant={activeTab === "contas" ? "default" : "outline"} aria-pressed={activeTab === "contas"} onClick={() => setActiveTab("contas")} className="financeiro-nucleo-nav-action min-h-11 justify-start gap-2"><Wallet className="h-4 w-4"/> Caixas e bancos</Button>
              <Button type="button" variant="outline" onClick={() => setImporterOpen(true)} className="financeiro-nucleo-nav-action min-h-11 justify-start gap-2"><Upload className="h-4 w-4"/> Importar extrato</Button>
              <Button type="button" variant="outline" onClick={() => setIntegrityOpen(true)} className="financeiro-nucleo-nav-action min-h-11 justify-start gap-2"><FileText className="h-4 w-4"/> Conferir integridade e integrações</Button>
            </div>
            <p className="text-xs text-muted-foreground">Cartões de crédito e contas bancárias: acessos frequentes acima. Importação e conferência mantêm suas validações existentes.</p>
          </nav>
          <details className="financeiro-nucleo-all-areas rounded-2xl border border-[#e1e6ee] bg-white">
            <summary className="cursor-pointer p-3 text-sm font-medium text-[#174ea6] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1a73e8]">Todas as áreas: notas fiscais, cadastros, valores e Motor Shopee</summary>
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

          <TabsContent value="dashboard" className="finux05-dashboard-tab">
            <FinancialIllustratedOverview
              entries={entries} accounts={accounts} summary={getDashboardSummary()} filters={filters}
              loading={loading} readError={readError}
              onReceive={() => openQuickAction("receber")}
              onPay={() => openQuickAction("pagar")}
              onTransfer={() => openQuickAction("contas")}
              onImport={() => setImporterOpen(true)}
              onAccounts={() => setActiveTab("contas")}
              onIntegrity={() => setIntegrityOpen(true)}
              onEntries={(type) => setActiveTab(type)}
            />
            <details className="finux05-legacy-details mt-5 rounded-2xl border border-[#dbe5f4] bg-white">
              <summary className="cursor-pointer px-4 py-3 text-sm font-medium text-[#174ea6]">Análises operacionais completas e indicadores financeiros anteriores</summary>
              <div className="border-t border-[#e1e6ee] p-3"><FinancialDashboard entries={entries} accounts={accounts} summary={getDashboardSummary()} filters={filters} entriesUnavailable={loading||!!readError} /></div>
            </details>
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
              periodStart={filters.startDate}
              periodEnd={filters.endDate}
              onPeriodChange={handleDateRangeChange}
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
              periodStart={filters.startDate}
              periodEnd={filters.endDate}
              onPeriodChange={handleDateRangeChange}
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

        {/* FIN-UX05.2: ferramentas tradicionais acessíveis após o painel visual no desktop. */}
        <details aria-label="Operações tradicionais e marketplace" className="financeiro-nucleo-panel finux053-additional-tools">
          <summary className="finux053-summary cursor-pointer text-sm font-semibold text-[#174ea6]">Ferramentas operacionais adicionais <span className="finux053-summary-hint">Atalhos principais já disponíveis no painel acima</span></summary>
          <div className="finux053-additional-content space-y-3 pt-3">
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
          </div>
        </details>
        {/* Filtro temporal sempre visível; filtros operacionais avançados sob demanda. */}
        <section aria-label="Período e filtros financeiros" className="financeiro-nucleo-filter-panel space-y-2">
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
        <details className="finux053-support-areas rounded-lg border bg-card" aria-label="Cartões e contas bancárias">
          <summary className="cursor-pointer p-3 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Gestão de cartões e contas bancárias</summary>
          <div className="grid gap-2 border-t p-3 sm:grid-cols-3" aria-label="Acessos frequentes">
            <CreditCardsManagement/>
            <BankAccountsManagement/>
            <Button variant="outline" onClick={()=>setImporterOpen(true)} className="min-h-11 gap-2"><Upload className="h-4 w-4"/> Importar extrato</Button>
          </div>
        </details>
        <details className="rounded-lg border bg-card">
          <summary className="cursor-pointer p-3 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Fechamento e ferramentas adicionais</summary>
          <div className="border-t p-3"><Button variant="outline" onClick={()=>setPeriodCloseOpen(true)}>Fechamento financeiro</Button></div>
        </details>
        </section>

      </main>
    </div>
  );
}
