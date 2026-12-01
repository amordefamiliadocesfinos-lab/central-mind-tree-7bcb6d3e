import {afterEach,describe,expect,it,vi} from "vitest";
import {cleanup,fireEvent,render,screen,waitFor} from "@testing-library/react";
import {HealthNutritionReviewD02} from "../src/modules/health/components/HealthNutritionReviewD02";
import {estimateReference,splitReport,suggestFoods,expandChickenPair,explicitCount,inferPreparation,referenceMismatch} from "../src/modules/health/cch/nutritionReviewD02";
import {portionsFor,householdWeight} from "../src/modules/health/cch/nutritionHouseholdD02";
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

describe("D02-B confirmation",()=>{
 it("does not save partial or unconfirmed analysis and blocks repeat while saving",async()=>{
  let resolve!:()=>void;
  const onConfirm=vi.fn(()=>new Promise<void>(r=>{resolve=r}));
  render(<HealthNutritionReviewD02 description="150 g de arroz" foods={foods} onConfirm={onConfirm}/>);
  const button=screen.getByRole("button",{name:"Confirmar composição nutricional"}) as HTMLButtonElement;
  expect(button.disabled).toBe(true);
  fireEvent.change(screen.getByLabelText("Referência (confirme a equivalência)"),{target:{value:"rice"}});
  expect(button.disabled).toBe(true);
  fireEvent.click(screen.getByRole("checkbox",{name:/Conferi todos os alimentos/}));
  expect(button.disabled).toBe(false);
  fireEvent.click(button);fireEvent.click(button);
  expect(onConfirm).toHaveBeenCalledTimes(1);
  expect(onConfirm).toHaveBeenCalledWith([{food_id:"rice",grams:150,origin:"visual_estimate",method:"unknown",fat:"unknown"}],expect.any(String));
  resolve();await waitFor(()=>expect(button.disabled).toBe(false));
 });
 it("requires a new confirmation after changing grams",()=>{
  const onConfirm=vi.fn(async()=>{});
  render(<HealthNutritionReviewD02 description="150 g de arroz" foods={foods} onConfirm={onConfirm}/>);
  fireEvent.change(screen.getByLabelText("Referência (confirme a equivalência)"),{target:{value:"rice"}});
  fireEvent.click(screen.getByRole("checkbox",{name:/Conferi todos os alimentos/}));
  fireEvent.change(screen.getByLabelText(/Peso comestível/),{target:{value:"200"}});
  expect((screen.getByRole("button",{name:"Confirmar composição nutricional"}) as HTMLButtonElement).disabled).toBe(true);
  expect(onConfirm).not.toHaveBeenCalled();
 });
});

describe("D02-C household measures",()=>{
 it("uses exact food reference and handles fractional measures",()=>{
  expect(portionsFor(foods[0]).map(p=>p.grams)).toEqual([20,55,85]);
  expect(portionsFor(foods[1])).toEqual([]);
  expect(portionsFor({...foods[0],source_version:"other"})).toEqual([]);
  expect(householdWeight(55,"1,5")).toBe(82.5);
  expect(householdWeight(20,"0")).toBeNull();
  expect(householdWeight(20,"1.0001")).toBeNull();
 });
 it("sends explicit portion provenance only after confirmation",async()=>{
  const onConfirm=vi.fn(async()=>{});
  render(<HealthNutritionReviewD02 description="3 colheres de arroz" foods={foods} onConfirm={onConfirm}/>);
  fireEvent.change(screen.getByLabelText("Referência (confirme a equivalência)"),{target:{value:"rice"}});
  fireEvent.change(screen.getByLabelText("Medida caseira (opcional)"),{target:{value:"rice-white-spoon"}});
  fireEvent.change(screen.getByLabelText("Quantidade de medidas"),{target:{value:"3"}});
  expect((screen.getByLabelText(/Peso comestível/) as HTMLInputElement).value).toBe("60");
  expect(screen.getByText("76,8 kcal",{exact:true})).toBeTruthy();
  expect(onConfirm).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("checkbox",{name:/Conferi todos os alimentos/}));
  fireEvent.click(screen.getByRole("button",{name:"Confirmar composição nutricional"}));
  await waitFor(()=>expect(onConfirm).toHaveBeenCalledWith([{food_id:"rice",grams:60,origin:"visual_estimate",method:"unknown",fat:"unknown",portion:{code:"rice-white-spoon",count:3}}],expect.any(String)));
 });
 it("clears portion provenance when the grams are edited",async()=>{
  const onConfirm=vi.fn(async()=>{});
  render(<HealthNutritionReviewD02 description="arroz" foods={foods} onConfirm={onConfirm}/>);
  fireEvent.change(screen.getByLabelText("Referência (confirme a equivalência)"),{target:{value:"rice"}});
  fireEvent.change(screen.getByLabelText("Medida caseira (opcional)"),{target:{value:"rice-white-serving"}});
  fireEvent.change(screen.getByLabelText(/Peso comestível/),{target:{value:"70"}});
  expect((screen.getByLabelText("Medida caseira (opcional)") as HTMLSelectElement).value).toBe("");
  fireEvent.click(screen.getByRole("checkbox",{name:/Conferi todos os alimentos/}));
  fireEvent.click(screen.getByRole("button",{name:"Confirmar composição nutricional"}));
  await waitFor(()=>expect(onConfirm).toHaveBeenCalledWith([{food_id:"rice",grams:70,origin:"visual_estimate",method:"unknown",fat:"unknown"}],expect.any(String)));
 });
});

