import {afterEach,describe,expect,it,vi} from "vitest";
import {cleanup,fireEvent,render,screen,waitFor,within} from "@testing-library/react";
import {HealthPlanStarterD03} from "../src/modules/health/components/HealthPlanStarterD03";
import {HealthNutritionPlanSX02} from "../src/modules/health/components/HealthNutritionPlanSX02";
import {RecipeReview} from "../src/modules/health/components/HealthNutritionRecipesSX02";
import {HealthNutritionEvolutionSX02} from "../src/modules/health/components/HealthNutritionEvolutionSX02";
import {targetValues,validateTargets,ratioLabel} from "../src/modules/health/cch/nutritionReviewSX02";
import type {useHealthNutritionM5,Recipe,RecipeVersion,RecipeReferenceSX02,NutritionTarget} from "../src/modules/health/hooks/useHealthNutritionM5";
import type {useHealthNutritionStateM6} from "../src/modules/health/hooks/useHealthNutritionStateM6";
import type {useHealthNutritionDecisionM7} from "../src/modules/health/hooks/useHealthNutritionDecisionM7";
vi.mock("../src/modules/health/hooks/useHealthNutritionM5",()=>({useHealthRecipeReferenceSX02:vi.fn()}));
type Nutrition=ReturnType<typeof useHealthNutritionM5>;
type State=ReturnType<typeof useHealthNutritionStateM6>;
type Decision=ReturnType<typeof useHealthNutritionDecisionM7>;
const target:NutritionTarget={id:"target-a",plan_version_id:"version-a",athlete_id:"athlete-a",energy_kcal_min:2200,energy_kcal_max:2400,protein_g_min:120,protein_g_max:150,carbohydrate_g_min:null,carbohydrate_g_max:null,fat_g_min:null,fat_g_max:null,fiber_g_min:null,fiber_g_max:null};
const nutrition=()=>({plan:{id:"plan-a",athlete_id:"athlete-a",name:"Plano A",status:"draft",current_version_id:null},version:{id:"version-a",plan_id:"plan-a",athlete_id:"athlete-a",status:"draft",version_number:1,strategy_type:"maintenance",title:"V1",rationale:null},target,foods:[],recipes:[],recipeVersions:[],loading:false,saving:false,error:null,saveTargets:vi.fn(async()=>{}),publishPlan:vi.fn(async()=>{}),reload:vi.fn(async()=>{})} as unknown as Nutrition);
const state=()=>({daily:null,rolling7:null,loading:false,refreshing:false,error:null,refresh:vi.fn(async()=>{}),reload:vi.fn(async()=>{})} as State);
const date=()=>{const n=new Date();return new Date(n.getTime()-n.getTimezoneOffset()*60000).toISOString().slice(0,10);};
afterEach(cleanup);
describe("SX02",()=>{
 it("validates exact range, comma decimals, intentional zero and missing values",()=>{
  const v=targetValues(target);
  expect(validateTargets({...v,carbohydrate_g_min:"0",fat_g_min:"12,5"}).payload).toMatchObject({carbohydrate_g_min:0,fat_g_min:12.5,fiber_g_min:null});
  expect(validateTargets({...v,protein_g_max:"10"}).payload).toBeNull();
  expect(validateTargets({...v,protein_g_max:"abc"}).payload).toBeNull();
  expect(validateTargets(targetValues(null)).payload).toBeNull();
  expect(ratioLabel(null)).toBe("Sem base comparável");
  expect(ratioLabel(0)).toBe("0%");
 });
 it("starts from saved targets, blocks publication with dirty edits and requires confirmation",async()=>{
  const n=nutrition(),s=state();render(<HealthNutritionPlanSX02 nutrition={n} nutritionState={s} athleteId="athlete-a"/>);
  expect(n.publishPlan).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button",{name:"Editar metas do rascunho"}));
  const field=screen.getByLabelText("Energia · mínimo") as HTMLInputElement;
  expect(field.value).toBe("2200");
  fireEvent.change(field,{target:{value:"2500"}});
  expect((screen.getByRole("button",{name:"Salvar metas"}) as HTMLButtonElement).disabled).toBe(true);
  expect((screen.getByRole("button",{name:"Revisar publicação"}) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByRole("button",{name:"Descartar alterações locais"}));
  fireEvent.click(screen.getByRole("button",{name:"Revisar publicação"}));
  expect(n.publishPlan).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button",{name:"Cancelar"}));
  expect(n.publishPlan).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button",{name:"Revisar publicação"}));
  fireEvent.click(screen.getByRole("button",{name:"Confirmar publicação"}));
  await waitFor(()=>expect(n.publishPlan).toHaveBeenCalledTimes(1));
 });
 it("published plan is read-only; mismatched athlete hides values",()=>{
  const n=nutrition();n.version!.status="published";n.plan!.status="active";n.plan!.current_version_id=n.version!.id;
  const s=state();const view=render(<HealthNutritionPlanSX02 nutrition={n} nutritionState={s} athleteId="athlete-a"/>);
  expect(screen.getByText("Publicado e vigente")).toBeTruthy();
  expect(screen.queryByRole("button",{name:"Revisar publicação"})).toBeNull();
  view.rerender(<HealthNutritionPlanSX02 nutrition={n} nutritionState={s} athleteId="athlete-b"/>);
  expect(screen.getByRole("alert").textContent).toContain("Plano indisponível");
 });
 it("published recipe displays frozen base without turning missing nutrients into zero",()=>{
  const recipe:Recipe={id:"recipe-a",athlete_id:"athlete-a",owner_scope:"athlete",name:"Receita A",status:"active",current_version_id:"rv-a"};
  const version:RecipeVersion={id:"rv-a",recipe_id:recipe.id,athlete_id:"athlete-a",status:"published",title:"Receita A",yield_amount:500,yield_unit:"g",servings:5,version_number:1};
  const ref:RecipeReferenceSX02={status:"ready",ingredients:[],frozenIngredients:[],snapshot:{recipe_version_id:version.id,athlete_id:"athlete-a",basis_amount:500,basis_unit:"g",energy_kcal:600,protein_g:null,carbohydrate_g:50,fat_g:10,fiber_g:0,calculation_method:"ingredient_snapshot_sum",confidence:"moderate",calculated_at:"2026-11-27T00:00:00Z",algorithm_version:"M5C_RECIPE_SNAPSHOT_V1"}};
  render(<RecipeReview nutrition={nutrition()} athleteId="athlete-a" recipe={recipe} version={version} reference={ref} blocked={false} run={vi.fn(async()=>{})} onReload={()=>{}}/>);
  const card=within(screen.getByTestId("sx02-recipe-snapshot"));
  expect(card.getByText("600 kcal")).toBeTruthy();expect(card.getByText("—")).toBeTruthy();expect(card.getByText("0 g")).toBeTruthy();
  expect(card.getByText(/base registrada de 500 g/)).toBeTruthy();
  expect(screen.queryByRole("button",{name:"Revisar publicação da receita"})).toBeNull();
 });
 it("draft recipe publication requires saved yield and at least one confirmed ingredient",async()=>{
  const recipe:Recipe={id:"recipe-a",athlete_id:"athlete-a",owner_scope:"athlete",name:"Receita A",status:"draft",current_version_id:null};
  const version:RecipeVersion={id:"rv-a",recipe_id:recipe.id,athlete_id:"athlete-a",status:"draft",title:"Receita A",yield_amount:500,yield_unit:"g",servings:null};
  const n=nutrition();n.publishRecipe=vi.fn(async()=>{});
  const run=async(action:()=>Promise<void>)=>{await action();};
  const ref:RecipeReferenceSX02={status:"ready",ingredients:[],frozenIngredients:[],snapshot:null};
  const props={nutrition:n,athleteId:"athlete-a",recipe,version,blocked:false,run,onReload:()=>{}};
  const view=render(<RecipeReview {...props} reference={ref}/>);
  expect((screen.getByRole("button",{name:"Revisar publicação da receita"}) as HTMLButtonElement).disabled).toBe(true);
  view.rerender(<RecipeReview {...props} reference={{...ref,ingredients:[{id:"i",recipe_version_id:"rv-a",athlete_id:"athlete-a",food_id:"food-a",quantity:100,unit_code:"g",sequence_order:1}]}}/>);
  fireEvent.click(screen.getByRole("button",{name:"Revisar publicação da receita"}));
  expect(n.publishRecipe).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button",{name:"Confirmar publicação"}));
  await waitFor(()=>expect(n.publishRecipe).toHaveBeenCalledWith("rv-a"));
 });
 it("evolution distinguishes unavailable coverage and never evaluates on render",async()=>{
  const s=state();
  s.rolling7={athlete_id:"athlete-a",window_end_date:date(),window_days:7,observed_day_count:2,sufficient_day_count:0,observation_coverage_ratio:2/7,sufficient_coverage_ratio:0,avg_energy_kcal:null,avg_protein_g:null,energy_comparable_day_count:0,protein_comparable_day_count:0,energy_target_adherence_ratio:null,protein_target_adherence_ratio:null,coverage_status:"sparse",calculated_at:"2026-11-27T00:00:00Z",reason_codes:[]} as NonNullable<State["rolling7"]>;
  const d={decision:null,loading:false,evaluating:false,error:null,evaluate:vi.fn(async()=>{}),reload:vi.fn(async()=>{})} as Decision;
  render(<HealthNutritionEvolutionSX02 nutritionState={s} nutritionDecision={d} athleteId="athlete-a"/>);
  expect(screen.getAllByText("Sem base comparável")).toHaveLength(2);
  expect(screen.getAllByText("Não disponível")).toHaveLength(2);
  expect(d.evaluate).not.toHaveBeenCalled();expect(s.refresh).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button",{name:"Avaliar execução nutricional"}));
  await waitFor(()=>expect(d.evaluate).toHaveBeenCalledTimes(1));
 });
});

describe("D03-A guided planning",()=>{
 it("opens meal planning from a draft without targets",()=>{
  const n=nutrition();n.target=null;
  const open=vi.fn();render(<HealthNutritionPlanSX02 nutrition={n} nutritionState={state()} athleteId="athlete-a" onOpenMeals={open}/>);
  fireEvent.click(screen.getByRole("button",{name:"Montar minhas refeições"}));
  expect(open).toHaveBeenCalledTimes(1);
  expect(n.saveTargets).not.toHaveBeenCalled();expect(n.publishPlan).not.toHaveBeenCalled();
 });
 it("creates a flexible first draft without requiring strategy or macros",async()=>{
  const n=nutrition();n.plan=null;n.version=null;n.target=null;n.createPlan=vi.fn(async()=>{});
  render(<HealthNutritionPlanSX02 nutrition={n} nutritionState={state()} athleteId="athlete-a"/>);
  fireEvent.click(screen.getByRole("button",{name:"Criar rascunho"}));
  await waitFor(()=>expect(n.createPlan).toHaveBeenCalledWith("Minha alimentação","custom"));
  expect(n.publishPlan).not.toHaveBeenCalled();
 });
 it("creates only chosen slots and blocks duplicate submission",async()=>{
  let resolve!:()=>void;const start=vi.fn(()=>new Promise<void>(r=>{resolve=r}));
  render(<HealthPlanStarterD03 saving={false} onStart={start}/>);
  expect(start).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button",{name:"Dia de treino"}));
  fireEvent.click(screen.getByRole("button",{name:"Café da manhã",exact:true}));
  fireEvent.click(screen.getByRole("button",{name:"Pré-treino",exact:true}));
  const btn=screen.getByRole("button",{name:"Criar estrutura de refeições"});
  fireEvent.click(btn);fireEvent.click(btn);
  expect(start).toHaveBeenCalledTimes(1);
  expect(start).toHaveBeenCalledWith("Meu dia alimentar","training",["lunch","pre_workout","dinner"],expect.any(String));
  resolve();await waitFor(()=>expect(screen.getByRole("button",{name:"Estrutura criada"})).toBeTruthy());
 });
});
