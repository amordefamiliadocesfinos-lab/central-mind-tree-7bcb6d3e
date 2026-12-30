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
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { ChannelReceivablesSection } from '@/components/financial/MultichannelReceivables';
import { businessView, businessDestination, type BusinessTab, type ChannelSelection } from '@/lib/financial/businessWorkspace';
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator } from '@/components/ui/dropdown-menu';
import { 
  FinancialDashboard, 
  FinancialEntriesList, 
  AccountsManager,
  CategoriesManager,
  ContactsManager,
  InvoicesManager,
  StatementImporter,
} from '@/components/financial';
import { GlobalFinancialSearchDialog } from '@/components/financial/GlobalFinancialSearchDialog';
import { CreditCardsManagement } from '@/components/financial/CreditCardsManagement';
import { MobileFinancialView } from '@/components/financial/MobileFinancialView';
import { useFinancial, EntryStatus, type FinancialEntry } from '@/hooks/useFinancial';
import { startOfMonth, endOfMonth } from 'date-fns';
import { ArrowLeft, ArrowRightLeft, CalendarDays, Calculator, ChartColumn, ChevronDown, CreditCard, Ellipsis, FileText, Landmark, ListChecks, Plus, Search, ShieldCheck, SlidersHorizontal, Store, Tag, TrendingDown, TrendingUp, Upload, Users } from 'lucide-react';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { SALES_CHANNELS, salesChannelLabel } from '@/lib/salesChannels';
import { UncategorizedReviewDialog } from '@/components/financial/UncategorizedReviewDialog';
import { FinancialIntegrityDialog } from '@/components/financial/FinancialIntegrityDialog';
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
  const [params, setParams] = useSearchParams();
  const { tab, channel } = businessView(params);
  const activeTab = tab==='mais'?'dashboard':tab;
  const setActiveTab = (tab:BusinessTab, selected?:ChannelSelection) => setParams(businessDestination(params,tab,selected));
  const openChannel = (selection:ChannelSelection) => {
    setActiveTab('canais',selection);
    window.scrollTo(0,0);
  };
  const [importMode,setImportMode] = useState<'statement'|'collection'|null>(null);
  const [importRevision,setImportRevision] = useState(0);
  const [periodCloseOpen,setPeriodCloseOpen]=useState(false);
  const [globalSearchOpen,setGlobalSearchOpen]=useState(false);
  const [inspectionTarget, setInspectionTarget] = useState<FinancialEntry | null>(null);
  const [cardManagementRequest, setCardManagementRequest] = useState(0);
  const [showNominalCharts, setShowNominalCharts] = useState(false);
  const [showPreviousAnalysis, setShowPreviousAnalysis] = useState(false);
  const [quickAction, setQuickAction] = useState<'receber' | 'pagar' | 'contas' | null>(null);
  const openQuickAction = (target: 'receber' | 'pagar' | 'contas') => {
    setActiveTab(target);
    setQuickAction(target);
  };
  const [reviewImportedOpen, setReviewImportedOpen] = useState(false);
  const [integrityOpen, setIntegrityOpen] = useState(false);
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

  const refresh = () => { fetchEntries(); fetchAccounts(); };
  const filtered = filters.salesChannel || filters.marketplaceAccount || (filters.dateBasis && filters.dateBasis !== 'due_date');
  const ledger = ['dashboard','receber','pagar'].includes(activeTab);
  const resetFilters = () => applyGlobalFilter({salesChannel:undefined, marketplaceAccount:undefined, dateBasis:'due_date'});
  const mainTabs = [
    ['dashboard','Visão geral',ChartColumn], ['receber','Receber',TrendingUp], ['pagar','Pagar',TrendingDown],
    ['canais','Canais',Store], ['contas','Caixas e bancos',Landmark],
  ] as const;
  const secondary = {notas:'Notas fiscais',contatos:'Clientes e fornecedores',categorias:'Categorias'};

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
        onResetFilters={resetFilters}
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
    <div className="min-h-screen bg-[#f5f7fb] pb-24 text-slate-900 dark:bg-background dark:text-foreground">
      <main className="mx-auto max-w-[1440px] space-y-5 px-5 py-6 lg:px-8">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <Link to={FINANCE_CENTRAL_PATH} className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:underline">
              <ArrowLeft size={14}/> Central Financeira
            </Link>
            <h1 className="flex items-baseline gap-3 text-3xl font-semibold tracking-tight">Financeiro
              <span className="text-sm font-normal tracking-normal text-muted-foreground">Amor de Família</span>
            </h1>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" onClick={()=>setGlobalSearchOpen(true)} title="Pesquisar lançamentos em todos os períodos">
              <Search size={16}/> Buscar lançamentos
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild><Button className="bg-blue-700 text-white hover:bg-blue-800"><Plus size={17}/> Novo <ChevronDown size={14}/></Button></DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuItem onSelect={()=>openQuickAction('receber')}><TrendingUp/>Conta a receber</DropdownMenuItem>
                <DropdownMenuItem onSelect={()=>openQuickAction('pagar')}><TrendingDown/>Conta a pagar</DropdownMenuItem>
                <DropdownMenuItem onSelect={()=>openQuickAction('contas')}><ArrowRightLeft/>Transferência</DropdownMenuItem>
                <DropdownMenuSeparator/>
                <DropdownMenuItem onSelect={()=>setImportMode('statement')}><Upload/>Importar extrato ou fatura</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>
        <CreditCardsManagement hideTrigger openRequest={cardManagementRequest}/>
        {globalSearchOpen && <GlobalFinancialSearchDialog open={globalSearchOpen} onOpenChange={setGlobalSearchOpen}/>}

        {periodCloseOpen&&<PeriodClosingDialog open={periodCloseOpen} onOpenChange={setPeriodCloseOpen}/>}
        {importMode && <StatementImporter open initialMode={importMode} onOpenChange={open=>{if(!open)setImportMode(null);}}
          accounts={accounts} categories={categories} onImported={()=>{refresh();setImportRevision(r=>r+1);}}/>}
        <UncategorizedReviewDialog open={reviewImportedOpen} onOpenChange={setReviewImportedOpen} categories={categories} onChanged={() => {fetchEntries();fetchAccounts();}} />
        <FinancialIntegrityDialog open={integrityOpen} onOpenChange={setIntegrityOpen} onChanged={() => {fetchEntries();fetchAccounts();}} />

        {ledger&&readError&&<div role="alert" className="rounded border p-3 text-sm text-destructive">{readError} <Button variant="outline" size="sm" onClick={()=>fetchEntries()}>Consultar novamente</Button></div>}
        <Tabs activationMode="manual" value={activeTab} onValueChange={v=>setActiveTab(v as BusinessTab)} className="space-y-4">
          <nav aria-label="Áreas do Financeiro" className="flex items-center justify-between gap-2 border-b">
            <TabsList aria-label="Financeiro empresarial" className="h-auto min-w-0 justify-start gap-1 rounded-none bg-transparent p-0 sm:justify-start">
              {mainTabs.map(([key,label,Icon])=><TabsTrigger key={key} value={key}
                className="gap-1.5 rounded-none border-b-2 border-transparent px-2 py-3 text-sm data-[state=active]:border-blue-600 data-[state=active]:bg-transparent data-[state=active]:text-blue-700 data-[state=active]:shadow-none dark:data-[state=active]:text-blue-300 lg:px-4">
                <Icon size={16}/> {label}
              </TabsTrigger>)}
              {activeTab in secondary && <TabsTrigger value={activeTab}>{secondary[activeTab as keyof typeof secondary]}</TabsTrigger>}
            </TabsList>
            <DropdownMenu>
              <DropdownMenuTrigger asChild><Button variant="ghost"><Ellipsis size={16}/> Mais</Button></DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-64">
                <DropdownMenuLabel>Gestão</DropdownMenuLabel>
                <DropdownMenuItem onSelect={()=>setCardManagementRequest(v=>v+1)}><CreditCard/>Cartões e faturas</DropdownMenuItem>
                <DropdownMenuItem onSelect={()=>setPeriodCloseOpen(true)}><CalendarDays/>Fechamento financeiro</DropdownMenuItem>
                <DropdownMenuItem asChild><Link to={COST_MANAGEMENT_PATH}><Calculator/>Gestão de custos B1–B9</Link></DropdownMenuItem>
                <DropdownMenuItem asChild><Link to={costSimulationPath('manual')}><Tag/>Precificação manual</Link></DropdownMenuItem>
                <DropdownMenuSeparator/>
                <DropdownMenuLabel>Conferência</DropdownMenuLabel>
                <DropdownMenuItem onSelect={()=>setReviewImportedOpen(true)}><ListChecks/>Revisar sem categoria</DropdownMenuItem>
                <DropdownMenuItem onSelect={()=>setIntegrityOpen(true)}><ShieldCheck/>Integridade e integrações</DropdownMenuItem>
                <DropdownMenuSeparator/>
                <DropdownMenuLabel>Documentos e cadastros</DropdownMenuLabel>
                <DropdownMenuItem onSelect={()=>setActiveTab('notas')}><FileText/>Notas fiscais</DropdownMenuItem>
                <DropdownMenuItem onSelect={()=>setActiveTab('contatos')}><Users/>Clientes e fornecedores</DropdownMenuItem>
                <DropdownMenuItem onSelect={()=>setActiveTab('categorias')}><Tag/>Categorias</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </nav>
          {ledger&&<div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-semibold tracking-tight">{activeTab==='dashboard'?'Panorama do período':activeTab==='receber'?'Contas a receber':'Contas a pagar'}</h2>
            <div className="flex flex-wrap items-center gap-2">
              {filtered&&<Button variant="ghost" size="sm" onClick={resetFilters}>
                {[filters.dateBasis==='payment_date'?'Quitação':filters.dateBasis==='competence_date'?'Competência':'', filters.salesChannel&&salesChannelLabel(filters.salesChannel),filters.marketplaceAccount].filter(Boolean).join(' · ')} × Limpar
              </Button>}
              <FinancialPeriodPicker startDate={filters.startDate} endDate={filters.endDate} onChange={handleDateRangeChange} className="gap-2 text-sm font-medium"/>
              <Popover>
                <PopoverTrigger asChild><Button variant="outline"><SlidersHorizontal size={15}/> Filtros</Button></PopoverTrigger>
                <PopoverContent align="end" className="space-y-3">
                  <label className="block text-xs text-muted-foreground">Base de data
                    <Select value={filters.dateBasis || 'due_date'} onValueChange={v => applyGlobalFilter({ dateBasis: v as typeof filters.dateBasis })}>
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
                  <Button variant="outline" size="sm" onClick={resetFilters}>Limpar filtros</Button>
                </PopoverContent>
              </Popover>
            </div>
          </div>}
          <TabsContent value="canais">
            <ChannelReceivablesSection selection={channel} onSelect={openChannel} simulationPath={costManagementPath('simulation')}
              onRefresh={refresh} onOpenAccounts={()=>setActiveTab('contas')} onImport={setImportMode} importRevision={importRevision}/>
          </TabsContent>
          <TabsContent value="dashboard">
            <FinancialIllustratedOverview
              entries={entries} cardInvoiceLinks={cardInvoiceLinks} accounts={accounts} summary={getDashboardSummary()} filters={filters}
              loading={loading} readError={readError}
              onChannel={openChannel}
              onFullAnalysis={()=>setShowPreviousAnalysis(v=>!v)} fullAnalysis={showPreviousAnalysis}
              onCollapseNominal={()=>setShowNominalCharts(false)}
              onEntries={(type) => setActiveTab(type)}
              onInspectEntry={(entry) => { setInspectionTarget(entry); setActiveTab(entry.type); }}
              onBankManagement={() => setActiveTab('contas')}
              onNominalAnalysis={() => {setShowNominalCharts(true); requestAnimationFrame(()=>requestAnimationFrame(()=>document.getElementById('finux10-charts')?.scrollIntoView({behavior:'smooth',block:'start'})));}}
              onCardManagement={() => setCardManagementRequest(v => v + 1)}
              showNominalCharts={showNominalCharts}
            />
            {showPreviousAnalysis && <section id="finux10-previous-analysis" className="mt-5 rounded-2xl border bg-card p-3" aria-label="Análises operacionais completas">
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
              channelFiltered={Boolean(filters.salesChannel||filters.marketplaceAccount)}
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
              channelFiltered={Boolean(filters.salesChannel||filters.marketplaceAccount)}
              inspectEntryId={inspectionTarget?.type === 'pagar' ? inspectionTarget.id : null}
              onInspectEntryConsumed={() => setInspectionTarget(null)}
            />}
          </TabsContent>

          <TabsContent value="contas" className="space-y-4">
            <div className="rounded-[22px] border border-[#dce6f4] bg-[#f8fbff] p-4 sm:p-5">
              <BankAccountsManagement inline startDate={filters.startDate} endDate={filters.endDate} onImport={() => setImportMode('statement')} onIntegrity={() => setIntegrityOpen(true)} onMovements={() => document.getElementById('finux14-existing-operations')?.scrollIntoView({behavior:'smooth',block:'start'})}/>
            </div>
            <section id="finux14-existing-operations" className="scroll-mt-8 rounded-[22px] border border-[#dce6f4] bg-white p-3 sm:p-4" aria-label="Movimentações e operações financeiras existentes">
              <h2 className="mb-2 text-base font-semibold text-[#233953]">Movimentações e operações de contas</h2>
              <p className="mb-4 text-xs text-[#64748b]">Consulte o histórico, transfira valores ou edite uma conta.</p>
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

          <TabsContent value="notas">
            <InvoicesManager />
          </TabsContent>
        </Tabs>

      </main>
    </div>
  );
}
