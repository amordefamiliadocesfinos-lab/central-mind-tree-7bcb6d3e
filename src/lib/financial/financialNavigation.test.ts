import test from 'node:test';
import { businessDestination, businessView, openByChannel } from './businessWorkspace.ts';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {bankHistoryVisual,bankSparkline,bankMagnitudeBars,finiteBankNumber} from './bankCardVisuals.ts';
import {recordedBankBalances} from './recordedBankBalances.ts';
import {bankMovementAnalysis,bankMovementMoney,UNCATEGORIZED_BANK_MOVEMENT,type BankMovementRow} from './bankMovementAnalysis.ts';
import {FINANCE_BUSINESS_PATH,FINANCE_CENTRAL_PATH,FINANCE_MANAGEMENT_PATH,financialContextPath,readFinancialContextRoute,financialGlobalDestination,isFinancialCentral} from './financialNavigation.ts';
test('main Financeiro menu opens central without replacing legacy business deep links',()=>{
 assert.equal(financialGlobalDestination('/financeiro'),FINANCE_CENTRAL_PATH);
 assert.equal(FINANCE_BUSINESS_PATH,'/financeiro');
 for(const p of ['/financeiro?tab=pagar','/financeiro?tab=receber','/contatos/inbox','/dashboard','/captura','/'])assert.equal(financialGlobalDestination(p),p);
 assert.equal(isFinancialCentral(''),false);assert.equal(isFinancialCentral('?tab=pagar'),false);
 assert.equal(isFinancialCentral('?central=1&utm_source=chatgpt.com'),true);
 assert.equal(isFinancialCentral('?central=0'),false);
});
test('desktop and mobile global menu and company return route are connected',()=>{
 const footer=readFileSync('src/components/GlobalFooterBar.tsx','utf8');
 assert.equal((footer.match(/to=\{financialGlobalDestination\(item\.path\)\}/g)||[]).length,4);
 assert.ok(footer.includes('!isFinancialCentral(location.search)'));
 const desktop=readFileSync('src/pages/Financeiro.tsx','utf8');
 assert.ok(desktop.includes('if (isFinancialCentral(search)) return <FinancialContextCentral/>;'));
 assert.ok(desktop.includes('if (context) return <FinancialContextWorkspace'));
 assert.ok(desktop.includes('if (params.has(\'contexto\') || params.has(\'tipo\') || params.has(\'gestao\')) return <InvalidFinancialContext/>;'));
 assert.ok(desktop.includes('return <BusinessFinanceiro/>;'));
 for(const path of ['src/pages/Financeiro.tsx','src/components/financial/MobileFinancialView.tsx']){
  const s=readFileSync(path,'utf8');
  assert.ok(s.includes('to={FINANCE_CENTRAL_PATH}'));assert.ok(!s.includes('outros contextos ainda não habilitados'));
 }
 assert.ok(readFileSync('src/pages/FinancialContextCentral.tsx','utf8').includes('to={FINANCE_BUSINESS_PATH}'));
});

test('dedicated context routes preserve company entry and reject malformed context identifiers',()=>{
 const id='10000000-0000-4000-8000-000000000001';
 assert.equal(FINANCE_MANAGEMENT_PATH,'/financeiro?gestao=1');
 for(const kind of ['personal','family'] as const){
  const link=financialContextPath(kind,id);
  assert.deepEqual(readFinancialContextRoute(link.split('?')[1]),{kind,id});
 }
 assert.equal(readFinancialContextRoute('contexto=../../bad&tipo=personal'),null);
 assert.equal(readFinancialContextRoute('tipo=business&contexto='+id),null);
 assert.equal(readFinancialContextRoute('contexto='+id),null);
 assert.throws(()=>financialContextPath('personal','not-uuid'));
 const central=readFileSync('src/pages/FinancialContextCentral.tsx','utf8');
 assert.ok(central.includes('readPersonalContexts(controller.signal)'));
 assert.ok(central.includes("rpc('fin_mc_family_access_v1')"));
 assert.ok(!central.includes('<PersonalFinancialCard'));
 assert.ok(!central.includes('<FamilyFinancialCard'));
 assert.ok(!central.includes('<FinanceAdminCard'));
});

