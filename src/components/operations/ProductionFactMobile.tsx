import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ImageOff,
  Loader2,
  PackageCheck,
} from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { notifyInventoryChanged } from '@/hooks/useInventorySync';
import { ProductionFlexibleMaterials, type SelectedMaterial } from './ProductionFlexibleMaterials';
import type { Product } from '@/hooks/useOrders';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';

type ProductVariant = {
  id: string;
  product_id: string;
  sku: string;
  variant_name: string;
  is_active: boolean;
};

type AppUser = { id: string; name: string; avatar_url: string | null };
type RoutedProcess = { id: string; name: string; value_per_unit: number | string; sort_order: number };
type Screen = 'product' | 'variant' | 'quantity' | 'process' | 'confirm' | 'success';
type ProductionFactResult = {
  success?: boolean;
  reason?: string;
  production_fact_id?: string;
  material_adjustment_required?: boolean;
  integrated_consumption_snapshot?: {intermediates: Array<{reason:string;componentName?:string;variantName?:string;readyQuantity?:number;outputQty?:number;unit?:string;yieldBasis?:string}>}|null;
  recipe_updated?:boolean;
  material_selection_snapshot?: Array<{group_id:string|null;group_name:string|null;selected_name:string;selected_variant_name:string|null;quantity:number;unit:string;basis:string}> | null;
};

interface Props {
  products: Product[];
  onExit?: () => void;
  onIntermediateProduct?: (productId: string) => void;
}

const QUICK_AMOUNTS = [30, 60, 120, 300];

function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('');
}

function errorMessage(result: ProductionFactResult) {
  const messages: Record<string, string> = {
    missing_bom: 'Este produto ainda não possui uma composição de produção válida.',
    invalid_location: 'O local padrão de produção não está disponível.',
    production_order_not_found: 'A OP relacionada não foi encontrada.',
    production_order_cancelled: 'A OP relacionada está cancelada.',
    production_order_legacy_mode: 'Esta OP ainda usa o fluxo legado de conclusão.',
    production_order_item_mismatch: 'O produto selecionado não pertence à OP relacionada.',
    invalid_quantity: 'Informe uma quantidade maior que zero.',
  };
  return messages[result.reason || ''] || 'Não foi possível registrar a produção.';
}

