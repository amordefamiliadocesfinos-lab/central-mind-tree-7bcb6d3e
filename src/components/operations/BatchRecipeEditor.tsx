import {useEffect,useState} from 'react';
import {supabase} from '@/integrations/supabase/client';
import {toast} from 'sonner';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import type {RecipeItemEvidence} from '@/lib/economic-engine/recipeReadiness';

type Recipe={id:string;output_product_id:string;updated_at:string;batch_output_qty:number|null;batch_output_unit:string;reference_yield_basis:string|null};
type Row={id:string|null;product_id:string|null;variant_id:string|null;quantity:string;unit:string;label:string};
type Option={product_id:string;variant_id:string|null;name:string;unit:string};
const idKey=(product:string|null,variant:string|null)=>product?product+':'+(variant??''):'';
const toNumber=(s:string)=>Number(s.replace(',','.'));
const db=supabase as any;
async function allCatalog(table:string,columns:string){
 const all:any[]=[];
 for(let from=0;;from+=500){
  const {data,error}=await db.from(table).select(columns).eq('is_active',true).order('id').range(from,from+499);
  if(error)throw Error('Não foi possível carregar os insumos.');
  all.push(...(data??[])); if((data??[]).length<500)return all;
 }
}
export function BatchRecipeEditor({recipe,items,onSaved,onCancel}:{recipe:Recipe;items:RecipeItemEvidence[];onSaved:()=>void;onCancel:()=>void}){
 const [rows,setRows]=useState<Row[]>(()=>items.map(i=>({id:i.id,product_id:i.component_product_id,variant_id:i.component_variant_id,quantity:i.qty==null?'':String(i.qty),unit:i.unit??'',label:i.component_label})));
 const [yieldValue,setYieldValue]=useState(recipe.batch_output_qty==null?'':String(recipe.batch_output_qty));
 const [basis,setBasis]=useState(recipe.reference_yield_basis==='measured'?'measured':'estimated');
 const [options,setOptions]=useState<Option[]>([]),[search,setSearch]=useState(''),[saving,setSaving]=useState(false),[error,setError]=useState(''),[loading,setLoading]=useState(true);
 useEffect(()=>{let active=true;Promise.all([allCatalog('products','id,name,unit,variation_mode,deleted_at'),allCatalog('product_variants','id,product_id,variant_name,unit')])
 .then(([products,variants])=>{if(!active)return;setOptions(products.filter(p=>p.id!==recipe.output_product_id&&!p.deleted_at).flatMap(p=>p.variation_mode==='variacoes_fisicas'?variants.filter(v=>v.product_id===p.id).map(v=>({product_id:p.id,variant_id:v.id,name:p.name+' · '+v.variant_name,unit:v.unit??p.unit})):p.variation_mode==='sem_variacao'?[{product_id:p.id,variant_id:null,name:p.name,unit:p.unit}]:[]));})
 .catch(()=>{if(active)setError('Não foi possível carregar o cadastro de ingredientes.');}).finally(()=>{if(active)setLoading(false);});return()=>{active=false;};},[recipe.output_product_id]);
 const update=(index:number,patch:Partial<Row>)=>setRows(old=>old.map((r,i)=>i===index?{...r,...patch}:r));
 const selectedYield=yieldValue.trim()?toNumber(yieldValue):null;
 const valid=rows.length>0&&rows.every(r=>r.quantity.trim()!==''&&Number.isFinite(toNumber(r.quantity))&&toNumber(r.quantity)>=0&&r.unit.trim()&&Boolean(r.product_id||r.id))&&rows.some(r=>toNumber(r.quantity)>0)&&(selectedYield===null||(Number.isFinite(selectedYield)&&selectedYield>0));
 const save=async()=>{if(!valid||saving)return;setSaving(true);setError('');try{
 const {data,error}=await db.rpc('ope_save_batch_recipe',{p_recipe_id:recipe.id,p_expected_updated_at:recipe.updated_at,p_reference_yield:selectedYield,p_reference_basis:selectedYield===null?null:basis,p_items:rows.map(r=>({id:r.id,product_id:r.product_id,variant_id:r.variant_id,quantity:toNumber(r.quantity),unit:r.unit.trim()}))});
 if(error||!data?.success)throw Error(error?.message??'Não foi possível salvar.');
 toast.success('Receita vigente atualizada.');onSaved();
 }catch(e){setError(e instanceof Error?e.message:'Não foi possível salvar a receita.');}finally{setSaving(false);}};
 return <section className="rounded-xl border p-3 space-y-3 text-sm"><h4 className="font-semibold">Editar receita vigente</h4><p className="text-xs text-muted-foreground">A alteração valerá nas próximas fabricações. Os registros anteriores não mudam. Famílias de insumos continuam sendo selecionadas pelo saldo automaticamente.</p>
 <label className="block">Rendimento de referência ({recipe.batch_output_unit})<Input inputMode="decimal" value={yieldValue} onChange={e=>setYieldValue(e.target.value)} placeholder="Automático: referência da receita"/></label>
 {yieldValue.trim()&&<label className="block">Origem da referência<select className="block w-full border rounded p-2" value={basis} onChange={e=>setBasis(e.target.value)}><option value="estimated">Estimativa ajustável</option><option value="measured">Rendimento medido informado</option></select></label>}
 <p className="text-xs">Campo vazio usa último lote medido elegível ou massa teórica quando compatível. A quantidade proporcional continua identificada como referência, sem inventar pesagem.</p>
 {loading?<p role="status">Carregando insumos…</p>:<Input placeholder="Pesquisar ingredientes" value={search} onChange={e=>setSearch(e.target.value)}/>}
 {rows.map((r,i)=><div key={i} className="rounded border p-2 space-y-2"><label className="block">Ingrediente<select aria-label={'Ingrediente '+(i+1)} className="w-full border rounded bg-background p-2" value={idKey(r.product_id,r.variant_id)} onChange={e=>{const o=options.find(x=>idKey(x.product_id,x.variant_id)===e.target.value);if(o)update(i,{product_id:o.product_id,variant_id:o.variant_id,unit:o.unit,label:o.name});}}>
 <option value={idKey(r.product_id,r.variant_id)}>{r.label||'Selecione um ingrediente'}{!r.product_id?' (pendente)':''}</option>{options.filter(x=>idKey(x.product_id,x.variant_id)!==idKey(r.product_id,r.variant_id)&&(!search.trim()||x.name.toLocaleLowerCase('pt-BR').includes(search.trim().toLocaleLowerCase('pt-BR')))).map(x=><option key={idKey(x.product_id,x.variant_id)} value={idKey(x.product_id,x.variant_id)}>{x.name} ({x.unit})</option>)}</select></label>
 <div className="flex gap-2"><label className="flex-1">Quantidade<Input value={r.quantity} inputMode="decimal" onChange={e=>update(i,{quantity:e.target.value})}/></label><label className="w-24">Unidade<Input value={r.unit} onChange={e=>update(i,{unit:e.target.value})}/></label></div>
 <Button variant="ghost" size="sm" onClick={()=>setRows(old=>old.filter((_,j)=>j!==i))}>Remover ingrediente</Button></div>)}
 {error&&<p role="alert" className="text-destructive">{error}</p>}
 <div className="flex flex-wrap gap-2"><Button variant="outline" onClick={()=>setRows(old=>[...old,{id:null,product_id:null,variant_id:null,quantity:'',unit:'',label:''}])}>Adicionar ingrediente</Button><Button disabled={!valid||loading||saving} onClick={()=>void save()}>{saving?'Salvando…':'Salvar receita vigente'}</Button><Button variant="ghost" disabled={saving} onClick={onCancel}>Cancelar</Button></div>
 </section>;
}