// FIN-UX14 regression: navigation is a real action and bank comparison does not invent evidence.
test('FIN-UX14 dashboard KPI controls have explicit destinations',()=>{
 const view=readFileSync('src/components/financial/FinancialIllustratedOverview.tsx','utf8');
 const page=readFileSync('src/pages/Financeiro.tsx','utf8');
 assert.equal((view.match(/finux14-kpi-clickable/g)||[]).length,4);
 for(const action of ['onClick={onBankManagement}',"onClick={() => onEntries('receber')}","onClick={() => onEntries('pagar')}",'onClick={onNominalAnalysis}'])assert.ok(view.includes(action));
 assert.ok(page.includes("onBankManagement={() => setActiveTab('contas')}"));
 assert.ok(page.includes("onNominalAnalysis={() => {setShowNominalCharts(true)"));
});
test('FIN-UX14 bank workspace shares one destination, preserves RPCs and protects comparability',()=>{
 const view=readFileSync('src/components/financial/BankAccountsManagement.tsx','utf8');
 const page=readFileSync('src/pages/Financeiro.tsx','utf8');
 const workspace=readFileSync('src/components/financial/BankingWorkspace.tsx','utf8');
 for(const entry of [page,readFileSync('src/components/financial/MobileFinancialView.tsx','utf8')]){
  assert.match(entry,/<BankingWorkspace accounts=|<BankingWorkspace\s+accounts=/);
  assert.doesNotMatch(entry,/<(BankAccountsManagement|AccountsManager|CreditCardsManagement)\b/);
 }
 assert.ok(workspace.includes('<BankAccountsManagement inline startDate={startDate} endDate={endDate}'));
 assert.ok(workspace.includes('id="finux14-existing-operations"'));
 assert.ok(workspace.includes('<AccountsManager'));
 assert.ok(workspace.includes('<CreditCardsManagement'));
 assert.ok(!page.includes('bankManagementRequest'));
 assert.ok(view.includes("'list_fin_bank_account_management'"));
 assert.ok(view.includes("'record_fin_bank_account_observation'"));
 assert.ok(view.includes("a.comparison_status==='comparable'"));
 assert.ok(view.includes("a.observation?.cutoff_kind==='end_of_day'"));
 assert.ok(view.includes('Number.isFinite(Number(v))'));
 assert.ok(view.includes('const [filter,setFilter]'));
 assert.ok(view.includes("[search,setSearch]=useState('')"));
 assert.ok(!view.includes('max-w-4xl max-h-[90dvh]'));
});

// FIN-UX14.1 — pure data regressions: visual proportions do not certify reconciliation.
test('FIN-UX14.1 sparkline requires real numeric history and sorts by observed sequence',()=>{
 assert.equal(bankSparkline([]),null);
 assert.equal(bankSparkline([{id:'one',observed_on:'2026-12-10',observed_balance:'12'}]),null);
 const history=[
  {id:'b',observed_on:'2026-12-12',observed_balance:'-10',recorded_at:'2026-12-12T09:00:00Z'},
  {id:'bad',observed_on:'2026-12-13',observed_balance:'NaN'},
  {id:'a',observed_on:'2026-12-10',observed_balance:'20',recorded_at:'2026-12-10T12:00:00Z'},
  {id:'c',observed_on:'2026-12-12',observed_balance:'0',recorded_at:'2026-12-12T18:00:00Z'},
 ];
 assert.deepEqual(bankHistoryVisual(history).map(p=>p.value),[20,-10,0]);
 const line=bankSparkline(history);
 assert.ok(line&&line.points.length===3);
 assert.equal(line?.min,-10);assert.equal(line?.max,20);
 assert.ok(line?.points.every(p=>Number.isFinite(p.x)&&Number.isFinite(p.y)));
 const fixed=bankSparkline([{id:'1',observed_on:'2026-12-09',observed_balance:'0'},{id:'2',observed_on:'2026-12-10',observed_balance:'0'}]);
 assert.deepEqual(fixed?.points.map(p=>p.y),[25,25]);
 assert.equal(finiteBankNumber(''),null);
 assert.equal(finiteBankNumber('Infinity'),null);
});
test('FIN-UX14.1 bar modes distinguish same-date comparison from illustrative different positions',()=>{
 const illustration=bankMagnitudeBars('-120','30',null,false);
 assert.equal(illustration.mode,'illustrative');
 assert.equal(illustration.bars[0].width,100);
 assert.equal(illustration.bars[1].width,25);
 assert.equal(illustration.bars[0].value,-120);
 const comparable=bankMagnitudeBars('900','20','25',true);
 assert.equal(comparable.mode,'same-day');
 assert.deepEqual(comparable.bars.map(p=>p.value),[20,25]);
 assert.deepEqual(comparable.bars.map(p=>p.width),[80,100]);
 const missing=bankMagnitudeBars(null,null,null,false);
 assert.ok(missing.bars.every(p=>p.value===null&&p.width===0));
});
test('FIN-UX14.1 banking card is compact and keeps help, provenance and existing write controls',()=>{
 const view=readFileSync('src/components/financial/BankAccountsManagement.tsx','utf8');
 assert.ok(view.includes('bankSparkline(a.history)'));
 assert.ok(view.includes('bankMagnitudeBars(a.current_balance,bank,internal,isComparable)'));
 assert.ok(view.includes('PopoverTrigger asChild'));
 assert.ok(view.includes('Explicação e origem dos dados de'));
 assert.ok(view.includes('Mini-histórico'));
 assert.ok(view.includes('Barras · referência distinta'));
 assert.ok(view.includes('record_fin_bank_account_observation'));
 assert.ok(view.includes('Histórico de posições ('));
 assert.ok(view.includes('Registrar posição'));
 assert.ok(!view.includes('const scale=isComparable?'));
});

