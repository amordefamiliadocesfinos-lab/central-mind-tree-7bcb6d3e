import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";

type LooseTable = {
  Row: Record<string, unknown>;
  Insert: Record<string, unknown>;
  Update: Record<string, unknown>;
  Relationships: [];
};

type LooseDatabase = {
  public: {
    Tables: Record<string, LooseTable>;
    Views: Record<string, never>;
    Functions: Record<string, { Args: Record<string, unknown>; Returns: unknown }>;
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
};

type LooseOperationResult = {
  data?: unknown;
  error?: { message: string } | null;
};

const db = supabase as unknown as SupabaseClient<LooseDatabase>;

export type NutritionPlan = {
  id: string; athlete_id: string; current_version_id: string | null; name: string; status: string;
};
export type NutritionPlanVersion = {
  id: string; plan_id: string; athlete_id: string; version_number: number; status: string;
  strategy_type: string; title: string; rationale: string | null;
};
export type NutritionTarget = {
  id: string; plan_version_id: string; athlete_id: string;
  energy_kcal_min: number | null; energy_kcal_max: number | null;
  protein_g_min: number | null; protein_g_max: number | null;
  carbohydrate_g_min: number | null; carbohydrate_g_max: number | null;
  fat_g_min: number | null; fat_g_max: number | null;
  fiber_g_min: number | null; fiber_g_max: number | null;
};
export type Recipe = { id: string; athlete_id: string | null; name: string; status: string; current_version_id: string | null; owner_scope: string; };
export type RecipeVersion = {
  id: string; recipe_id: string; athlete_id: string | null; status: string; title: string; version_number?: number;
  yield_amount: number | null; yield_unit: string | null; servings: number | null;
};
export type Food = { id: string; canonical_name: string; brand: string | null; basis_amount: number; basis_unit: string; energy_kcal: number | null; protein_g: number | null; carbohydrate_g?:number|null; fat_g?:number|null; fiber_g?:number|null; source_version?:string|null; source_food_key?:string; };
export type FoodLogDay = { id: string; athlete_id: string; log_date: string; completeness_status: string; registration_level: string; confidence: string; };
export type MealLog = { id: string; food_log_day_id: string; athlete_id: string; meal_type: string; occurred_at: string | null; };
export type CompositionPart={food_id:string;grams:number;origin:FoodLogOrigin;method:PreparationMethod;fat:AddedFat;portion?:{code:string;count:number}};
export type MealItem = {
  supersedes_item_id?:string|null;
  household_measure_text?:string|null;
  estimation_method?:string;
  preparation_method?:PreparationMethod; added_fat?:AddedFat;
  id: string; meal_log_id: string; athlete_id: string; item_name_snapshot: string; quantity: number | null;
  unit_code: string | null; energy_kcal_snapshot: number | null; protein_g_snapshot: number | null;
  carbohydrate_g_snapshot: number | null; fat_g_snapshot: number | null; fiber_g_snapshot?: number | null; status: string;
};

export type PreparationMethod = "unknown"|"grilled"|"boiled"|"fried"|"roasted"|"air_fryer"|"raw"|"sauteed"|"steamed"|"mixed"|"other";
export type AddedFat = "unknown"|"none"|"added";
export type MealIntention = { preparation_method?:PreparationMethod; added_fat?:AddedFat; id:string; athlete_id:string; planned_date:string; meal_type:string; description:string; status:"planned"|"consumed"|"cancelled"; created_at:string; consumed_item_id:string|null };
export type FoodLogOrigin = "declared_quantity" | "weighed" | "visual_estimate";

type State = {
  readDate: string | null;
  plan: NutritionPlan | null;
  version: NutritionPlanVersion | null;
  target: NutritionTarget | null;
  recipes: Recipe[];
  recipeVersions: RecipeVersion[];
  foods: Food[];
  day: FoodLogDay | null;
  meals: MealLog[];
  items: MealItem[];
  intentions: MealIntention[];
  intentionsError: string|null;
};

const emptyState: State = {
  readDate: null, plan: null, version: null, target: null, recipes: [], recipeVersions: [], foods: [], day: null, meals: [], items: [], intentions: [], intentionsError: null,
};

function clientEventId() {
  return crypto.randomUUID();
}

function todayIso() {
  const now = new Date();
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 10);
}

