import { useCallback, useEffect, useRef, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ArrowRight, Copy, RefreshCw } from "lucide-react";
const db=supabase as unknown as SupabaseClient;
type Front={id:string;code:string;title:string;parent_id:string|null;kind:string;status:string};
type Request={id:string;source_front_id:string;target_front_id:string;title:string;instruction:string;expected_result:string;priority:string;source_reference:string;requested_at:string;registration_origin:string;rejected_at:string|null;rejection_reason:string};
type Order={id:string;collaboration_id:string|null;module_id:string;workstream_id:string;status:string;issued_by:string;title:string;instruction:string;expected_result:string;priority:string;result:string;evidence:string;residual:string;cancel_reason:string;terminal_at:string|null;terminal_origin:string|null;return_request:string|null};
type Data={uid:string;fronts:Front[];requests:Request[];orders:Order[]};
const stateLabel:Record<string,string>={disponibilizada:"Aguardando destinatário",entregue:"Retorno entregue",bloqueada:"Retorno bloqueado",cancelada:"Ordem cancelada"};
function Field({label,value}:{label:string;value:string}){return <div><p className="text-xs font-medium text-slate-500">{label}</p><p className="whitespace-pre-wrap break-words text-sm">{value||"Não registrado"}</p></div>;}
export default function NucleoCollaborationCenter({uid}:{uid:string}){
 const [data,setData]=useState<Data|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState(""),[notice,setNotice]=useState(""),[selected,setSelected]=useState(""),[reason,setReason]=useState(""),[busy,setBusy]=useState(false);
 const live=useRef<string|null>(uid),seq=useRef(0),writing=useRef(false);live.current=uid;
 const refresh=useCallback(async()=>{const turn=++seq.current;setLoading(true);setError("");try{
 const cap=await db.from("app_admin_capabilities").select("id").eq("auth_user_id",uid).eq("capability","nucleo_manage").eq("active",true).is("revoked_at",null).limit(1);
 if(cap.error||!cap.data?.length)throw Error("Acesso à colaboração não autorizado ou não verificável.");
 const [f,r,o]=await Promise.all([db.from("nucleo_development_workstreams").select("id,code,title,parent_id,kind,status").limit(1000),db.from("nucleo_collaboration_requests").select("*").order("requested_at",{ascending:false}).limit(500),db.from("nucleo_coordination_orders").select("*").limit(500)]);
 if(f.error||r.error||o.error||f.data?.length===1000||r.data?.length===500||o.data?.length===500)throw Error("Consulta incompleta das fontes oficiais.");
 if(seq.current===turn&&live.current===uid)setData({uid,fronts:(f.data||[]) as Front[],requests:(r.data||[]) as Request[],orders:(o.data||[]) as Order[]});
 }catch(e){if(seq.current===turn&&live.current===uid){setData(null);setError(e instanceof Error?e.message:"Falha de consulta.");}}finally{if(seq.current===turn&&live.current===uid)setLoading(false);}},[uid]);
 useEffect(()=>{live.current=uid;setData(null);setSelected("");setReason("");setNotice("");void refresh();return()=>{seq.current++;live.current=null;};},[refresh,uid]);
 const snap=data?.uid===uid?data:null;
 const front=(id:string)=>snap?.fronts.find(f=>f.id===id);
 const linked=(id:string)=>snap?.orders.find(o=>o.collaboration_id===id);
 const status=(r:Request)=>r.rejected_at?"Recusada":linked(r.id)?stateLabel[linked(r.id)!.status]||"Estado não reconhecido":"Aguardando autorização";
 const item=snap?.requests.find(r=>r.id===selected);
 const order=item?linked(item.id):undefined;
 const target=item?front(item.target_front_id):undefined;
 const source=item?front(item.source_front_id):undefined;
 const canApprove=!!item&&!item.rejected_at&&!order&&!!target?.parent_id&&target.status!=="concluido"&&!!source&&source.status!=="concluido"&&!snap?.orders.some(o=>o.module_id===target.parent_id&&o.status==="disponibilizada");
 const write=async(fn:()=>Promise<void>)=>{if(writing.current||loading||!snap)return;writing.current=true;setBusy(true);setNotice("");try{await fn();}catch(e){if(live.current===uid)setNotice(e instanceof Error?e.message:"Operação não confirmada.");}finally{writing.current=false;if(live.current===uid)setBusy(false);}};
 const approve=()=>void write(async()=>{
 if(!item||!target?.parent_id||!canApprove)return;
 const row={id:item.id,collaboration_id:item.id,module_id:target.parent_id,workstream_id:item.target_front_id,title:item.title,instruction:item.instruction,expected_result:item.expected_result,priority:item.priority};
 const prior=await db.from("nucleo_coordination_orders").select("*").eq("id",item.id).maybeSingle();
 if(prior.error||live.current!==uid)throw Error("Não foi possível confirmar emissão anterior.");
 if(!prior.data){const ins=await db.from("nucleo_coordination_orders").insert(row);if(ins.error&&ins.error.code!=="23505")throw Error("Encaminhamento não confirmado: "+ins.error.message);}
 const check=await db.from("nucleo_coordination_orders").select("*").eq("id",item.id).maybeSingle();
 if(check.error||!check.data||Object.entries(row).some(([k,v])=>check.data[k]!==v))throw Error("Encaminhamento não confirmado. Atualize a consulta.");
 if(live.current===uid){setNotice("Encaminhamento confirmado. Acione a frente destinatária manualmente.");await refresh();}
 });
 const reject=()=>void write(async()=>{if(!item||order||item.rejected_at||!reason.trim())return;
 const q=await db.from("nucleo_collaboration_requests").update({rejection_reason:reason.trim()}).eq("id",item.id).is("rejected_at",null).select("id,rejected_at,rejected_by,rejection_reason").maybeSingle();
 if(q.error||!q.data?.rejected_at||q.data.rejected_by!==uid||q.data.rejection_reason!==reason.trim())throw Error("Recusa não confirmada. Atualize.");
 if(live.current===uid){setNotice("Recusa registrada.");setReason("");await refresh();}
 });
 const copy=async(value:string)=>{try{await navigator.clipboard.writeText(value);setNotice("Comando copiado.");}catch{setNotice("Copie o texto exibido.");}};
 return <div className="space-y-3 rounded-xl border p-4">
 <div className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="text-lg font-semibold">Colaborações entre especialistas</h3><p className="text-sm text-slate-600">Solicitações não são ordens. Só o gestor autorizado encaminha; execução consultiva e manual.</p></div><Button variant="outline" onClick={()=>void refresh()} disabled={loading||busy}><RefreshCw className="mr-2 h-4 w-4"/>Atualizar colaborações</Button></div>
 {notice&&<p role="status" className="rounded-lg border p-2 text-sm">{notice}</p>}{loading&&<p role="status">Consultando Core…</p>}{error&&<p role="alert" className="text-sm text-red-800">{error}</p>}
 {snap&&!loading&&<>{item?<article className="space-y-3">
 <Button variant="ghost" onClick={()=>{setSelected("");setReason("");}} disabled={busy}>Voltar às solicitações</Button>
 <h4 className="font-semibold">{item.title}</h4><p className="flex flex-wrap items-center gap-2 text-sm">{source?.code||"Origem não localizada"}<ArrowRight className="h-4 w-4"/>{target?.code||"Destino não localizado"} · {status(item)}</p>
 <p className="break-all text-xs text-slate-500">{item.id} · {new Date(item.requested_at).toLocaleString("pt-BR")} · prioridade {item.priority} · origem administrativa, papel funcional declarado</p>
 <Field label="Solicitação e limites" value={item.instruction}/><Field label="Resultado esperado" value={item.expected_result}/><Field label="Fonte de contexto (não é autorização de execução)" value={item.source_reference}/>
 {item.rejected_at?<Field label="Motivo da recusa" value={item.rejection_reason}/>:order?<div className="space-y-3 rounded-lg border p-3">
 <p className="text-sm font-medium">Ordem vinculada: {order.id} · {stateLabel[order.status]}</p>
 {order.status==="disponibilizada"?<><p className="text-sm">EXECUTE A PRÓXIMA ORDEM DO NÚCLEO — {target?.code}.</p><Button variant="outline" disabled={!target} onClick={()=>void copy("EXECUTE A PRÓXIMA ORDEM DO NÚCLEO — "+target?.code+".")}><Copy className="mr-2 h-4 w-4"/>Copiar acionamento</Button><p className="text-xs text-slate-500">Cancelamento permanece na área Ordens.</p></>:order.status==="cancelada"?<Field label="Motivo de cancelamento" value={order.cancel_reason}/>:<><Field label="Retorno do destinatário" value={order.result}/><Field label="Evidências" value={order.evidence}/><Field label="Diferença residual" value={order.residual}/><p className="break-all text-xs text-slate-500">Origem {order.terminal_origin} · request {order.return_request}</p><p className="text-sm">RECUPERE OS RETORNOS DE COLABORAÇÃO DO NÚCLEO — {source?.code}.</p><Button variant="outline" disabled={!source} onClick={()=>void copy("RECUPERE OS RETORNOS DE COLABORAÇÃO DO NÚCLEO — "+source?.code+".")}><Copy className="mr-2 h-4 w-4"/>Copiar retorno ao solicitante</Button></>}
 </div>:<div className="space-y-2 rounded-lg bg-blue-50 p-3"><p className="text-sm">Ao autorizar, uma ordem consultiva CO05 será criada com os mesmos limites. Nenhuma execução automática.</p><Button onClick={approve} disabled={busy||!canApprove}>Autorizar e encaminhar</Button>{!canApprove&&<p className="text-xs text-amber-900">Destino ocupado ou frente indisponível. Confira antes de encaminhar.</p>}<label className="block text-sm">Motivo da recusa<Input value={reason} onChange={e=>setReason(e.target.value)} maxLength={2000} disabled={busy}/></label><Button variant="outline" onClick={reject} disabled={busy||!reason.trim()}>Recusar solicitação</Button></div>}
 </article>:<><div className="grid grid-cols-2 gap-2"><div className="rounded-lg border bg-blue-50 p-3"><p className="text-xl font-semibold">{snap.requests.filter(r=>!r.rejected_at&&!linked(r.id)).length}</p><p className="text-xs">Aguardando autorização</p></div><div className="rounded-lg border bg-emerald-50 p-3"><p className="text-xl font-semibold">{snap.requests.filter(r=>linked(r.id)?.status==="entregue").length}</p><p className="text-xs">Retornos entregues</p></div></div>
 {!snap.requests.length&&<p className="text-sm text-slate-500">Nenhuma solicitação de colaboração registrada.</p>}
 {snap.requests.map(r=><button type="button" key={r.id} onClick={()=>{setSelected(r.id);setReason("");}} className="flex w-full flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-left hover:bg-slate-50"><div><p className="font-medium">{r.title}</p><p className="text-xs text-slate-500">{front(r.source_front_id)?.code} → {front(r.target_front_id)?.code}</p></div><span className="text-xs">{status(r)}</span></button>)}</>}
 </>}
 </div>;
}