// FIN-UX14.2 — actual movements, categorical dynamics and fixed dashboard placement.
test('FIN-UX14.2 category analysis only uses selected business bank accounts and controls',()=>{
 const rows:BankMovementRow[]=[
  {id:'1',account_id:'bank-a',movement_date:'2026-12-01',value:100,entry:{id:'a',type:'receber',category_id:'vendas',category:{id:'vendas',name:'Vendas'}}},
  {id:'2',account_id:'bank-a',movement_date:'2026-12-02',value:40,entry:{id:'b',type:'pagar',category_id:'fornec',category:{id:'fornec',name:'Fornecedores'}}},
  {id:'3',account_id:'bank-b',movement_date:'2026-12-04',value:80,entry:{id:'c',type:'receber',category_id:'vendas',category:{id:'vendas',name:'Vendas'}}},
  {id:'4',account_id:'cash',movement_date:'2026-12-03',value:9999,entry:{id:'d',type:'receber',category_id:'vendas',category:{id:'vendas',name:'Vendas'}}},
  {id:'5',account_id:'bank-a',movement_date:'2026-12-07',value:10,entry:{id:'e',type:'pagar',category_id:null,category:null}},
 ];
 const all=bankMovementAnalysis(rows,['bank-a','bank-b'],{accountId:'all',type:'all',categoryIds:[]});
 assert.equal(all.entradas,180); assert.equal(all.saidas,50); assert.equal(all.total,230);assert.equal(all.movementCount,4);
 assert.ok(all.categoryOptions.some(o=>o.id===UNCATEGORIZED_BANK_MOVEMENT&&o.name==='Sem categoria'));
 const bank=bankMovementAnalysis(rows,['bank-a','bank-b'],{accountId:'bank-a',type:'pagar',categoryIds:[]});
 assert.equal(bank.movementCount,2);assert.equal(bank.entradas,0);assert.equal(bank.saidas,50);
 const chosen=bankMovementAnalysis(rows,['bank-a','bank-b'],{accountId:'bank-a',type:'all',categoryIds:['vendas',UNCATEGORIZED_BANK_MOVEMENT]});
 assert.equal(chosen.total,110); assert.equal(chosen.movementCount,2);
 const empty=bankMovementAnalysis(rows,['bank-a','bank-b'],{accountId:'bank-b',type:'pagar',categoryIds:[]});
 assert.equal(empty.total,0);assert.equal(empty.movementCount,0);assert.equal(empty.categories.length,0);
});
test('FIN-UX14.2 rejects inconsistent linkage, invalid amounts and supports zero',()=>{
 assert.equal(bankMovementMoney('0'),0);
 assert.equal(bankMovementMoney('3.55'),3.55);
 assert.throws(()=>bankMovementMoney(-2));
 assert.throws(()=>bankMovementMoney('NaN'));
 const rows:BankMovementRow[]=[{id:'broken',account_id:'bank-a',value:30,movement_date:'2026-12-01',entry:null}];
 assert.throws(()=>bankMovementAnalysis(rows,['bank-a'],{accountId:'all',type:'all',categoryIds:[]}));
});
test('FIN-UX14.2 compact analytics is second block below bank KPIs and uses official scoped paginated read',()=>{
 const view=readFileSync('src/components/financial/BankAccountsManagement.tsx','utf8');
 const chart=readFileSync('src/components/financial/BankMovementAnalytics.tsx','utf8');
 const page=readFileSync('src/pages/Financeiro.tsx','utf8');
 const kpi=view.indexOf('aria-label="Indicadores de situação bancária"');
 const chartPos=view.indexOf('<BankMovementAnalytics accounts=');
 const distribution=view.indexOf('Distribuição por situação');
 assert.ok(kpi>0&&chartPos>kpi&&distribution>chartPos,'placement must be KPIs -> analytics -> status');
 assert.ok(view.includes('setChartAccount(a.id)'));
 assert.ok(chart.includes('scopeBusinessQuery('));
 assert.ok(chart.includes('readFinancialPages<BankMovementRow>'));
 assert.ok(chart.includes(".gte('movement_date',start)"));
 assert.ok(chart.includes(".lte('movement_date',end)"));
 assert.ok(chart.includes('onSelectAccount'));
 assert.ok(chart.includes('setCategories('));
 assert.ok(chart.includes('setDisplay('));
 assert.ok(chart.includes('<BarChart')&&chart.includes('<PieChart'));
 assert.ok(chart.includes('Movimentações por categoria'));
 assert.ok(page.includes('startDate={filters.startDate} endDate={filters.endDate}'));
 assert.ok(!chart.includes('insert(')&&!chart.includes('update(')&&!chart.includes('delete('));
});

