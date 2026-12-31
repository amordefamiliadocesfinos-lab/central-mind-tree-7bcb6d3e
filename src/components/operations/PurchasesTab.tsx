import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AlertTriangle, CalendarClock, Plus, Search } from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ResponsiveDialog } from '@/components/ui/responsive-dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import {
  PURCHASE_STATUS_LABEL,
  usePurchases,
  type PurchaseOrder,
  type PurchaseStatus,
} from '@/hooks/usePurchases';
import { useContacts } from '@/hooks/useContacts';
import { useStorageLocations } from '@/hooks/useStorageLocations';
import type { Product } from '@/hooks/useOrders';
import { supabase } from '@/integrations/supabase/client';
import { parseDecimalInput } from '@/lib/decimal';
import { formatDisplayDate } from '@/lib/dateUtils';
import { registerPurchaseBilling } from '@/lib/purchases/confirmPurchaseFinancial';
import type { PurchaseFinancialInstallment } from '@/lib/purchases/purchaseFinancialCondition';
import { getPhysicalIdentityUnit } from '@/lib/productVariants';
import { formatCurrency } from '@/lib/utils';
import {
  PurchaseOrderItemEditor,
  type PurchaseDraftLine,
  type PurchasePresentationOption,
  type PurchaseVariantOption,
} from './purchases/PurchaseOrderItemEditor';
import { PurchaseOrderCard } from './purchases/PurchaseOrderCard';
import { SupplierCenter } from './SupplierCenter';
import { PurchaseFinancialConditionDialog } from './purchases/PurchaseFinancialConditionDialog';
import {
  PurchaseReceiptDialog,
  type PurchaseReceiptDraftLine,
} from './purchases/PurchaseReceiptDialog';

const db = supabase as any;
const RECEIVABLE_STATUSES: PurchaseStatus[] = ['confirmado', 'em_transito', 'parcialmente_recebido'];

interface MrpPurchaseContext {
  product_name: string;
  operational_qty: string;
  unit: string;
  orders_affected: string[];
}

interface SupplierDeliveryPlan {
  has_schedule: boolean;
  weekdays_label?: string | null;
  next_delivery_date?: string | null;
  order_deadline_date?: string | null;
  order_deadline_time?: string | null;
  timezone?: string | null;
}

function createDraftLine(): PurchaseDraftLine {
  return {
    id: crypto.randomUUID(),
    product_id: '',
    variant_id: null,
    qty: '1',
    price: '',
    presentation: null,
    presentationOverridden: false,
    variants: [],
    presentations: [],
    planning_source: null,
    planning_context: null,
  };
}

function errorMessage(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback;
}

function presentationIdentityKey(productId: string, variantId: string | null) {
  return `${productId}:${variantId ?? 'simple'}`;
}

function parsePurchaseNumber(value: string) {
  return parseDecimalInput(value, { min: 0, maxDecimals: 10, locale: 'pt-BR' });
}

function requirePurchaseNumber(value: string, label: string) {
  const parsed = parsePurchaseNumber(value);
  if (!parsed) throw new Error(`Informe ${label} em formato numérico válido.`);
  return parsed.number;
}

function formatPriceInput(value: number) {
  return value.toLocaleString('pt-BR', { maximumFractionDigits: 10, useGrouping: false });
}

