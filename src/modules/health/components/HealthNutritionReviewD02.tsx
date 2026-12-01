import {useState} from "react";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {Label} from "@/components/ui/label";
import type {Food} from "../hooks/useHealthNutritionM5";
import {estimateReference,splitReport,suggestFoods} from "../cch/nutritionReviewD02";
const fmt=(v:number|null,u:string)=>v===null?"—":new Intl.NumberFormat("pt-BR",{maximumFractionDigits:1}).format(v)+" "+u;
type Row={text:string;grams:string;foodId:string};
export function HealthNutritionReviewD02({description,foods}:{description:string;foods:Food[]}){
 const [rows,setRows]=useState<Row[]>(()=>splitReport(description).map(r=>({...r,foodId:""})));
 const [search,setSearch]=useState<Record<number,string>>({});
 const update=(i:number,patch:Partial<Row>)=>setRows(prev=>prev.map((r,j)=>i===j?{...r,...patch}:r));
 const estimates=rows.map(r=>estimateReference(foods.find(f=>f.id===r.foodId),r.grams));
 const metrics=[["Energia","kcal","kcal"],["Proteínas","g","protein"],["Carboidratos","g","carbs"],["Gorduras","g","fat"],["Fibras","g","fiber"]] as const;
 const allReviewed=rows.length>0&&estimates.every(Boolean);
 return <div className="space-y-3 rounded-lg border border-primary/30 p-3" data-testid="nutrition-d02-review">
  <p className="font-medium text-sm">Análise assistida da refeição</p>
  <p className="text-xs text-muted-foreground">Confira os alimentos sugeridos. Escolha uma referência equivalente ao preparo real e informe o peso comestível, sem ossos. Quantidades em unidades não serão convertidas automaticamente.</p>
  <p className="text-xs whitespace-pre-wrap break-words">Relato original: {description}</p>
  {!foods.length?<p role="status" className="text-sm">Catálogo sem referências disponíveis. Seu relato continua registrado.</p>:null}
  {rows.map((r,i)=>{
   const selected=foods.find(f=>f.id===r.foodId);
   const query=search[i]??r.text;
   const suggested=suggestFoods(query,foods);
   const options=selected&&!suggested.some(f=>f.id===selected.id)?[selected,...suggested]:suggested;
   return <div key={i} className="space-y-2 rounded-md border p-2">
    <Label htmlFor={"d02-text-"+i}>Alimento identificado {i+1}</Label><Input id={"d02-text-"+i} value={r.text} onChange={e=>{update(i,{text:e.target.value,foodId:""});setSearch(prev=>({...prev,[i]:e.target.value}));}}/>
    <Label htmlFor={"d02-search-"+i}>Buscar referência no catálogo</Label><Input id={"d02-search-"+i} value={query} onChange={e=>setSearch(prev=>({...prev,[i]:e.target.value}))} placeholder="Ex.: frango, sobrecoxa"/>
    <Label htmlFor={"d02-food-"+i}>Referência (confirme a equivalência)</Label><select id={"d02-food-"+i} className="min-h-11 w-full rounded border bg-background px-2 text-sm" value={r.foodId} onChange={e=>update(i,{foodId:e.target.value})}><option value="">Não confirmada</option>{options.map(f=><option key={f.id} value={f.id}>{f.canonical_name}</option>)}</select>
    {!options.length?<p className="text-xs text-muted-foreground">Nenhuma referência sugerida. Tente outro termo.</p>:null}
    {selected?<p className="text-xs text-muted-foreground">Fonte: {selected.source_version??"versão não informada"}{selected.source_food_key?" · item "+selected.source_food_key:""} · por {selected.basis_amount} {selected.basis_unit}</p>:null}
    <Label htmlFor={"d02-grams-"+i}>Peso comestível (g), informado ou estimado por você</Label><Input id={"d02-grams-"+i} inputMode="decimal" value={r.grams} onChange={e=>update(i,{grams:e.target.value})} placeholder="Não informado"/>
    {estimates[i]?<p className="text-xs">Estimativa: {fmt(estimates[i]!.kcal,"kcal")} · {fmt(estimates[i]!.protein,"g proteína")}</p>:<p className="text-xs text-muted-foreground">Estimativa indisponível até confirmar referência e peso.</p>}
    <Button size="sm" variant="ghost" disabled={rows.length<=1} onClick={()=>{setRows(prev=>prev.filter((_,j)=>i!==j));setSearch({});}}>Remover este item da prévia</Button>
   </div>;
  })}
  <Button variant="outline" className="min-h-11 w-full" disabled={rows.length>=20} onClick={()=>setRows(r=>[...r,{text:"",grams:"",foodId:""}])}>Adicionar alimento à análise</Button>
  <p className="text-sm font-medium">Prévia dos itens analisados</p>
  <div className="grid grid-cols-2 gap-2">{metrics.map(([label,unit,key])=>{
   const values=estimates.map(e=>e?.[key]??null);
   const total=allReviewed&&values.every(v=>v!==null)?values.reduce<number>((sum,v)=>sum+(v??0),0):null;
   return <div key={key} className="rounded-md bg-muted/40 p-2"><p className="text-xs text-muted-foreground">{label}</p><p className="font-semibold tabular-nums">{fmt(total,unit)}</p></div>;
  })}</div>
  <p className="text-xs text-muted-foreground">Prévia calculada com a tabela selecionada, não uma medição. Não ajusta óleo adicional, ossos ou diferenças de preparo. Confira se todos os componentes do relato foram considerados. A prévia não é o total confirmado da refeição e não altera o diário nem os totais de consumo nesta etapa.</p>
 </div>;
}
