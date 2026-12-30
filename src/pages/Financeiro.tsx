import '@/styles/financialNucleoDesktop.css';
import '@/styles/financialIllustratedOverview.css';
import { FinancialIllustratedOverview } from '@/components/financial/FinancialIllustratedOverview';
import { FinancialPeriodPicker } from '@/components/financial/FinancialPeriodPicker';
import { BankAccountsManagement } from '@/components/financial/BankAccountsManagement';
import {PeriodClosingDialog} from '@/components/financial/PeriodClosingDialog';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { FINANCE_CENTRAL_PATH, isFinancialCentral, readFinancialContextRoute } from '@/lib/financial/financialNavigation';
import CostManagement from './CostManagement';
import { isCostManagement, COST_MANAGEMENT_PATH, costManagementPath, costSimulationPath } from '@/lib/financial/costManagementNavigation';
import { FinancialContextWorkspace, FinancialContextManagement, InvalidFinancialContext } from './FinancialContextWorkspace';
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
  InvoicesManager,
  StatementImporter,
} from '@/components/financial';
import { ShopeeReceiptAssistDialog } from '@/components/financial/ShopeeReceiptAssistDialog';
import { GlobalFinancialSearchDialog } from '@/components/financial/GlobalFinancialSearchDialog';
import { CreditCardsManagement } from '@/components/financial/CreditCardsManagement';
import { MobileFinancialView } from '@/components/financial/MobileFinancialView';
import { useFinancial, EntryStatus, type FinancialEntry } from '@/hooks/useFinancial';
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
  const search = params.toString();
  if (isCostManagement(search)) return <CostManagement/>;
  if (isFinancialCentral(search)) return <FinancialContextCentral/>;
  if (params.get('gestao') === '1') return <FinancialContextManagement/>;
  const context = readFinancialContextRoute(search);
  if (context) return <FinancialContextWorkspace key={context.id+':'+context.kind} kind={context.kind} contextId={context.id}/>;
  if (params.has('contexto') || params.has('tipo') || params.has('gestao')) return <InvalidFinancialContext/>;
  return <BusinessFinanceiro/>;
}

