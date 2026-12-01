import {useEffect,useRef,useState} from "react";
import {Droplets,GlassWater,Plus,Settings2,Trash2,RefreshCw} from "lucide-react";
import {Button} from "@/components/ui/button";
import {Card,CardContent,CardHeader,CardTitle} from "@/components/ui/card";
import {Input} from "@/components/ui/input";
import {Label} from "@/components/ui/label";
import {beverageLabels,defaultContainers,hydrationToday,hydrationTotals,validVolume,useHealthHydration,type Beverage,type ContainerPreset} from "../hooks/useHealthHydration";

type Controller=ReturnType<typeof useHealthHydration>;
type PendingEntry={beverage:Beverage;ml:number;label:string|null;request:string};
const volumeLabel=(n:number)=>n>=1000?(n/1000).toLocaleString("pt-BR",{maximumFractionDigits:3})+" L":n+" ml";

export function HealthHydrationD01H({athleteId}:{athleteId:string}){
 const [date,setDate]=useState(hydrationToday);
 const hydration=useHealthHydration(athleteId,date);
 return <HydrationView key={athleteId+":"+date} date={date} onDate={setDate} hydration={hydration}/>;
}
export function HydrationView({date,onDate,hydration:h}:{date:string;onDate:(d:string)=>void;hydration:Controller}){
 const [today,setToday]=useState(hydrationToday);
 const [beverage,setBeverage]=useState<Beverage>("water");
 const [custom,setCustom]=useState("");
 const [busy,setBusy]=useState(false);
 const [feedback,setFeedback]=useState("");
 const [error,setError]=useState("");
 const [uncertain,setUncertain]=useState<PendingEntry|null>(null);
 const [checked,setChecked]=useState(false);
 const [voidId,setVoidId]=useState<string|null>(null);
 const [settings,setSettings]=useState(false);
 const [goal,setGoal]=useState("");
 const [favorites,setFavorites]=useState<ContainerPreset[]>([]);
 const [favName,setFavName]=useState("");
 const [favMl,setFavMl]=useState("");
 const [editIndex,setEditIndex]=useState<number|null>(null);
 const gate=useRef(false);
 useEffect(()=>{const sync=()=>setToday(hydrationToday());const timer=window.setInterval(sync,15000);window.addEventListener("focus",sync);return()=>{window.clearInterval(timer);window.removeEventListener("focus",sync)}},[]);
 const totals=hydrationTotals(h.entries);
 const active=h.entries.filter(x=>!x.voided_at);
 const goalMl=h.prefs?.water_goal_ml??null;
 const ready=!h.loading&&!h.error;
 const blocked=busy||h.saving||!ready||!!uncertain;
 const canAdd=!blocked&&date===today;
 const run=async(action:()=>Promise<void>,message:string)=>{
  if(gate.current)return false;
  gate.current=true;setBusy(true);setError("");setFeedback("");
  try{await action();setFeedback(message);return true;}
  catch(e){setError(e instanceof Error?e.message:"Não foi possível concluir.");return false;}
  finally{gate.current=false;setBusy(false);}
 };
 const send=async(entry:PendingEntry)=>{
  const ok=await run(()=>h.add(entry.beverage,entry.ml,entry.label,entry.request),"Hidratação registrada.");
  if(ok){setUncertain(null);setChecked(false);setCustom("");}
  else{setUncertain(entry);setChecked(false);}
 };
 const add=(ml:number,label:string|null)=>{
  if(!canAdd||gate.current||!validVolume(ml)||date!==hydrationToday())return;
  void send({beverage,ml,label,request:crypto.randomUUID()});
 };
 const review=async()=>{
  await run(async()=>{
   const result=await h.reload();
   if(uncertain){
    const match=result.entries.find(r=>r.id===uncertain.request);
    if(match){if(match.beverage!==uncertain.beverage||match.volume_ml!==uncertain.ml||match.container_label!==uncertain.label||match.voided_at)throw Error("Registro divergente; não repita a operação.");setUncertain(null);setCustom("");}
    else setChecked(true);
   }
  },"Registros conferidos.");
 };
 const openSettings=()=>{setGoal(goalMl===null?"":String(goalMl));setFavorites((h.prefs?.favorites??[]).map(f=>({...f})));setFavName("");setFavMl("");setEditIndex(null);setSettings(true);};
 const addFavorite=()=>{
  const ml=Number(favMl),label=favName.trim();
  if(!label||label.length>40||!validVolume(ml)||(editIndex===null&&favorites.length>=8))return;
  setFavorites(list=>editIndex===null?[...list,{label,ml}]:list.map((f,i)=>i===editIndex?{label,ml}:f));
  setFavName("");setFavMl("");setEditIndex(null);
 };
 return <div className="space-y-3" data-testid="d01-hydration">
  <Card className="border-sky-500/30">
   <CardHeader className="px-3 pb-2 pt-3"><div className="flex flex-wrap items-center justify-between gap-2"><CardTitle className="flex items-center gap-2 text-lg"><Droplets className="h-5 w-5 text-sky-500" aria-hidden="true"/>Hidratação</CardTitle><Button variant="ghost" className="min-h-11" disabled={blocked} onClick={openSettings}><Settings2 className="mr-2 h-4 w-4"/>Preferências</Button></div></CardHeader>
   <CardContent className="space-y-3 px-3 pb-3">
    <div className="flex items-end gap-2"><div className="min-w-0 flex-1"><Label htmlFor="hydration-date">Data dos registros</Label><Input id="hydration-date" type="date" max={today} value={date} disabled={busy||h.saving||!!uncertain} onChange={e=>{if(e.target.value&&e.target.value<=today)onDate(e.target.value)}}/></div>{date!==today?<Button variant="outline" className="min-h-11" disabled={busy||h.saving||!!uncertain} onClick={()=>onDate(today)}>Hoje</Button>:null}</div>
    <div className="grid grid-cols-2 gap-2">
     <div className="rounded-lg bg-sky-500/10 p-3"><p className="text-xs text-muted-foreground">Água (com ou sem gás)</p><p data-testid="hydration-water" className="text-2xl font-semibold tabular-nums">{ready?volumeLabel(totals.water):"—"}</p></div>
     <div className="rounded-lg bg-muted/50 p-3"><p className="text-xs text-muted-foreground">Total de líquidos</p><p data-testid="hydration-total" className="text-2xl font-semibold tabular-nums">{ready?volumeLabel(totals.liquids):"—"}</p></div>
    </div>
    {ready&&goalMl!==null?<div className="space-y-1"><p className="text-sm">Meta pessoal atual de água: {volumeLabel(goalMl)} · {Math.round(totals.water/goalMl*100)}%</p><div role="progressbar" aria-label="Progresso da meta de água" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100,Math.round(totals.water/goalMl*100))} className="h-2 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-sky-500" style={{width:Math.min(100,totals.water/goalMl*100)+"%"}}/></div></div>:ready?<p className="text-xs text-muted-foreground">Sem meta definida. O registro funciona normalmente.</p>:null}
    <p className="text-xs text-muted-foreground">Volumes declarados de bebidas; não representam água corporal ou necessidade hídrica. Não somamos esses registros às calorias do diário alimentar.</p>
   </CardContent>
  </Card>
  {h.loading?<p role="status" className="text-sm text-muted-foreground">Atualizando hidratação…</p>:null}
  {h.error?<p role="alert" className="text-sm text-destructive">{h.error}</p>:null}
  {error?<p role="alert" className="rounded-lg border border-destructive/40 p-3 text-sm text-destructive">{error}</p>:null}
  {feedback?<p role="status" className="text-sm text-muted-foreground">{feedback}</p>:null}
  {h.error||uncertain||error?<Button variant="outline" className="min-h-11 w-full" disabled={busy||h.saving||h.loading} onClick={()=>void review()}><RefreshCw className="mr-2 h-4 w-4"/>Conferir registros</Button>:null}
  {uncertain?<div className="space-y-2 rounded-lg border p-3"><p className="text-sm">A gravação de {volumeLabel(uncertain.ml)} não foi confirmada. Confira antes de repetir.</p>{checked?<Button variant="outline" disabled={busy||h.saving||!ready||date!==today} onClick={()=>void send(uncertain)}>Tentar a mesma gravação</Button>:null}</div>:null}
  {date===today?<Card><CardHeader className="px-3 pb-2 pt-3"><CardTitle className="text-base">O que você bebeu?</CardTitle></CardHeader><CardContent className="space-y-3 px-3 pb-3">
   <div role="group" aria-label="Tipo de bebida" className="flex flex-wrap gap-2">{Object.entries(beverageLabels).map(([value,label])=><Button key={value} variant={beverage===value?"default":"outline"} aria-pressed={beverage===value} className="min-h-11 px-3" disabled={blocked} onClick={()=>setBeverage(value as Beverage)}>{label}</Button>)}</div>
   <p className="text-sm font-medium">Registrar quantidade consumida</p>
   <div className="grid grid-cols-2 gap-2 min-[400px]:grid-cols-3">{[...(h.prefs?.favorites??[]),...defaultContainers].map((c,i)=><Button key={i+":"+c.label+":"+c.ml} variant="outline" aria-label={c.label+" "+volumeLabel(c.ml)} className="flex h-auto min-h-[84px] flex-col gap-1 whitespace-normal px-2 py-3" disabled={!canAdd} onClick={()=>add(c.ml,c.label)}>{c.ml<=300?<GlassWater className="h-6 w-6 text-sky-500" aria-hidden="true"/>:<svg viewBox="0 0 24 24" className="h-6 w-6 text-sky-500" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M10 3h4v4l3 4v9a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1v-9l3-4zM10 3V2h4v1M7 13h10"/></svg>}<span className="text-xs text-muted-foreground">{c.label}</span><strong className="text-sm">{volumeLabel(c.ml)}</strong></Button>)}</div>
   <div className="flex items-end gap-2"><div className="min-w-0 flex-1"><Label htmlFor="hydration-custom">Outra quantidade (ml)</Label><Input id="hydration-custom" inputMode="numeric" type="number" min={1} max={10000} step={1} value={custom} disabled={blocked} onChange={e=>setCustom(e.target.value)} placeholder="Ex.: 350"/></div><Button className="min-h-11" disabled={!canAdd||!validVolume(Number(custom))} onClick={()=>add(Number(custom),null)}><Plus className="mr-1 h-4 w-4"/>Registrar</Button></div>
   <p className="text-xs text-muted-foreground">Toque apenas no volume que realmente bebeu. Se bebeu parte do recipiente, use a quantidade personalizada.</p>
  </CardContent></Card>:<p className="text-sm text-muted-foreground">Consulta de dia anterior. Para registrar agora, selecione Hoje.</p>}
  <Card><CardHeader className="px-3 pb-2 pt-3"><CardTitle className="text-base">Histórico de líquidos</CardTitle></CardHeader><CardContent className="space-y-2 px-3 pb-3">
    {ready&&active.length===0?<p className="text-sm text-muted-foreground">Nenhum líquido registrado nesta data.</p>:null}
    {ready?active.map(r=><div className="rounded-lg border p-3" key={r.id}><div className="flex items-center gap-2"><Droplets className="h-5 w-5 text-sky-500" aria-hidden="true"/><div className="min-w-0 flex-1"><p className="text-sm font-medium">{beverageLabels[r.beverage]} · {volumeLabel(r.volume_ml)}</p><p className="text-xs text-muted-foreground">{r.container_label??"Volume personalizado"} · Registrado às {new Date(r.created_at).toLocaleTimeString("pt-BR",{hour:"2-digit",minute:"2-digit"})}</p></div><Button size="icon" variant="ghost" className="h-11 w-11" aria-label={"Anular "+beverageLabels[r.beverage]+" "+volumeLabel(r.volume_ml)} disabled={blocked} onClick={()=>setVoidId(r.id)}><Trash2 className="h-4 w-4"/></Button></div>{voidId===r.id?<div className="space-y-2 pt-2"><p className="text-sm">Anular este registro? O histórico de correção será preservado.</p><div className="grid grid-cols-2 gap-2"><Button variant="outline" onClick={()=>setVoidId(null)}>Voltar</Button><Button variant="destructive" disabled={blocked} onClick={()=>void run(()=>h.voidEntry(r.id),"Registro anulado.").then(ok=>{if(ok)setVoidId(null)})}>Confirmar anulação</Button></div></div>:null}</div>):null}
    {ready&&h.entries.some(r=>r.voided_at)?<details><summary className="cursor-pointer py-2 text-sm text-muted-foreground">Registros anulados</summary>{h.entries.filter(r=>r.voided_at).map(r=><p key={r.id} className="text-xs line-through text-muted-foreground">{beverageLabels[r.beverage]} · {volumeLabel(r.volume_ml)}</p>)}</details>:null}
  </CardContent></Card>
  {settings?<Card><CardHeader className="px-3 pb-2 pt-3"><CardTitle className="text-base">Preferências de hidratação</CardTitle></CardHeader><CardContent className="space-y-3 px-3 pb-3">
   <Label htmlFor="hydration-goal">Meta de água (ml), opcional</Label><Input id="hydration-goal" type="number" min={1} max={10000} value={goal} onChange={e=>setGoal(e.target.value)} disabled={blocked} placeholder="Sem meta"/>
   <p className="text-xs text-muted-foreground">Meta definida por você, não uma recomendação automática. Apague o campo para remover.</p>
   <p className="text-sm font-medium">Seus recipientes favoritos</p>
   {favorites.map((f,i)=><div key={i} className="flex items-center gap-2 rounded border p-2"><span className="min-w-0 flex-1 break-words text-sm">{f.label} · {volumeLabel(f.ml)}</span><Button size="sm" variant="outline" disabled={blocked} onClick={()=>{setEditIndex(i);setFavName(f.label);setFavMl(String(f.ml))}}>Editar</Button><Button size="icon" variant="ghost" aria-label={"Remover "+f.label} disabled={blocked} onClick={()=>{setFavorites(list=>list.filter((_,j)=>i!==j));setEditIndex(null);setFavName("");setFavMl("")}}><Trash2 className="h-4 w-4"/></Button></div>)}
   <Label htmlFor="hydration-fav-name">Nome do recipiente</Label><Input id="hydration-fav-name" maxLength={40} value={favName} disabled={blocked} onChange={e=>setFavName(e.target.value)} placeholder="Minha garrafa"/>
   <Label htmlFor="hydration-fav-ml">Capacidade (ml)</Label><Input id="hydration-fav-ml" type="number" min={1} max={10000} value={favMl} disabled={blocked} onChange={e=>setFavMl(e.target.value)}/>
   <Button variant="outline" className="min-h-11 w-full" disabled={blocked||!favName.trim()||!validVolume(Number(favMl))||(editIndex===null&&favorites.length>=8)} onClick={addFavorite}>{editIndex===null?"Adicionar favorito":"Atualizar favorito"}</Button>
   <div className="grid grid-cols-2 gap-2"><Button variant="outline" disabled={busy||h.saving} onClick={()=>setSettings(false)}>Fechar</Button><Button disabled={blocked||(goal!==""&&!validVolume(Number(goal)))||!!favName.trim()||!!favMl} onClick={()=>void run(()=>h.savePreferences(goal===""?null:Number(goal),favorites),"Preferências salvas.").then(ok=>{if(ok)setSettings(false)})}>Salvar preferências</Button></div>
  </CardContent></Card>:null}
 </div>;
}
