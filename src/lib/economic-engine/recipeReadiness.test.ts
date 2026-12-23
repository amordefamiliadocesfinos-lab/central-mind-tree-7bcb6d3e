import { recipeReadiness, normalizedRecipeQuantity, type RecipeItemEvidence } from './recipeReadiness.ts';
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


test('approved density normalizes exactly once, without changing recipe or other identities',()=>{
 const factor={grams_per_litre:1380,status:'estimated',source:'ficha técnica',date:'2026-12-23'};
 const six={...item,qty:6,component:{...item.component!,attributes:{receita_litro_para_g:factor}}};
 assert.equal(recipeReadiness([six]).ready,true);
 assert.deepEqual(normalizedRecipeQuantity(six),{qty:8280,unit:'g',conversion:factor});
 assert.equal(six.qty,6);
 assert.equal(normalizedRecipeQuantity({...six,qty:3000,unit:'g'})?.qty,3000);
 assert.equal(normalizedRecipeQuantity({...six,qty:3000,unit:'g'})?.conversion,null);
 assert.equal(recipeReadiness([{...six,component:{...six.component,attributes:{}}}]).ready,false);
 for(const bad of [0,-1,'1380',NaN,Infinity]){
   assert.equal(recipeReadiness([{...six,component:{...six.component,attributes:{receita_litro_para_g:{...factor,grams_per_litre:bad}}}}]).ready,false);
 }
 assert.equal(recipeReadiness([{...six,component_variant_id:'v',component:{...six.component,variation_mode:'variacoes_fisicas'},variant:{id:'v',product_id:'s',unit:'g',is_active:true}}]).ready,false);
 assert.equal(recipeReadiness([{...six,unit:'ml'}]).ready,false);
});