function normalizePurchaseSearch(value: unknown) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function PurchasesTab({ products }: { products: Product[] }) {
  const purchases = usePurchases();
  const { contacts } = useContacts();
  const { locations } = useStorageLocations();
  const [searchParams, setSearchParams] = useSearchParams();
  const [purchaseSection, setPurchaseSection] = useState<'orders' | 'suppliers'>('orders');
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingOrder, setEditingOrder] = useState<PurchaseOrder | null>(null);
  const [receiptOrder, setReceiptOrder] = useState<PurchaseOrder | null>(null);
  const [closureOrder, setClosureOrder] = useState<PurchaseOrder | null>(null);
  const [closureReason, setClosureReason] = useState('Fornecedor não entregará o saldo restante.');
  const [financialConditionOrder, setFinancialConditionOrder] = useState<PurchaseOrder | null>(null);
  const [supplierId, setSupplierId] = useState('');
  const [supplierDeliveryPlan, setSupplierDeliveryPlan] = useState<SupplierDeliveryPlan | null>(null);
  const [expectedAt, setExpectedAt] = useState('');
  const [notes, setNotes] = useState('');
  const [freight, setFreight] = useState('0');
  const [lines, setLines] = useState<PurchaseDraftLine[]>([]);
  const [presentationsByIdentity, setPresentationsByIdentity] = useState<Record<string, PurchasePresentationOption[]>>({});
  const [statusFilter, setStatusFilter] = useState<PurchaseStatus | 'all'>('all');
  const [purchaseSearch, setPurchaseSearch] = useState('');
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [mrpContext, setMrpContext] = useState<MrpPurchaseContext | null>(null);

  const mrpProductId = searchParams.get('mrpProductId');
  const mrpVariantId = searchParams.get('mrpVariantId');
  const mrpNeedQty = searchParams.get('mrpNeedQty');
  const mrpUnit = searchParams.get('mrpUnit');
  const mrpName = searchParams.get('mrpName');
  const mrpOrders = searchParams.get('mrpOrders');

  const suppliers = useMemo(
    () => contacts.filter(contact => contact.is_active && (contact.type === 'fornecedor' || contact.type === 'ambos')),
    [contacts],
  );
  const originPurchaseId = searchParams.get('purchaseId');
  const visibleOrders = useMemo(() => {
    const term = normalizePurchaseSearch(purchaseSearch);

    return purchases.orders.filter(order => {
      if (originPurchaseId) return order.id === originPurchaseId;
      if (statusFilter !== 'all' && order.status !== statusFilter) return false;
      if (!term) return true;

      const searchable = [
        order.internal_purchase_number,
        order.supplier?.name,
        order.notes,
        PURCHASE_STATUS_LABEL[order.status],
        ...(order.items ?? []).flatMap(item => [
          item.product?.name,
          item.variant?.variant_name,
          item.presentation_snapshot?.name,
          item.purchase_unit_label,
          item.stock_unit_label,
        ]),
      ]
        .map(normalizePurchaseSearch)
        .filter(Boolean)
        .join(' ');

      return searchable.includes(term);
    });
  }, [purchases.orders, purchaseSearch, statusFilter, originPurchaseId]);

  useEffect(() => {
    let cancelled = false;

    if (!supplierId) {
      setSupplierDeliveryPlan(null);
      return;
    }

    const loadSupplierSchedule = async () => {
      const { data, error } = await db.rpc('get_supplier_delivery_plan', {
        p_supplier_contact_id: supplierId,
      });

      if (cancelled) return;
      if (error) {
        console.error('Não foi possível carregar a agenda do fornecedor:', error);
        setSupplierDeliveryPlan(null);
        return;
      }

      setSupplierDeliveryPlan((data ?? null) as SupplierDeliveryPlan | null);
    };

    void loadSupplierSchedule();
    return () => { cancelled = true; };
  }, [supplierId]);
  const editingHasConfirmedReceipts = Boolean(editingOrder?.receipts?.some(receipt => receipt.status === 'confirmed'));
  const itemsTotal = useMemo(
    () => lines.reduce((sum, line) => {
      const qty = parsePurchaseNumber(line.qty)?.number ?? 0;
      const price = parsePurchaseNumber(line.price)?.number ?? 0;
      return sum + qty * price;
    }, 0),
    [lines],
  );
  const freightAmount = parsePurchaseNumber(freight)?.number ?? 0;
  const total = itemsTotal + freightAmount;

  const updateLine = (lineId: string, nextLine: PurchaseDraftLine) => {
    setLines(current => current.map(line => line.id === lineId ? nextLine : line));
  };

  const requestPriceReference = async (line: PurchaseDraftLine, supplierOverride?: string) => {
    const supplier = supplierOverride ?? supplierId;
    const presentation = line.presentation;
    if (!supplier || !line.product_id || !presentation || presentation.expense_only) return;

    const { data, error } = await db.rpc('get_purchase_price_reference', {
      p_supplier_contact_id: supplier,
      p_product_id: line.product_id,
      p_variant_id: line.variant_id,
      p_purchase_presentation_id: presentation.id,
      p_purchase_unit_label: presentation.purchase_unit_label,
      p_conversion_factor: Number(presentation.conversion_factor),
    });
    if (error) {
      console.error('Não foi possível carregar a referência de preço da compra:', error);
      return;
    }

    const referencePrice = Number(data);
    if (data === null || data === undefined || !Number.isFinite(referencePrice)) return;

    setLines(current => current.map(item => {
      if (item.id !== line.id) return item;
      const sameIdentity = item.product_id === line.product_id
        && item.variant_id === line.variant_id
        && item.presentation?.expense_only !== true
        && item.presentation?.id === presentation.id
        && item.presentation?.purchase_unit_label === presentation.purchase_unit_label
        && Number(item.presentation?.conversion_factor ?? 0) === Number(presentation.conversion_factor);
      if (!sameIdentity) return item;
      return {
        ...item,
        price: formatPriceInput(referencePrice),
        price_reference: presentation.id ? 'last_purchase' : 'canonical_cost',
      };
    }));
  };

  const changeSupplier = async (nextSupplierId: string) => {
    setSupplierId(nextSupplierId);
    const snapshot = lines.map(line => ({ ...line, price: '', price_reference: null }));
    setLines(snapshot);
    await Promise.all(snapshot.filter(line => line.presentation).map(line => requestPriceReference(line, nextSupplierId)));
  };

  const loadVariants = async (lineId: string, productId: string) => {
    const currentLine = lines.find(line => line.id === lineId);
    const identityChanged = Boolean(currentLine && currentLine.product_id !== productId);
    if (identityChanged && currentLine?.planning_source === 'mrp') setMrpContext(null);

    const { data, error } = await db
      .from('product_variants')
      .select('id,variant_name,unit')
      .eq('product_id', productId)
      .eq('is_active', true);
    if (error) throw error;

    setLines(current => current.map(line => line.id === lineId ? {
      ...line,
      product_id: productId,
      variant_id: null,
      presentation: null,
      presentationOverridden: false,
      price: '',
      price_reference: null,
      variants: (data ?? []) as PurchaseVariantOption[],
      presentations: [],
      ...(line.product_id !== productId ? { planning_source: null, planning_context: null } : {}),
    } : line));
  };

  const loadPresentations = async (lineId: string, productId: string, variantId: string | null) => {
    if (!productId) return;
    try {
      const key = presentationIdentityKey(productId, variantId);
      let presentations = presentationsByIdentity[key];
      if (!presentations) {
        presentations = await purchases.getPresentations(productId, variantId) as PurchasePresentationOption[];
        setPresentationsByIdentity(current => ({ ...current, [key]: presentations }));
      }
      setLines(current => current.map(line => line.id === lineId ? { ...line, presentations } : line));
    } catch (error) {
      toastError(errorMessage(error, 'Não foi possível carregar as apresentações.'));
    }
  };

  const changeVariant = async (lineId: string, variantId: string) => {
    const line = lines.find(item => item.id === lineId);
    if (!line) return;
    const identityChanged = line.variant_id !== variantId;
    if (identityChanged && line.planning_source === 'mrp') setMrpContext(null);
    setLines(current => current.map(item => item.id === lineId ? {
      ...item,
      variant_id: variantId,
      presentation: null,
      presentationOverridden: false,
      price: '',
      price_reference: null,
      presentations: [],
      ...(identityChanged ? { planning_source: null, planning_context: null } : {}),
    } : item));
    await loadPresentations(lineId, line.product_id, variantId);
  };

  const resetEditor = () => {
    setSupplierId('');
    setExpectedAt('');
    setNotes('');
    setFreight('0');
    setLines([]);
    setEditingOrder(null);
    setMrpContext(null);
  };

  const openEditor = () => {
    resetEditor();
    setEditorOpen(true);
  };

  useEffect(() => {
    if (!mrpProductId || !products.length) return;
    let cancelled = false;

    const prepareFromMrp = async () => {
      const product = products.find(item => item.id === mrpProductId);
      if (!product) {
        toastError('O material indicado pelo MRP não foi encontrado no catálogo de produtos.');
        setSearchParams({ tab: 'purchases' }, { replace: true });
        return;
      }

      let variants: PurchaseVariantOption[] = [];
      if (product.variation_mode === 'variacoes_fisicas') {
        const { data, error } = await db
          .from('product_variants')
          .select('id,variant_name,unit')
          .eq('product_id', mrpProductId)
          .eq('is_active', true);
        if (error) {
          toastError(errorMessage(error, 'Não foi possível carregar a variante indicada pelo MRP.'));
          return;
        }
        variants = (data ?? []) as PurchaseVariantOption[];
      }
      if (cancelled) return;

      const selectedVariantId = mrpVariantId && variants.some(variant => variant.id === mrpVariantId)
        ? mrpVariantId
        : null;
      const operationalUnit = mrpUnit || getPhysicalIdentityUnit(product, variants.find(variant => variant.id === selectedVariantId));
      const ordersAffected = (mrpOrders || '').split('|').filter(Boolean);
      const operationalQty = Number(mrpNeedQty || 0);

      setSupplierId('');
      setExpectedAt('');
      setNotes('');
      setFreight('0');
      setEditingOrder(null);
      setLines([{
        id: crypto.randomUUID(),
        product_id: mrpProductId,
        variant_id: selectedVariantId,
        qty: '',
        price: '',
        presentation: null,
        presentationOverridden: false,
        variants,
        presentations: [],
        planning_source: 'mrp',
        planning_context: {
          operational_qty: operationalQty,
          unit: operationalUnit,
          orders_affected: ordersAffected,
        },
      }]);
      setMrpContext({
        product_name: mrpName || product.name,
        operational_qty: mrpNeedQty || '0',
        unit: operationalUnit,
        orders_affected: ordersAffected,
      });
      setEditorOpen(true);
      setSearchParams({ tab: 'purchases' }, { replace: true });
    };

    void prepareFromMrp();
    return () => { cancelled = true; };
  }, [mrpProductId, mrpVariantId, mrpNeedQty, mrpUnit, mrpName, mrpOrders, products, setSearchParams]);

  const openEdit = async (order: PurchaseOrder) => {
    const hasConfirmedReceipts = (order.receipts ?? []).some(receipt => receipt.status === 'confirmed');
    setMrpContext(null);
    setEditingOrder(order);
    setSupplierId(order.supplier_contact_id);
    setExpectedAt(order.expected_at ?? '');
    setNotes(order.notes ?? '');
    setFreight(String(order.freight_amount ?? 0));
    if (hasConfirmedReceipts) {
      setLines([]);
    } else {
      const restoredLines = await Promise.all((order.items ?? []).map(async item => {
        let variants: PurchaseVariantOption[] = [];
        if (item.product?.variation_mode === 'variacoes_fisicas') {
          const { data } = await db.from('product_variants').select('id,variant_name,unit').eq('product_id', item.product_id).eq('is_active', true);
          variants = (data ?? []) as PurchaseVariantOption[];
        }
        const planningSource = (item as any).planning_source === 'mrp' ? 'mrp' : null;
        const planningContext = planningSource ? (item as any).planning_context ?? null : null;
        return {
          id: item.id,
          product_id: item.product_id,
          variant_id: item.variant_id,
          qty: String(item.ordered_purchase_qty),
          price: item.unit_price === null ? '' : String(item.unit_price),
          presentation: {
            id: item.purchase_presentation_id,
            name: item.presentation_snapshot?.name ?? 'Apresentação',
            purchase_unit_label: item.purchase_unit_label,
            stock_unit_label: item.stock_unit_label,
            conversion_factor: Number(item.conversion_factor),
            is_approximate: Boolean(item.presentation_snapshot?.is_approximate),
            expense_only: item.presentation_snapshot?.expense_only === true,
            notes: item.presentation_snapshot?.notes ?? null,
          },
          presentationOverridden: false,
          variants,
          presentations: [],
          planning_source: planningSource,
          planning_context: planningContext,
        } satisfies PurchaseDraftLine;
      }));
      setLines(restoredLines);
    }
    setEditorOpen(true);
  };

  const savePurchase = async () => {
    try {
      setBusyAction('save');
      const hasConfirmedReceipts = (editingOrder?.receipts ?? []).some(receipt => receipt.status === 'confirmed');
      if ((!hasConfirmedReceipts && !supplierId) || (!hasConfirmedReceipts && !lines.length)) throw new Error('Informe fornecedor e ao menos um item.');

      const items = lines.map(line => {
        const product = products.find(item => item.id === line.product_id);
        if (!product) throw new Error('Selecione o produto.');
        if (product.variation_mode === 'variacoes_fisicas' && !line.variant_id) {
          throw new Error('Produto Mestre exige variante física.');
        }
        if (!line.presentation || !Number(line.presentation.conversion_factor) || Number(line.presentation.conversion_factor) <= 0) {
          throw new Error('Informe uma forma de compra com conversão maior que zero.');
        }

        const orderedPurchaseQty = requirePurchaseNumber(line.qty, 'a quantidade');
        if (orderedPurchaseQty <= 0) throw new Error('A quantidade deve ser maior que zero.');
        const unitPrice = line.price === '' ? null : requirePurchaseNumber(line.price, 'o preço por unidade');
        const presentation = line.presentation;
        if (presentation.expense_only && line.planning_source === 'mrp') throw new Error('Despesa sem estoque não cobre necessidade física do planejamento.');
        const canonicalUnit = getPhysicalIdentityUnit(
          product,
          line.variants.find(variant => variant.id === line.variant_id),
        );
        return {
          product_id: line.product_id,
          variant_id: line.variant_id,
          purchase_presentation_id: presentation.id,
          ordered_purchase_qty: orderedPurchaseQty,
          purchase_unit_label: presentation.purchase_unit_label,
          conversion_factor: Number(presentation.conversion_factor),
          stock_unit_label: canonicalUnit,
          unit_price: unitPrice,
          presentation_snapshot: {
            presentation_id: presentation.id,
            name: presentation.name,
            purchase_unit_label: presentation.purchase_unit_label,
            stock_unit_label: canonicalUnit,
            conversion_factor: presentation.conversion_factor,
            is_approximate: presentation.is_approximate,
            expense_only: presentation.expense_only === true,
            notes: presentation.notes || null,
          },
          planning_source: line.planning_source,
          planning_context: line.planning_context,
        };
      });

      const header = {
        ...(hasConfirmedReceipts ? {} : { supplier_contact_id: supplierId }),
        expected_at: expectedAt || null,
        notes: notes || null,
        freight_amount: requirePurchaseNumber(freight || '0', 'o frete'),
      };
      if (editingOrder) {
        await purchases.updatePurchase(editingOrder.id, header, hasConfirmedReceipts ? undefined : items);
        toastSuccess('Compra atualizada. Recebimentos físicos foram preservados.');
      } else {
        await purchases.createDraft(header, items);
        toastSuccess('Compra criada. Estoque não foi alterado.');
      }
      setEditorOpen(false);
      resetEditor();
    } catch (error) {
      toastError(errorMessage(error, 'Não foi possível salvar a compra.'));
    } finally {
      setBusyAction(null);
    }
  };

  const confirmOrder = async (order: PurchaseOrder) => {
    try {
      setBusyAction(order.id);
      await purchases.confirmOrder(order.id);
      toastSuccess('Pedido confirmado com o fornecedor. Nenhuma obrigação financeira ou estoque foi alterado.');
    } catch (error) {
      toastError(errorMessage(error, 'Não foi possível confirmar o pedido com o fornecedor.'));
    } finally {
      setBusyAction(null);
    }
  };

  const changeStatus = async (order: PurchaseOrder, status: PurchaseStatus) => {
    try {
      setBusyAction(order.id);
      await purchases.setStatus(order.id, status);
    } catch (error) {
      toastError(errorMessage(error, 'Não foi possível atualizar a compra.'));
    } finally {
      setBusyAction(null);
    }
  };

  const confirmFinancialCondition = async (installments: PurchaseFinancialInstallment[]) => {
    const order = financialConditionOrder;
    if (!order) return;

    const busyKey = `billing:${order.id}`;
    try {
      setBusyAction(busyKey);
      const result = await registerPurchaseBilling(order.id, installments);
      await purchases.refetch();
      setFinancialConditionOrder(null);
      toastSuccess(result.already_invoiced
        ? 'O faturamento desta compra já estava registrado.'
        : `Faturamento registrado e ${result.financial_entry_ids.length} obrigação(ões) financeira(s) vinculada(s). Nenhum pagamento foi registrado.`);
    } catch (error) {
      toastError(errorMessage(error, 'Não foi possível registrar o faturamento da compra.'));
    } finally {
      setBusyAction(null);
    }
  };

  const deleteDraft = async (order: PurchaseOrder) => {
    if (!window.confirm('Excluir este rascunho de compra?')) return;
    try {
      setBusyAction(order.id);
      await purchases.deleteDraft(order.id);
      toastSuccess('Rascunho excluído. Nenhum estoque foi alterado.');
    } catch (error) { toastError(errorMessage(error, 'Não foi possível excluir o rascunho.')); }
    finally { setBusyAction(null); }
  };

  const cancelPurchase = async (order: PurchaseOrder) => {
    if (!window.confirm('Cancelar esta compra?')) return;
    try {
      setBusyAction(order.id);
      await purchases.setStatus(order.id, 'cancelado');
      toastSuccess('Compra cancelada.');
    } catch (error) { toastError(errorMessage(error, 'Esta compra já possui recebimento físico confirmado e não pode ser cancelada sem reversão.')); }
    finally { setBusyAction(null); }
  };

  const confirmReceipt = async (locationId: string, receiptDate: string, receiptLines: PurchaseReceiptDraftLine[]) => {
    if (!receiptOrder) return;
    if (!locationId) return toastError('Selecione o local de estoque.');
    const selectedDate = /^\d{4}-\d{2}-\d{2}$/.test(receiptDate) ? new Date(`${receiptDate}T12:00:00`) : null;
    if (!selectedDate || Number.isNaN(selectedDate.getTime()) || [
      selectedDate.getFullYear(),
      String(selectedDate.getMonth() + 1).padStart(2, '0'),
      String(selectedDate.getDate()).padStart(2, '0'),
    ].join('-') !== receiptDate || receiptDate > (() => {
      const today = new Date();
      return [today.getFullYear(), String(today.getMonth() + 1).padStart(2, '0'), String(today.getDate()).padStart(2, '0')].join('-');
    })()) {
      return toastError('Informe uma data real de recebimento válida, sem data futura.');
    }

    let items;
    try {
      items = receiptLines
        .map(line => ({
          purchase_order_item_id: line.purchase_order_item_id,
          received_purchase_qty: requirePurchaseNumber(line.received_purchase_qty, 'a quantidade recebida'),
          operational_received_qty: receiptOrder.items?.find(item => item.id === line.purchase_order_item_id)?.presentation_snapshot?.expense_only === true ? 0 : requirePurchaseNumber(line.operational_received_qty, 'a quantidade física recebida'),
        }))
        .filter(line => line.received_purchase_qty > 0);
    } catch (error) {
      return toastError(errorMessage(error, 'Informe quantidades recebidas válidas.'));
    }
    if (!items.length) return toastError('Informe ao menos uma quantidade recebida.');

    try {
      setBusyAction('receipt');
      const receipt = await purchases.createReceipt({
        purchase_order_id: receiptOrder.id,
        storage_location_id: locationId,
        received_at: selectedDate.toISOString(),
      }, items);
      await purchases.confirmReceipt(receipt.id);
      toastSuccess('Recebimento confirmado. Apenas itens físicos movimentaram estoque.');
      setReceiptOrder(null);
    } catch (error) {
      toastError(errorMessage(error, 'Não foi possível confirmar o recebimento.'));
    } finally {
      setBusyAction(null);
    }
  };

  if (purchaseSection === 'suppliers') {
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => setPurchaseSection('orders')}>Pedidos de compra</Button>
          <Button variant="secondary" disabled>Central de Fornecedores</Button>
        </div>
        <SupplierCenter />
      </div>
    );
  }

  return (
    <div className="space-y-4 rounded-xl bg-slate-100 p-3 dark:bg-slate-900 sm:p-4">
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" disabled>Pedidos de compra</Button>
        <Button variant="outline" onClick={() => setPurchaseSection('suppliers')}>Central de Fornecedores</Button>
      </div>
      <header className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h2 className="text-xl font-extrabold tracking-tight text-slate-950 dark:text-white">Compras</h2>
          <p className="text-sm font-medium text-slate-700 dark:text-slate-200">Pedidos, faturamento, trânsito e recebimentos físicos.</p>
        </div>
        <Button onClick={openEditor}><Plus className="mr-1 h-4 w-4" />Nova compra</Button>
      </header>

      <div className="grid gap-2 md:grid-cols-[minmax(0,1fr)_220px]">
        <div className="relative">
          <Label className="sr-only" htmlFor="purchase-search">Pesquisar compras</Label>
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            id="purchase-search"
            value={purchaseSearch}
            onChange={event => setPurchaseSearch(event.target.value)}
            placeholder="Pesquisar pedido, fornecedor, produto, variante ou apresentação..."
            className="h-11 border-2 border-slate-300 bg-white pl-9 text-sm font-medium text-slate-900 placeholder:text-slate-500 dark:border-slate-600 dark:bg-slate-950 dark:text-white dark:placeholder:text-slate-400"
          />
        </div>

        <div>
          <Label className="sr-only">Filtrar compras por status</Label>
          <Select value={statusFilter} onValueChange={value => setStatusFilter(value as PurchaseStatus | 'all')}>
            <SelectTrigger className="h-11 border-2 border-slate-300 bg-white text-sm font-semibold text-slate-900 dark:border-slate-600 dark:bg-slate-950 dark:text-white"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos os status</SelectItem>
              {Object.entries(PURCHASE_STATUS_LABEL).map(([status, label]) => (
                <SelectItem key={status} value={status}>
                  <span className="flex items-center gap-2">
                    <span aria-hidden="true" className={`h-2 w-2 rounded-full ${
                      status === 'rascunho' ? 'bg-slate-400' :
                      status === 'confirmado' ? 'bg-blue-500' :
                      status === 'em_transito' ? 'bg-amber-500' :
                      status === 'parcialmente_recebido' ? 'bg-orange-500' :
                      status === 'recebido' ? 'bg-green-600' : 'bg-red-500'
                    }`} />
                    {label}
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {originPurchaseId && <div className="flex items-center justify-between gap-2 rounded border p-2"><span className="text-sm">Compra vinculada ao lançamento financeiro</span><Button variant="outline" size="sm" onClick={()=>{const next=new URLSearchParams(searchParams);next.delete('purchaseId');setSearchParams(next,{replace:true});}}>Ver todas as compras</Button></div>}
      {purchases.loading ? (
        <div className="space-y-3">
          {[0, 1, 2].map(item => <Skeleton key={item} className="h-36 w-full" />)}
        </div>
      ) : visibleOrders.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center">
            <p className="text-sm text-muted-foreground">
              {originPurchaseId ? 'Compra vinculada não encontrada ou indisponível.' : purchases.orders.length ? 'Nenhuma compra encontrada para a pesquisa/filtro atual.' : 'Nenhum pedido de compra registrado.'}
            </p>
            {!purchases.orders.length && <Button className="mt-3" onClick={openEditor}>Nova compra</Button>}
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-4">
          {visibleOrders.map(order => (
            <PurchaseOrderCard
              key={order.id}
              order={order}
              busy={busyAction === order.id || busyAction === `billing:${order.id}`}
              onConfirmOrder={order => void confirmOrder(order)}
              onRegisterBilling={setFinancialConditionOrder}
              onMarkInTransit={current => changeStatus(current, 'em_transito')}
              onReceive={setReceiptOrder}
              onFinalizePartial={setClosureOrder}
              onEdit={order => void openEdit(order)}
              onDelete={deleteDraft}
              onCancel={cancelPurchase}
              onRefresh={purchases.refetch}
            />
          ))}
        </div>
      )}

      <ResponsiveDialog
        open={editorOpen}
        onOpenChange={setEditorOpen}
        title={editingOrder ? `Editar ${editingOrder.internal_purchase_number ?? 'compra'}` : 'Nova compra'}
        className="sm:max-w-4xl"
        scrollable
        footer={(
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm font-medium">Total previsto: {formatCurrency(total)}</p>
            <Button disabled={busyAction === 'save'} onClick={() => void savePurchase()}>
              {busyAction === 'save' ? 'Salvando…' : editingOrder ? 'Salvar alterações' : 'Salvar rascunho'}
            </Button>
          </div>
        )}
      >
        <div className="space-y-5">
          {mrpContext && !editingOrder && (
            <Alert>
              <AlertTriangle className="h-4 w-4" />
              <AlertDescription>
                <strong>Preparado pelo MRP:</strong> necessidade física de <strong>{mrpContext.operational_qty} {mrpContext.unit}</strong> de {mrpContext.product_name}.
                {' '}Escolha fornecedor, forma de compra, quantidade comercial e preço. O MRP não tomou essas decisões.
                {mrpContext.orders_affected.length > 0 && <span className="mt-1 block">Demanda relacionada: {mrpContext.orders_affected.join(', ')}.</span>}
              </AlertDescription>
            </Alert>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2 sm:col-span-2">
              <Label>Fornecedor</Label>
              <Select value={supplierId} onValueChange={value => void changeSupplier(value)} disabled={editingHasConfirmedReceipts}>
                <SelectTrigger><SelectValue placeholder="Selecione o fornecedor" /></SelectTrigger>
                <SelectContent>
                  {suppliers.map(supplier => <SelectItem key={supplier.id} value={supplier.id}>{supplier.name}</SelectItem>)}
                </SelectContent>
              </Select>

              {supplierDeliveryPlan?.has_schedule && (
                <div className="rounded-lg border border-primary/20 bg-primary/5 p-3">
                  <div className="flex items-center gap-2 text-sm font-semibold">
                    <CalendarClock className="h-4 w-4 text-primary" />
                    Agenda do fornecedor
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Entregas: {supplierDeliveryPlan.weekdays_label}. Pedido antes das 17h do dia anterior.
                  </p>
                  {supplierDeliveryPlan.next_delivery_date && supplierDeliveryPlan.order_deadline_date && (
                    <p className="mt-2 text-sm">
                      Próxima entrega elegível: <strong>{formatDisplayDate(supplierDeliveryPlan.next_delivery_date)}</strong>
                      {' · '}confirmar pedido antes de <strong>{formatDisplayDate(supplierDeliveryPlan.order_deadline_date)} às {supplierDeliveryPlan.order_deadline_time}</strong>.
                    </p>
                  )}
                </div>
              )}
            </div>
            <div className="space-y-2">
              <Label>Previsão</Label>
              <Input type="date" value={expectedAt} onChange={event => setExpectedAt(event.target.value)} />
            </div>
            <div className="space-y-2">
              <Label>Frete da compra</Label>
              <Input inputMode="decimal" value={freight} onChange={event => setFreight(event.target.value)} placeholder="0,00" />
            </div>
            <div className="space-y-2 sm:col-span-2">
              <Label>Observação</Label>
              <Textarea value={notes} onChange={event => setNotes(event.target.value)} placeholder="Observação" />
            </div>
          </div>

          {editingOrder && (editingOrder.receipts ?? []).some(receipt => receipt.status === 'confirmed') && (
            <Alert><AlertTriangle className="h-4 w-4" /><AlertDescription>Esta compra já possui recebimento físico confirmado. Apenas previsão e observação podem ser alteradas nesta etapa.</AlertDescription></Alert>
          )}

          {(!editingOrder || !(editingOrder.receipts ?? []).some(receipt => receipt.status === 'confirmed')) && <section className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-sm font-semibold">Itens</h3>
              <Button type="button" variant="outline" size="sm" onClick={() => setLines(current => [...current, createDraftLine()])}>
                <Plus className="mr-1 h-4 w-4" />Adicionar item
              </Button>
            </div>

            {lines.length === 0 && (
              <Alert>
                <AlertTriangle className="h-4 w-4" />
                <AlertDescription>Adicione ao menos um item à compra.</AlertDescription>
              </Alert>
            )}

            {lines.map(line => (
              <PurchaseOrderItemEditor
                key={line.id}
                line={line}
                products={products}
                canRemove={lines.length > 0}
                onChange={nextLine => updateLine(line.id, nextLine)}
                onProductChange={productId => loadVariants(line.id, productId).catch(error => toastError(errorMessage(error, 'Não foi possível carregar as variantes.')))}
                onVariantChange={variantId => changeVariant(line.id, variantId)}
                onLoadPresentations={() => loadPresentations(line.id, line.product_id, line.variant_id)}
                onPriceReferenceRequested={nextLine => requestPriceReference(nextLine)}
                onRemove={() => setLines(current => current.filter(item => item.id !== line.id))}
              />
            ))}
          </section>}
        </div>
      </ResponsiveDialog>

      <PurchaseFinancialConditionDialog
        order={financialConditionOrder}
        open={Boolean(financialConditionOrder)}
        onOpenChange={open => !open && setFinancialConditionOrder(null)}
        onValidated={installments => void confirmFinancialCondition(installments)}
      />

      <ResponsiveDialog
        open={Boolean(closureOrder)}
        onOpenChange={open => !open && setClosureOrder(null)}
        title={`Encerrar saldo não entregue · ${closureOrder?.internal_purchase_number ?? 'Compra'}`}
        description="O pedido original será preservado. O saldo não entregue não entrará no estoque."
        footer={<Button disabled={busyAction === 'closure' || closureReason.trim().length < 5} onClick={async () => {
          if (!closureOrder) return;
          setBusyAction('closure');
          try {
            await purchases.finalizePartial(closureOrder.id, closureReason);
            toastSuccess('Saldo não entregue encerrado e registrado.');
            setClosureOrder(null);
          } catch (error) {
            toastError(errorMessage(error, 'Não foi possível encerrar a compra.'));
          } finally {
            setBusyAction(null);
          }
        }}>Confirmar encerramento definitivo</Button>}
      >
        <div className="space-y-3">
          <p className="text-sm font-semibold">Itens pendentes que não serão entregues:</p>
          {(closureOrder?.items ?? []).map(item => {
            const received = (closureOrder?.receipts ?? []).filter(r => r.status === 'confirmed')
              .flatMap(r => r.items ?? []).filter(r => r.purchase_order_item_id === item.id)
              .reduce((sum, row) => sum + Number(row.received_purchase_qty ?? 0), 0);
            const missing = Math.max(0, Number(item.ordered_purchase_qty) - received);
            return missing > 0 ? <p className="rounded-md border p-3 text-sm" key={item.id}>
              {item.product?.name ?? 'Produto'} · <strong>{missing} {item.purchase_unit_label}</strong> não entregue(s)
            </p> : null;
          })}
          <Label htmlFor="closure-reason">Motivo do encerramento</Label>
          <Textarea id="closure-reason" value={closureReason} onChange={event => setClosureReason(event.target.value)} />
          <p className="text-xs text-muted-foreground">Esta ação não fatura nem movimenta estoque. O valor comercial efetivo será registrado no encerramento; o faturamento seguirá integração financeira específica.</p>
        </div>
      </ResponsiveDialog>
      <PurchaseReceiptDialog
        order={receiptOrder}
        locations={locations}
        busy={busyAction === 'receipt'}
        onOpenChange={open => !open && setReceiptOrder(null)}
        onConfirm={confirmReceipt}
      />
    </div>
  );
}

function toastSuccess(message: string) {
  import('sonner').then(({ toast }) => toast.success(message));
}

function toastError(message: string) {
  import('sonner').then(({ toast }) => toast.error(message));
}