describe("D02-R01 contextual review",()=>{
 it("protects compound cuts and does not invent the second count",()=>{
  expect(splitReport("2 coxas e sobrecoxa grelhadas e 150,5 g de arroz")).toEqual([{text:"2 coxas e sobrecoxa grelhadas",grams:""},{text:"150,5 g de arroz",grams:"150.5"}]);
  expect(expandChickenPair("2 coxas e sobrecoxa grelhadas","whole").map(r=>explicitCount(r.text))).toEqual(["2","2"]);
  expect(expandChickenPair("2 coxas e sobrecoxa grelhadas","separate").map(r=>explicitCount(r.text))).toEqual(["2",""]);
  expect(inferPreparation("2 sobrecoxas grelhadas")).toBe("grilled");
 });
 it("does not suggest unrelated foods merely by preparation",()=>{
  expect(suggestFoods("alimento inexistente cozido",foods)).toEqual([]);
  expect(suggestFoods("coxa grelhada",foods)).toEqual([]);
  expect(referenceMismatch(foods[1],"grilled","unknown")).toBe(true);
 });
 it("clarifies compound cut before requesting quantities",()=>{
  render(<HealthNutritionReviewD02 description="2 coxas e sobrecoxa grelhadas" foods={foods} onConfirm={vi.fn(async()=>{})}/>);
  expect(screen.getByText(/Você comeu coxa e sobrecoxa juntas/)).toBeTruthy();
  expect(screen.queryByLabelText(/Peso comestível/)).toBeNull();
  fireEvent.click(screen.getByRole("button",{name:"2 peças de coxa com sobrecoxa juntas"}));
  expect(screen.getAllByText("Quantidade no relato: 2")).toHaveLength(2);
  expect(screen.getAllByText("Preparo identificado: Grelhado")).toHaveLength(2);
  expect(screen.getAllByLabelText(/Peso comestível/).every(e=>(e as HTMLInputElement).value==="")).toBe(true);
 });
 it("requires explicit acceptance of approximate preparation and reuses declared context",async()=>{
  const onConfirm=vi.fn(async()=>{});
  render(<HealthNutritionReviewD02 description="150 g de sobrecoxa" initialMethod="grilled" initialFat="none" foods={foods} onConfirm={onConfirm}/>);
  fireEvent.click(screen.getByRole("button",{name:/Frango, sobrecoxa, com pele, assada · referência aproximada/}));
  expect((screen.getByRole("checkbox",{name:/Conferi todos os alimentos/}) as HTMLInputElement).disabled).toBe(true);
  fireEvent.click(screen.getByRole("checkbox",{name:/Aceito usar esta referência aproximada/}));
  fireEvent.click(screen.getByRole("checkbox",{name:/Conferi todos os alimentos/}));
  fireEvent.click(screen.getByRole("button",{name:"Confirmar composição nutricional"}));
  await waitFor(()=>expect(onConfirm).toHaveBeenCalledWith([{food_id:"chicken",grams:150,origin:"visual_estimate",method:"grilled",fat:"none"}],expect.any(String)));
 });
 it("prefills compatible household count without guessing grams for chicken",()=>{
  render(<HealthNutritionReviewD02 description="3 colheres de arroz" foods={foods}/>);
  fireEvent.click(screen.getByRole("button",{name:"Arroz, tipo 1, cozido"}));
  fireEvent.change(screen.getByLabelText("Medida caseira (opcional)"),{target:{value:"rice-white-spoon"}});
  expect((screen.getByLabelText("Quantidade de medidas") as HTMLInputElement).value).toBe("3");
  expect((screen.getByLabelText(/Peso comestível/) as HTMLInputElement).value).toBe("60");
 });
});

describe("D02-R01 catalog ranking",()=>{
 it("prefers matching cooking method and skin without excluding explicit approximate choices",()=>{
  const roasted=foods[1];
  const grilled={...roasted,id:"grilled",canonical_name:"Frango, sobrecoxa, sem pele, grelhada"};
  const otherCut={...roasted,id:"other",canonical_name:"Frango, coxa, sem pele, grelhada"};
  expect(suggestFoods("2 sobrecoxas grelhadas sem pele",[roasted,grilled,otherCut]).map(f=>f.id)).toEqual(["grilled","chicken"]);
  expect(referenceMismatch(grilled,"grilled","without")).toBe(false);
  expect(referenceMismatch(roasted,"grilled","without")).toBe(true);
 });
});
