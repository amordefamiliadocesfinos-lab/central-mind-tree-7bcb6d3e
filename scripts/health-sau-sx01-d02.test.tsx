import {afterEach,describe,expect,it} from "vitest";
import {cleanup,fireEvent,render,screen} from "@testing-library/react";
import {HealthNutritionReviewD02} from "../src/modules/health/components/HealthNutritionReviewD02";
import {estimateReference,splitReport,suggestFoods} from "../src/modules/health/cch/nutritionReviewD02";
import type {Food} from "../src/modules/health/hooks/useHealthNutritionM5";
const foods:Food[]=[{id:"rice",canonical_name:"Arroz, tipo 1, cozido",brand:null,basis_amount:100,basis_unit:"g",energy_kcal:128,protein_g:2.5,carbohydrate_g:28.1,fat_g:.2,fiber_g:1.6,source_version:"TACO 4ª ed. 2011",source_food_key:"3"},{id:"chicken",canonical_name:"Frango, sobrecoxa, com pele, assada",brand:null,basis_amount:100,basis_unit:"g",energy_kcal:260,protein_g:28.7,carbohydrate_g:0,fat_g:15.2,fiber_g:null}];
afterEach(cleanup);
describe("D02 assisted review",()=>{
 it("keeps counts unknown and preserves comma decimals",()=>{
  expect(splitReport("2 sobrecoxas grelhadas e 150,5 g de arroz")).toEqual([{text:"2 sobrecoxas grelhadas",grams:""},{text:"150,5 g de arroz",grams:"150.5"}]);
  expect(suggestFoods("sobrecoxas grelhadas",foods)[0].id).toBe("chicken");
 });
 it("never estimates without explicit grams and reference",()=>{
  expect(estimateReference(foods[0],"")).toBeNull();
  expect(estimateReference(undefined,"150")).toBeNull();
  expect(estimateReference(foods[0],"150")?.kcal).toBe(192);
  expect(estimateReference(foods[1],"150")?.fiber).toBeNull();
 });
 it("allows user to confirm food and enter edible grams",()=>{
  render(<HealthNutritionReviewD02 description="150 g de arroz" foods={foods}/>);
  expect(screen.queryByText("192 kcal")).toBeNull();
  fireEvent.change(screen.getByLabelText("Referência (confirme a equivalência)"),{target:{value:"rice"}});
  expect(screen.getByText("192 kcal",{exact:true})).toBeTruthy();
  expect(screen.getByText(/Fonte: TACO/)).toBeTruthy();
 });
 it("leaves unquantified food unknown",()=>{
  render(<HealthNutritionReviewD02 description="2 sobrecoxas grelhadas" foods={foods}/>);
  fireEvent.change(screen.getByLabelText("Referência (confirme a equivalência)"),{target:{value:"chicken"}});
  expect(screen.getByText(/Estimativa indisponível/)).toBeTruthy();
  expect(screen.getAllByText("—")).toHaveLength(5);
 });
});
