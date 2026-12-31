import { useEffect, useMemo, useRef, useState } from 'react';
import {useAuth} from '@/contexts/AuthContext';
import {BatchRecipeEditor} from './BatchRecipeEditor';
import { AlertTriangle, ArrowLeft, CheckCircle2, FlaskConical, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { notifyInventoryChanged } from '@/hooks/useInventorySync';
import { recipeReadiness, normalizedRecipeQuantity, type RecipeItemEvidence } from '@/lib/economic-engine/recipeReadiness';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

type Recipe = {
  id: string;
  code: string;
  name: string;
  output_product_id: string;
  output_variant_id: string | null;
  batch_output_qty: number | null;
  reference_yield_basis: string|null;
  updated_at: string;
  batch_output_unit: string;
  status: string;
  output_label: string;
};

type RecipeItem = RecipeItemEvidence;

type BatchResult = {
  success?: boolean;
  reason?: string;
  production_fact_id?: string;
  material_adjustment_required?: boolean;
  shortages?: unknown[];
  integrated_consumption_snapshot?: {intermediates:Array<{reason:string;componentName?:string;quantity?:number;readyQuantity?:number;outputQty?:number;unit?:string}>}|null;
  material_selection_snapshot?: Array<{group_id:string|null;selected_name:string;selected_variant_name?:string|null;quantity:number|string;unit:string;basis:string}> | null;
};

const errorLabels: Record<string, string> = {
  invalid_output_quantity: 'Informe um rendimento real maior que zero.',
  recipe_not_found: 'A receita selecionada não foi encontrada.',
  invalid_intermediate_product: 'O produto de saída não está configurado como intermediário fabricado.',
  recipe_without_items: 'A receita não possui insumos com quantidade.',
  recipe_mapping_incomplete: 'A receita ainda possui insumos sem mapeamento físico completo.',
  recipe_unit_incompatible: 'Unidade de ingrediente incompatível com o estoque. Confira a conversão da receita.',
  recipe_output_unit_incompatible: 'Unidade do rendimento incompatível com a identidade do recheio.',
  recipe_quantity_invalid: 'Receita possui quantidade ausente ou inválida.',
  recipe_identity_incompatible: 'Ingrediente sem identidade física compatível.',
  recipe_duplicate_identity: 'Receita repete a mesma identidade física em linhas positivas; confira a composição.',
  invalid_location: 'O local Fábrica não está disponível.',
};

interface Props {
  initialProductId?: string | null;
  onExit?: () => void;
}

export function IntermediateBatchProduction({ initialProductId, onExit }: Props) {
  const {appUser}=useAuth();
  const canEdit=['ADMINISTRADOR','LIDER PRODUÇÃO','PRODUÇÃO'].includes(appUser?.role?.trim().toLocaleUpperCase('pt-BR')??'');
  const [editingRecipe,setEditingRecipe]=useState(false),[recipeRevision,setRecipeRevision]=useState(0);
  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [selectedRecipeId, setSelectedRecipeId] = useState('');
  const [items, setItems] = useState<RecipeItem[]>([]);
  const [loadedRecipeId, setLoadedRecipeId] = useState<string | null>(null);
  const [outputQty, setOutputQty] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadingItems, setLoadingItems] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [lastResult, setLastResult] = useState<BatchResult | null>(null);
  const eventKey = useRef<string | null>(null);

  const selectedRecipe = useMemo(
    () => recipes.find((recipe) => recipe.id === selectedRecipeId) || null,
    [recipes, selectedRecipeId],
  );

  const parsedOutputQty = Number(outputQty.replace(',', '.'));
  const validOutputQty = Number.isFinite(parsedOutputQty) && parsedOutputQty > 0;
  const readiness = useMemo(() => recipeReadiness(items), [items]);
  const hasPendingMappings = loadedRecipeId !== selectedRecipeId || !readiness.ready;
  const normalizedInputs=items.filter(item=>Number(item.qty)>0).map(normalizedRecipeQuantity);
  const totalInput = readiness.ready && normalizedInputs.every(item=>item?.unit==='g') ? normalizedInputs.reduce((sum,item)=>sum+item!.qty,0) : null;

  useEffect(() => {
    let mounted = true;

    (async () => {
      setLoading(true);
      const { data: recipeRows, error } = await (supabase as any)
        .from('product_batch_recipes')
        .select('id,code,name,output_product_id,output_variant_id,batch_output_qty,batch_output_unit,status,reference_yield_basis,updated_at')
        .order('name');

      if (error) {
        if (mounted) {
          toast.error('Não foi possível carregar as receitas intermediárias.');
          setLoading(false);
        }
        return;
      }

      const rows = recipeRows || [];
      const productIds = [...new Set(rows.map((row: any) => row.output_product_id).filter(Boolean))];
      const variantIds = [...new Set(rows.map((row: any) => row.output_variant_id).filter(Boolean))];

      const [productsRes, variantsRes] = await Promise.all([
        productIds.length
          ? (supabase as any)
              .from('products')
              .select('id,name,is_active,is_manufactured,is_intermediate')
              .in('id', productIds)
          : Promise.resolve({ data: [], error: null }),
        variantIds.length
          ? (supabase as any)
              .from('product_variants')
              .select('id,variant_name,is_active')
              .in('id', variantIds)
          : Promise.resolve({ data: [], error: null }),
      ]);

      if (!mounted) return;

      if (productsRes.error || variantsRes.error) {
        toast.error('Não foi possível resolver os produtos das receitas.');
        setLoading(false);
        return;
      }

      const products = new Map<string, any>((productsRes.data || []).map((row: any) => [row.id, row]));
      const variants = new Map<string, any>((variantsRes.data || []).map((row: any) => [row.id, row]));

      const mapped: Recipe[] = rows
        .filter((row: any) => {
          const product = products.get(row.output_product_id);
          const variant = row.output_variant_id ? variants.get(row.output_variant_id) : null;
          return product?.is_active
            && product?.is_manufactured
            && product?.is_intermediate
            && (!row.output_variant_id || variant?.is_active);
        })
        .map((row: any) => {
          const product = products.get(row.output_product_id);
          const variant = row.output_variant_id ? variants.get(row.output_variant_id) : null;
          return {
            ...row,
            batch_output_qty: row.batch_output_qty == null ? null : Number(row.batch_output_qty),
            output_label: variant?.variant_name
              ? `${product?.name} · ${variant.variant_name}`
              : product?.name || row.name,
          };
        });

      setRecipes(mapped);
      if (initialProductId && !selectedRecipeId) {
        const initialRecipe = mapped.find(recipe => recipe.output_product_id === initialProductId);
        setSelectedRecipeId(initialRecipe?.id || '');
      } else if (mapped.length === 1) {
        setSelectedRecipeId(mapped[0].id);
      }
      setLoading(false);
    })();

    return () => {
      mounted = false;
    };
  }, [initialProductId,recipeRevision]);

  useEffect(() => {
    let mounted = true;
    setItems([]);
    setEditingRecipe(false);
    setLoadedRecipeId(null);
    setLastResult(null);
    eventKey.current = null;

    if (!selectedRecipeId) return () => { mounted = false; };

    (async () => {
      setLoadingItems(true);
      const { data, error } = await (supabase as any)
        .from('product_batch_recipe_items')
        .select('id,component_label,qty,unit,mapping_status,relation,component_product_id,component_variant_id,component:products!product_batch_recipe_items_component_product_id_fkey(id,unit,is_active,variation_mode,attributes),variant:product_variants!product_batch_recipe_items_component_variant_id_fkey(id,product_id,unit,is_active)')
        .eq('recipe_id', selectedRecipeId)
        .order('created_at');

      if (!mounted) return;

      if (error) {
        toast.error('Não foi possível carregar os insumos da receita.');
        setLoadingItems(false);
        return;
      }

      setItems((data || []).map((row: any) => ({
        ...row,
        qty: row.qty == null ? null : Number(row.qty),
      })));
      setLoadedRecipeId(selectedRecipeId);
      setLoadingItems(false);
    })();

    return () => {
      mounted = false;
    };
  }, [selectedRecipeId,recipeRevision]);

  const submit = async () => {
    if (!selectedRecipe || !selectedRecipe.batch_output_unit?.trim() || !validOutputQty || hasPendingMappings || loadingItems || submitting) return;

    if (!eventKey.current) {
      eventKey.current = `intermediate_batch:${crypto.randomUUID()}`;
    }

    setSubmitting(true);
    const { data, error } = await (supabase as any).rpc('register_intermediate_batch_fact', {
      p_recipe_id: selectedRecipe.id,
      p_output_quantity: parsedOutputQty,
      p_event_key: eventKey.current,
      p_location: 'Fábrica',
      p_occurred_at: new Date().toISOString(),
    });
    setSubmitting(false);

    if (error) {
      console.error(error);
      toast.error('Falha de comunicação. Tente confirmar novamente para consultar a mesma operação.');
      return;
    }

    const result = (data || {}) as BatchResult;
    setLastResult(result);

    if (!result.success) {
      toast.error(errorLabels[result.reason || ''] || 'Não foi possível registrar o lote intermediário.');
      return;
    }

    notifyInventoryChanged();

    if (result.material_adjustment_required) {
      toast.warning('Lote registrado, mas há insumos com consumo pendente.');
    } else {
      toast.success('Lote intermediário registrado e estoque atualizado.');
    }

    eventKey.current = null;
  };

  const startAnother = () => {
    setOutputQty('');
    setLastResult(null);
    eventKey.current = null;
  };

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      {onExit && (
        <Button variant="ghost" onClick={onExit} className="gap-2">
          <ArrowLeft className="h-4 w-4" />
          Voltar para produtos
        </Button>
      )}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <FlaskConical className="h-5 w-5" />
            Produção de lote intermediário
          </CardTitle>
          <p className="text-sm text-muted-foreground">
            O lote separado é opcional. Registre aqui quando preparar e medir recheio em separado; ao fabricar o produto final, o sistema pode consumir saldo pronto ou a receita proporcional automaticamente.
          </p>
        </CardHeader>
        <CardContent className="space-y-5">
          {loading ? (
            <div className="flex items-center justify-center py-12">
              <Loader2 className="h-8 w-8 animate-spin" />
            </div>
          ) : recipes.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nenhuma receita intermediária ativa foi encontrada.</p>
          ) : (
            <>
              <div className="space-y-2">
                <label className="text-sm font-semibold">Receita / recheio</label>
                <Select value={selectedRecipeId} onValueChange={setSelectedRecipeId}>
                  <SelectTrigger>
                    <SelectValue placeholder="Selecione a receita" />
                  </SelectTrigger>
                  <SelectContent>
                    {recipes.map((recipe) => (
                      <SelectItem key={recipe.id} value={recipe.id}>
                        {recipe.output_label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {selectedRecipe && (
                <div className="rounded-lg border bg-muted/30 p-4 text-sm">
                  <div className="font-semibold">{selectedRecipe.name}</div>
                  <div className="mt-1 text-muted-foreground">
                    Código: {selectedRecipe.code}
                  </div>
                  <div className="mt-2 grid gap-1 sm:grid-cols-2">
                    <span>Entrada teórica da receita: <strong>{totalInput === null ? 'Unidades distintas — não somar' : (normalizedInputs.some(i=>i?.conversion?.status==='estimated')?'≈ ':'') + totalInput.toLocaleString('pt-BR') + ' g'}</strong></span>
                    <span>
                      Rendimento de referência:{' '}
                      <strong>
                        {selectedRecipe.batch_output_qty
                          ? `${selectedRecipe.batch_output_qty.toLocaleString('pt-BR')} ${selectedRecipe.batch_output_unit} · ${selectedRecipe.reference_yield_basis==='measured'?'referência medida':'estimativa'}`
                          : selectedRecipe.batch_output_unit==='g'&&totalInput!==null?'Automático · massa teórica provisória; lote medido tem prioridade':'Pendente de referência'}
                      </strong>
                    </span>
                  </div>
                </div>
              )}

              {loadingItems ? (
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Carregando insumos...
                </div>
              ) : selectedRecipe && (
                <div className="space-y-2">
                  <div className="text-sm font-semibold">Insumos do lote</div>
                  <div className="max-h-56 divide-y overflow-auto rounded-lg border">
                    {items.map((item) => (
                      <div key={item.id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                        <span>{item.component_label}</span>
                        <span className="shrink-0 font-medium">
                          {(item.qty || 0).toLocaleString('pt-BR')} {item.unit || ''}
                          {(()=>{const n=normalizedRecipeQuantity(item);return n?.conversion?<span className="block text-xs font-normal text-amber-700">≈ {n.qty.toLocaleString('pt-BR')} g ({n.conversion.status==='estimated'?'referência estimada':'fator medido'})</span>:null;})()}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {canEdit&&selectedRecipe&&loadedRecipeId===selectedRecipeId&&!loadingItems&&(editingRecipe?<BatchRecipeEditor key={selectedRecipe.id+':'+selectedRecipe.updated_at} recipe={selectedRecipe} items={items} onCancel={()=>setEditingRecipe(false)} onSaved={()=>{setEditingRecipe(false);setOutputQty('');setRecipeRevision(v=>v+1);}}/>:<Button size="sm" variant="outline" disabled={submitting} onClick={()=>setEditingRecipe(true)}>Editar receita e rendimento de referência</Button>)}
              {hasPendingMappings && (
                <div className="flex gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <div>Receita ainda não apta ao registro físico.
                    {loadedRecipeId !== selectedRecipeId ? <p>Conferência dos ingredientes pendente.</p> : readiness.issues.map(issue => <p key={issue.id}>{issue.label}: {issue.reason}</p>)}
                  </div>
                </div>
              )}

              <div className="space-y-2">
                <label className="text-sm font-semibold">Rendimento real do lote pronto ({selectedRecipe?.batch_output_unit||'unidade cadastrada'})</label>
                <Input
                  inputMode="decimal"
                  value={outputQty}
                  onChange={(event) => {
                    setOutputQty(event.target.value.replace(/[^0-9,.]/g, ''));
                    setLastResult(null);
                    eventKey.current = null;
                  }}
                  placeholder="Ex.: 32000"
                  className="h-14 text-lg font-semibold"
                />
                <p className="text-xs text-muted-foreground">
                  Informe a quantidade efetivamente obtida na unidade cadastrada, não a soma teórica dos ingredientes. O fato de produção registra o rendimento real; não homologa automaticamente a receita nem o custo do lote.
                </p>
              </div>

              <Button
                className="h-12 w-full"
                disabled={!!lastResult?.success || !selectedRecipe || !selectedRecipe.batch_output_unit?.trim() || !validOutputQty || hasPendingMappings || loadingItems || submitting || editingRecipe}
                onClick={submit}
              >
                {submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Confirmar lote e atualizar estoque
              </Button>
            </>
          )}
        </CardContent>
      </Card>

      {lastResult?.success && (
        <Card className={lastResult.material_adjustment_required ? 'border-amber-300' : 'border-emerald-300'}>
          <CardContent className="flex items-start gap-3 pt-6">
            {lastResult.material_adjustment_required
              ? <AlertTriangle className="mt-0.5 h-5 w-5 text-amber-600" />
              : <CheckCircle2 className="mt-0.5 h-5 w-5 text-emerald-600" />}
            <div className="flex-1">
              <div className="font-semibold">
                {lastResult.material_adjustment_required
                  ? 'Lote registrado com consumo pendente'
                  : 'Lote registrado com sucesso'}
              </div>
              <p className="mt-1 text-sm text-muted-foreground">
                O rendimento real entrou no estoque do recheio. Se houver falta de algum insumo, ela permanece rastreável em Ajustes.
              </p>
              {lastResult.integrated_consumption_snapshot&&<p className="text-sm">Insumos de intermediários foram calculados proporcionalmente pela receita vigente; as quantidades derivadas são referências, não pesagens.</p>}
              {lastResult.material_selection_snapshot?.some(row=>row.group_id) && <div className="mt-2 space-y-1 text-sm">
                <strong>Seleção automática de materiais do lote</strong>
                {lastResult.material_selection_snapshot.filter(row=>row.group_id).map((row,i)=><p key={i}>{row.selected_name}{row.selected_variant_name?' · '+row.selected_variant_name:''}: {Number(row.quantity).toLocaleString('pt-BR')} {row.unit}{row.basis==='group_shortfall_standard'?' (falta prevista)':''}</p>)}
                <p className="text-xs text-muted-foreground">Plano selecionado por saldo registrado; as baixas e faltas efetivas permanecem nos consumos do fato.</p>
              </div>}
              <Button variant="outline" className="mt-3" onClick={startAnother}>
                Registrar outro lote
              </Button>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

