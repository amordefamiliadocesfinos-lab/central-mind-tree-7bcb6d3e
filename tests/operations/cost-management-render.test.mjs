import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import * as navigation from '../../src/lib/financial/costManagementNavigation.ts';

// Exercise the actual page JSX and router with financial panels replaced by
// inert markers. No Supabase session, hooks, network access or financial writes.
const require = createRequire(import.meta.url);
const {transformSync}=createRequire(require.resolve('vite/package.json'))('esbuild');
const React=require('react');
const {renderToStaticMarkup}=require('react-dom/server');
const {StaticRouter}=require('react-router-dom/server');
const source=readFileSync(new URL('../../src/pages/CostManagement.tsx',import.meta.url),'utf8');
const {code}=transformSync(source,{loader:'tsx',format:'cjs',jsx:'automatic'});
const module={exports:{}};
function scopedRequire(name){
 if(name==='@/lib/financial/costManagementNavigation')return navigation;
 if(name==='@/components/ui/button')return {Button:({children,asChild,...props})=>asChild?React.createElement(React.Fragment,null,children):React.createElement('button',{type:'button'},children)};
 if(name==='@/components/ui/mobile-header')return {MobileHeader:({title})=>React.createElement('header',null,title)};
 if(name.startsWith('@/components/financial/')){
  const component=name.split('/').at(-1);
  return {[component]:()=>React.createElement('div',{'data-panel':component})};
 }
 return require(name);
}
new Function('require','module','exports',code)(scopedRequire,module,module.exports);
const CostManagement=module.exports.default;
function render(path){
 return renderToStaticMarkup(React.createElement(StaticRouter,{location:path},React.createElement(CostManagement)));
}
test('legacy Shopee link and direct manual route mount only the selected existing tool',()=>{
 for(const mode of navigation.COST_SIMULATION_MODES){
  const html=render(navigation.costSimulationPath(mode));
  assert.match(html,/Precificação manual por canal/);
  assert.match(html,/Motor Econômico Shopee/);
  assert.match(html,/Margem sobre o preço bruto unitário/);
  assert.match(html,/Margem do cenário Shopee sobre o repasse/);
  assert.match(html,/href="\/financeiro\?custos=1&amp;area=simulation&amp;simulador=manual"/);
  assert.equal(html.includes('data-panel="PricingManagerV2"'),mode==='manual');
  assert.equal(html.includes('data-panel="ShopeeEconomicMotor"'),mode==='shopee');
  assert.match(html,/Consultar cobertura dos pedidos/);
 }
});
test('order coverage stays the default and does not mount any pricing tool',()=>{
 const html=render(navigation.COST_MANAGEMENT_PATH);
 assert.match(html,/data-panel="EconomicCoveragePanel"/);
 assert.equal((html.match(/data-panel="MaterialReferenceCostManagementPanel"/g)||[]).length,1);
 assert.doesNotMatch(render(navigation.costManagementPath("structure")),/data-panel="MaterialReferenceCostManagementPanel"/);
 assert.equal((html.match(/data-panel="PreparationLaborPanel"/g)||[]).length,1);
 assert.doesNotMatch(render(navigation.costManagementPath("structure")),/data-panel="PreparationLaborPanel"/);
 assert.doesNotMatch(html,/data-panel="(PricingManagerV2|ShopeeEconomicMotor)"/);
});

test('B9 guide opens actual capital panel and separates B8 and stock evidence',()=>{
 const b9=navigation.COST_BLOCK_GUIDE.find(b=>b.id==='B9');
 assert.equal(b9.area,'capital');
 const html=render(navigation.costManagementPath(b9.area));
 assert.equal((html.match(/data-panel="CapitalMonthlyPanel"/g)||[]).length,1);
 assert.match(html,/data-panel="PatrimonialStockEvidence"/);
 assert.doesNotMatch(html,/B9 · Não apurado|data-panel="StructuralEvidencePanel"/);
 assert.match(html,/href="\/operacoes\?tab=inventory"/);
 const structure=render(navigation.costManagementPath('structure'));
 assert.match(structure,/data-panel="StructuralEvidencePanel"/);
 assert.doesNotMatch(structure,/data-panel="CapitalMonthlyPanel"/);
 const structuralSource=readFileSync(new URL('../../src/components/financial/StructuralEvidencePanel.tsx',import.meta.url),'utf8');
 assert.doesNotMatch(structuralSource,/CapitalMonthlyPanel/);
});

 test('B7 management panel belongs to incidents and structure',()=>{
 const b7=navigation.COST_BLOCK_GUIDE.find(b=>b.id==='B7');
 const html=render(navigation.costManagementPath(b7.area));
 assert.match(html,/data-panel="StructuralEvidencePanel"/);
 const structuralSource=readFileSync(new URL('../../src/components/financial/StructuralEvidencePanel.tsx',import.meta.url),'utf8');
 assert.equal((structuralSource.match(/<LossEconomicEvidencePanel /g)||[]).length,1);
 });
