import {useEffect,useRef,useState} from 'react';
import {supabase} from '@/integrations/supabase/client';
import {Button} from '@/components/ui/button';
import {classifyPersonalEntry} from '@/lib/financial/personalClassification';
import type {PersonalCategory} from '@/lib/financial/personalCatalogApi';
export function PersonalEntryCategory({contextId,entryId,current,type,categories,disabled,onChanged}:{contextId:string;entryId:string;current:string|null;type:'pagar'|'receber';categories:readonly PersonalCategory[];disabled:boolean;onChanged:()=>void}){
 const [selected,setSelected]=useState(current??''),[busy,setBusy]=useState(false),[notice,setNotice]=useState('');
 const running=useRef(false),epoch=useRef(0);
 useEffect(()=>{setSelected(current??'');setNotice('');},[current]);
 useEffect(()=>{const {data:{subscription}}=supabase.auth.onAuthStateChange(event=>{if(['SIGNED_OUT','SIGNED_IN','USER_UPDATED'].includes(event)){epoch.current++;setSelected(current??'');setNotice('Sessão alterada. Consulte novamente.');setBusy(false);}});return()=>{epoch.current++;subscription.unsubscribe();};},[current]);
 const valid=categories.filter(c=>c.is_active&&(c.type===type||c.type==='ambos'));
 const chosen=selected||null;
 async function save(){
  if(running.current||disabled||chosen===current||(chosen&&!valid.some(c=>c.id===chosen)))return;
  const token=epoch.current;running.current=true;setBusy(true);setNotice('');
  try{
   const db=supabase as any;
   await classifyPersonalEntry(db,contextId,entryId,current,chosen);
   const read=await db.from('financial_entries').select('id,context_id,category_id').eq('context_id',contextId).eq('id',entryId).maybeSingle();
   if(read.error||read.data?.id!==entryId||read.data?.context_id!==contextId||read.data?.category_id!==chosen)throw Error('Classificação não confirmada.');
   if(token===epoch.current)onChanged();
  }catch(e){if(token===epoch.current){const code=(e as {code?:string})?.code;setNotice(code==='40001'?'Categoria alterada. Atualize a lista.':code==='23514'?'Lançamento composto protegido.':code==='42501'?'Classificação não autorizada ou categoria incompatível.':'Resultado não confirmado. Consulte novamente antes de repetir.');}}
  finally{running.current=false;if(token===epoch.current)setBusy(false);}
 }
 return <div className="mt-2 space-y-1">
  <div className="flex flex-wrap items-center gap-1">
   <select aria-label="Categoria do lançamento" className="max-w-full rounded-md border bg-background p-1 text-xs" disabled={disabled||busy} value={selected} onChange={e=>setSelected(e.target.value)}>
    <option value="">Sem categoria</option>
    {current&&!valid.some(c=>c.id===current)&&<option value={current} disabled>{categories.find(c=>c.id===current)?.name??'Categoria atual indisponível'}</option>}
    {valid.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}
   </select>
   <Button type="button" size="sm" variant="outline" disabled={disabled||busy||chosen===current} onClick={save}>{busy?'Salvando…':'Salvar categoria'}</Button>
  </div>
  {notice&&<p role="alert" className="text-xs text-destructive">{notice}</p>}
 </div>;
}
