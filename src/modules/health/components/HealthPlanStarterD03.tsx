import {useRef,useState} from "react";
import {Button} from "@/components/ui/button";
import {Card,CardContent,CardHeader,CardTitle} from "@/components/ui/card";
import {Input} from "@/components/ui/input";
import {Label} from "@/components/ui/label";
import type {NutritionDayPatternF18,NutritionPlannedMealF18} from "../hooks/useHealthMealPlanF18";
export type DayType=NutritionDayPatternF18["day_type"];
export type MealType=NutritionPlannedMealF18["meal_type"];
const mealOptions:[MealType,string][]=[["breakfast","Café da manhã"],["snack","Lanche"],["lunch","Almoço"],["pre_workout","Pré-treino"],["post_workout","Pós-treino"],["dinner","Jantar"],["other","Outra refeição"]];
export function HealthPlanStarterD03({saving,onStart}:{saving:boolean;onStart:(name:string,dayType:DayType,meals:MealType[],request:string)=>Promise<void>}){
 const [name,setName]=useState("Meu dia alimentar");
 const [dayType,setDayType]=useState<DayType>("default");
 const [chosen,setChosen]=useState<MealType[]>(["breakfast","lunch","dinner"]);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState("");
 const [done,setDone]=useState(false);
 const lock=useRef(false);
 const request=useRef<{payload:string;id:string}|null>(null);
 const ordered=mealOptions.filter(([type])=>chosen.includes(type)).map(([type])=>type);
 const blocked=saving||busy||done;
 const submit=async()=>{
  if(blocked||lock.current||name.trim().length<2||name.trim().length>100||!ordered.length)return;
  const payload=JSON.stringify([name.trim(),dayType,ordered]);
  if(request.current?.payload!==payload)request.current={payload,id:crypto.randomUUID()};
  lock.current=true;setBusy(true);setError("");
  try{await onStart(name.trim(),dayType,ordered,request.current.id);setDone(true);}
  catch{setError("Estrutura não confirmada. Confira o plano atualizado antes de tentar novamente.");}
  finally{lock.current=false;setBusy(false);}
 };
 return <Card data-testid="d03-starter"><CardHeader className="px-3 pb-2 pt-3"><CardTitle className="text-lg">Monte seu dia alimentar</CardTitle><p className="text-sm text-muted-foreground">Escolha as refeições que fazem sentido na sua rotina. Alimentos, quantidades e horários podem ser definidos depois.</p></CardHeader><CardContent className="space-y-3 px-3 pb-3">
  <Label htmlFor="d03-name">Nome da rotina</Label><Input id="d03-name" value={name} maxLength={100} disabled={blocked} onChange={e=>setName(e.target.value)}/>
  <div role="group" aria-label="Tipo de dia" className="grid grid-cols-2 gap-2">{([["default","Dia habitual"],["training","Dia de treino"],["rest","Dia de descanso"],["custom","Personalizado"]] as const).map(([v,label])=><Button key={v} variant={dayType===v?"default":"outline"} aria-pressed={dayType===v} className="min-h-11 h-auto py-2 whitespace-normal" disabled={blocked} onClick={()=>setDayType(v)}>{label}</Button>)}</div>
  <div className="space-y-2"><p className="font-medium text-sm">Quais refeições deseja organizar?</p><div role="group" aria-label="Refeições escolhidas" className="grid grid-cols-2 gap-2">{mealOptions.map(([v,label])=><Button key={v} variant={chosen.includes(v)?"default":"outline"} aria-pressed={chosen.includes(v)} className="min-h-11 h-auto py-2 whitespace-normal" disabled={blocked} onClick={()=>setChosen(prev=>prev.includes(v)?prev.filter(x=>x!==v):[...prev,v])}>{label}</Button>)}</div></div>
  <p className="text-xs text-muted-foreground">{ordered.length} refeições · sem alimentos, horários ou metas impostos. Esta estrutura é apenas planejamento e não registra consumo.</p>
  <Button className="min-h-11 w-full" disabled={blocked||!ordered.length||name.trim().length<2} onClick={()=>void submit()}>{done?"Estrutura criada":"Criar estrutura de refeições"}</Button>
  {error?<p role="alert" className="text-sm text-destructive">{error}</p>:null}
 </CardContent></Card>;
}
