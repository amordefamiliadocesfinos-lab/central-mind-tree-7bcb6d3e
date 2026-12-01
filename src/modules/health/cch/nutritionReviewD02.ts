import type {Food} from "../hooks/useHealthNutritionM5";
export type ReviewSegment={text:string;grams:string};
const norm=(s:string)=>s.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
const tokens=(s:string)=>norm(s).match(/[a-z]+/g)??[];
const root=(s:string)=>s.replace(/s$/,"");
const stop=new Set(["de","do","da","com","sem","e","g","gramas","grama","ml","unidade","unidades","copo","copos","colher","colheres","porcao","porcoes","um","uma","dois","duas","tres"]);
export function splitReport(text:string):ReviewSegment[]{
 return text.split(/;|\n|,(?!\d)|(?<!\d),|\s+e\s+/i).map(t=>t.trim()).filter(Boolean).slice(0,20).map(t=>{
  const m=t.match(/(?:^|\s)(\d+(?:[.,]\d+)?)\s*(?:g|gramas?)\b/i);
  return {text:t,grams:m?m[1].replace(",","."):""};
 });
}
export function suggestFoods(text:string,foods:Food[]):Food[]{
 const words=tokens(text).filter(t=>!stop.has(t)).map(root);
 if(!words.length)return [];
 return foods.map(food=>{const f=new Set(tokens(food.canonical_name).map(root));return {food,score:words.filter(w=>f.has(w)).length};})
  .filter(x=>x.score>0).sort((a,b)=>b.score-a.score||a.food.canonical_name.localeCompare(b.food.canonical_name,"pt-BR")).slice(0,8).map(x=>x.food);
}
const known=(n:number|null|undefined,scale:number)=>typeof n==="number"&&Number.isFinite(n)&&n>=0?n*scale:null;
export function estimateReference(food:Food|undefined,grams:string){
 const g=Number(grams.replace(",","."));
 if(!food||food.basis_unit!=="g"||!Number.isFinite(g)||g<=0||g>10000||!Number.isFinite(food.basis_amount)||food.basis_amount<=0)return null;
 const scale=g/food.basis_amount;
 return {kcal:known(food.energy_kcal,scale),protein:known(food.protein_g,scale),carbs:known(food.carbohydrate_g,scale),fat:known(food.fat_g,scale),fiber:known(food.fiber_g,scale)};
}