// FIN-UX14.2 visual UAT from owner's 17/12 screenshots: no wasted space on single rosca.
test('FIN-UX14.2 solo rosca spreads legend across panel and bar labels adapt to display width',()=>{
 const view=readFileSync('src/components/financial/BankMovementAnalytics.tsx','utf8');
 assert.ok(view.includes("display==='pie'?'grid grid-cols-1 items-center gap-2 sm:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)]'"));
 assert.ok(view.includes("display==='pie'?'grid min-w-0 grid-cols-1 gap-x-4 gap-y-2 text-[11px] text-[#516b86] sm:grid-cols-2'"));
 assert.ok(view.includes("width={display==='both'?116:176}"));
 assert.ok(view.includes("limit=display==='both'?13:23"));
 assert.ok(view.includes('Entradas</span>')&&view.includes('Saídas</span>'));
 assert.ok(view.includes("display==='both'?'lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]':'grid-cols-1'"));
});

// FIN-UX14.3: registered balance comes first and is never mislabeled as reconciled availability.
test('FIN-UX14.3 summarizes authorized recorded balances including zero and negative values',()=>{
 const rows=[
  {id:'one',name:'Mercado Pago Adão',current_balance:'887.63'},
  {id:'two',name:'Celivio',current_balance:'11.22'},
  {id:'three',name:'Rafaela',current_balance:'0'},
  {id:'four',name:'Sem informação',current_balance:null},
  {id:'five',name:'Débito registrado',current_balance:'-30.50'}
 ];
 const all=recordedBankBalances(rows);
 assert.equal(all.allTotal,868.35);
 assert.equal(all.displayedTotal,868.35);
 assert.equal(all.displayedKnown,4);
 assert.equal(all.missing,1);
 assert.equal(all.maxMagnitude,887.63);
 const picked=recordedBankBalances(rows,'two');
 assert.equal(picked.displayedTotal,11.22);
 assert.equal(picked.displayedKnown,1);
 assert.equal(picked.scopeLabel,'Celivio');
 assert.equal(picked.allTotal,868.35);
 assert.equal(picked.maxMagnitude,887.63); // chart scale must not jump on account filter
 const zero=recordedBankBalances(rows,'three');
 assert.equal(zero.displayedTotal,0);
 assert.equal(zero.displayedMissing,0);
 const missing=recordedBankBalances(rows,'four');
 assert.equal(missing.displayedTotal,null);
 assert.equal(missing.displayedKnown,0);
 assert.equal(missing.displayedMissing,1);
});
test('FIN-UX14.3 rejects unknown account selection and duplicate account ids',()=>{
 assert.throws(()=>recordedBankBalances([{id:'a',name:'A',current_balance:'1'}],'missing'));
 assert.throws(()=>recordedBankBalances([{id:'a',name:'A',current_balance:'1'},{id:'a',name:'A2',current_balance:'2'}]));
 const incomplete=recordedBankBalances([{id:'a',name:'A',current_balance:'NaN'},{id:'b',name:'B',current_balance:''}]);
 assert.equal(incomplete.allTotal,null);
 assert.equal(incomplete.missing,2);
 assert.equal(recordedBankBalances([]).allTotal,null);
});
test('FIN-UX14.3 registered balance appears before movement filters, with shared account controls',()=>{
 const panel=readFileSync('src/components/financial/BankMovementAnalytics.tsx','utf8');
 const view=readFileSync('src/components/financial/BankAccountsManagement.tsx','utf8');
 const start=panel.indexOf('id="finux14-3-balance-first"');
 const movements=panel.indexOf('Movimentações por categoria');
 assert.ok(start>0&&movements>start);
 assert.ok(panel.includes('Saldo atual registrado'));
 assert.ok(panel.includes('Saldo registrado por conta'));
 assert.ok(panel.includes('recordedBankBalances(accounts'));
 assert.ok(view.includes('current_balance:a.current_balance'));
 assert.ok(panel.includes('onSelectAccount(a.id)'));
 assert.ok(panel.includes("onSelectAccount('all')"));
 assert.ok(panel.includes("role=\"group\" aria-label=\"Filtrar gráficos pelas contas e seus saldos\""));
 assert.ok(panel.includes("não é saldo bancário conciliado"));
 assert.ok(panel.includes("Inclui negativos."));
 assert.ok(panel.includes("Soma parcial: "));
 assert.ok(panel.includes('readFinancialPages<BankMovementRow>'));
 assert.ok(!panel.includes('insert(')&&!panel.includes('update(')&&!panel.includes('delete('));
});