export function useHealthNutritionM5(athleteId: string | null | undefined) {
  const [state, setState] = useState<State>(emptyState);
  const [loading, setLoading] = useState(Boolean(athleteId));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const generation = useRef(0);

  const reload = useCallback(async (strict=false) => {
    const request=++generation.current;
    if (!athleteId) {
      setState(emptyState);
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);
    const today = todayIso();
    const fail=(message:string)=>{
      if(request===generation.current){setError(message);setLoading(false);}
      if(strict)throw new Error(message);
    };
    try {

    const [planResult, recipesResult, foodsResult, dayResult, intentionsResult] = await Promise.all([
      db.from("health_nutrition_plans").select("*").eq("athlete_id", athleteId)
        .in("status", ["active", "draft", "paused"]).order("created_at", { ascending: false }).limit(1).maybeSingle(),
      db.from("health_recipes").select("*").or(`athlete_id.eq.${athleteId},owner_scope.eq.global`)
        .in("status", ["active", "draft"]).order("created_at", { ascending: false }),
      db.from("health_foods").select("id,canonical_name,brand,basis_amount,basis_unit,energy_kcal,protein_g,carbohydrate_g,fat_g,fiber_g,source_version,source_food_key")
        .eq("is_active", true).order("canonical_name", { ascending: true }).limit(200),
      db.from("health_food_log_days").select("*").eq("athlete_id", athleteId).eq("log_date", today).maybeSingle(),
      db.from("health_d01_meal_intentions").select("*",{count:"exact"}).eq("athlete_id",athleteId).eq("planned_date",today).order("created_at"),
    ]);

    const firstError = planResult.error ?? recipesResult.error ?? foodsResult.error ?? dayResult.error;
    if (firstError) {
      fail(firstError.message);
      return;
    }

    const plan = planResult.data as NutritionPlan | null;
    let version: NutritionPlanVersion | null = null;
    let target: NutritionTarget | null = null;

    if (plan) {
      const versionsResult = await db.from("health_nutrition_plan_versions").select("*")
        .eq("plan_id", plan.id).eq("athlete_id", athleteId).order("version_number", { ascending: false });
      if (versionsResult.error) {
        fail(versionsResult.error.message);
      return;
      }
      const versions = (versionsResult.data ?? []) as NutritionPlanVersion[];
      version = versions.find((item) => item.id === plan.current_version_id)
        ?? versions.find((item) => item.status === "draft")
        ?? versions[0]
        ?? null;
      if (version) {
        const targetResult = await db.from("health_nutrition_targets").select("*")
          .eq("plan_version_id", version.id).eq("athlete_id", athleteId).maybeSingle();
        if (targetResult.error) {
          fail(targetResult.error.message);
      return;
        }
        target = targetResult.data as NutritionTarget | null;
      }
    }

    const recipes = (recipesResult.data ?? []) as Recipe[];
    let recipeVersions: RecipeVersion[] = [];
    if (recipes.length) {
      const recipeIds = recipes.map((item) => item.id);
      const rv = await db.from("health_recipe_versions").select("*").in("recipe_id", recipeIds)
        .order("version_number", { ascending: false });
      if (rv.error) {
        fail(rv.error.message);
      return;
      }
      recipeVersions = (rv.data ?? []) as RecipeVersion[];
    }

    const day = dayResult.data as FoodLogDay | null;
    let meals: MealLog[] = [];
    let items: MealItem[] = [];
    if (day) {
      const mealResult = await db.from("health_meal_logs").select("*", { count: "exact" })
        .eq("food_log_day_id", day.id).eq("athlete_id", athleteId).order("occurred_at", { ascending: true });
      if (mealResult.error) {
        fail(mealResult.error.message);
      return;
      }
      meals = (mealResult.data ?? []) as MealLog[];
      if(mealResult.count!==meals.length){fail("Consulta de refeições incompleta. Atualize antes de registrar.");return;}
      if (meals.length) {
        const itemResult = await db.from("health_meal_items").select("*", { count: "exact" }).in("meal_log_id", meals.map((meal) => meal.id))
          .eq("athlete_id", athleteId).order("created_at", { ascending: true });
        if (itemResult.error) {
          fail(itemResult.error.message);
      return;
        }
        items = (itemResult.data ?? []) as MealItem[];
        if(itemResult.count!==items.length){fail("Consulta de itens incompleta. Atualize antes de registrar.");return;}
      }
    }

    if(request!==generation.current){if(strict)throw new Error("Consulta substituída. Confira o diário atualizado.");return;}
    if(today!==todayIso()){fail("A data mudou durante a consulta. Atualize o diário.");return;}
    setState({
      readDate: today,
      plan,
      version,
      target,
      recipes,
      recipeVersions,
      foods: (foodsResult.data ?? []) as Food[],
      day,
      meals,
      items,
      intentions: !intentionsResult.error&&intentionsResult.count===(intentionsResult.data??[]).length ? (intentionsResult.data??[]) as MealIntention[] : [],
      intentionsError: intentionsResult.error||intentionsResult.count!==(intentionsResult.data??[]).length ? "Não foi possível conferir refeições previstas." : null,
    });
    setLoading(false);
    } catch(cause) {
      fail(cause instanceof Error?cause.message:"Falha ao consultar alimentação.");
    }
  }, [athleteId]);

  useEffect(() => { void reload(); return ()=>{generation.current++;}; }, [reload]);

  const run = useCallback(async (operation: () => PromiseLike<LooseOperationResult>) => {
    setSaving(true);
    setError(null);
    try {
      const result = await operation();
      if (result?.error) throw new Error(result.error.message);
      await reload(true);
      return result?.data;
    } finally {
      setSaving(false);
    }
  }, [reload]);

  const createPlan = useCallback(async (name: string, strategyType: string) => {
    if (!athleteId) throw new Error("Atleta não disponível.");
    await run(() => db.rpc("health_m5_create_nutrition_plan_draft", {
      p_athlete_id: athleteId,
      p_name: name.trim(),
      p_goal_id: null,
      p_goal_phase_id: null,
      p_strategy_type: strategyType,
      p_title: "Versão 1",
    }));
  }, [athleteId, run]);

  const saveTargets = useCallback(async (values: Partial<NutritionTarget>) => {
    if (!athleteId || !state.version) throw new Error("Versão nutricional não disponível.");
    await run(() => db.from("health_nutrition_targets").upsert({
      athlete_id: athleteId,
      plan_version_id: state.version!.id,
      ...values,
    }, { onConflict: "plan_version_id,athlete_id" }));
  }, [athleteId, run, state.version]);

  const publishPlan = useCallback(async () => {
    if (!state.version) throw new Error("Versão nutricional não disponível.");
    await run(() => db.rpc("health_m5_publish_nutrition_plan_version", {
      p_plan_version_id: state.version!.id,
    }));
  }, [run, state.version]);

  const createRecipe = useCallback(async (name: string) => {
    if (!athleteId) throw new Error("Atleta não disponível.");
    await run(() => db.rpc("health_m5_create_recipe_draft", {
      p_athlete_id: athleteId,
      p_name: name.trim(),
      p_title: name.trim(),
    }));
  }, [athleteId, run]);

  const updateRecipeVersion = useCallback(async (versionId: string, values: Partial<RecipeVersion>) => {
    await run(() => db.from("health_recipe_versions").update(values).eq("id", versionId));
  }, [run]);

  const addRecipeIngredient = useCallback(async (versionId: string, foodId: string, quantity: number, unitCode: string) => {
    if (!athleteId) throw new Error("Atleta não disponível.");
    const count = await db.from("health_recipe_ingredients").select("id", { count: "exact", head: true })
      .eq("recipe_version_id", versionId);
    if (count.error) throw new Error(count.error.message);
    await run(() => db.from("health_recipe_ingredients").insert({
      recipe_version_id: versionId,
      athlete_id: athleteId,
      food_id: foodId,
      sequence_order: (count.count ?? 0) + 1,
      quantity,
      unit_code: unitCode,
      preparation_state: "prepared",
    }));
  }, [athleteId, run]);

  const publishRecipe = useCallback(async (versionId: string) => {
    await run(() => db.rpc("health_m5_publish_recipe_version", { p_recipe_version_id: versionId }));
  }, [run]);

  const assertDiaryDate = useCallback(() => {
    if(!athleteId || state.readDate!==todayIso() || (state.day && (state.day.athlete_id!==athleteId || state.day.log_date!==state.readDate))) throw new Error("Atualize o diário da data atual antes de continuar.");
    return state.readDate;
  }, [athleteId,state.readDate,state.day]);

  const ensureToday = useCallback(async () => {
    const date=assertDiaryDate();
    if (!athleteId) throw new Error("Atleta não disponível.");
    if (state.day) return state.day.id;
    const result = await db.from("health_food_log_days").insert({
      athlete_id: athleteId,
      log_date: date,
      completeness_status: "partial",
      registration_level: "intermediate",
      confidence: "moderate",
    }).select("id").single();
    if (result.error) throw new Error(result.error.message);
    await reload(true);
    return result.data.id as string;
  }, [athleteId, reload, state.day, assertDiaryDate]);

  const createMeal = useCallback(async (mealType: string) => {
    if (!athleteId) throw new Error("Atleta não disponível.");
    setSaving(true);
    setError(null);
    try {
      const dayId = await ensureToday();
      assertDiaryDate();
      const result = await db.from("health_meal_logs").insert({
        food_log_day_id: dayId,
        athlete_id: athleteId,
        meal_type: mealType,
        occurred_at: new Date().toISOString(),
        data_source: "USER_REPORTED",
      });
      if (result.error) throw new Error(result.error.message);
      await reload(true);
    } finally {
      setSaving(false);
    }
  }, [athleteId, ensureToday, reload, assertDiaryDate]);

  // D01: preserve the original report; no catalog or invented nutrient values.
  const logQuickMeal = useCallback(async (mealType: string, description: string, method:PreparationMethod="unknown", fat:AddedFat="unknown") => {
    assertDiaryDate();
    const name = description.trim();
    if (!athleteId || !name || name.length > 2000 || !["breakfast","lunch","dinner","snack","other"].includes(mealType) || state.day?.completeness_status==="complete") throw new Error("Confira a refeição e o diário.");
    const eventId = clientEventId();
    const date = assertDiaryDate();
    await run(() => db.rpc("health_d01_log_quick_meal_preparation", {
      p_athlete_id:athleteId, p_log_date:date, p_meal_type:mealType,
      p_description:name, p_client_event_id:eventId, p_method:method, p_fat:fat,
    }));
  }, [athleteId, assertDiaryDate, run, state.day]);

  const planQuickMeal = useCallback(async (mealType:string,description:string,method:PreparationMethod="unknown",fat:AddedFat="unknown") => {
    const date=assertDiaryDate();
    if(!athleteId||state.intentionsError||!description.trim())throw Error("Confira as refeições previstas.");
    const id=clientEventId();
    await run(()=>db.rpc("health_d01_plan_meal_preparation",{p_athlete_id:athleteId,p_date:date,p_meal_type:mealType,p_description:description.trim(),p_request:id,p_method:method,p_fat:fat}));
    const check=await db.from("health_d01_meal_intentions").select("id,description,status,preparation_method,added_fat").eq("id",id).eq("athlete_id",athleteId).eq("planned_date",date).maybeSingle();
    if(check.error||check.data?.id!==id||check.data?.description!==description.trim()||check.data?.status!=="planned"||check.data?.preparation_method!==method||check.data?.added_fat!==fat)throw Error("Previsão não confirmada.");
  },[athleteId,assertDiaryDate,run,state.intentionsError]);

  const resolveQuickMeal = useCallback(async (id:string,action:"consumed"|"cancelled") => {
    const date=assertDiaryDate();
    if(!athleteId||state.intentionsError||!state.intentions.some(i=>i.id===id&&i.athlete_id===athleteId&&i.planned_date===date&&i.status==="planned"))throw Error("Refeição prevista indisponível.");
    await run(()=>db.rpc("health_d01_resolve_meal",{p_athlete_id:athleteId,p_intention:id,p_date:date,p_action:action}));
    const check=await db.from("health_d01_meal_intentions").select("id,status").eq("id",id).eq("athlete_id",athleteId).eq("planned_date",date).maybeSingle();
    if(check.error||check.data?.id!==id||check.data?.status!==action)throw Error("Atualização da previsão não confirmada.");
  },[athleteId,assertDiaryDate,run,state.intentionsError,state.intentions]);

  const logFoodItem = useCallback(async (mealId: string, food: Food, quantity: number, unitCode: string, origin: FoodLogOrigin = "declared_quantity",method:PreparationMethod="unknown",fat:AddedFat="unknown") => {
    assertDiaryDate();
    if(!state.meals.some(m=>m.id===mealId&&m.athlete_id===athleteId&&m.food_log_day_id===state.day?.id)||state.day?.completeness_status==="complete")throw new Error("Refeição indisponível para registro.");
    if(!["g","ml","unit"].includes(unitCode)||unitCode!==food.basis_unit||!Number.isFinite(quantity)||quantity<=0||!["declared_quantity","weighed","visual_estimate"].includes(origin)||(origin==="weighed"&&unitCode!=="g"))throw new Error("Confira quantidade, unidade e origem.");
    await run(()=>db.rpc("health_d01_log_catalog_preparation",{p_meal:mealId,p_request:clientEventId(),p_food:food.id,p_quantity:quantity,p_unit:unitCode,p_origin:origin,p_method:method,p_fat:fat}));
  }, [run, assertDiaryDate, state.meals, state.day, athleteId]);

  const confirmComposition = useCallback(async(itemId:string,parts:CompositionPart[],request:string)=>{
    const date=assertDiaryDate();
    if(!athleteId||state.day?.completeness_status==="complete"||!state.items.some(i=>i.id===itemId&&i.athlete_id===athleteId&&i.status==="active"&&i.quantity===null&&i.energy_kcal_snapshot===null))throw Error("Relato indisponível para análise.");
    const ids=await run(()=>db.rpc("health_d02_confirm_composition",{p_athlete:athleteId,p_original:itemId,p_date:date,p_request:request,p_parts:parts}));
    if(!Array.isArray(ids)||ids.length!==parts.length)throw Error("Composição não confirmada. Confira o diário.");
    const check=await db.from("health_meal_items").select("id,status,supersedes_item_id,food_id,quantity,unit_code,preparation_method,added_fat,estimation_method,household_measure_text").eq("athlete_id",athleteId).in("id",[itemId,...ids]);
    if(check.error||!check.data?.some(r=>r.id===itemId&&r.status==="superseded")||!parts.every((p,i)=>check.data?.some(r=>r.id===ids[i]&&r.status==="active"&&r.supersedes_item_id===itemId&&r.food_id===p.food_id&&Number(r.quantity)===p.grams&&r.unit_code==="g"&&r.preparation_method===p.method&&r.added_fat===p.fat&&r.estimation_method===p.origin&&(!p.portion||(typeof r.household_measure_text==="string"&&r.household_measure_text.includes("TBCA"))))))throw Error("Composição não confirmada. Confira o diário.");
  },[athleteId,assertDiaryDate,run,state.day,state.items]);

  const voidItem = useCallback(async (itemId: string) => {
    assertDiaryDate();
    if(state.day?.completeness_status==="complete"||!state.items.some(i=>i.id===itemId&&i.athlete_id===athleteId&&i.status==="active"))throw new Error("Item indisponível para correção.");
    await run(() => db.rpc("health_m5_void_meal_item", {
      p_item_id: itemId,
      p_client_event_id: clientEventId(),
      p_reason: "Removido pelo usuário",
    }));
  }, [run, assertDiaryDate, state.day, state.items, athleteId]);

  const completeToday = useCallback(async () => {
    const dayId = await ensureToday();
    assertDiaryDate();
    await run(() => db.rpc("health_m5_complete_food_log_day", {
      p_day_id: dayId,
      p_client_event_id: clientEventId(),
    }));
  }, [ensureToday, run, assertDiaryDate]);

  const reopenToday = useCallback(async () => {
    assertDiaryDate();
    if (!state.day) throw new Error("Diário de hoje não disponível.");
    await run(() => db.rpc("health_m5_reopen_food_log_day", {
      p_day_id: state.day!.id,
      p_client_event_id: clientEventId(),
    }));
  }, [run, state.day, assertDiaryDate]);

  const activeItems = useMemo(() => state.items.filter((item) => item.status === "active"), [state.items]);

  const totals = useMemo(() => activeItems.reduce((acc, item) => ({
    kcal: acc.kcal + (Number(item.energy_kcal_snapshot) || 0),
    protein: acc.protein + (Number(item.protein_g_snapshot) || 0),
    carbs: acc.carbs + (Number(item.carbohydrate_g_snapshot) || 0),
    fat: acc.fat + (Number(item.fat_g_snapshot) || 0),
  }), { kcal: 0, protein: 0, carbs: 0, fat: 0 }), [activeItems]);

  return {
    ...state,
    activeItems,
    totals,
    loading,
    saving,
    error,
    reload,
    createPlan,
    saveTargets,
    publishPlan,
    createRecipe,
    updateRecipeVersion,
    addRecipeIngredient,
    publishRecipe,
    createMeal,
    logFoodItem,
    logQuickMeal,
    planQuickMeal,
    resolveQuickMeal,
    confirmComposition,
    voidItem,
    completeToday,
    reopenToday,
  };
}

