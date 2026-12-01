import {useCallback,useEffect,useRef,useState} from "react";
import type {SupabaseClient} from "@supabase/supabase-js";
import {supabase} from "@/integrations/supabase/client";
type LooseTable={Row:Record<string,unknown>;Insert:Record<string,unknown>;Update:Record<string,unknown>;Relationships:[]};
type LooseDatabase={public:{Tables:Record<string,LooseTable>;Views:Record<string,never>;Functions:Record<string,{Args:Record<string,unknown>;Returns:unknown}>;Enums:Record<string,never>;CompositeTypes:Record<string,never>}};
const db=supabase as unknown as SupabaseClient<LooseDatabase>;
export const beverageLabels={water:"Água",sparkling_water:"Água com gás",coffee:"Café",tea:"Chá",juice:"Suco",sports_drink:"Isotônico",milk:"Leite",other:"Outro"} as const;
export type Beverage=keyof typeof beverageLabels;
export type ContainerPreset={label:string;ml:number};
export type HydrationEntry={id:string;athlete_id:string;log_date:string;beverage:Beverage;volume_ml:number;container_label:string|null;created_at:string;voided_at:string|null};
export type HydrationPrefs={athlete_id:string;water_goal_ml:number|null;favorites:ContainerPreset[];updated_at:string};
export const defaultContainers:ContainerPreset[]=[{label:"Copo",ml:200},{label:"Copo grande",ml:300},{label:"Garrafa",ml:500},{label:"Squeeze",ml:750},{label:"Garrafa",ml:1000},{label:"Garrafa",ml:1500}];
export function hydrationToday(){const n=new Date();return new Date(n.getTime()-n.getTimezoneOffset()*60000).toISOString().slice(0,10);}
export function validVolume(n:number){return Number.isInteger(n)&&n>=1&&n<=10000;}
export function hydrationTotals(rows:HydrationEntry[]){return rows.filter(r=>!r.voided_at).reduce((a,r)=>({liquids:a.liquids+r.volume_ml,water:a.water+(r.beverage==="water"||r.beverage==="sparkling_water"?r.volume_ml:0)}),{liquids:0,water:0});}
type Snapshot={key:string;entries:HydrationEntry[];prefs:HydrationPrefs|null};
export function useHealthHydration(athleteId:string,date:string){
 const key=athleteId+":"+date;
 const [snapshot,setSnapshot]=useState<Snapshot|null>(null);
 const [loading,setLoading]=useState(true);
 const [error,setError]=useState("");
 const [saving,setSaving]=useState(false);
 const generation=useRef(0);
 const lock=useRef(false);
 const reload=useCallback(async()=>{
  const gen=++generation.current;
  setLoading(true);setError("");
  try{
   const [logs,prefs]=await Promise.all([
    db.from("health_d01_hydration_logs").select("*",{count:"exact"}).eq("athlete_id",athleteId).eq("log_date",date).order("created_at",{ascending:false}),
    db.from("health_d01_hydration_preferences").select("*").eq("athlete_id",athleteId).maybeSingle()
   ]);
   const rows=(logs.data??[]) as HydrationEntry[];const pref=prefs.data as HydrationPrefs|null;
   if(logs.error||prefs.error||logs.count!==rows.length||rows.some(r=>r.athlete_id!==athleteId||r.log_date!==date||!validVolume(r.volume_ml)||!(r.beverage in beverageLabels))||(pref&&(pref.athlete_id!==athleteId||!Array.isArray(pref.favorites)||pref.favorites.some(f=>typeof f.label!=="string"||!validVolume(f.ml)))))throw Error("Não foi possível conferir a hidratação.");
   if(gen!==generation.current)throw Error("Consulta substituída.");
   const next={key,entries:rows,prefs:pref};setSnapshot(next);return next;
  }catch(e){if(gen===generation.current)setError(e instanceof Error?e.message:"Falha ao consultar hidratação.");throw e;}
  finally{if(gen===generation.current)setLoading(false);}
 },[athleteId,date,key]);
 useEffect(()=>{void reload().catch(()=>{});return()=>{generation.current++;};},[reload]);
 const current=snapshot?.key===key?snapshot:null;
 const mutate=async(operation:()=>PromiseLike<{data?:unknown;error?:{message:string}|null}>,verify:(s:Snapshot)=>boolean)=>{
  if(lock.current||!current||loading||error)throw Error("Atualize os registros antes de continuar.");
  lock.current=true;setSaving(true);
  try{const result=await operation();if(result.error)throw Error(result.error.message);const next=await reload();if(!verify(next))throw Error("Gravação não confirmada. Confira os registros antes de repetir.");}
  finally{lock.current=false;setSaving(false);}
 };
 const add=async(beverage:Beverage,ml:number,container:string|null,request:string)=>{
  if(date!==hydrationToday()||!validVolume(ml)||!Object.prototype.hasOwnProperty.call(beverageLabels,beverage))throw Error("Confira a data e a quantidade.");
  await mutate(()=>db.rpc("health_d01_log_hydration",{p_athlete:athleteId,p_date:date,p_beverage:beverage,p_volume:ml,p_container:container,p_request:request}),s=>s.entries.some(r=>r.id===request&&r.beverage===beverage&&r.volume_ml===ml&&r.container_label===container&&!r.voided_at));
 };
 const voidEntry=async(id:string)=>{
  if(!current?.entries.some(r=>r.id===id&&!r.voided_at))throw Error("Registro indisponível.");
  await mutate(()=>db.rpc("health_d01_void_hydration",{p_athlete:athleteId,p_entry:id,p_date:date,p_reason:"Corrigido pelo usuário"}),s=>s.entries.some(r=>r.id===id&&!!r.voided_at));
 };
 const savePreferences=async(goal:number|null,favorites:ContainerPreset[])=>{
  if((goal!==null&&!validVolume(goal))||favorites.length>8||favorites.some(f=>!f.label.trim()||f.label.length>40||!validVolume(f.ml)))throw Error("Confira a meta e os recipientes.");
  await mutate(()=>db.rpc("health_d01_save_hydration_preferences",{p_athlete:athleteId,p_goal:goal,p_favorites:favorites,p_expected_at:current?.prefs?.updated_at??null}),s=>!!s.prefs&&s.prefs.water_goal_ml===goal&&s.prefs.favorites.length===favorites.length&&s.prefs.favorites.every((f,i)=>f.label===favorites[i].label&&f.ml===favorites[i].ml));
 };
 return {entries:current?.entries??[],prefs:current?.prefs??null,loading:loading||!current&&!error,error,saving,reload,add,voidEntry,savePreferences};
}
