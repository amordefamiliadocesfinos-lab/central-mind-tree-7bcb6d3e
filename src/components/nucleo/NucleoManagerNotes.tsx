import {useEffect,useState,useRef} from "react";
import type {SupabaseClient} from "@supabase/supabase-js";
import {supabase} from "@/integrations/supabase/client";
import {Button} from "@/components/ui/button";
import {Textarea} from "@/components/ui/textarea";
import type {DevelopmentWorkstream} from "@/lib/nucleo/development.types";
const db=supabase as unknown as SupabaseClient;
type Note={id:string;original_text:string;created_at:string;created_by:string};
export default function NucleoManagerNotes({uid,moduleId,fronts}:{uid:string;moduleId:string;fronts:readonly DevelopmentWorkstream[]}){
 const [notes,setNotes]=useState<Note[]>([]),[body,setBody]=useState(""),[scope,setScope]=useState(""),[error,setError]=useState(""),[ready,setReady]=useState(false),[busy,setBusy]=useState(false);
 const live=useRef(false),lock=useRef(false),request=useRef<string|null>(null);
 const load=async()=>{
 const q=await db.from("nucleo_manager_expectations").select("id,original_text,created_at,created_by").eq("module_id",moduleId).order("created_at",{ascending:false}).limit(1000);
 if(q.error||q.data?.length===1000)throw Error("Consulta incompleta ou indisponível. Atualize as observações.");
 if(live.current){setNotes((q.data||[]) as Note[]);setReady(true);}
 };
 useEffect(()=>{live.current=true;void load().catch(e=>{if(live.current)setError(e.message)});return()=>{live.current=false}},[uid,moduleId]);
 const save=async()=>{
 if(lock.current||!ready||body.trim().length<10||body.length>3500)return;
 const target=fronts.find(f=>f.id===scope);
 if(scope&&!target)return;
 lock.current=true;setBusy(true);setError("");
 try{
 const auth=await supabase.auth.getUser();if(auth.data.user?.id!==uid||!live.current)throw Error("Sessão alterada.");
 const id=request.current??crypto.randomUUID();request.current=id;
 const original_text="Observação consultiva do gestor — "+(target?target.code:"Módulo geral")+"\n\n"+body.trim();
 const row={id,module_id:moduleId,original_text,priority:"normal"};
 const old=await db.from("nucleo_manager_expectations").select("*").eq("id",id).maybeSingle();
 if(old.error||!live.current)throw Error("Não foi possível conferir o registro.");
 if(!old.data){const q=await db.from("nucleo_manager_expectations").insert(row);if(q.error&&q.error.code!=="23505")throw Error(q.error.message);}
 const chk=await db.from("nucleo_manager_expectations").select("*").eq("id",id).maybeSingle();
 if(chk.error||!chk.data||chk.data.created_by!==uid||Object.entries(row).some(([k,v])=>chk.data[k]!==v))throw Error("Registro não confirmado. Atualize antes de repetir.");
 request.current=null;if(live.current){setBody("");await load();}
 }catch(e){if(live.current)setError(e instanceof Error?e.message:"Falha de registro.");}finally{lock.current=false;if(live.current)setBusy(false);}
 };
 return <aside className="min-w-0 space-y-3 rounded-xl border bg-white p-4" aria-label="Observações do gestor">
 <h3 className="font-semibold">Observações do gestor</h3>
 <p className="text-sm text-slate-600">Ideias e ajustes para o especialista considerar no momento adequado. Não são ordens.</p>
 {error&&<p role="alert" className="text-sm text-red-700">{error}</p>}
 <label className="block text-sm">Sobre<select className="mt-1 w-full rounded border p-2" value={scope} disabled={busy||!!request.current} onChange={e=>setScope(e.target.value)}><option value="">Módulo geral</option>{fronts.map(f=><option key={f.id} value={f.id}>{f.code} — {f.title}</option>)}</select></label>
 <Textarea aria-label="Nova observação" rows={3} value={body} maxLength={3500} disabled={busy||!!request.current} onChange={e=>setBody(e.target.value)} placeholder="O que gostaria de melhorar?"/>
 <Button disabled={!ready||busy||body.trim().length<10} onClick={()=>void save()}>Registrar observação</Button>
 {!ready&&!error&&<p role="status">Consultando observações…</p>}
 {ready&&!notes.length&&<p className="text-sm text-slate-500">Nenhuma observação registrada.</p>}
 {notes.map(n=><details key={n.id} className="rounded border p-2"><summary className="cursor-pointer text-sm font-medium">{n.original_text.startsWith("Observação consultiva do gestor — ")?n.original_text.split("\n")[0].replace("Observação consultiva do gestor — ",""): "Expectativa registrada"} · {new Date(n.created_at).toLocaleDateString("pt-BR")}</summary><p className="mt-2 whitespace-pre-wrap break-words text-sm">{n.original_text}</p></details>)}
 </aside>;
}
