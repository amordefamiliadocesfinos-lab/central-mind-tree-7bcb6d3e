import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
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
