import type {Food,PreparationMethod,AddedFat} from "../hooks/useHealthNutritionM5";
export type ReviewSegment={text:string;grams:string};
export type Skin="unknown"|"with"|"without";
export const normalizeReport=(s:string)=>s.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
const tokens=(s:string)=>normalizeReport(s).match(/[a-z]+/g)??[];
const root=(s:string)=>s.replace(/s$/,"");
const stop=new Set(["de","do","da","com","sem","e","g","gramas","grama","ml","unidade","unidades","copo","copos","colher","colheres","porcao","porcoes","um","uma","dois","duas","tres","meia","meio","pele","osso","ossos","oleo","gordura","cheia","cheio","rasa","raso","media","medio","pequena","grande"]);
const methodPatterns:[PreparationMethod,RegExp][]=[["grilled",/\bgrelhad[oa]s?\b/],["boiled",/\bcozid[oa]s?\b/],["fried",/\bfrit[oa]s?\b/],["roasted",/\bassad[oa]s?\b/],["air_fryer",/\bair[\s-]*fryer\b/],["raw",/\bcr[ua][ua]?s?\b/],["sauteed",/\brefogad[oa]s?\b/],["steamed",/\bao vapor\b/]];
export function inferPreparation(text:string):PreparationMethod{
 const n=normalizeReport(text);const methods=methodPatterns.filter(([,r])=>r.test(n)).map(([m])=>m);
 return methods.length===1?methods[0]:methods.length>1?"mixed":"unknown";
}
export function inferSkin(text:string):Skin{
 const n=normalizeReport(text);const withSkin=/\bcom pele\b/.test(n),without=/\bsem pele\b/.test(n);
 return withSkin===without?"unknown":withSkin?"with":"without";
}
export function inferFat(text:string):AddedFat{
 const n=normalizeReport(text);const withFat=/\bcom (?:oleo|gordura|azeite|manteiga)\b/.test(n),without=/\bsem (?:oleo|gordura|azeite|manteiga)\b/.test(n);
 return withFat===without?"unknown":withFat?"added":"none";
}
export function explicitCount(text:string):string{
 const n=normalizeReport(text).trim();
 const m=n.match(/^(\d+(?:[.,]\d+)?|um|uma|dois|duas|tres|quatro|meia|meio)\s+(?!g\b|gramas?\b|ml\b|kg\b|litros?\b)/);
 if(!m)return "";
 const words:Record<string,string>={um:"1",uma:"1",dois:"2",duas:"2",tres:"3",quatro:"4",meia:"0.5",meio:"0.5"};
 return words[m[1]]??m[1].replace(",",".");
}
const pairPattern=/\bcoxas?\s+e\s+sobrecoxas?\b/i;
export function isAmbiguousChickenPair(text:string){return pairPattern.test(normalizeReport(text));}
export function splitReport(text:string):ReviewSegment[]{
 // Protect the compound cut from the generic conjunction separator. Original text is never changed in storage.
 const protectedText=text.replace(pairPattern,m=>m.replace(/\s+e\s+/i," \uE000 "));
 return protectedText.split(/;|\n|,(?!\d)|(?<!\d),|\s+e\s+/i).map(t=>t.replace(/\uE000/g,"e").trim()).filter(Boolean).slice(0,20).map(t=>{
  const m=t.match(/(?:^|\s)(\d+(?:[.,]\d+)?)\s*(?:g|gramas?)\b/i);
  return {text:t,grams:m?m[1].replace(",","."):""};
 });
}
export function expandChickenPair(text:string,choice:"whole"|"separate"):ReviewSegment[]{
 const count=explicitCount(text);const method=inferPreparation(text);
 const labels:Partial<Record<PreparationMethod,string>>={grilled:"grelhado",boiled:"cozido",fried:"frito",roasted:"assado",air_fryer:"air fryer",raw:"cru",sauteed:"refogado",steamed:"ao vapor"};
 const prep=labels[method]??"";const skin=inferSkin(text);const skinText=skin==="with"?"com pele":skin==="without"?"sem pele":"";
 // Whole: each confirmed piece contains both cuts. Separate: only the first count is known; ask about the second.
 return [{text:[count,"coxa de frango",prep,skinText].filter(Boolean).join(" "),grams:""},{text:[choice==="whole"?count:"","sobrecoxa de frango",prep,skinText].filter(Boolean).join(" "),grams:""}];
}
function foodWords(text:string){
 let n=normalizeReport(text);
 for(const [,r] of methodPatterns)n=n.replace(r," ");
 n=n.replace(/\b(?:com|sem) (?:pele|oleo|gordura|azeite|manteiga)\b/g," ");
 return [...new Set(tokens(n).filter(t=>!stop.has(t)).map(root))];
}
export function suggestFoods(text:string,foods:Food[],method:PreparationMethod=inferPreparation(text),skin:Skin=inferSkin(text)):Food[]{
 const words=foodWords(text);
 if(!words.length)return [];
 return foods.map(food=>{
  const f=new Set(foodWords(food.canonical_name));const matched=words.filter(w=>f.has(w)).length;
  // Do not match only a cooking adjective or only the generic species when a cut is named.
  const cut=words.find(w=>["coxa","sobrecoxa","peito","coracao","file","patinho","picanha","lombo"].includes(w));
  if(!matched||(cut&&!f.has(cut)))return {food,score:0};
  const fm=inferPreparation(food.canonical_name),fs=inferSkin(food.canonical_name);
  const score=matched*10+(method!=="unknown"&&fm===method?5:0)+(skin!=="unknown"&&fs===skin?3:0);
  return {food,score};
 }).filter(x=>x.score>0).sort((a,b)=>b.score-a.score||a.food.canonical_name.localeCompare(b.food.canonical_name,"pt-BR")).slice(0,8).map(x=>x.food);
}
export function referenceMismatch(food:Food|undefined,method:PreparationMethod,skin:Skin){
 if(!food)return false;
 const fm=inferPreparation(food.canonical_name),fs=inferSkin(food.canonical_name);
 return (method!=="unknown"&&method!=="other"&&method!=="mixed"&&fm!==method)||(skin!=="unknown"&&fs!==skin);
}
const known=(n:number|null|undefined,scale:number)=>typeof n==="number"&&Number.isFinite(n)&&n>=0?n*scale:null;
export function estimateReference(food:Food|undefined,grams:string){
 const g=Number(grams.replace(",","."));
 if(!food||food.basis_unit!=="g"||!Number.isFinite(g)||g<=0||g>10000||!Number.isFinite(food.basis_amount)||food.basis_amount<=0)return null;
 const scale=g/food.basis_amount;
 return {kcal:known(food.energy_kcal,scale),protein:known(food.protein_g,scale),carbs:known(food.carbohydrate_g,scale),fat:known(food.fat_g,scale),fiber:known(food.fiber_g,scale)};
}