function BusinessFinanceiro() {
  const isMobile = useIsMobile();
  const [receiptAssistOpen,setReceiptAssistOpen]=useState(false);
  const [receiptInitial,setReceiptInitial]=useState<{shop:string;date:string;amount:string}|null>(null);
  const [periodCloseOpen,setPeriodCloseOpen]=useState(false);
  const [globalSearchOpen,setGlobalSearchOpen]=useState(false);
  const [activeTab, setActiveTab] = useState('dashboard');
  const [inspectionTarget, setInspectionTarget] = useState<FinancialEntry | null>(null);
  const [cardManagementRequest, setCardManagementRequest] = useState(0);
  const [showNominalCharts, setShowNominalCharts] = useState(false);
  const [showPreviousAnalysis, setShowPreviousAnalysis] = useState(false);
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
    cardInvoiceLinks,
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
        cardInvoiceLinks={cardInvoiceLinks}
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
            <Link to={COST_MANAGEMENT_PATH} className="mt-2 mr-4 inline-flex text-sm font-medium text-[#174ea6] underline underline-offset-4">Gestão de Custos B1–B9</Link>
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
            <p className="text-xs text-muted-foreground">Consulte, filtre e gerencie pelas ferramentas organizadas abaixo.</p>

            <div className="finux10-nav-groups space-y-2 border-t border-[#e1e6ee] pt-3">
              <details className="finux10-nav-section" open>
                <summary className="finux10-nav-summary">Período e filtros</summary>
                <div className="finux10-nav-section-body space-y-2">
                  <FinancialPeriodPicker
                    startDate={filters.startDate}
                    endDate={filters.endDate}
                    onChange={handleDateRangeChange}
                    className="w-full min-w-0 justify-start gap-1 overflow-hidden rounded-xl border-[#d5dce7] bg-white px-2 text-[11px] text-[#174ea6]"
                  />
                  <details className="finux10-nav-subsection">
                    <summary className="cursor-pointer p-2 text-xs text-[#174ea6]">Filtros avançados</summary>
                    <div className="space-y-2 p-2 pt-0">
                      <label className="block text-xs text-muted-foreground">Base de data
                        <Select value={filters.dateBasis || 'due_date'} onValueChange={v => applyGlobalFilter({ dateBasis: v as any })}>
                          <SelectTrigger className="mt-1 w-full min-w-0 text-xs"><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="due_date">Por vencimento</SelectItem>
                            <SelectItem value="competence_date">Por competência</SelectItem>
                            <SelectItem value="payment_date">Por data de quitação</SelectItem>
                          </SelectContent>
                        </Select>
                      </label>
                      <label className="block text-xs text-muted-foreground">Canal
                        <Select value={filters.salesChannel || 'all'} onValueChange={v => applyGlobalFilter({ salesChannel: v === 'all' ? undefined : v, marketplaceAccount: undefined })}>
                          <SelectTrigger className="mt-1 w-full min-w-0 text-xs"><SelectValue placeholder="Todos os canais" /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="all">Todos os canais</SelectItem>
                            {SALES_CHANNELS.map(c => <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>)}
                          </SelectContent>
                        </Select>
                      </label>
                      <label className="block text-xs text-muted-foreground">Conta do canal
                        <Select value={filters.marketplaceAccount || 'all'} onValueChange={v => applyGlobalFilter({ marketplaceAccount: v === 'all' ? undefined : v })}>
                          <SelectTrigger className="mt-1 w-full min-w-0 text-xs"><SelectValue placeholder="Todas as lojas" /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="all">Todas as contas do canal</SelectItem>
                            {channelAccounts.map(a => <SelectItem key={a} value={a}>{a}</SelectItem>)}
                          </SelectContent>
                        </Select>
                      </label>
                    </div>
                  </details>
                </div>
              </details>
              <details className="finux10-nav-section">
                <summary className="finux10-nav-summary">Gestão e operações</summary>
                <div className="finux10-nav-section-body space-y-2">
                  <Button asChild variant="outline" className="finux10-nav-button"><Link to={COST_MANAGEMENT_PATH}><Calculator className="h-4 w-4 shrink-0"/> Gestão de Custos B1–B9</Link></Button>
                  <CreditCardsManagement openRequest={cardManagementRequest}/>
                  <Button type="button" variant="outline" className="finux10-nav-button" onClick={() => setActiveTab('contas')}><Wallet className="h-4 w-4 shrink-0"/> Gestão bancária</Button>
                  <Button variant="outline" className="finux10-nav-button" onClick={() => setSettlementOpen(true)}><ShoppingBag className="h-4 w-4 shrink-0"/> Preparar repasse</Button>
                  <Button variant="outline" className="finux10-nav-button" onClick={() => {setReceiptInitial(null);setReceiptAssistOpen(true);}}><ShoppingBag className="h-4 w-4 shrink-0"/> Recebimento Shopee</Button>
                  <Button variant="outline" className="finux10-nav-button" onClick={() => setPeriodCloseOpen(true)}><CalendarIcon className="h-4 w-4 shrink-0"/> Fechamento financeiro</Button>
                  <Button variant="outline" className="finux10-nav-button" onClick={() => setReviewImportedOpen(true)}><FileText className="h-4 w-4 shrink-0"/> Revisar sem categoria</Button>
                </div>
              </details>
              <details className="finux10-nav-section">
                <summary className="finux10-nav-summary">Gráficos e análises</summary>
                <div className="finux10-nav-section-body space-y-2">
                  <Button type="button" variant={showNominalCharts ? 'secondary' : 'outline'} aria-pressed={showNominalCharts} className="finux10-nav-button"
                    onClick={() => {setActiveTab('dashboard'); setShowNominalCharts(v=>!v);}}>
                    <BarChart3 className="h-4 w-4 shrink-0"/> Gráficos nominais
                  </Button>
                  <Button type="button" variant={showPreviousAnalysis ? 'secondary' : 'outline'} aria-pressed={showPreviousAnalysis} className="finux10-nav-button"
                    onClick={() => {setActiveTab('dashboard'); setShowPreviousAnalysis(v=>!v);}}>
                    <Calculator className="h-4 w-4 shrink-0"/> Análises completas
                  </Button>
                  <p className="text-[11px] text-muted-foreground">Abra ou recolha as análises na visão geral.</p>
                </div>
              </details>
              <details className="financeiro-nucleo-all-areas rounded-2xl border border-[#e1e6ee] bg-white">
            <summary className="cursor-pointer p-3 text-sm font-medium text-[#174ea6] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1a73e8]">Áreas complementares: notas fiscais, cadastros, valores e Motor Shopee</summary>
          <div className="border-t p-2">
          <TabsList className="flex h-auto w-full flex-wrap justify-start gap-1">
            {!isMobile && (
              <>
                <TabsTrigger value="notas" className="gap-2">
                  <FileText className="h-4 w-4" />
                  Nota Fiscal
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
            </div>
          </nav>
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
              entries={entries} cardInvoiceLinks={cardInvoiceLinks} accounts={accounts} summary={getDashboardSummary()} filters={filters}
              loading={loading} readError={readError}
              onReceive={() => openQuickAction("receber")}
              onPay={() => openQuickAction("pagar")}
              onTransfer={() => openQuickAction("contas")}
              onImport={() => setImporterOpen(true)}
              onAccounts={() => setActiveTab("contas")}
              onIntegrity={() => setIntegrityOpen(true)}
              onEntries={(type) => setActiveTab(type)}
              onInspectEntry={(entry) => { setInspectionTarget(entry); setActiveTab(entry.type); }}
              onBankManagement={() => setActiveTab('contas')}
              onNominalAnalysis={() => {setShowNominalCharts(true); requestAnimationFrame(()=>requestAnimationFrame(()=>document.getElementById('finux10-charts')?.scrollIntoView({behavior:'smooth',block:'start'})));}}
              onCardManagement={() => setCardManagementRequest(v => v + 1)}
              onReviewUncategorized={() => setReviewImportedOpen(true)}
              showNominalCharts={showNominalCharts}
            />
            {showPreviousAnalysis && <section id="finux10-previous-analysis" className="finux05-legacy-details mt-5 rounded-2xl border border-[#dbe5f4] bg-white p-3" aria-label="Análises operacionais completas">
              <div className="mb-3 flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-[#174ea6]">Análises operacionais completas e indicadores anteriores</h2>
                <Button size="sm" variant="ghost" onClick={() => setShowPreviousAnalysis(false)}>Recolher</Button>
              </div>
              <FinancialDashboard entries={entries} accounts={accounts} summary={getDashboardSummary()} filters={filters} entriesUnavailable={loading||!!readError} />
            </section>}
          </TabsContent>


          <TabsContent value="receber">
            {loading||readError?<p role="status" className="p-3 text-sm text-muted-foreground">{loading?'Consultando lançamentos…':'Lançamentos indisponíveis.'}</p>:<FinancialEntriesList
              entries={entries}
              cardInvoiceLinks={cardInvoiceLinks}
              dateBasis={filters.dateBasis||'due_date'}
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
              inspectEntryId={inspectionTarget?.type === 'receber' ? inspectionTarget.id : null}
              onInspectEntryConsumed={() => setInspectionTarget(null)}
            />}
          </TabsContent>

          <TabsContent value="pagar">
            {loading||readError?<p role="status" className="p-3 text-sm text-muted-foreground">{loading?'Consultando lançamentos…':'Lançamentos indisponíveis.'}</p>:<FinancialEntriesList
              entries={entries}
              cardInvoiceLinks={cardInvoiceLinks}
              dateBasis={filters.dateBasis||'due_date'}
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
              inspectEntryId={inspectionTarget?.type === 'pagar' ? inspectionTarget.id : null}
              onInspectEntryConsumed={() => setInspectionTarget(null)}
            />}
          </TabsContent>

          <TabsContent value="contas" className="space-y-4">
            <div className="rounded-[22px] border border-[#dce6f4] bg-[#f8fbff] p-4 sm:p-5">
              <BankAccountsManagement inline startDate={filters.startDate} endDate={filters.endDate} onImport={() => setImporterOpen(true)} onIntegrity={() => setIntegrityOpen(true)} onMovements={() => document.getElementById('finux14-existing-operations')?.scrollIntoView({behavior:'smooth',block:'start'})}/>
            </div>
            <section id="finux14-existing-operations" className="scroll-mt-8 rounded-[22px] border border-[#dce6f4] bg-white p-3 sm:p-4" aria-label="Movimentações e operações financeiras existentes">
              <h2 className="mb-2 text-base font-semibold text-[#233953]">Movimentações e operações de contas</h2>
              <p className="mb-4 text-xs text-[#64748b]">Ferramentas originais de consulta, transferência, ajustes e cadastro, com seus próprios controles e autorizações.</p>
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
            </section>
          </TabsContent>

          <TabsContent value="contatos">
            <ContactsManager />
          </TabsContent>

          <TabsContent value="categorias">
            <CategoriesManager categories={categories} onSave={saveCategory} />
          </TabsContent>

          <TabsContent value="valores">
            <section className="rounded-xl border bg-card p-4 space-y-2">
              <h2 className="font-semibold">Valores · Precificação manual</h2>
              <p className="text-sm text-muted-foreground">Os parâmetros, canais, cenários salvos e exportação CSV estão no mesmo simulador, agora dentro da Gestão de Custos.</p>
              <Button asChild variant="outline"><Link to={costSimulationPath('manual')}>Abrir precificação manual na Gestão de Custos</Link></Button>
            </section>
          </TabsContent>

          <TabsContent value="motor-shopee">
            <Button asChild variant="outline"><Link to={costManagementPath('simulation')}>Abrir Motor Econômico na Gestão de Custos</Link></Button>
          </TabsContent>

          <TabsContent value="notas">
            <InvoicesManager />
          </TabsContent>
        </Tabs>

      </main>
    </div>
  );
}
