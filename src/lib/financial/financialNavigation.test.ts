import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {bankHistoryVisual,bankSparkline,bankMagnitudeBars,finiteBankNumber} from './bankCardVisuals.ts';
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
 assert.ok(page.includes('<BankAccountsManagement inline onImport='));
 assert.ok(page.includes('id="finux14-existing-operations"'));
 assert.ok(page.includes('<AccountsManager'));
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