export type RecipeIngredientReferenceSX02={id:string;recipe_version_id:string;athlete_id:string|null;food_id:string;quantity:number;unit_code:string;sequence_order:number};
export type RecipeSnapshotSX02={recipe_version_id:string;athlete_id:string|null;basis_amount:number|null;basis_unit:string|null;energy_kcal:number|null;protein_g:number|null;carbohydrate_g:number|null;fat_g:number|null;fiber_g:number|null;calculation_method:string;confidence:string;calculated_at:string;algorithm_version:string|null};
export type RecipeFrozenIngredientSX02={id:string;recipe_version_id:string;athlete_id:string|null;food_name_snapshot:string;quantity:number;unit_code:string;data_quality_snapshot:string|null;source_version_snapshot:string|null};
export type RecipeReferenceSX02={status:"idle"|"loading"|"ready"|"unavailable";ingredients:RecipeIngredientReferenceSX02[];frozenIngredients:RecipeFrozenIngredientSX02[];snapshot:RecipeSnapshotSX02|null};
const emptyRecipeReference:RecipeReferenceSX02={status:"idle",ingredients:[],frozenIngredients:[],snapshot:null};
/** Existing RLS-protected tables, read only, by exact selected version and owner. */
export function useHealthRecipeReferenceSX02(version:RecipeVersion|null,recipe:Recipe|null,athleteId:string,revision:number){
 const id=version?.id;
 const owner=recipe?.owner_scope==="global"?null:athleteId;
 const valid=Boolean(id&&recipe&&version?.recipe_id===recipe.id&&version?.athlete_id===owner&&recipe.athlete_id===owner);
 const published=version?.status==="published";
 const key=JSON.stringify([athleteId,id,owner,published,revision,valid]);
 const [read,setRead]=useState<{key:string;value:RecipeReferenceSX02}>({key:"",value:emptyRecipeReference});
 useEffect(()=>{
  if(!valid||!id)return;
  let active=true;
  const load=async()=>{
   try{
    if(published){
     const [snapshot,ingredients]=await Promise.all([
      db.from("health_recipe_nutrition_snapshots").select("*").eq("recipe_version_id",id).maybeSingle(),
      db.from("health_recipe_ingredient_snapshots").select("*",{count:"exact"}).eq("recipe_version_id",id).order("id"),
     ]);
     const rows=(ingredients.data??[]) as RecipeFrozenIngredientSX02[];
     const snap=snapshot.data as RecipeSnapshotSX02|null;
     if(snapshot.error||ingredients.error||ingredients.count!==rows.length||!snap||snap.recipe_version_id!==id||snap.athlete_id!==owner||rows.some(row=>row.recipe_version_id!==id||row.athlete_id!==owner))throw Error("Referência não confirmada.");
     if(active)setRead({key,value:{status:"ready",ingredients:[],frozenIngredients:rows,snapshot:snap}});
    }else{
     const result=await db.from("health_recipe_ingredients").select("*",{count:"exact"}).eq("recipe_version_id",id).order("sequence_order");
     const rows=(result.data??[]) as RecipeIngredientReferenceSX02[];
     if(result.error||result.count!==rows.length||rows.some(row=>row.recipe_version_id!==id||row.athlete_id!==owner))throw Error("Ingredientes não confirmados.");
     if(active)setRead({key,value:{status:"ready",ingredients:rows,frozenIngredients:[],snapshot:null}});
    }
   }catch{if(active)setRead({key,value:{...emptyRecipeReference,status:"unavailable"}});}
  };
  void load();
  return ()=>{active=false;};
 },[key,id,valid,owner,published]);
 return !valid?emptyRecipeReference:read.key===key?read.value:{...emptyRecipeReference,status:"loading"} as RecipeReferenceSX02;
}
