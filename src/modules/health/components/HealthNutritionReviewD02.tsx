import {useRef,useState} from "react";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {Label} from "@/components/ui/label";
import type {Food,CompositionPart,PreparationMethod,AddedFat,FoodLogOrigin} from "../hooks/useHealthNutritionM5";
import {portionsFor,householdWeight} from "../cch/nutritionHouseholdD02";
import {estimateReference,splitReport,suggestFoods,inferPreparation,inferFat,inferSkin,explicitCount,isAmbiguousChickenPair,expandChickenPair,referenceMismatch,normalizeReport,type Skin} from "../cch/nutritionReviewD02";
const fmt=(v:number|null,u:string)=>v===null?"—":new Intl.NumberFormat("pt-BR",{maximumFractionDigits:1}).format(v)+" "+u;
type Row={text:string;grams:string;foodId:string;origin:FoodLogOrigin;method:PreparationMethod;fat:AddedFat;portionCode:string;portionCount:string;skin:Skin;approxAccepted:boolean;pairPending:boolean};
const defaults={origin:"visual_estimate",method:"unknown",fat:"unknown",portionCode:"",portionCount:"1",skin:"unknown",approxAccepted:false,pairPending:false} as const;
const methods={unknown:"Não informado",grilled:"Grelhado",boiled:"Cozido",fried:"Frito",roasted:"Assado",air_fryer:"Air fryer",raw:"Cru",sauteed:"Refogado",steamed:"Ao vapor",mixed:"Variados",other:"Outro"};
export function HealthNutritionReviewD02({description,foods,blocked=false,initialMethod="unknown",initialFat="unknown",onConfirm}:{description:string;foods:Food[];blocked?:boolean;initialMethod?:PreparationMethod;initialFat?:AddedFat;onConfirm?:(parts:CompositionPart[],request:string)=>Promise<void>}){
 const makeRow=(r:{text:string;grams:string},method:PreparationMethod=initialMethod,fat:AddedFat=initialFat):Row=>({...r,foodId:"",...defaults,method:inferPreparation(r.text)!=="unknown"?inferPreparation(r.text):method==="mixed"?"unknown":method,fat:inferFat(r.text)!=="unknown"?inferFat(r.text):fat,skin:inferSkin(r.text),pairPending:isAmbiguousChickenPair(r.text)});
 const [rows,setRows]=useState<Row[]>(()=>splitReport(description).map(r=>makeRow(r)));
 const [manual,setManual]=useState(false);
 const [confirmed,setConfirmed]=useState(false);
 const [saving,setSaving]=useState(false);
 const [error,setError]=useState("");
 const request=useRef<{payload:string;id:string}|null>(null);
 const lock=useRef(false);
 const [search,setSearch]=useState<Record<number,string>>({});
 const update=(i:number,patch:Partial<Row>)=>{setConfirmed(false);setRows(prev=>prev.map((r,j)=>i===j?{...r,...patch}:r));};
 const estimates=rows.map(r=>{const food=foods.find(f=>f.id===r.foodId);return r.pairPending||(referenceMismatch(food,r.method,r.skin)&&!r.approxAccepted)?null:estimateReference(food,r.grams);});
 const metrics=[["Energia","kcal","kcal"],["Proteínas","g","protein"],["Carboidratos","g","carbs"],["Gorduras","g","fat"],["Fibras","g","fiber"]] as const;
 const allReviewed=rows.length>0&&estimates.every(Boolean);
 const canSave=allReviewed&&rows.every(r=>r.text.trim()&&/^\d+(?:[.,]\d{1,3})?$/.test(r.grams.trim()))&&confirmed&&!blocked&&!saving;
 const submit=async()=>{
  if(!onConfirm||!canSave||lock.current)return;
  const parts:CompositionPart[]=rows.map(r=>({food_id:r.foodId,grams:Number(r.grams.replace(",",".")),origin:r.origin,method:r.method,fat:r.fat,...(r.portionCode?{portion:{code:r.portionCode,count:Number(r.portionCount.replace(",","."))}}:{})}));
  const payload=JSON.stringify(parts);
  if(request.current?.payload!==payload)request.current={payload,id:crypto.randomUUID()};
  lock.current=true;setSaving(true);setError("");
  try{await onConfirm(parts,request.current.id);}catch(e){setError(e instanceof Error?e.message:"Não foi possível confirmar a composição.");}
  finally{lock.current=false;setSaving(false);}
 };
 return <div className="space-y-3 rounded-lg border border-primary/30 p-3" data-testid="nutrition-d02-review">
  <p className="font-medium text-sm">Análise assistida da refeição</p>
  <p className="text-xs text-muted-foreground">Confira as sugestões e informe apenas o que falta. As opções avançadas continuam disponíveis. Você pode manter o relato sem estimativa se não souber a quantidade.</p>
  <p className="text-xs whitespace-pre-wrap break-words">Relato original: {description}</p>
  <Button variant="outline" size="sm" className="min-h-11 w-full" disabled={blocked||saving} onClick={()=>setManual(v=>!v)} aria-expanded={manual}>{manual?"Ocultar edição manual":"Editar alimentos e referências manualmente"}</Button>
  {!foods.length?<p role="status" className="text-sm">Catálogo sem referências disponíveis. Seu relato continua registrado.</p>:null}
  {rows.map((r,i)=>{
   const selected=foods.find(f=>f.id===r.foodId);
   const portions=portionsFor(selected);
   const portion=portions.find(p=>p.code===r.portionCode);
   const query=search[i]??r.text;
   const suggested=suggestFoods(query,foods,r.method,r.skin);
   const mismatch=referenceMismatch(selected,r.method,r.skin);
   const count=explicitCount(r.text);
   const isChicken=/\b(coxas?|sobrecoxas?|frango)\b/.test(normalizeReport(r.text));
   const setFood=(id:string)=>update(i,{foodId:id,portionCode:"",portionCount:"1",grams:r.portionCode?"":r.grams,approxAccepted:false});
   const options=selected&&!suggested.some(f=>f.id===selected.id)?[selected,...suggested]:suggested;
   if(r.pairPending)return <div key={i} className="space-y-2 rounded-md border p-3">
    <p className="font-semibold text-sm">{r.text}</p>
    <p className="text-sm">Você comeu coxa e sobrecoxa juntas na mesma peça ou cortes separados?</p>
    <div className="grid gap-2"><Button variant="outline" className="min-h-11 whitespace-normal h-auto py-2" disabled={blocked||saving||rows.length>=20} onClick={()=>{setConfirmed(false);setRows(prev=>prev.flatMap((row,j)=>j===i?expandChickenPair(row.text,"whole").map(v=>makeRow(v,row.method,row.fat)):[row]));setSearch({});}}>{count?count+" peças":"Peças"} de coxa com sobrecoxa juntas</Button>
    <Button variant="outline" className="min-h-11" disabled={blocked||saving||rows.length>=20} onClick={()=>{setConfirmed(false);setRows(prev=>prev.flatMap((row,j)=>j===i?expandChickenPair(row.text,"separate").map(v=>makeRow(v,row.method,row.fat)):[row]));setSearch({});}}>Cortes separados</Button>
    <Button variant="ghost" className="min-h-11" disabled={blocked||saving} onClick={()=>{update(i,{pairPending:false,foodId:"",grams:"",approxAccepted:false});setManual(true);}}>Outra combinação — editar manualmente</Button></div>
    <p className="text-xs text-muted-foreground">Não vamos presumir o número de sobrecoxas nem dividir um peso total entre cortes. Você pode deixar a análise pendente.</p>
   </div>;
   return <div key={i} className="space-y-2 rounded-md border p-3">
    <div className="flex flex-wrap items-center justify-between gap-1"><p className="font-semibold text-sm break-words">{r.text||"Novo alimento"}</p>{count?<span className="rounded bg-muted px-2 py-1 text-xs">Quantidade no relato: {count}</span>:null}</div>
    {r.method!=="unknown"?<p className="text-xs text-muted-foreground">Preparo identificado: {methods[r.method]}</p>:null}
    {isChicken?<div className="space-y-1"><p className="text-xs font-medium">Consumiu a pele?</p><div className="grid grid-cols-3 gap-1">{([["with","Com pele"],["without","Sem pele"],["unknown","Não sei"]] as const).map(([v,label])=><Button key={v} size="sm" variant={r.skin===v?"default":"outline"} aria-pressed={r.skin===v} className="min-h-11 whitespace-normal" disabled={blocked||saving} onClick={()=>update(i,{skin:v,foodId:"",portionCode:"",portionCount:"1",grams:r.portionCode?"":r.grams,approxAccepted:false})}>{label}</Button>)}</div></div>:null}
    <p className="text-xs font-medium">Sugestões do catálogo</p>
    {suggested.slice(0,3).map(food=><Button key={food.id} variant={r.foodId===food.id?"default":"outline"} className="min-h-11 h-auto w-full justify-start whitespace-normal text-left py-2" aria-pressed={r.foodId===food.id} disabled={blocked||saving} onClick={()=>setFood(food.id)}>{food.canonical_name}{referenceMismatch(food,r.method,r.skin)?" · referência aproximada":""}</Button>)}
    {suggested.length===0?<p className="text-xs text-muted-foreground">Nenhuma referência compatível encontrada. Use a edição manual para buscar outro alimento ou deixe pendente.</p>:null}
    {selected&&mismatch?<div className="space-y-1 rounded border p-2"><p className="text-xs">O preparo ou a pele da referência difere do relato, ou não está especificado. Não é uma equivalência exata.</p><label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={r.approxAccepted} disabled={blocked||saving} onChange={e=>update(i,{approxAccepted:e.target.checked})}/>Aceito usar esta referência aproximada.</label></div>:null}
    <details open={manual||undefined} className="rounded border px-2"><summary className="cursor-pointer py-2 text-xs">Editar identificação ou buscar outra referência</summary><div className="space-y-2 pb-2">
    <Label htmlFor={"d02-text-"+i}>Alimento identificado {i+1}</Label><Input id={"d02-text-"+i} value={r.text} disabled={blocked||saving} onChange={e=>{update(i,{text:e.target.value,foodId:"",portionCode:"",portionCount:"1",grams:r.portionCode?"":r.grams,method:inferPreparation(e.target.value),skin:inferSkin(e.target.value),approxAccepted:false,pairPending:isAmbiguousChickenPair(e.target.value)});setSearch(prev=>({...prev,[i]:e.target.value}));}}/>
    <Label htmlFor={"d02-search-"+i}>Buscar referência no catálogo</Label><Input id={"d02-search-"+i} value={query} disabled={blocked||saving} onChange={e=>setSearch(prev=>({...prev,[i]:e.target.value}))} placeholder="Ex.: frango, sobrecoxa"/>
    <Label htmlFor={"d02-food-"+i}>Referência (confirme a equivalência)</Label><select id={"d02-food-"+i} className="min-h-11 w-full rounded border bg-background px-2 text-sm" value={r.foodId} disabled={blocked||saving} onChange={e=>setFood(e.target.value)}><option value="">Não confirmada</option>{options.map(f=><option key={f.id} value={f.id}>{f.canonical_name}{f.source_version?" · "+f.source_version:""}</option>)}</select>
    {!options.length?<p className="text-xs text-muted-foreground">Nenhuma referência sugerida. Tente outro termo.</p>:null}
    </div></details>
    {selected?<p className="text-xs text-muted-foreground">Fonte: {selected.source_version??"versão não informada"}{selected.source_food_key?" · item "+selected.source_food_key:""} · por {selected.basis_amount} {selected.basis_unit}</p>:null}
    {portions.length?<div className="space-y-2 rounded-md bg-muted/30 p-2">
     <Label htmlFor={"d02-portion-"+i}>Medida caseira (opcional)</Label>
     <select id={"d02-portion-"+i} className="min-h-11 w-full rounded border bg-background px-2 text-sm" value={r.portionCode} disabled={blocked||saving} onChange={e=>{const p=portions.find(v=>v.code===e.target.value);const matching=p&&((/colher/.test(normalizeReport(r.text))&&/colher/.test(normalizeReport(p.label)))||(/concha/.test(normalizeReport(r.text))&&/concha/.test(normalizeReport(p.label)))||(/escumadeira/.test(normalizeReport(r.text))&&/escumadeira/.test(normalizeReport(p.label)))||(/unidade/.test(normalizeReport(p.label))&&/\b(ovos?|bananas?)\b/.test(normalizeReport(r.text))));const n=matching&&count?count:"1";const weight=p?householdWeight(p.grams,n):null;update(i,{portionCode:p?.code??"",portionCount:n,grams:weight===null?"":String(weight),origin:"visual_estimate"});}}><option value="">Informar peso diretamente</option>{portions.map(p=><option key={p.code} value={p.code}>{p.label} · aproximadamente {p.grams} g</option>)}</select>
     {portion?<><Label htmlFor={"d02-portion-count-"+i}>Quantidade de medidas</Label><Input id={"d02-portion-count-"+i} inputMode="decimal" value={r.portionCount} disabled={blocked||saving} onChange={e=>{const count=e.target.value;const grams=householdWeight(portion.grams,count);update(i,{portionCount:count,grams:grams===null?"":String(grams)});}}/><p className="text-xs text-muted-foreground">Peso de referência: TBCA {portion.tbca}. <a href={portion.url} target="_blank" rel="noreferrer" className="underline">Consultar medida</a>. A composição nutricional permanece a da TACO selecionada. Confira se sua porção é equivalente{portion.tbca==="BRC0001T"?" (feijão com aproximadamente metade de caldo)":""}.</p></>:null}
    </div>:null}
    <Label htmlFor={"d02-grams-"+i}>Peso comestível (g), informado ou estimado por você</Label><Input id={"d02-grams-"+i} inputMode="decimal" value={r.grams} disabled={blocked||saving} onChange={e=>update(i,{grams:e.target.value,portionCode:"",portionCount:"1"})} placeholder="Não informado"/>
    {isChicken&&!portions.length?<p className="text-xs text-muted-foreground">Informe o peso total deste corte sem os ossos, se souber. Não há medida por tamanho validada para este corte no catálogo atual. Deixar vazio mantém o relato original sem estimativa.</p>:null}
    {onConfirm?<details className="space-y-2"><summary className="cursor-pointer py-2 text-xs">Origem e preparo deste alimento</summary><Label htmlFor={"d02-origin-"+i}>Origem do peso</Label><select id={"d02-origin-"+i} className="min-h-11 w-full rounded border bg-background px-2 text-sm" value={r.origin} disabled={blocked||saving||!!r.portionCode} onChange={e=>update(i,{origin:e.target.value as FoodLogOrigin})}><option value="visual_estimate">Estimado</option><option value="declared_quantity">Informado</option><option value="weighed">Pesado</option></select><Label htmlFor={"d02-method-"+i}>Preparo</Label><select id={"d02-method-"+i} className="min-h-11 w-full rounded border bg-background px-2 text-sm" value={r.method} disabled={blocked||saving} onChange={e=>update(i,{method:e.target.value as PreparationMethod,approxAccepted:false})}>{Object.entries(methods).map(([v,t])=><option key={v} value={v}>{t}</option>)}</select><Label htmlFor={"d02-fat-"+i}>Gordura adicionada</Label><select id={"d02-fat-"+i} className="min-h-11 w-full rounded border bg-background px-2 text-sm" value={r.fat} disabled={blocked||saving} onChange={e=>update(i,{fat:e.target.value as AddedFat})}><option value="unknown">Não informado</option><option value="none">Sem adição</option><option value="added">Com adição</option></select></details>:null}
    {estimates[i]?<p className="text-xs">Estimativa: {fmt(estimates[i]!.kcal,"kcal")} · {fmt(estimates[i]!.protein,"g proteína")}</p>:<p className="text-xs text-muted-foreground">Estimativa indisponível até confirmar referência e peso.</p>}
    <Button size="sm" variant="ghost" disabled={rows.length<=1||blocked||saving} onClick={()=>{setConfirmed(false);setRows(prev=>prev.filter((_,j)=>i!==j));setSearch({});}}>Remover este item da prévia</Button>
   </div>;
  })}
  <Button variant="outline" className="min-h-11 w-full" disabled={rows.length>=20||blocked||saving} onClick={()=>{setConfirmed(false);setRows(r=>[...r,{text:"",grams:"",foodId:"",...defaults}]);}}>Adicionar alimento à análise</Button>
  <p className="text-sm font-medium">Prévia dos itens analisados</p>
  <div className="grid grid-cols-2 gap-2">{metrics.map(([label,unit,key])=>{
   const values=estimates.map(e=>e?.[key]??null);
   const total=allReviewed&&values.every(v=>v!==null)?values.reduce<number>((sum,v)=>sum+(v??0),0):null;
   return <div key={key} className="rounded-md bg-muted/40 p-2"><p className="text-xs text-muted-foreground">{label}</p><p className="font-semibold tabular-nums">{fmt(total,unit)}</p></div>;
  })}</div>
  <p className="text-xs text-muted-foreground">Prévia calculada com a tabela selecionada, não uma medição. Não ajusta óleo adicional, ossos ou diferenças de preparo. Confira se todos os componentes do relato foram considerados. A prévia não altera o diário até confirmação explícita.</p>
  {onConfirm?<div className="space-y-2 border-t pt-3"><label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={confirmed} disabled={!allReviewed||blocked||saving} onChange={e=>setConfirmed(e.target.checked)}/>Conferi todos os alimentos, referências, porções e preparo; esta composição representa a refeição inteira.</label><p className="text-xs text-muted-foreground">O relato original ficará no histórico; somente os alimentos confirmados contarão nos totais.</p><Button className="min-h-11 w-full" disabled={!canSave} onClick={()=>void submit()}>Confirmar composição nutricional</Button>{error?<p role="alert" className="text-sm text-destructive">{error}</p>:null}</div>:null}
 </div>;
}
