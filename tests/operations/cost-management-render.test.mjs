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
 assert.doesNotMatch(html,/data-panel="(PricingManagerV2|ShopeeEconomicMotor)"/);
});
