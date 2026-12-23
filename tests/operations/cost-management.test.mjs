import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import { COST_BLOCK_GUIDE, COST_AREAS, costManagementPath, isCostManagement, costArea, costSimulationMode, costSimulationPath, COST_SIMULATION_MODES } from '../../src/lib/financial/costManagementNavigation.ts';
const read=p=>readFileSync(new URL('../../'+p,import.meta.url),'utf8');
test('business route is isolated and all nine blocks have valid destinations',()=>{
 assert.equal(isCostManagement('custos=1'),true);
 for(const context of ['central=1','gestao=1','contexto=x','tipo=family'])assert.equal(isCostManagement('custos=1&'+context),false);
 assert.equal(isCostManagement('custos=0'),false);
 assert.deepEqual(COST_BLOCK_GUIDE.map(b=>b.id),['B1','B2','B3','B4','B5','B6','B7','B8','B9']);
 for(const a of COST_AREAS)assert.equal(costArea(costManagementPath(a).split('?')[1]),a);
 assert.equal(costArea('area=unknown'),'orders');
});
test('desktop/mobile entry and old analysis redirects point to shared workspace',()=>{
 const page=read('src/pages/CostManagement.tsx');
 const finance=read('src/pages/Financeiro.tsx');
 const previous=read('src/components/financial/FinancialDashboard.tsx');
 assert.match(finance,/isCostManagement\(search\).*<CostManagement/);
 assert.match(finance,/costManagementPath\('simulation'\)/);
 assert.doesNotMatch(finance,/<PricingManagerV2/);
 assert.match(finance,/costSimulationPath\('manual'\)/);
 assert.match(page,/<PricingManagerV2/);
 assert.doesNotMatch(finance,/<ShopeeEconomicMotor/);
 assert.match(read('src/components/financial/MobileFinancialView.tsx'),/to=\{COST_MANAGEMENT_PATH\}/);
 assert.match(read('src/pages/Operacoes.tsx'),/activeTab==='overview'.*ADMINISTRADOR.*COST_MANAGEMENT_PATH/);
 for(const shared of ['EconomicCoveragePanel','IndustrialEvidencePanel','StructuralEvidencePanel','ShopeeEconomicMotor','SalesCostCoveragePanel','PatrimonialStockEvidence'])assert.match(page,new RegExp('<'+shared));
 assert.doesNotMatch(previous,/<(EconomicCoveragePanel|IndustrialEvidencePanel|StructuralEvidencePanel)/);
 assert.match(previous,/to=\{COST_MANAGEMENT_PATH\}/);
 assert.doesNotMatch(page,/\.from\(|\.rpc\(|\.insert\(|\.update\(/);
});
test('manual and Shopee share the same management area without blending simulators',()=>{
 assert.equal(costSimulationPath('shopee'),costManagementPath('simulation'));
 for(const mode of COST_SIMULATION_MODES){
  const search=costSimulationPath(mode).split('?')[1];
  assert.equal(isCostManagement(search),true);
  assert.equal(costArea(search),'simulation');
  assert.equal(costSimulationMode(search),mode);
 }
 for(const search of ['custos=1&area=orders&simulador=manual','custos=1&area=simulation&simulador=unknown','custos=1&area=simulation&simulador=manual&contexto=x','area=simulation&simulador=manual'])assert.equal(costSimulationMode(search),'shopee');
 const page=read('src/pages/CostManagement.tsx');
 assert.match(page,/simulation==='manual'\?<PricingManagerV2\/>:<ShopeeEconomicMotor\/>/);
 assert.match(page,/costSimulationPath\(tool.id\)/);
 assert.match(page,/Margem sobre o preço bruto unitário/);
 assert.match(page,/Margem do cenário Shopee sobre o repasse/);
 assert.match(page,/costManagementPath\('orders'\)/);
 assert.match(page,/costManagementPath\('commercial'\)/);
 // The existing component and its data CRUD/CSV operations are retained.
 const pricing=read('src/components/financial/PricingManagerV2.tsx');
 assert.match(pricing,/exportCSV/);
 assert.match(pricing,/saveSimulationItems/);
 assert.match(pricing,/fetchHistory/);
});
test('observations, monthly cash, historic predictions and product scope remain separate',()=>{
 const coverage=read('src/components/financial/EconomicCoveragePanel.tsx');
 assert.match(coverage,/new Set\(items.map\(r=>r.order_id\)\)/);
 assert.match(coverage,/orderQuery\.gte\('order_date'/);
 assert.match(coverage,/orderQuery\.lte\('order_date'/);
 assert.match(coverage,/economicDecisionCoverage\(sources.orders,sources.reviews,sources.predictions\)/);
 assert.match(coverage,/ADMINISTRADOR.*<PreparationMetricsPanel/);
 assert.match(coverage,/não apropriar|sem apropriar/);
 assert.match(read('src/components/financial/ProductCostManagementPanel.tsx'),/<ProductCostMarginIntelligenceContent/);
 const dispatch=read('src/hooks/useOrderDispatchCost.ts');
 assert.equal((dispatch.match(/movement_date',period.start/g)||[]).length,1);
 assert.match(dispatch,/dispatchPeriodPaid\(movements,period\)/);
 assert.match(dispatch,/period\?readDispatchMovements\(categoryIds,period,signal\)/);
 assert.doesNotMatch(read('src/components/financial/DispatchPeriodCostPanel.tsx'),/\.insert\(|\.update\(|\.rpc\(/);
});
