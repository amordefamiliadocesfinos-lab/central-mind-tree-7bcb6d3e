import type {MealItem} from "../hooks/useHealthNutritionM5";

export const dailyNutrientKeys=["energy_kcal_snapshot","protein_g_snapshot","carbohydrate_g_snapshot","fat_g_snapshot","fiber_g_snapshot"] as const;
export type DailyNutrientKey=typeof dailyNutrientKeys[number];
const valid=(v:unknown):v is number=>typeof v==="number"&&Number.isFinite(v)&&v>=0;
export function assessDailyCoverage(items:MealItem[],complete:boolean){
 const active=items.filter(i=>i.status==="active");
 const metrics=dailyNutrientKeys.map(key=>{
  const known=active.map(i=>i[key]).filter(valid);
  return {key,knownCount:known.length,totalCount:active.length,subtotal:known.length?known.reduce((a,b)=>a+b,0):null,total:active.length&&known.length===active.length?known.reduce((a,b)=>a+b,0):null};
 });
 const unresolved=active.filter(i=>i.quantity===null&&i.energy_kcal_snapshot===null);
 const estimated=active.filter(i=>i.estimation_method==="visual_estimate"||i.estimation_method==="household_measure"||!!i.household_measure_text);
 const incomplete=active.filter(i=>dailyNutrientKeys.some(key=>!valid(i[key])));
 const guidance=active.length===0?"no_records":unresolved.length?"review_reports":incomplete.length?"review_coverage":!complete?"continue_logging":"review_day";
 return {metrics,activeCount:active.length,unresolvedCount:unresolved.length,estimatedCount:estimated.length,incompleteCount:incomplete.length,guidance};
}
export function compareCompletedIntake(value:number|null,min:number|null|undefined,max:number|null|undefined,eligible:boolean){
 if(!eligible||!valid(value))return null;
 const lo=valid(min)?min:null,hi=valid(max)?max:null;
 if(lo===null&&hi===null||lo!==null&&hi!==null&&lo>hi)return null;
 if(lo!==null&&value<lo)return "below";
 if(hi!==null&&value>hi)return "above";
 return "in_range";
}
