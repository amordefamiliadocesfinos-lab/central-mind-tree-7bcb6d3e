import { useEffect, useRef, useState } from "react";
import { Apple, Plus, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { useHealthNutritionM5, MealItem, FoodLogOrigin, PreparationMethod, AddedFat } from "../hooks/useHealthNutritionM5";
import { assessDailyCoverage,compareCompletedIntake } from "../cch/nutritionDailyGuidanceD02";
import { HealthNutritionReviewD02 } from "./HealthNutritionReviewD02";
import type { useHealthNutritionStateM6 } from "../hooks/useHealthNutritionStateM6";

type Nutrition = ReturnType<typeof useHealthNutritionM5>;
type NutritionState = ReturnType<typeof useHealthNutritionStateM6>;
const mealLabels: Record<string,string> = {breakfast:"Café da manhã",lunch:"Almoço",dinner:"Jantar",snack:"Lanche",other:"Outra refeição"};
const preparationLabels:Record<PreparationMethod,string>={unknown:"Não informado",grilled:"Grelhado",boiled:"Cozido",fried:"Frito",roasted:"Assado",air_fryer:"Air fryer",raw:"Cru",sauteed:"Refogado",steamed:"Ao vapor",mixed:"Preparos variados",other:"Outro"};
const fatLabels:Record<AddedFat,string>={unknown:"Não informado",none:"Sem adição",added:"Com adição"};
const preparationSummary=(method?:PreparationMethod,fat?:AddedFat)=>[method&&method!=="unknown"?"Preparo: "+preparationLabels[method]:null,fat&&fat!=="unknown"?"Gordura adicionada: "+fatLabels[fat]:null].filter(Boolean).join(" · ");
const mealLabel = (value:string) => mealLabels[value] ?? value;
const selectClass = "min-h-11 w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50";
const numberFormat = new Intl.NumberFormat("pt-BR",{maximumFractionDigits:1});
const metricKeys = ["energy_kcal_snapshot","protein_g_snapshot","carbohydrate_g_snapshot","fat_g_snapshot","fiber_g_snapshot"] as const;

function known(value:number|null|undefined):number|null {
  return typeof value==="number" && Number.isFinite(value) && value>=0 ? value : null;
}
function sumKnown(items:MealItem[], key:typeof metricKeys[number], complete:boolean):number|null {
  if (!items.length) return complete ? 0 : null;
  let sum=0;
  for (const item of items) {
    const value=known(item[key]);
    if(value===null)return null;
    sum+=value;
  }
  return sum;
}
const fmt=(value:number|null,unit:string)=>value===null?"—":numberFormat.format(value)+" "+unit;
function localDate() {
  const now=new Date();
  return new Date(now.getTime()-now.getTimezoneOffset()*60000).toISOString().slice(0,10);
}
function range(min:number|null|undefined,max:number|null|undefined,unit:string) {
  const lo=known(min),hi=known(max);
  if(lo===null&&hi===null)return null;
  if(lo!==null&&hi!==null&&lo>hi)return null;
  if(lo!==null&&hi!==null)return lo===hi?fmt(lo,unit):numberFormat.format(lo)+"–"+fmt(hi,unit);
  return lo!==null?"mín. "+fmt(lo,unit):"máx. "+fmt(hi,unit);
}

/** Presentation over existing M5 facts and M6 readback. No calculation writes on mount. */
export function HealthNutritionDiarySX01({nutrition,nutritionState,athleteId}:{nutrition:Nutrition;nutritionState:NutritionState;athleteId:string}) {
  const [mealType,setMealType]=useState("");
  const [quickType,setQuickType]=useState("other");
  const [quickText,setQuickText]=useState("");
  const [reviewItem,setReviewItem]=useState<string|null>(null);
  const [prep,setPrep]=useState<PreparationMethod>("unknown");
  const [fat,setFat]=useState<AddedFat>("unknown");
  const [quickMode,setQuickMode]=useState<"consumed"|"planned">("consumed");
  const [intentAction,setIntentAction]=useState<{id:string;action:"consumed"|"cancelled"}|null>(null);
  const [mealId,setMealId]=useState("");
  const [foodId,setFoodId]=useState("");
  const [quantity,setQuantity]=useState("");
  const [origin,setOrigin]=useState<FoodLogOrigin>("declared_quantity");
  const [itemPrep,setItemPrep]=useState<PreparationMethod>("unknown");
  const [itemFat,setItemFat]=useState<AddedFat>("unknown");
  const [reviewRequired,setReviewRequired]=useState(false);
  const [reviewLoaded,setReviewLoaded]=useState(false);
  const [date,setDate]=useState(localDate);
  const [confirmation,setConfirmation]=useState<string|null>(null);
  const [feedback,setFeedback]=useState("");
  const [actionError,setActionError]=useState("");
  const [busy,setBusy]=useState(false);
  const lock=useRef(false);
  useEffect(()=>{
    const sync=()=>setDate(localDate());
    const handle=window.setInterval(sync,15000);
    window.addEventListener("focus",sync);
    document.addEventListener("visibilitychange",sync);
    return ()=>{window.clearInterval(handle);window.removeEventListener("focus",sync);document.removeEventListener("visibilitychange",sync);};
  },[]);
  useEffect(()=>{setMealId("");setMealType("");setFoodId("");setQuantity("");setItemPrep("unknown");setItemFat("unknown");setConfirmation(null);setIntentAction(null);setQuickText("");setReviewItem(null);setPrep("unknown");setFat("unknown");setFeedback("");},[date]);
  const day=nutrition.day;
  const complete=day?.completeness_status==="complete";
  const currentScope=nutrition.readDate===date&&(!day||(day.athlete_id===athleteId&&day.log_date===date))&&
    nutrition.meals.every(m=>m.athlete_id===athleteId&&m.food_log_day_id===day?.id)&&
    nutrition.activeItems.every(i=>i.athlete_id===athleteId&&nutrition.meals.some(m=>m.id===i.meal_log_id));
  const unavailable=Boolean(nutrition.error||!currentScope);
  const pending=busy||nutrition.saving||nutrition.loading;
  const blocked=pending||unavailable||reviewRequired;
  const selectedMeal=nutrition.meals.find(m=>m.id===mealId);
  const selectedFood=nutrition.foods.find(f=>f.id===foodId);
  const amount=Number(quantity.replace(",","."));
  const validAmount=/^\d+(?:[.,]\d+)?$/.test(quantity.trim())&&Number.isFinite(amount)&&amount>0;
  const canRegister=!blocked&&!complete&&Boolean(selectedMeal&&selectedFood&&["g","ml","unit"].includes(selectedFood.basis_unit)&&validAmount&&(origin!=="weighed"||selectedFood.basis_unit==="g"));
  const daily=nutritionState.daily;
  // M6 resolves the applicable published plan by date. Only reuse that reference
  // if its source still matches the M5 published version and the observed diary.
  const aligned=Boolean(!nutritionState.error&&!nutritionState.loading&&!nutritionState.refreshing&&
    daily&&daily.athlete_id===athleteId&&daily.state_date===date&&day&&daily.food_log_day_id===day.id&&
    !unavailable&&!nutrition.loading&&daily.completeness_status===day.completeness_status&&daily.observed_item_count===nutrition.activeItems.length&&
    daily.observed_meal_count===nutrition.meals.length&&nutrition.version?.status==="published"&&
    nutrition.plan?.current_version_id===nutrition.version.id&&daily.plan_version_id===nutrition.version.id&&
    nutrition.target&&nutrition.target.athlete_id===athleteId&&daily.target_id===nutrition.target.id&&nutrition.target.plan_version_id===nutrition.version.id);
  const coverage=!unavailable&&!nutrition.loading&&!nutrition.saving&&!busy?assessDailyCoverage(nutrition.activeItems,complete):null;
  const guidance=coverage?.guidance==="no_records"?(complete?"Dia encerrado sem itens ativos; confira se faltou registrar algo.":"Registre o que consumiu quando puder. Não é necessário ter plano ou pesar alimentos."):coverage?.guidance==="review_reports"?"Há relatos sem composição. Se desejar detalhar a análise, abra a refeição e selecione Analisar alimentação.":coverage?.guidance==="review_coverage"?"Alguns nutrientes não têm referência disponível. Confira os alimentos e porções; a ausência de dados não indica ingestão zero.":coverage?.guidance==="continue_logging"?"Continue registrando suas refeições. O dia está em andamento; ainda não é possível avaliar a ingestão diária.":"Revise os registros de hoje. Para avaliar a execução ao longo de vários dias, consulte Evolução.";
  const values=metricKeys.map(key=>unavailable||nutrition.loading?null:sumKnown(nutrition.activeItems,key,complete));
  const metrics=[
    {label:"Energia",unit:"kcal",value:values[0],m6:daily?.energy_kcal_consumed,min:daily?.energy_kcal_min_target,max:daily?.energy_kcal_max_target},
    {label:"Proteínas",unit:"g",value:values[1],m6:daily?.protein_g_consumed,min:daily?.protein_g_min_target,max:daily?.protein_g_max_target},
    {label:"Carboidratos",unit:"g",value:values[2],m6:daily?.carbohydrate_g_consumed,min:daily?.carbohydrate_g_min_target,max:daily?.carbohydrate_g_max_target},
    {label:"Gorduras",unit:"g",value:values[3],m6:daily?.fat_g_consumed,min:daily?.fat_g_min_target,max:daily?.fat_g_max_target},
    {label:"Fibras",unit:"g",value:values[4],m6:daily?.fiber_g_consumed,min:daily?.fiber_g_min_target,max:daily?.fiber_g_max_target},
  ];
  const run=async(message:string,action:()=>Promise<void>)=>{
    if(lock.current||blocked)return;
    if(localDate()!==date){setDate(localDate());setActionError("A data mudou. Atualize o diário antes de continuar.");return;}
    lock.current=true;setBusy(true);setFeedback("");setActionError("");
    try {
      await action();
      setFeedback(message+" Confira os registros atualizados.");
      setConfirmation(null);
      await nutritionState.refresh();
    } catch(cause) {
      setReviewRequired(true);setReviewLoaded(false);setConfirmation(null);
      setActionError((cause instanceof Error?cause.message:"Não foi possível concluir.")+" A gravação pode ter sido recebida. Confira o diário antes de qualquer nova tentativa.");
    } finally {lock.current=false;setBusy(false);}
  };
  const review=async()=>{
    if(lock.current||pending)return;
    lock.current=true;setBusy(true);setReviewLoaded(false);
    try{await nutrition.reload(true);setReviewLoaded(true);}catch{setActionError("Não foi possível conferir o diário. Tente atualizar novamente.");}
    finally{lock.current=false;setBusy(false);}
  };
  return <div className="space-y-3" data-testid="sau-sx01-diary">
    {!unavailable?<Card className="border-primary/30">
      <CardHeader className="px-3 pb-2 pt-3"><CardTitle className="text-lg">Registre sua refeição</CardTitle></CardHeader>
      <CardContent className="space-y-3 px-3 pb-3">
        <div role="group" aria-label="Situação da refeição" className="grid grid-cols-2 gap-2">
          <Button variant={quickMode==="consumed"?"default":"outline"} aria-pressed={quickMode==="consumed"} disabled={blocked} className="min-h-11" onClick={()=>setQuickMode("consumed")}>Já comi</Button>
          <Button variant={quickMode==="planned"?"default":"outline"} aria-pressed={quickMode==="planned"} disabled={blocked} className="min-h-11" onClick={()=>setQuickMode("planned")}>Vou comer</Button>
        </div>
        <Label htmlFor="d01-description">{quickMode==="consumed"?"Descreva o que comeu":"Descreva o que pretende comer"}</Label>
        <textarea id="d01-description" rows={3} maxLength={2000} className={selectClass} value={quickText} disabled={blocked} onChange={e=>setQuickText(e.target.value)} placeholder="Ex.: arroz, feijão, frango e um copo de suco"/>
        <details className="rounded-md border px-3">
          <summary className="cursor-pointer min-h-11 py-3 text-sm">Detalhes opcionais</summary>
          <div className="pb-3 space-y-2"><Label htmlFor="d01-type">Tipo de refeição (opcional)</Label>
          <select id="d01-type" className={selectClass} value={quickType} disabled={blocked} onChange={e=>setQuickType(e.target.value)}>
            {Object.entries(mealLabels).map(([value,label])=><option key={value} value={value}>{label}</option>)}
          </select></div>
        </details>
        <details className="rounded-md border px-3">
          <summary className="cursor-pointer min-h-11 py-3 text-sm font-medium">Forma de preparo (opcional){prep!=="unknown"?" · "+preparationLabels[prep]:""}</summary>
          <div className="space-y-3 pb-3">
            <div role="group" aria-label="Forma de preparo" className="grid grid-cols-2 gap-2 min-[400px]:grid-cols-3">
              {Object.entries(preparationLabels).map(([value,label])=><Button key={value} variant={prep===value?"default":"outline"} className="h-auto min-h-11 whitespace-normal px-2 text-xs" aria-pressed={prep===value} disabled={blocked} onClick={()=>setPrep(value as PreparationMethod)}>{label}</Button>)}
            </div>
            <Label htmlFor="d01-added-fat">Óleo ou gordura no preparo (opcional)</Label>
            <select id="d01-added-fat" className={selectClass} value={fat} disabled={blocked} onChange={e=>setFat(e.target.value as AddedFat)}>{Object.entries(fatLabels).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select>
            <p className="text-xs text-muted-foreground">Se a refeição tiver vários preparos, selecione Preparos variados ou descreva cada alimento no texto. A seleção não calcula calorias automaticamente.</p>
          </div>
        </details>
        <Button className="min-h-12 w-full" disabled={blocked||!quickText.trim()||(quickMode==="consumed"?complete:!!nutrition.intentionsError)} onClick={()=>void run(quickMode==="consumed"?"Refeição registrada.":"Refeição prevista registrada.",async()=>{if(quickMode==="consumed")await nutrition.logQuickMeal(quickType,quickText,prep,fat);else await nutrition.planQuickMeal(quickType,quickText,prep,fat);setQuickText("");setPrep("unknown");setFat("unknown");})}>{quickMode==="consumed"?"Registrar refeição":"Planejar refeição"}</Button>
        <p className="text-xs text-muted-foreground">{quickMode==="planned"?"O planejamento não conta como consumo. Confirme depois, se realmente comer.":"Não precisa pesar nem cadastrar os alimentos. Nutrientes desconhecidos ficam em branco."}</p>
        {complete&&quickMode==="consumed"?<p role="status" className="text-sm">Dia concluído. Reabra o diário para registrar consumo.</p>:null}
        {nutrition.intentionsError&&quickMode==="planned"?<p role="alert" className="text-sm text-destructive">{nutrition.intentionsError}</p>:null}
      </CardContent>
    </Card>:null}
    {feedback&&!unavailable?<p role="status" className="text-sm text-muted-foreground">{feedback}</p>:null}
    {actionError?<p role="alert" className="rounded-lg border border-destructive/40 p-3 text-sm text-destructive">{actionError}</p>:null}
    {!unavailable&&!nutrition.intentionsError&&nutrition.intentions.length>0?<Card>
      <CardHeader className="px-3 pb-2 pt-3"><CardTitle className="text-base">Refeições previstas</CardTitle></CardHeader>
      <CardContent className="space-y-2 px-3 pb-3">
        {nutrition.intentions.filter(i=>i.athlete_id===athleteId&&i.planned_date===date).map(i=><div key={i.id} className="rounded-lg border p-3 space-y-2">
          <p className="text-sm font-medium break-words whitespace-pre-wrap">{i.description}</p>
          {preparationSummary(i.preparation_method,i.added_fat)?<p className="text-xs text-muted-foreground">{preparationSummary(i.preparation_method,i.added_fat)}</p>:null}
          <p className="text-xs text-muted-foreground">{mealLabel(i.meal_type)} · {i.status==="planned"?"Prevista":i.status==="consumed"?"Confirmada como consumo":"Cancelada"}</p>
          {i.status==="planned"?<div className="flex flex-wrap gap-2">
            <Button variant="outline" className="min-h-11" disabled={blocked||complete} onClick={()=>setIntentAction({id:i.id,action:"consumed"})}>Já comi esta refeição</Button>
            <Button variant="ghost" className="min-h-11" disabled={blocked} onClick={()=>setIntentAction({id:i.id,action:"cancelled"})}>Cancelar previsão</Button>
          </div>:null}
          {intentAction?.id===i.id?<div className="space-y-2"><p className="text-xs">{intentAction.action==="consumed"?"Confirma que consumiu exatamente esta descrição?":"Confirma cancelar a previsão?"}</p><div className="flex gap-2"><Button variant="outline" disabled={blocked} onClick={()=>setIntentAction(null)}>Voltar</Button><Button disabled={blocked||(intentAction.action==="consumed"&&complete)} onClick={()=>void run("Previsão atualizada.",async()=>{await nutrition.resolveQuickMeal(i.id,intentAction.action);setIntentAction(null);})}>Confirmar</Button></div></div>:null}
        </div>)}
      </CardContent>
    </Card>:null}
    <Card>
      <CardHeader className="px-3 pb-2 pt-3 sm:px-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2 text-lg"><Apple className="h-5 w-5 text-primary" aria-hidden="true"/>Diário de hoje</CardTitle>
          <Badge variant="outline">{unavailable?"Indisponível":nutrition.loading?"Carregando":complete?"Concluído":day?"Em registro":"Sem diário"}</Badge>
        </div>
        <p className="text-xs text-muted-foreground">{date.split("-").reverse().join("/")} · Consumo registrado, não estimativa do dia inteiro.</p>
      </CardHeader>
      <CardContent className="space-y-2 px-3 pb-3 sm:px-4">
        {unavailable?<p role="alert" className="text-sm text-destructive">Diário não confirmado. Atualize antes de registrar ou corrigir.</p>:null}
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" data-testid="sx01-consumption">
          {metrics.map((metric,index)=>{
            const sameValue=metric.value!==null&&known(metric.m6)!==null&&Math.abs(metric.value-metric.m6!)<0.01;
            const target=aligned&&sameValue?range(metric.min,metric.max,metric.unit):null;
            const measured=coverage?.metrics[index];
            const comparison=compareCompletedIntake(metric.value,metric.min,metric.max,Boolean(aligned&&sameValue&&complete&&coverage&&coverage.activeCount>0&&measured?.total!==null&&daily?.state_status==="sufficient"&&nutrition.plan?.status==="active"));
            return <div key={metric.label} className={"min-w-0 rounded-lg bg-muted/25 p-2.5 "+(index===0?"col-span-2 sm:col-span-4":"")}>
              <p className="text-xs text-muted-foreground">{metric.label}</p>
              <p className={(index===0?"text-2xl":"text-lg")+" break-words font-semibold tabular-nums"}>{fmt(metric.value,metric.unit)}</p>
              {measured&&measured.knownCount<measured.totalCount?<p className="text-xs text-muted-foreground">{measured.subtotal!==null?"Subtotal conhecido: "+fmt(measured.subtotal,metric.unit)+" · ":""}{measured.knownCount}/{measured.totalCount} itens com informação</p>:null}
              {target?<p className="text-xs text-muted-foreground">Meta: {target}</p>:null}
              {comparison?<p className="text-xs font-medium">{comparison==="below"?"Registrado abaixo da faixa":comparison==="above"?"Registrado acima da faixa":"Registrado dentro da faixa"}</p>:null}
            </div>;
          })}
        </div>
        <p className="text-xs text-muted-foreground">{unavailable?"Dados indisponíveis.":!day?"Nenhum diário observado.":complete&&!nutrition.activeItems.length?"Dia concluído sem itens ativos; zero de registros, não inferência de jejum.":complete?"Dia concluído explicitamente.":"Dia parcial: valores referentes aos itens ativos registrados."} — significa informação não disponível.</p>
        <p className="text-xs text-muted-foreground">{aligned?"Metas de referência: versão publicada v"+nutrition.version?.version_number+", origem M6 da data. Só exibidas para nutrientes com valores alinhados.":"Sem metas comparáveis no momento. Você pode registrar normalmente."}</p>
        {coverage?<section aria-label="Orientação do dia" className="space-y-2 rounded-lg border p-3" data-testid="d02-daily-guidance">
          <p className="font-semibold text-sm">Orientação do dia</p>
          <p className="text-sm">{guidance}</p>
          {coverage.activeCount>0?<p className="text-xs text-muted-foreground">{coverage.activeCount} itens ativos · {coverage.estimatedCount} com porção estimada identificada · {coverage.unresolvedCount} sem quantidade e energia informadas.</p>:null}
          {coverage.estimatedCount>0?<p className="text-xs text-muted-foreground">Valores estimados não são medições exatas. Confira porções, preparo e gordura adicionada.</p>:null}
          {coverage.unresolvedCount>0?<a className="inline-flex min-h-11 items-center text-sm font-medium text-primary underline" href="#d02-registered-meals">Ver refeições registradas</a>:null}
          <p className="text-xs text-muted-foreground">Orientação baseada nos registros, não diagnóstico ou prescrição de dieta. Não altera metas.</p>
        </section>:null}
        {nutritionState.error?<p role="status" className="text-xs text-muted-foreground">O estado nutricional M6 não foi atualizado. Consulte Evolução para revisar.</p>:null}
      </CardContent>
    </Card>
    {unavailable||reviewRequired?<Button variant="outline" className="min-h-11 w-full" disabled={pending} onClick={()=>void review()}>Atualizar diário</Button>:null}
    {reviewRequired?<div className="space-y-2 rounded-lg border p-3">
      <p role="alert" className="text-sm">Resultado da última gravação não confirmado. Atualize e confira as refeições abaixo. Não repetiremos a gravação automaticamente.</p>
      <Button variant="outline" className="min-h-11 w-full" disabled={pending||unavailable||!reviewLoaded} onClick={()=>{setReviewRequired(false);setReviewLoaded(false);setActionError("");setFoodId("");setQuantity("");setMealType("");setConfirmation(null);}}>Conferi os registros; liberar nova ação</Button>
    </div>:null}
    {!unavailable?<Card>
      <CardHeader id="d02-registered-meals" className="px-3 pb-2 pt-3"><CardTitle className="text-base">Refeições registradas</CardTitle></CardHeader>
      <CardContent className="space-y-2 px-3 pb-3">
        {nutrition.meals.length===0?<p className="text-sm text-muted-foreground">Nenhuma refeição registrada hoje.</p>:null}
        {nutrition.meals.map((meal,index)=>{
          const items=nutrition.activeItems.filter(i=>i.meal_log_id===meal.id);
          return <details key={meal.id} className="rounded-lg border px-2.5">
            <summary className="min-h-11 cursor-pointer py-3 text-sm font-medium">{mealLabel(meal.meal_type)} {index+1} · {items.length} itens · {fmt(sumKnown(items,"energy_kcal_snapshot",false),"kcal")}{items.length===1&&items[0].quantity===null?<span className="block whitespace-pre-wrap break-words font-normal text-muted-foreground">{items[0].item_name_snapshot}</span>:null}</summary>
            {nutrition.items.filter(i=>i.meal_log_id===meal.id&&i.status==="superseded"&&items.some(active=>active.supersedes_item_id===i.id)).map(original=><p key={original.id} className="mb-2 rounded-md bg-muted/40 p-2 text-xs whitespace-pre-wrap break-words">Relato original preservado: {original.item_name_snapshot}</p>)}
            {items.length===0?<p className="pb-3 text-xs text-muted-foreground">Sem alimentos ativos.</p>:null}
            {items.map(item=><div key={item.id} className="space-y-1 border-t py-2">
              <div className="flex items-center gap-2">
                <div className="min-w-0 flex-1">
                  <p className="break-words text-sm font-medium">{item.item_name_snapshot}</p>
                  {item.household_measure_text?<p className="text-xs text-muted-foreground break-words">{item.household_measure_text}</p>:null}
                  {preparationSummary(item.preparation_method,item.added_fat)?<p className="text-xs text-muted-foreground">{preparationSummary(item.preparation_method,item.added_fat)}</p>:null}
                  <p className="text-xs text-muted-foreground">{fmt(known(item.quantity),item.unit_code??"")} · {fmt(known(item.energy_kcal_snapshot),"kcal")} · {fmt(known(item.protein_g_snapshot),"g")} proteína</p>
                </div>
                {!complete?<Button variant="ghost" size="icon" className="h-11 w-11 shrink-0" disabled={blocked} aria-label={"Anular "+item.item_name_snapshot} onClick={()=>setConfirmation(item.id)}><Trash2 className="h-4 w-4" aria-hidden="true"/></Button>:null}
              </div>
              {item.quantity===null&&item.energy_kcal_snapshot===null?<Button variant="outline" className="min-h-11 w-full" onClick={()=>setReviewItem(reviewItem===item.id?null:item.id)} aria-expanded={reviewItem===item.id}>{reviewItem===item.id?"Fechar análise":"Analisar alimentação"}</Button>:null}
              {reviewItem===item.id&&item.quantity===null&&item.energy_kcal_snapshot===null?<HealthNutritionReviewD02 key={item.id} description={item.item_name_snapshot} foods={nutrition.foods} initialMethod={item.preparation_method} initialFat={item.added_fat} blocked={blocked||complete} onConfirm={async(parts,request)=>{await run("Composição nutricional confirmada.",async()=>{await nutrition.confirmComposition(item.id,parts,request);setReviewItem(null);});}}/>:null}
              {confirmation===item.id&&!complete?<div className="space-y-2"><p className="text-xs">Anular este item preserva o histórico. Confirmar?</p><div className="grid grid-cols-2 gap-2"><Button variant="outline" className="min-h-11" disabled={blocked} onClick={()=>setConfirmation(null)}>Cancelar</Button><Button variant="destructive" className="min-h-11" disabled={blocked} onClick={()=>void run("Anulação enviada.",()=>nutrition.voidItem(item.id))}>Confirmar anulação</Button></div></div>:null}
            </div>)}
          </details>;
        })}
        {complete?<p className="text-xs text-muted-foreground">Reabra o dia antes de alterar refeições ou itens.</p>:null}
        <Button variant="outline" className="min-h-11 w-full" disabled={blocked} onClick={()=>setConfirmation(complete?"reopen":"complete")}>{complete?"Reabrir dia":"Concluir dia"}</Button>
        {confirmation==="complete"||confirmation==="reopen"?<div className="space-y-2 rounded-lg border p-2">
          <p className="text-sm">{complete?"Reabrir para correções?":"Confirmar que terminou o registro de hoje?"+(!nutrition.activeItems.length?" Não há alimentos ativos registrados.":"")}</p>
          <div className="grid grid-cols-2 gap-2"><Button variant="outline" className="min-h-11" disabled={blocked} onClick={()=>setConfirmation(null)}>Cancelar</Button><Button className="min-h-11" disabled={blocked} onClick={()=>void run(complete?"Reabertura enviada.":"Conclusão enviada.",complete?nutrition.reopenToday:nutrition.completeToday)}>{complete?"Confirmar reabertura":"Confirmar conclusão"}</Button></div>
        </div>:null}
      </CardContent>
    </Card>:null}
    {!unavailable&&!complete?<Card><details>
      <summary className="cursor-pointer min-h-11 px-3 py-3 text-sm font-medium">Registro detalhado (opcional)</summary>
      <CardContent className="space-y-3 px-3 pb-3">
        {nutrition.meals.length>0?<div className="space-y-2">
          <Label htmlFor="sx01-meal">Refeição</Label>
          <select id="sx01-meal" className={selectClass} value={selectedMeal?.id??""} disabled={blocked} onChange={e=>{setMealId(e.target.value);setFoodId("");setQuantity("");}}>
            <option value="">Escolha a refeição</option>
            {nutrition.meals.map((m,i)=><option key={m.id} value={m.id}>{mealLabel(m.meal_type)} · {m.occurred_at?new Date(m.occurred_at).toLocaleTimeString("pt-BR",{hour:"2-digit",minute:"2-digit"}):"sem horário"} · {i+1}</option>)}
          </select>
          {selectedMeal?<div className="space-y-2">
            <Label htmlFor="sx01-food">Alimento do catálogo</Label>
            <select id="sx01-food" className={selectClass} value={selectedFood?.id??""} disabled={blocked} onChange={e=>{setFoodId(e.target.value);setQuantity("");setOrigin("declared_quantity");setItemPrep("unknown");setItemFat("unknown");}}>
              <option value="">Escolha o alimento</option>
              {nutrition.foods.map(f=><option key={f.id} value={f.id}>{f.canonical_name}{f.brand?" · "+f.brand:""} ({f.basis_unit})</option>)}
            </select>
            <p className="text-xs text-muted-foreground">Catálogo: até 200 alimentos nesta consulta; a lista pode não ser completa.</p>
            <Label htmlFor="sx01-quantity">Quantidade {selectedFood?"("+selectedFood.basis_unit+")":""}</Label>
            <Input id="sx01-quantity" className="min-h-11" inputMode="decimal" value={quantity} disabled={blocked||!selectedFood} onChange={e=>setQuantity(e.target.value)} placeholder={selectedFood?.basis_unit??"Quantidade"}/>
            <Label htmlFor="sx01-origin">Origem da quantidade</Label>
            <select id="sx01-origin" className={selectClass} value={origin} disabled={blocked||!selectedFood} onChange={e=>setOrigin(e.target.value as FoodLogOrigin)}>
              <option value="declared_quantity">Quantidade informada</option>
              {selectedFood?.basis_unit==="g"?<option value="weighed">Pesada em balança</option>:null}
              <option value="visual_estimate">Estimativa visual</option>
            </select>
            <p className="text-xs text-muted-foreground">Use a unidade e a referência do alimento no catálogo. Quantidade informada ou estimada não é pesagem. Preparo não verificado.</p>
            <details className="rounded-lg border px-3"><summary className="cursor-pointer min-h-11 py-3 text-sm">Preparo deste alimento (opcional)</summary><div className="space-y-2 pb-3">
              <Label htmlFor="sx01-item-prep">Forma de preparo do alimento</Label><select id="sx01-item-prep" className={selectClass} value={itemPrep} disabled={blocked} onChange={e=>setItemPrep(e.target.value as PreparationMethod)}>{Object.entries(preparationLabels).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select>
              <Label htmlFor="sx01-item-fat">Gordura adicionada ao alimento</Label><select id="sx01-item-fat" className={selectClass} value={itemFat} disabled={blocked} onChange={e=>setItemFat(e.target.value as AddedFat)}>{Object.entries(fatLabels).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select>
              <p className="text-xs text-muted-foreground">O valor nutricional do catálogo não é ajustado pelo preparo informado.</p>
            </div></details>
            <Button className="min-h-12 w-full" disabled={!canRegister} onClick={()=>{if(!canRegister||!selectedMeal||!selectedFood)return;void run("Registro enviado.",async()=>{await nutrition.logFoodItem(selectedMeal.id,selectedFood,amount,selectedFood.basis_unit,origin,itemPrep,itemFat);setFoodId("");setQuantity("");setItemPrep("unknown");setItemFat("unknown");});}}>Registrar alimento</Button>
          </div>:null}
        </div>:null}
        <details open={nutrition.meals.length===0?true:undefined} className="rounded-lg border px-2">
          <summary className="flex min-h-11 cursor-pointer items-center text-sm font-medium"><Plus className="mr-1 h-4 w-4" aria-hidden="true"/>Nova refeição</summary>
          <div className="space-y-2 pb-2">
            <Label htmlFor="sx01-meal-type">Tipo de refeição</Label>
            <select id="sx01-meal-type" className={selectClass} value={mealType} disabled={blocked} onChange={e=>setMealType(e.target.value)}>
              <option value="">Escolha o tipo</option>
              {Object.entries(mealLabels).map(([value,label])=><option key={value} value={value}>{label}</option>)}
            </select>
            <Button variant={nutrition.meals.length?"outline":"default"} className="min-h-11 w-full" disabled={blocked||!mealLabels[mealType]} onClick={()=>void run("Refeição enviada.",async()=>{await nutrition.createMeal(mealType);setMealType("");})}>Criar refeição</Button>
          </div>
        </details>
      </CardContent>
    </details></Card>:null}
  </div>;
}