export function ProductionFactMobile({ products, onExit, onIntermediateProduct }: Props) {
  const [screen, setScreen] = useState<Screen>('product');
  const [productCursor, setProductCursor] = useState(0);
  const [variantCursor, setVariantCursor] = useState(0);
  const [processIndex, setProcessIndex] = useState(0);
  const [product, setProduct] = useState<Product | null>(null);
  const [variant, setVariant] = useState<ProductVariant | null>(null);
  const [variants, setVariants] = useState<ProductVariant[]>([]);
  const [quantity, setQuantity] = useState('');
  const [loadingVariants, setLoadingVariants] = useState(false);
  const [loadingProcesses, setLoadingProcesses] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [operators, setOperators] = useState<AppUser[]>([]);
  const [currentOperator, setCurrentOperator] = useState<AppUser | null>(null);
  const [routedProcesses, setRoutedProcesses] = useState<RoutedProcess[]>([]);
  const [assignments, setAssignments] = useState<Record<string, string>>({});
  const [result, setResult] = useState<ProductionFactResult | null>(null);
  const [flexibleMaterials, setFlexibleMaterials] = useState<SelectedMaterial[] | null>(null);
  const [processWarning, setProcessWarning] = useState(false);
  const pendingEventKey = useRef<string | null>(null);
  const viewportRef = useRef<HTMLDivElement>(null);

  // Some phone keyboards shrink only the visual viewport, leaving 100dvh unchanged.
  useEffect(() => {
    const panel = viewportRef.current;
    const viewport = window.visualViewport;
    if (!panel || !viewport) return;
    const fitKeyboard = () => {
      const reduced = viewport.scale === 1 && viewport.height < window.innerHeight;
      panel.style.height = reduced ? `${viewport.height}px` : '';
      panel.style.top = reduced ? `${viewport.offsetTop}px` : '';
    };
    fitKeyboard();
    viewport.addEventListener('resize', fitKeyboard);
    viewport.addEventListener('scroll', fitKeyboard);
    return () => {
      viewport.removeEventListener('resize', fitKeyboard);
      viewport.removeEventListener('scroll', fitKeyboard);
    };
  }, []);

  const manufactured = useMemo(
    () => products
      .filter((item) => item.is_active && item.is_manufactured)
      .sort((a, b) => {
        const rank = (name: string) => {
          const upper = name.toUpperCase();
          if (upper.includes('ALFAJOR')) return 0;
          if (upper.includes('TRUFA') && upper.includes('40')) return 1;
          if (upper.includes('TRUFA') && upper.includes('30')) return 2;
          return 3;
        };
        const diff = rank(a.name) - rank(b.name);
        return diff !== 0 ? diff : a.name.localeCompare(b.name, 'pt-BR');
      }),
    [products],
  );

  const visibleProduct = manufactured[productCursor] || null;
  const visibleVariant = variants[variantCursor] || null;
  const currentProcess = routedProcesses[processIndex] || null;
  const assignedOperator = currentProcess
    ? operators.find((operator) => operator.id === assignments[currentProcess.id]) || null
    : null;

  useEffect(() => {
    let mounted = true;
    (async () => {
      const [{ data: authData }, usersRes] = await Promise.all([
        supabase.auth.getUser(),
        (supabase as any).from('app_users').select('id,name,avatar_url').eq('is_active', true).order('name'),
      ]);
      if (!mounted) return;
      const userList = (usersRes.data || []) as AppUser[];
      setOperators(userList);
      if (authData.user?.id) {
        const { data } = await (supabase as any)
          .from('app_users')
          .select('id,name,avatar_url')
          .eq('auth_user_id', authData.user.id)
          .eq('is_active', true)
          .maybeSingle();
        if (mounted && data) setCurrentOperator(data as AppUser);
      }
    })();
    return () => { mounted = false; };
  }, []);

  useEffect(() => {
    if (!product || routedProcesses.length === 0 || operators.length === 0) return;
    setAssignments((current) => {
      const next = { ...current };
      routedProcesses.forEach((proc) => {
        if (next[proc.id]) return;
        const stored = typeof window !== 'undefined'
          ? window.localStorage.getItem(`production:last-operator:${product.id}:${proc.id}`)
          : null;
        if (stored && operators.some((operator) => operator.id === stored)) next[proc.id] = stored;
        else if (currentOperator) next[proc.id] = currentOperator.id;
      });
      return next;
    });
  }, [product, routedProcesses, operators, currentOperator]);

  const clearAttempt = () => {
    pendingEventKey.current = null;
    setResult(null);
    setProcessWarning(false);
  };

  const loadProcesses = async (selectedProduct: Product) => {
    setLoadingProcesses(true);
    const { data, error } = await (supabase as any)
      .from('product_processes')
      .select('process_id,sort_order,cost_per_unit,process:processes(id,name,value_per_unit,is_active)')
      .eq('product_id', selectedProduct.id)
      .eq('is_active', true)
      .order('sort_order');

    if (error) {
      setLoadingProcesses(false);
      toast.error('Não foi possível carregar os processos deste produto.');
      return false;
    }

    const mapped: RoutedProcess[] = (data || [])
      .map((row: any) => ({
        id: row.process?.id || row.process_id,
        name: row.process?.name || 'Processo',
        value_per_unit: row.cost_per_unit ?? row.process?.value_per_unit ?? 0,
        sort_order: row.sort_order || 0,
      }))
      .filter((item: RoutedProcess) => item.id);

    const nextAssignments: Record<string, string> = {};
    mapped.forEach((proc) => {
      const stored = typeof window !== 'undefined'
        ? window.localStorage.getItem(`production:last-operator:${selectedProduct.id}:${proc.id}`)
        : null;
      if (stored && operators.some((operator) => operator.id === stored)) nextAssignments[proc.id] = stored;
      else if (currentOperator) nextAssignments[proc.id] = currentOperator.id;
    });

    setRoutedProcesses(mapped);
    setAssignments(nextAssignments);
    setLoadingProcesses(false);
    return mapped.length > 0;
  };

  const reset = () => {
    setScreen('product');
    setProductCursor(0);
    setVariantCursor(0);
    setProcessIndex(0);
    setProduct(null);
    setVariant(null);
    setVariants([]);
    setQuantity('');
    setRoutedProcesses([]);
    setAssignments({});
    clearAttempt();
  };

  const chooseVisibleProduct = async () => {
    if (!visibleProduct) return;
    const selected = visibleProduct;
    if (selected.is_intermediate && onIntermediateProduct) {
      clearAttempt();
      onIntermediateProduct(selected.id);
      return;
    }

    setProduct(selected);
    setVariant(null);
    setQuantity('');
    setRoutedProcesses([]);
    setAssignments({});
    setProcessIndex(0);
    clearAttempt();

    if (selected.variation_mode !== 'variacoes_fisicas') {
      setVariants([]);
      await loadProcesses(selected);
      setScreen('quantity');
      return;
    }

    setLoadingVariants(true);
    const { data, error } = await supabase
      .from('product_variants')
      .select('id,product_id,sku,variant_name,is_active')
      .eq('product_id', selected.id)
      .eq('is_active', true)
      .order('variant_name');
    setLoadingVariants(false);

    if (error) {
      toast.error('Não foi possível carregar os sabores/variantes.');
      return;
    }

    const list = (data || []) as ProductVariant[];
    setVariants(list);
    setVariantCursor(0);
    if (list.length === 1) {
      setVariant(list[0]);
      await loadProcesses(selected);
      setScreen('quantity');
      return;
    }
    setScreen('variant');
  };

  const chooseVisibleVariant = async () => {
    if (!product || !visibleVariant) return;
    setVariant(visibleVariant);
    clearAttempt();
    await loadProcesses(product);
    setScreen('quantity');
  };

  const parsedQuantity = Number(quantity.replace(',', '.'));
  const validQuantity = Number.isFinite(parsedQuantity) && parsedQuantity > 0;
  const allProcessesAssigned = routedProcesses.length > 0 && routedProcesses.every((proc) => !!assignments[proc.id]);
  const canConfirm = validQuantity && !loadingProcesses && allProcessesAssigned;

  const goBack = () => {
    clearAttempt();
    if (screen === 'product') return onExit?.();
    if (screen === 'variant') {
      setProduct(null); setVariant(null); setVariants([]); setScreen('product'); return;
    }
    if (screen === 'quantity') {
      if (product?.variation_mode === 'variacoes_fisicas' && variants.length > 1) {
        setVariant(null); setRoutedProcesses([]); setAssignments({}); setScreen('variant');
      } else {
        setProduct(null); setRoutedProcesses([]); setAssignments({}); setScreen('product');
      }
      return;
    }
    if (screen === 'process') {
      if (processIndex > 0) setProcessIndex((current) => current - 1);
      else setScreen('quantity');
      return;
    }
    if (screen === 'confirm') {
      setProcessIndex(Math.max(0, routedProcesses.length - 1));
      setScreen('process');
    }
  };

  const goForwardFromQuantity = () => {
    if (!validQuantity || loadingProcesses) return;
    if (routedProcesses.length === 0) {
      toast.error('Este produto ainda não possui processos configurados.');
      return;
    }
    setProcessIndex(0);
    setScreen('process');
  };

  const goForwardFromProcess = () => {
    if (!currentProcess || !assignments[currentProcess.id]) return;
    if (processIndex < routedProcesses.length - 1) {
      setProcessIndex((current) => current + 1);
      return;
    }
    clearAttempt();
    pendingEventKey.current = `production_fact:${crypto.randomUUID()}`;
    setScreen('confirm');
  };

  const moveOperator = (direction: -1 | 1) => {
    if (!currentProcess || operators.length === 0) return;
    const currentIndex = operators.findIndex((operator) => operator.id === assignments[currentProcess.id]);
    const baseIndex = currentIndex >= 0 ? currentIndex : 0;
    const nextIndex = (baseIndex + direction + operators.length) % operators.length;
    setAssignments((current) => ({ ...current, [currentProcess.id]: operators[nextIndex].id }));
  };

  const confirm = async () => {
    if (!product || !canConfirm || submitting) return;
    if (product.variation_mode === 'variacoes_fisicas' && !variant) return;
    if (flexibleMaterials !== null && (!flexibleMaterials.length || flexibleMaterials.some(item => !Number.isFinite(item.quantity) || item.quantity < 0))) { toast.error('Revise a composição real.'); return; }
    if (!pendingEventKey.current) pendingEventKey.current = `production_fact:${crypto.randomUUID()}`;
    setSubmitting(true);

    const { data, error } = await (supabase as any).rpc(flexibleMaterials !== null ? 'register_production_fact_flexible' : 'register_production_fact', {
      p_product_id: product.id,
      p_variant_id: variant?.id ?? null,
      p_quantity: parsedQuantity,
      p_event_key: pendingEventKey.current,
      p_location: 'Fábrica',
      p_operator_user_id: null,
      p_operator_name: null,
      p_production_order_id: null,
      p_occurred_at: new Date().toISOString(),
      ...(flexibleMaterials !== null ? { p_flexible_consumptions: flexibleMaterials } : {}),
    });

    if (error) {
      setSubmitting(false);
      console.error(error);
      toast.error('Falha de comunicação. Toque em confirmar novamente para verificar a mesma operação.');
      return;
    }

    const rpcResult = (data || {}) as ProductionFactResult;
    setResult(rpcResult);
    if (!rpcResult.success || !rpcResult.production_fact_id) {
      setSubmitting(false);
      toast.error(errorMessage(rpcResult));
      return;
    }

    const attachments = await Promise.all(routedProcesses.map(async (proc) => {
      const operatorId = assignments[proc.id];
      const operator = operators.find((item) => item.id === operatorId);
      if (!operator) return false;
      const { data: attached, error: attachError } = await (supabase as any).rpc('attach_production_fact_process', {
        p_production_fact_id: rpcResult.production_fact_id,
        p_process_id: proc.id,
        p_operator_user_id: operator.id,
        p_operator_name: operator.name,
      });
      if (!attachError && attached?.success && typeof window !== 'undefined') {
        window.localStorage.setItem(`production:last-operator:${product.id}:${proc.id}`, operator.id);
      }
      return !attachError && !!attached?.success;
    }));

    setSubmitting(false);
    if (attachments.some((ok) => !ok)) {
      setProcessWarning(true);
      toast.warning('Produção registrada, mas algum processo precisa ser revisado.');
    }
    notifyInventoryChanged();
    setScreen('success');
  };

  const hasVariantStep = product?.variation_mode === 'variacoes_fisicas' && variants.length > 1;
  const totalSteps = 3 + (hasVariantStep ? 1 : 0) + routedProcesses.length;
  const currentStep = screen === 'product' ? 1
    : screen === 'variant' ? 2
    : screen === 'quantity' ? (hasVariantStep ? 3 : 2)
    : screen === 'process' ? (hasVariantStep ? 4 : 3) + processIndex
    : totalSteps;

  const productName = product?.name || '';
  const variantName = variant?.variant_name || '';
  const coverImage = (visibleProduct as any)?.cover_image_url || (visibleProduct as any)?.media_urls?.[0] || null;

  return (
    <div ref={viewportRef} className="fixed inset-x-0 top-0 z-[10000] h-full bg-background text-foreground supports-[height:100dvh]:h-[100dvh]">
      <div data-step={screen} className="mx-auto flex h-full w-full max-w-lg flex-col pb-[max(12px,env(safe-area-inset-bottom))] pl-[max(12px,env(safe-area-inset-left))] pr-[max(12px,env(safe-area-inset-right))] pt-[max(8px,env(safe-area-inset-top))] [@media(min-width:520px)_and_(max-height:480px)]:data-[step=process]:max-w-3xl">
        {screen !== 'success' && (
          <div className="flex shrink-0 items-center justify-between">
            <Button variant="ghost" size="icon" className="h-12 w-12 rounded-full" onClick={goBack} aria-label="Voltar">
              <ArrowLeft className="h-7 w-7" />
            </Button>
            <div className="text-center">
              <div className="text-xs font-semibold uppercase tracking-[0.22em] text-muted-foreground">Produção</div>
              <div className="mt-1 text-sm font-medium text-muted-foreground">{Math.min(currentStep, totalSteps)} de {Math.max(totalSteps, 1)}</div>
            </div>
            <div className="h-12 w-12" />
          </div>
        )}

        {/* Auto margins center short steps without pushing the top of a long step out of reach. */}
        <div key={screen === 'process' ? `process-${processIndex}` : screen}
          className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain px-1 py-2 [overflow-wrap:anywhere]">
          {screen === 'product' && (
            <div className="my-auto w-full shrink-0 text-center">
              <div className="mb-6">
                <p className="text-sm font-semibold uppercase tracking-[0.2em] text-muted-foreground">O que você produziu?</p>
              </div>
              {visibleProduct ? (
                <div className="flex items-center justify-center gap-2">
                  <Button aria-label="Produto anterior" variant="ghost" size="icon" className="h-12 w-11 shrink-0 rounded-full" disabled={manufactured.length <= 1} onClick={() => setProductCursor((current) => (current - 1 + manufactured.length) % manufactured.length)}>
                    <ChevronLeft className="h-8 w-8" />
                  </Button>
                  <button onClick={chooseVisibleProduct} className="flex min-w-0 flex-1 max-w-[280px] flex-col items-center justify-center rounded-3xl border bg-card px-3 py-5 shadow-sm active:scale-[0.99]">
                    <div className="mb-4 flex aspect-square w-full max-w-[min(12rem,28dvh)] items-center justify-center overflow-hidden rounded-3xl bg-muted">
                      {coverImage ? <img src={coverImage} alt={visibleProduct.name} className="h-full w-full object-contain" /> : <ImageOff className="h-14 w-14 text-muted-foreground" />}
                    </div>
                    <div className="text-xl font-black leading-tight xs:text-2xl">{visibleProduct.name}</div>
                    <div className="mt-3 text-sm font-semibold text-emerald-600">TOQUE PARA ESCOLHER</div>
                  </button>
                  <Button aria-label="Próximo produto" variant="ghost" size="icon" className="h-12 w-11 shrink-0 rounded-full" disabled={manufactured.length <= 1} onClick={() => setProductCursor((current) => (current + 1) % manufactured.length)}>
                    <ChevronRight className="h-8 w-8" />
                  </Button>
                </div>
              ) : <p className="text-muted-foreground">Nenhum produto fabricado ativo.</p>}
            </div>
          )}

          {screen === 'variant' && (
            <div className="my-auto w-full shrink-0 text-center">
              <p className="mb-8 text-sm font-semibold uppercase tracking-[0.2em] text-muted-foreground">Qual variante?</p>
              {loadingVariants ? <Loader2 className="mx-auto h-10 w-10 animate-spin" /> : visibleVariant ? (
                <div className="flex items-center justify-center gap-2">
                  <Button aria-label="Variante anterior" variant="ghost" size="icon" className="h-12 w-11 shrink-0 rounded-full" disabled={variants.length <= 1} onClick={() => setVariantCursor((current) => (current - 1 + variants.length) % variants.length)}><ChevronLeft className="h-8 w-8" /></Button>
                  <button onClick={chooseVisibleVariant} className="min-h-[min(230px,40dvh)] min-w-0 max-w-[280px] flex-1 rounded-3xl border bg-card px-3 py-6 text-2xl font-black shadow-sm active:scale-[0.99] xs:text-3xl">{visibleVariant.variant_name}</button>
                  <Button aria-label="Próxima variante" variant="ghost" size="icon" className="h-12 w-11 shrink-0 rounded-full" disabled={variants.length <= 1} onClick={() => setVariantCursor((current) => (current + 1) % variants.length)}><ChevronRight className="h-8 w-8" /></Button>
                </div>
              ) : <p className="text-muted-foreground">Nenhuma variante ativa.</p>}
            </div>
          )}

          {screen === 'quantity' && (
            <div className="my-auto w-full shrink-0 text-center">
              <div className="mb-3 text-sm font-semibold text-muted-foreground">{productName}{variantName ? ` · ${variantName}` : ''}</div>
              <p className="text-sm font-semibold uppercase tracking-[0.2em] text-muted-foreground">Quantas unidades?</p>
              <Input inputMode="decimal" value={quantity} onChange={(e) => setQuantity(e.target.value.replace(/[^0-9,.]/g, ''))} className="mx-auto mt-7 h-24 max-w-[280px] border-2 text-center text-5xl font-black" placeholder="0" autoFocus />
              <div className="mx-auto mt-6 grid max-w-sm grid-cols-4 gap-2">
                {QUICK_AMOUNTS.map((amount) => <Button key={amount} variant="outline" className="h-14 px-1 text-lg font-bold" onClick={() => setQuantity(String((Number(quantity) || 0) + amount))}>+{amount}</Button>)}
              </div>
            </div>
          )}

          {screen === 'process' && currentProcess && (
            <div className="my-auto grid w-full shrink-0 grid-cols-1 items-center gap-[clamp(12px,3dvh,32px)] text-center [@media(min-width:520px)_and_(max-height:480px)]:grid-cols-[2fr_3fr]">
              <div className="min-w-0">
                <div className="mx-auto max-w-sm text-balance text-sm font-semibold text-muted-foreground">{productName}{variantName ? ` · ${variantName}` : ''} · {parsedQuantity || 0} un</div>
                <div className="mt-[clamp(8px,2dvh,20px)] text-xs font-bold uppercase tracking-[0.18em] text-muted-foreground">Processo {processIndex + 1} de {routedProcesses.length}</div>
                <h1 className="mx-auto mt-2 max-w-md text-balance text-[clamp(1.375rem,min(8.6vw,4.6dvh),2.25rem)] font-black leading-tight tracking-tight">{currentProcess.name}</h1>
              </div>
              <div className="mx-auto w-full min-w-0 max-w-sm">
                <div className="mb-2 text-sm font-semibold uppercase tracking-widest text-muted-foreground">Quem fez?</div>
                <div className="flex items-center justify-center gap-2">
                  <Button aria-label="Operador anterior" variant="ghost" size="icon" className="h-12 w-11 shrink-0 rounded-full [&_svg]:size-6" disabled={operators.length <= 1} onClick={() => moveOperator(-1)}><ChevronLeft /></Button>
                  <div className="flex min-w-0 flex-1 flex-col items-center rounded-3xl border bg-card px-3 py-[clamp(8px,2dvh,20px)] shadow-sm">
                    <Avatar className="size-[clamp(2.75rem,14dvh,7rem)] border-4 border-background shadow-md">
                      {assignedOperator?.avatar_url && <AvatarImage src={assignedOperator.avatar_url} alt={assignedOperator.name} className="object-cover" />}
                      <AvatarFallback className="whitespace-nowrap bg-emerald-600 text-[clamp(1rem,4.8dvh,1.875rem)] font-black leading-none text-white">{assignedOperator ? initials(assignedOperator.name) : '?'}</AvatarFallback>
                    </Avatar>
                    <div aria-live="polite" className="mt-2 text-balance text-[clamp(1.125rem,min(5.5vw,3.5dvh),1.5rem)] font-black leading-tight">{assignedOperator?.name || 'Sem operador'}</div>
                  </div>
                  <Button aria-label="Próximo operador" variant="ghost" size="icon" className="h-12 w-11 shrink-0 rounded-full [&_svg]:size-6" disabled={operators.length <= 1} onClick={() => moveOperator(1)}><ChevronRight /></Button>
                </div>
              </div>
            </div>
          )}

          {screen === 'confirm' && (
            <div className="my-auto w-full shrink-0 text-center">
              <p className="text-sm font-semibold uppercase tracking-[0.2em] text-muted-foreground">Conferir lançamento</p>
              <div className="mt-5 text-5xl font-black">{parsedQuantity} <span className="text-2xl">un</span></div>
              <div className="mt-2 text-xl font-bold">{productName}</div>
              {variantName && <div className="text-lg text-muted-foreground">{variantName}</div>}
              <div className="mx-auto mt-6 max-w-sm space-y-2 text-left">
                {routedProcesses.map((proc) => {
                  const operator = operators.find((item) => item.id === assignments[proc.id]);
                  return (
                    <div key={proc.id} className="flex items-center gap-3 rounded-2xl border bg-card p-3">
                      <Avatar className="h-10 w-10"><AvatarImage src={operator?.avatar_url || undefined} /><AvatarFallback>{operator ? initials(operator.name) : '?'}</AvatarFallback></Avatar>
                      <div className="min-w-0 flex-1"><div className="text-sm font-bold">{proc.name}</div><div className="text-sm text-muted-foreground">{operator?.name || 'Sem operador'}</div></div>
                    </div>
                  );
                })}
              </div>
              {product && parsedQuantity > 0 && <div className="mx-auto mt-4 max-w-sm [&_button]:h-auto [&_button]:min-h-11 [&_button]:max-w-full [&_button]:whitespace-normal"><ProductionFlexibleMaterials productId={product.id} variantId={variant?.id ?? null} outputQuantity={parsedQuantity} onChange={setFlexibleMaterials} /></div>}
              <Button className="mt-5 h-auto min-h-14 w-full max-w-sm whitespace-normal bg-emerald-600 text-lg font-black hover:bg-emerald-700" disabled={!canConfirm || submitting} onClick={confirm}>
                {submitting ? <Loader2 className="mr-2 h-6 w-6 animate-spin" /> : <PackageCheck className="mr-2 h-6 w-6" />} CONFIRMAR PRODUÇÃO
              </Button>
            </div>
          )}

          {screen === 'success' && (
            <div className="my-auto w-full shrink-0 text-center">
              <CheckCircle2 className="mx-auto h-20 w-20 text-emerald-600" />
              <h1 className="mt-5 text-3xl font-black">Produção registrada</h1>
              <div className="mt-3 text-5xl font-black">{parsedQuantity} <span className="text-2xl">un</span></div>
              <div className="mt-2 text-lg font-semibold">{productName}{variantName ? ` · ${variantName}` : ''}</div>
              {result?.recipe_updated&&<p className="text-sm">Última composição salva como receita vigente.</p>}
              {result?.integrated_consumption_snapshot&&<div className="rounded border p-2 space-y-1 text-sm"><strong>Consumo integrado de intermediários</strong>{result.integrated_consumption_snapshot.intermediates.map((r,i)=><p key={i}>{r.componentName}{r.variantName?' · '+r.variantName:''}: {Number(r.readyQuantity??0).toLocaleString('pt-BR')} {r.unit} do estoque; {Number(r.outputQty??0).toLocaleString('pt-BR')} {r.unit} {r.reason==='integrated_intermediate_estimate'?'por receita de referência':r.reason==='integrated_ready_stock'?'por expandir':'a conferir'}.</p>)}<p className="text-xs text-muted-foreground">Consumos proporcionais são estimados e rastreáveis; não são fabricação separada nem pesagem.</p></div>}
              {result?.material_selection_snapshot?.some(item=>item.group_id) && (
                <section className="mx-auto mt-4 max-w-sm rounded-2xl border p-3 text-left text-sm">
                  <p className="font-semibold">Seleção automática de matérias-primas</p>
                  <p className="text-xs text-muted-foreground">Alocação pelo saldo cadastrado; não substitui a conferência física.</p>
                  {result.material_selection_snapshot.filter(item=>item.group_id).map((item,index)=>(
                    <p key={index} className="mt-1">{item.selected_name}{item.selected_variant_name?' · '+item.selected_variant_name:''}: {Number(item.quantity).toLocaleString('pt-BR')} {item.unit}{item.basis==='group_shortfall_standard'?' (saldo insuficiente no planejamento)':''}</p>
                  ))}
                </section>
              )}
              {result?.material_adjustment_required && (
                <div className="mx-auto mt-6 flex max-w-sm items-start gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-left text-amber-900">
                  <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" /><div><div className="font-bold">Ajuste de material pendente</div><div className="text-sm">A produção foi registrada e a divergência ficou disponível em Ajustes.</div></div>
                </div>
              )}
              {processWarning && <div className="mx-auto mt-3 max-w-sm rounded-2xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">Algum processo precisa ser revisado.</div>}
              <div className="mx-auto mt-8 grid max-w-sm gap-3">
                <Button className="h-auto min-h-14 whitespace-normal bg-emerald-600 text-lg font-bold hover:bg-emerald-700" onClick={reset}>Lançar outra produção</Button>
                <Button variant="outline" className="h-12" onClick={onExit}>Sair</Button>
              </div>
            </div>
          )}
        </div>
        {(screen === 'quantity' || (screen === 'process' && currentProcess)) && (
          <div className="mx-auto w-full max-w-sm shrink-0 px-1 pt-2">
            <Button className="h-14 w-full text-lg font-bold"
              disabled={screen === 'quantity' ? !validQuantity || loadingProcesses : !assignedOperator}
              onClick={screen === 'quantity' ? goForwardFromQuantity : goForwardFromProcess}>
              {screen === 'quantity' && loadingProcesses && <Loader2 className="h-5 w-5 animate-spin" />}
              Avançar <ArrowRight className="h-5 w-5" />
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