// FIN-UX14.4: one visualization control drives bank balances and movement charts.
test('FIN-UX14.4 unifies balance and flow within one visualization selector',()=>{
 const panel=readFileSync('src/components/financial/BankMovementAnalytics.tsx','utf8');
 const manager=readFileSync('src/components/financial/BankAccountsManagement.tsx','utf8');
 const title=panel.indexOf('>Análise bancária</h2>');
 const selector=panel.indexOf('aria-label="Escolher gráficos"');
 const balance=panel.indexOf('id="finux14-3-balance-first"');
 const movement=panel.indexOf('Movimentações por categoria');
 const charts=panel.indexOf('<BarChart data={summary.categories}');
 assert.ok(title>0&&selector>title&&balance>selector&&movement>balance&&charts>movement);
 assert.equal((panel.match(/aria-label="Escolher gráficos"/g)||[]).length,1);
 assert.equal((panel.match(/setDisplay\(value\)/g)||[]).length,1);
 assert.equal((panel.match(/>Atualizar<\/Button>/g)||[]).length,1);
 assert.ok(panel.includes("([['both','Ambos'],['bar','Barras'],['pie','Rosca']] as const)"));
 assert.ok(panel.includes("{display!=='pie'&&<div") && panel.includes('aria-label="Barras dos saldos atuais por conta"'));
 assert.ok(panel.includes("(display==='both'||display==='bar')&&<div"));
 assert.ok(panel.includes("(display==='both'||display==='pie')&&<div"));
 assert.ok(panel.includes("className={display==='pie'?'grid grid-cols-1 gap-2.5'"));
 assert.ok(panel.includes('Saldo registrado nas contas'));
 assert.ok(panel.includes('aria-label="Filtrar gráficos pelas contas e seus saldos"'));
 assert.ok(!panel.includes('rounded-xl border border-[#c8dcf5] bg-white p-3'));
 assert.ok(manager.includes('<BankMovementAnalytics accounts='));
});
test('FIN-UX14.4 selects an account without changing balances or writing financial data',()=>{
 const panel=readFileSync('src/components/financial/BankMovementAnalytics.tsx','utf8');
 assert.ok(panel.includes('recordedBankBalances(accounts'));
 assert.ok(panel.includes('onSelectAccount(a.id)'));
 assert.ok(panel.includes("onSelectAccount('all')"));
 assert.ok(panel.includes('scopeBusinessQuery('));
 assert.ok(panel.includes('readFinancialPages<BankMovementRow>'));
 assert.ok(panel.includes("setDisplay(value)"));
 for(const writer of ['insert(', 'update(', 'delete(', 'rpc(\'record_'])assert.ok(!panel.includes(writer));
});


