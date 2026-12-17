import { recipeReadiness, type RecipeItemEvidence } from './recipeReadiness.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
const item: RecipeItemEvidence = { id:'sugar', component_label:'Açúcar invertido', qty:1, unit:'L', mapping_status:'mapeado', relation:'quantidade', component_product_id:'s', component_variant_id:null, component:{id:'s',unit:'g',is_active:true,variation_mode:'sem_variacao'} };
test('litres are not grams without approved conversion',()=> {
 assert.equal(recipeReadiness([item]).ready,false);
 assert.match(recipeReadiness([item]).issues[0].reason,/L → g/);
 assert.equal(recipeReadiness([{...item,qty:1000,unit:'g'}]).ready,true);
});
test('zero ingredient is not missing yield, no invented unit or variant',()=>{
 const valid={...item,qty:1000,unit:'g'};
 assert.equal(recipeReadiness([valid,{...item,id:'acid',qty:0}]).ready,true);
 assert.equal(recipeReadiness([{...valid,qty:null}]).ready,false);
 assert.equal(recipeReadiness([{...valid,component:{...valid.component!,variation_mode:'variacoes_fisicas'}}]).ready,false);
 assert.equal(recipeReadiness([valid,valid]).ready,false);
 assert.equal(recipeReadiness([]).ready,false);
});
