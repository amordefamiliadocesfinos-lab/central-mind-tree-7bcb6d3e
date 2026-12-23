import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';

type Pending = { id:string; product_id:string|null; variant_id:string|null; expected_quantity:number|string|null; unit:string|null; product?:{name:string}|null; variant?:{variant_name:string}|null };
type Choice = { key:string; product_id:string; variant_id:string|null; label:string };

export function PendingMaterialCorrectionDialog({item,onClose,onSaved}:{item:Pending;onClose:()=>void;onSaved:()=>void}) {
 const [choices,setChoices]=useState<Choice[]>([]);
 const [target,setTarget]=useState('');
 const [query,setQuery]=useState('');
 const [quantity,setQuantity]=useState(String(item.expected_quantity??''));
 const [reason,setReason]=useState('');
 const [loading,setLoading]=useState(true);
 const [saving,setSaving]=useState(false);
 const [error,setError]=useState('');
 const attempt=useRef<{fingerprint:string;key:string}|null>(null);
 useEffect(()=>{
  let active=true;
  void (async()=>{
   const source=await supabase.from('products').select('category').eq('id',item.product_id!).single();
   if(source.error||!source.data?.category)throw Error(source.error?.message||'Categoria do material original indisponível.');
   const q=await supabase.from('products').select('id,name,unit,variation_mode,variants:product_variants(id,variant_name,unit,is_active)').eq('category',source.data.category).eq('is_active',true).is('deleted_at',null).order('name');
   if(q.error)throw q.error;
   const next:Choice[]=(q.data??[]).flatMap(p=>{
    if(p.variation_mode==='sem_variacao'&&p.unit===item.unit)return [{key:p.id,product_id:p.id,variant_id:null,label:p.name}];
    if(p.variation_mode==='variacoes_fisicas')return (p.variants??[]).filter(v=>v.is_active&&(v.unit??p.unit)===item.unit).map(v=>({key:v.id,product_id:p.id,variant_id:v.id,label:p.name+' · '+v.variant_name}));
    return [];
   });
   if(active){setChoices(next);setTarget(item.variant_id??item.product_id??'');setLoading(false);}
  })().catch(e=>{if(active){setError(e?.message??'Falha na consulta de materiais.');setLoading(false);}});
  return ()=>{active=false;};
 },[item]);
 const save=async()=>{
  if(saving)return;
  const chosen=choices.find(c=>c.key===target), amount=Number(quantity);
  if(!chosen||!Number.isFinite(amount)||amount<=0||!reason.trim()){setError('Escolha o material, confirme a quantidade real e informe o motivo.');return;}
  const args={p_incident_id:item.id,p_previous_product_id:item.product_id,p_previous_variant_id:item.variant_id,p_previous_quantity:Number(item.expected_quantity),
    p_product_id:chosen.product_id,p_variant_id:chosen.variant_id,p_quantity:amount,p_reason:reason.trim()};
  const fingerprint=JSON.stringify(args);
  if(attempt.current&&attempt.current.fingerprint!==fingerprint){setError('Resultado anterior não confirmado. Feche e atualize a ocorrência antes de modificar; não repita a ação às cegas.');return;}
  if(!attempt.current)attempt.current={fingerprint,key:crypto.randomUUID()};
  setSaving(true);setError('');
  try{
   const {data,error}=await (supabase as any).rpc('correct_pending_production_material',{...args,p_request_key:attempt.current.key});
   if(error||!data)throw error??Error('Correção não confirmada.');
   toast.success('Material pendente corrigido. Nenhuma baixa foi realizada.');onSaved();
  }catch(e:any){setError(e?.message??'Falha na correção. Confira a ocorrência antes de repetir.');}
  finally{setSaving(false);}
 };
 return <Dialog open onOpenChange={open=>{if(!open&&!saving)onClose();}}><DialogContent>
  <DialogHeader><DialogTitle>Corrigir consumo pendente</DialogTitle></DialogHeader>
  <div className="space-y-3 text-sm">
   <p>Corrija somente o material ainda sem baixa. A produção, os materiais já baixados e a receita padrão não serão modificados.</p>
   <p><strong>Original:</strong> {item.product?.name??'Material'} {item.variant?.variant_name??''} · {item.expected_quantity} {item.unit}</p>
   {loading?<p>Consultando materiais compatíveis…</p>:<>
    <Label>Material efetivamente utilizado</Label>
    <Input placeholder="Pesquisar matéria-prima" value={query} onChange={e=>setQuery(e.target.value)} disabled={saving}/>
    <select aria-label="Material efetivo" className="w-full rounded border p-2 bg-background" value={target} onChange={e=>setTarget(e.target.value)} disabled={saving}>
     <option value="">Selecione</option>{choices.filter(c=>c.key===target||c.label.toLocaleLowerCase('pt-BR').includes(query.toLocaleLowerCase('pt-BR'))).map(c=><option key={c.key} value={c.key}>{c.label}</option>)}
    </select>
    <Label>Quantidade efetiva ({item.unit})</Label><Input type="number" min={0} step="any" value={quantity} onChange={e=>setQuantity(e.target.value)} disabled={saving}/>
    <Label>Motivo e evidência da correção</Label><Textarea value={reason} maxLength={1000} onChange={e=>setReason(e.target.value)} disabled={saving} placeholder="Ex.: marca efetivamente utilizada, quantidade conferida pelo gestor"/>
    <p className="text-muted-foreground">Salvar não altera estoque. Depois confira o saldo de origem e use Tentar regularizar na ocorrência.</p>
    <Button className="w-full" disabled={saving||!target||!reason.trim()} onClick={()=>void save()}>{saving?'Salvando…':'Confirmar material pendente corrigido'}</Button>
   </>}
   {error&&<p role="alert" className="text-destructive">{error}</p>}
  </div></DialogContent></Dialog>;
}