test('business sections and channel links survive browser navigation without inheriting arbitrary tabs',()=>{
 const start = new URLSearchParams('utm_source=painel');
 const shopee = businessDestination(start,'canais','shopee');
 const ml = businessDestination(shopee,'canais','mercado_livre');
 assert.deepEqual(businessView(shopee),{tab:'canais',channel:'shopee'});
 assert.deepEqual(businessView(ml),{tab:'canais',channel:'mercado_livre'});
 assert.equal(businessDestination(ml,'dashboard').toString(),'utm_source=painel');
 assert.equal(businessDestination(ml,'receber').has('canal'),false);
 assert.equal(businessView(new URLSearchParams('tab=receber')).tab,'receber');
 assert.equal(businessView(new URLSearchParams('tab=pagar')).tab,'pagar');
 assert.deepEqual(businessView(new URLSearchParams('tab=__proto__&canal=constructor')),{tab:'dashboard',channel:'shopee'});
});

test('ledger breakdown uses only open receivable principal and never reclassifies unknown channels',()=>{
 const row={type:'receber',value:100,value_paid:20,sales_channel:'shopee'};
 assert.deepEqual(openByChannel([
   row, {...row,type:'pagar'}, {...row,lifecycle_status:'cancelled'},
   {...row,sales_channel:'mercado_livre',value_paid:100},
   {...row,sales_channel:'direto',value_paid:60},
   {...row,sales_channel:'whatsapp',value_paid:50},
   {...row,sales_channel:'outro-codigo',value_paid:30},
   {...row,sales_channel:null,value_paid:95},
   {...row,sales_channel:'ecommerce',value_paid:10,value_supplier_credit:30},
   {...row,value_paid:0,value_historical_settlement:100},
 ]),[{family:'direct',open:90},{family:'shopee',open:80},{family:'unassigned',open:75},{family:'others',open:60}]);
 assert.deepEqual(openByChannel([]),[]);
 assert.equal(openByChannel([{...row,value:NaN}]),null);
});

test('company workspace reuses a single channel entry and excludes operational tools from the dashboard',()=>{
 const read=(file:string)=>readFileSync('src/components/financial/'+file+'.tsx','utf8');
 const desktop=readFileSync('src/pages/Financeiro.tsx','utf8'),mobile=read('MobileFinancialView');
 for(const screen of [desktop,mobile]){
  assert.equal(screen.match(/<ChannelReceivablesSection /g)?.length,1);
  assert.doesNotMatch(screen,/<(MarketplaceSettlementDialog|ShopeeReceiptAssistDialog|ShopeeReceivablesPanorama)\b/);
  assert.match(screen,/<StatementImporter open initialMode=/);
 }
 assert.doesNotMatch(read('FinancialIllustratedOverview'),/ChannelReceivablesSection|ShopeeManagementJourney/);
 const channel=read('ShopeeReceivablesPanorama');
 assert.match(channel,/<MarketplaceSettlementDialog open initialShop=/);
 assert.match(channel,/<ShopeeReceiptAssistDialog open initial=/);
 assert.match(read('MarketplaceSettlementDialog'),/s\.data\?\.some\(row=>row.id===initialShop\)/);
});

test('desktop renders each auxiliary manager inside its own Financeiro tab', () => {
  const page = readFileSync('src/pages/Financeiro.tsx', 'utf8');
  for (const [tab, manager] of Object.entries({
    categorias: 'CategoriesManager', contatos: 'ContactsManager', notas: 'InvoicesManager',
  })) {
    const panels = page.split(`<TabsContent value="${tab}"`);
    assert.equal(panels.length, 2, tab);
    assert.ok(panels[1].split('</TabsContent>')[0].includes('<' + manager), manager);
  }
});
