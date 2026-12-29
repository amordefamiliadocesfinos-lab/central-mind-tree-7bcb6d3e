import { readLitreConversion } from '@/lib/economic-engine/recipeReadiness';
import { COST_MANAGEMENT_PATH } from '@/lib/financial/costManagementNavigation';
import { scopeBusinessQuery } from '@/lib/financial/businessContext';
import { commercialCashAccounts, commercialAccountLabel, type CommercialAccount } from '@/lib/financial/commercialAccounts';
import { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import { useContacts } from '@/hooks/useContacts';
import { useAuth } from '@/contexts/AuthContext';
import { useContactHistory } from '@/hooks/useContactHistory';
import { ContactFormDialog } from '@/components/financial/ContactFormDialog';
import { useOrders } from '@/hooks/useOrders';
import { useShopeeLogisticsReadState } from '@/hooks/useShopeeLogisticsReadState';
import { useStorageLocations } from '@/hooks/useStorageLocations';
import { useMultiLocationInventory } from '@/hooks/useMultiLocationInventory';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { DecimalInput } from '@/components/ui/decimal-input';
import { CurrencyInput } from '@/components/ui/currency-input';
import { formatBrazilianCurrencyInput, parseBrazilianCurrencyInput } from '@/lib/currencyInput';
import { parseDecimalInput } from '@/lib/decimal';
import { upsertOrderLogisticsExpense } from '@/lib/financial/orderLogisticsExpense';
import { FreightMarginSummary } from '@/components/operations/FreightMarginSummary';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import { Plus, Package, ShoppingCart, Factory, ArrowLeft, Trash2, Copy, AlertTriangle, Warehouse, DollarSign, ClipboardCheck, List, LayoutGrid, FileSpreadsheet, GitMerge } from 'lucide-react';
import { cn, formatCurrency } from '@/lib/utils';
import { ProductGallery } from '@/components/ProductGallery';
import { ProductMovementHistory } from '@/components/ProductMovementHistory';
import { BOMEditor } from '@/components/BOMEditor';
import { OperationsTab, OperationsBottomNav } from '@/components/operations/OperationsBottomNav';
import { OperationsSearchBar } from '@/components/operations/OperationsSearchBar';
import { OrdersDateFilter, filterOrdersByDate, type OrdersDateFilterValue } from '@/components/operations/OrdersDateFilter';
import { ProductsSubFilters, applyProductsSubFilters, type ProductsSubFiltersValue } from '@/components/operations/ProductsSubFilters';
import { OperationsTopTabs } from '@/components/operations/OperationsTopTabs';
import { OrderCard } from '@/components/operations/OrderCard';
import { ORDER_OPERATIONAL_STATUS_LIST, setOrderOperationalStatus, finalizeOrderOperational, describeFinalizationError } from '@/lib/orders/operationalStatus';
import { OrderGridCard } from '@/components/operations/OrderGridCard';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { ProductCard } from '@/components/operations/ProductCard';
import { KPICards } from '@/components/operations/KPICards';
import { MultiLocationMovementDialog } from '@/components/operations/MultiLocationMovementDialog';
import { LocationsManager } from '@/components/operations/LocationsManager';
import { ProductDeleteDialog } from '@/components/operations/ProductDeleteDialog';
import { OrderEditDialog } from '@/components/operations/OrderEditDialog';
import { ProductionTab } from '@/components/operations/ProductionTab';
import { OperationsCalendarTab } from '@/components/operations/OperationsCalendarTab';
import { MRPTab } from '@/components/operations/MRPTab';
import { ProductCostEditor } from '@/components/operations/ProductCostEditor';
import { ProductCostMarginIntelligenceDialog } from '@/components/operations/ProductCostMarginIntelligenceDialog';
import { ProductVariantsPanel } from '@/components/operations/ProductVariantsPanel';
import { ProductCatalogImportExport } from '@/components/operations/ProductCatalogImportExport';
import { ContactAutocomplete } from '@/components/operations/ContactAutocomplete';
import { ProductCategoriesManager } from '@/components/operations/ProductCategoriesManager';
import { SupplyGroupsManager } from '@/components/operations/SupplyGroupsManager';
import { StockOverviewViewer } from '@/components/operations/StockOverviewViewer';
import { ShopeeOrdersImportDialog } from '@/components/operations/ShopeeOrdersImportDialog';
import { ProductConversionDialog } from '@/components/operations/ProductConversionDialog';
import { OrderSeparationBoard, printOrderSummary } from '@/components/operations/OrderSeparationBoard';
import { prepareCombinedShopeeLabel, openPreparedCombinedShopeeLabel } from '@/lib/orders/printCombinedShopeeLabel';
import { OperationalDestinationFields } from '@/components/operations/OperationalDestinationFields';
import { PendingOrderDocumentsFields } from '@/components/operations/PendingOrderDocumentsFields';
import { PurchasesTab } from '@/components/operations/PurchasesTab';
import { PurchasePresentationManager } from '@/components/operations/PurchasePresentationManager';
import { BiscuitBoxStockManager } from '@/components/operations/BiscuitBoxStockManager';
import { GlucodrySealedStockManager } from '@/components/operations/GlucodrySealedStockManager';
import { FourSealedStockManager } from '@/components/operations/FourSealedStockManager';
import { MaltodextrinaSealedStockManager } from '@/components/operations/MaltodextrinaSealedStockManager';
import { AmendoimPhysicalStockManager } from '@/components/operations/AmendoimPhysicalStockManager';
import { TrufaPackPhysicalStockManager } from '@/components/operations/TrufaPackPhysicalStockManager';
import { CommercialPresentationManager } from '@/components/operations/CommercialPresentationManager';
import { useOrderSeparation } from '@/hooks/useOrderSeparation';
import { useProductCategories } from '@/hooks/useProductCategories';
import { useProductIdeas } from '@/hooks/useProductIdeas';
import { usePlatforms } from '@/hooks/usePlatforms';
import { 
  useAppStore, 
  PRODUCT_CATEGORIES, 
  ORDER_STATUS,
  ORDER_CHANNELS,
  sortProductsByCategory,
  sortOrdersByStatus,
  Product as StoreProduct,
  Order as StoreOrder,
} from '@/stores/appStore';
import { OPERATIONS_MANUAL_ORDER_ORIGINS, ORDER_CHANNEL_LABEL } from '@/lib/salesChannels';
import { useStockCheckStore } from '@/stores/stockCheckStore';
import { getOperationalOrders, useKPIsSelector, useFilteredOrders, useFilteredProducts, useSearchFilters, useStockValueSelector } from '@/stores/selectors';
import type { Order, OrderItem, Product } from '@/hooks/useOrders';
import type { OperationalDestination } from '@/lib/orders/operationalDestination';
import { uploadOrderDocument } from '@/lib/orders/orderDocuments';
import { isMercadoLivrePdfOrder, mercadoLivrePdfHash, selectMercadoLivreOrderPdf } from '@/lib/orders/mercadoLivrePdfSeparation';
import type { PendingOrderDocument } from '@/lib/orders/orderDocuments';
import { supabase } from '@/integrations/supabase/client';
import { getInventoryBalanceByIdentity, useInventorySync } from '@/hooks/useInventorySync';
import { toast } from 'sonner';
import { useCommercialPresentations } from '@/hooks/useCommercialPresentations';
import type { CommercialPresentation } from '@/lib/products/commercialPresentation';
import { expandCommercialOrderItem, getDefaultCommercialUnitPrice, getOrderItemLineTotal, isSaleVariantAllowed, isGlucodryGD2, isChocolateCB3, isAmendoimAM3 } from '@/lib/orders/commercialOrderItem';
import { duplicateCommercialSaleLine, selectCommercialSaleLineVariant } from '@/lib/orders/commercialSaleDraft';
import { getPhysicalIdentityUnit } from '@/lib/productVariants';
import { isTrufaSealedP100, sumTrufaSealedStock } from '@/lib/orders/trufaSealedP100';
import { isManualMercadoLivreSale, validateMercadoLivreIdentity, MERCADO_LIVRE_PLATFORM_ID, type MercadoLivreAccount } from '@/lib/orders/manualMercadoLivre';

import { readMercadoLivrePdf, shipmentRequestKey, type MercadoLivrePdf } from '@/lib/orders/mercadoLivrePdf';
import { buildMercadoLivrePdfMapping } from '@/lib/orders/mercadoLivrePdfMapping';

const VALID_TABS: OperationsTab[] = ['overview', 'orders', 'purchases', 'separation', 'products', 'inventory', 'production', 'mrp', 'calendar'];

type NewSaleItem = {
  product_id: string;
  variant_id: string | null;
  quantity: number;
  unit_price: number;
  commercial_quantity: number;
  commercial_presentation: CommercialPresentation | null;
  _unit_price_text?: string;
};

export default function Operacoes() {
  const [searchParams, setSearchParams] = useSearchParams();
  
  const {
    orders: rawOrders,
    products: rawProducts,
    inventory,
    loading,
    createProduct,
    updateProduct,
    deleteProduct,
    createOrder,
    updateOrder,
    updateOrderDueDate,
    deleteOrder,
    refetch,
  } = useOrders();
  const separation = useOrderSeparation(rawOrders);
  const shopeeLogisticsSelection = useShopeeLogisticsReadState(rawOrders);
  const { appUser } = useAuth();
  const commercialPresentations = useCommercialPresentations();
  const [presentationsByIdentity, setPresentationsByIdentity] = useState<Record<string, CommercialPresentation[]>>({});

  const { locations } = useStorageLocations();
  const { getTotalBalance } = useMultiLocationInventory();

  // Store state
  const setOrders = useAppStore((s) => s.setOrders);
  const setProducts = useAppStore((s) => s.setProducts);
  const setInventory = useAppStore((s) => s.setInventory);
  const setProductBalances = useAppStore((s) => s.setProductBalances);
  const updateProductBalance = useAppStore((s) => s.updateProductBalance);
  const productBalances = useAppStore((s) => s.productBalances);

  // Sync data to store
  useEffect(() => {
    setOrders(rawOrders as StoreOrder[]);
  }, [rawOrders, setOrders]);

  useEffect(() => {
    setProducts(rawProducts as StoreProduct[]);
  }, [rawProducts, setProducts]);

  // Fonte única de saldos (recarrega automaticamente após qualquer movimento)
  useInventorySync();

  // Tab from querystring (stable)
  const tabParam = searchParams.get('tab') as OperationsTab | null;
  const activeTab: OperationsTab = tabParam && VALID_TABS.includes(tabParam) ? tabParam : 'orders';
  const setActiveTab = useCallback((tab: OperationsTab) => {
    setSearchParams({ tab }, { replace: true });
  }, [setSearchParams]);

  // Auto-open order dialog from CRM "Converter em Pedido"
  useEffect(() => {
    if (searchParams.get('newOrder') === 'true') {
      const contactName = searchParams.get('contactName') || '';
      const contactId = searchParams.get('contactId') || null;
      const contactPhone = searchParams.get('contactPhone') || '';
      const contactEmail = searchParams.get('contactEmail') || '';
      const contactNotes = searchParams.get('contactNotes') || '';
      setNewSale({
        customer_name: contactName,
        contact_id: contactId,
        channel: isManualMercadoLivreSale({ customer_name: contactName, contact_id: contactId }) ? 'mercado_livre' : 'direto',
        order_type: 'production',
        due_date: '',
        financial_due_date: new Date().toISOString().slice(0, 10),
        payment_status: 'pendente',
        payment_method: '',
        financial_account_id: '',
        marketplace_account: '',
      channel_account_id: '',
      order_number: '',
        discount_amount: 0,
        shipping_amount: 0,
        discount_text: '',
        shipping_text: '',
        register_logistics_cost: false,
        logistics_cost_amount: 0,
        logistics_cost_text: '',
        logistics_cost_status: 'pago',
        logistics_cost_account_id: '',
        logistics_cost_date: new Date().toISOString().slice(0, 10),
        operational_destination: null,
        logistics_mode: '',
        operational_destination_details: {},
        items: [],
      });
      setCrmContactId(contactId);
      setShowSaleDialog(true);
      // Clean up URL params
      const newParams = new URLSearchParams({ tab: 'orders' });
      setSearchParams(newParams, { replace: true });
    }

    // Auto-open order from CRM contact orders list
    const orderId = searchParams.get('orderId');
    if (orderId && rawOrders.length > 0) {
      const order = rawOrders.find((o: any) => o.id === orderId);
      if (order) {
        setEditingOrder(order as any);
      }
      const newParams = new URLSearchParams({ tab: 'orders' });
      setSearchParams(newParams, { replace: true });
    }
  }, [rawOrders.length]);

  // Filters from store
  const { searchTerm, categoryFilter, statusFilter, setSearchTerm, setCategoryFilter, setStatusFilter, resetFilters } = useSearchFilters();

  // Stock check
  const openStockCheckWizard = useStockCheckStore((s) => s.openWizard);

  // KPIs from selector
  const kpis = useKPIsSelector();
  const stockValue = useStockValueSelector();
  const operationalOrders = useMemo(
    () => getOperationalOrders(rawOrders as StoreOrder[]),
    [rawOrders],
  );
  const recentOperationalOrders = useMemo(
    () => [...operationalOrders]
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
      .slice(0, 3),
    [operationalOrders],
  );

  // Date filter state for orders
  const [ordersDateFilter, setOrdersDateFilter] = useState<OrdersDateFilterValue>({
    preset: 'all',
    field: 'due_date',
  });

  // Filtered and sorted data
  const filteredOrders = sortOrdersByStatus(
    filterOrdersByDate(useFilteredOrders(), ordersDateFilter)
  );
  const [productsSubFilter, setProductsSubFilter] = useState<ProductsSubFiltersValue>({
    sort: 'az',
    periodPreset: 'all',
  });
  const filteredProducts = sortProductsByCategory(useFilteredProducts());
  const { productIdeasMap } = useProductIdeas();
  const productsTabList = applyProductsSubFilters(
    filteredProducts as Product[],
    productsSubFilter,
    (id) => productBalances[id] || 0,
    (id) => (productIdeasMap[id]?.length ?? 0) > 0,
  );

  // Dialog states (local)
  const [showProductDialog, setShowProductDialog] = useState(false);
  const [showSaleDialog, setShowSaleDialog] = useState(false);
  const [pendingSaleDocuments, setPendingSaleDocuments] = useState<PendingOrderDocument[]>([]);
  const [showShopeeImport, setShowShopeeImport] = useState(false);
  const [showProductConversion, setShowProductConversion] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [editingOrder, setEditingOrder] = useState<Order | null>(null);
  const [combinedPrintPreview, setCombinedPrintPreview] = useState<{ orderId: string; pages: Blob[]; urls: string[]; marketplace?: 'Mercado Livre'|'Shopee' } | null>(null);
  // Prevent duplicate print-count increments from rapid clicks before the RPC settles.
  const combinedPrintRecordingRef = useRef(false);
  const [movementProduct, setMovementProduct] = useState<{ id: string; name: string; variantId?: string | null } | null>(null);
  const [stockCostIdentity, setStockCostIdentity] = useState<{ productId: string; variantId: string } | null>(null);
  const [masterVariants, setMasterVariants] = useState<Record<string, { id: string; variant_name: string; sku: string; unit: string | null }[]>>({});
  const storeInventory = useAppStore((s) => s.inventory);

  // Load active variants of master products shown in the inventory list.
  // Masters are NOT countable; their active variants are the physical identities.
  useEffect(() => {
    const masterIds = (filteredProducts as any[])
      .filter((p) => p.variation_mode === 'variacoes_fisicas')
      .map((p) => p.id);
    if (masterIds.length === 0) {
      setMasterVariants({});
      return;
    }
    supabase
      .from('product_variants')
      .select('id, product_id, variant_name, sku, unit')
      .in('product_id', masterIds)
      .eq('is_active', true)
      .then(({ data }) => {
        const map: Record<string, { id: string; variant_name: string; sku: string; unit: string | null }[]> = {};
        (data || []).forEach((v: any) => {
          (map[v.product_id] ||= []).push(v);
        });
        setMasterVariants(map);
      });
  }, [filteredProducts]);

  // Variant balances by physical identity (product_id + variant_id)
  const getVariantBalance = useCallback((productId: string, variantId: string) =>
    getInventoryBalanceByIdentity(storeInventory, productId, variantId),
  [storeInventory]);
  const [historyProductId, setHistoryProductId] = useState<string | null>(null);
  const [deletingProduct, setDeletingProduct] = useState<Product | null>(null);
  const [showCostEditor, setShowCostEditor] = useState(false);
  const [showNewContactFromSale, setShowNewContactFromSale] = useState(false);
  const [ordersViewMode, setOrdersViewMode] = useState<'list' | 'grid'>('list');
  const [showCategoriesManager, setShowCategoriesManager] = useState(false);
  const { categoryNames: dynamicCategories, categories: canonicalFamilies } = useProductCategories();
  const { platforms: allPlatforms } = usePlatforms();
  const platformsById = useMemo(
    () => Object.fromEntries(allPlatforms.map(p => [p.id, p])),
    [allPlatforms]
  );
  const productCategories = dynamicCategories.length > 0 ? dynamicCategories : [...PRODUCT_CATEGORIES];
  const { createContact } = useContacts();
  const { addEntry } = useContactHistory();
  const [crmContactId, setCrmContactId] = useState<string | null>(null);

  const [newProduct, setNewProduct] = useState<Partial<Product>>({ 
    sku: '', 
    name: '', 
    min_stock: 0, 
    price: 0,
    category: '',
    unit: 'un',
    media_urls: [],
    cover_image_url: null,
  });
  const [newProductPriceText, setNewProductPriceText] = useState('');
  const [newProductCostText, setNewProductCostText] = useState('');
  const [newProductHasVariants, setNewProductHasVariants] = useState(false);
  const [newVariantNames, setNewVariantNames] = useState('');
  const [newProductPurchased, setNewProductPurchased] = useState(false);
  const [newProductManufactured, setNewProductManufactured] = useState(false);
  const [newProductIntermediate, setNewProductIntermediate] = useState(false);
  const [savingNewProduct, setSavingNewProduct] = useState(false);

  const [newSale, setNewSale] = useState({
    customer_name: '',
    contact_id: null as string | null,
    channel: 'direto',
    order_type: 'stock' as 'stock' | 'production',
    due_date: '',
    financial_due_date: new Date().toISOString().slice(0, 10),
    payment_status: 'pendente' as 'pendente' | 'pago',
    payment_method: '',
    financial_account_id: '',
    marketplace_account: '',
      channel_account_id: '',
      order_number: '',
    discount_amount: 0,
    shipping_amount: 0,
    discount_text: '',
    shipping_text: '',
    register_logistics_cost: false,
    logistics_cost_amount: 0,
    logistics_cost_text: '',
    logistics_cost_status: 'pago' as 'pago' | 'pendente',
    logistics_cost_account_id: '',
    logistics_cost_date: new Date().toISOString().slice(0, 10),
    operational_destination: null as OperationalDestination | null,
    logistics_mode: '',
    operational_destination_details: {} as Record<string, unknown>,
    items: [] as NewSaleItem[],
  });
  const [saleVariants, setSaleVariants] = useState<Array<{
    id: string;
    product_id: string;
    variant_name: string;
    sku: string;
    price_override: number | null;
    unit: string | null;
  }>>([]);
  const [financialAccounts, setFinancialAccounts] = useState<CommercialAccount[]>([]);
  const [mercadoLivreAccounts, setMercadoLivreAccounts] = useState<MercadoLivreAccount[]>([]);
  const [mercadoLivreLoading, setMercadoLivreLoading] = useState(false);
  const isMercadoLivre = isManualMercadoLivreSale(newSale);
  const [mlPdf,setMlPdf] = useState<MercadoLivrePdf|null>(null);
  const [mlPdfBusy,setMlPdfBusy] = useState(false);
  const [mlPdfError,setMlPdfError] = useState('');
  const [mlPdfUnmapped,setMlPdfUnmapped] = useState<string[]>([]);
  const [mlPdfMappingBusy,setMlPdfMappingBusy] = useState(false);
  const [mlPdfConflict,setMlPdfConflict] = useState('');
  const [mlPdfPriceConfirmed,setMlPdfPriceConfirmed] = useState(false);
  const [mlPdfFile,setMlPdfFile] = useState<File|null>(null);
  const [mlPdfCreatedId,setMlPdfCreatedId] = useState<string|null>(null);
  const [creatingSale,setCreatingSale] = useState(false);
  const mlPdfSubmit = useRef(false);
  const mlPdfEpoch = useRef(0);
  const resetMlPdf = () => {
    mlPdfEpoch.current++; setMlPdf(null);setMlPdfFile(null);setMlPdfError('');setMlPdfUnmapped([]);setMlPdfConflict('');setMlPdfPriceConfirmed(false);setMlPdfBusy(false);setMlPdfCreatedId(null);
  };
  useEffect(() => {
    if (!showSaleDialog) return;
    let active = true;
    setMercadoLivreLoading(true);
    setMercadoLivreAccounts([]);
    supabase.from('channel_accounts').select('id,name,platform_id,is_active,external_identifier')
      .eq('platform_id', MERCADO_LIVRE_PLATFORM_ID).eq('is_active', true).order('name')
      .then(({data,error}) => {
        if (!active) return;
        setMercadoLivreAccounts(error ? [] : (data ?? []));
        setMercadoLivreLoading(false);
      });
    return () => { active = false; };
  }, [showSaleDialog]);
  const [glucodrySealedSacks, setGlucodrySealedSacks] = useState<number | null>(null);
  const [chocolateSealedSacks, setChocolateSealedSacks] = useState<Record<string,number> | null>(null);
  const [amendoimSealedSacks, setAmendoimSealedSacks] = useState<number | null>(null);
  const [maltoSealedSacks, setMaltoSealedSacks] = useState<number | null>(null);
  const [trufaSealedPacks, setTrufaSealedPacks] = useState<Record<string, number> | null>(null);
  useEffect(() => {
    if (!showSaleDialog) return;
    (supabase as any).from('glucodry_sealed_stock').select('sacks')
      .then(({ data, error }: any) => {
        setGlucodrySealedSacks(error ? null : (data ?? []).reduce((sum: number, row: { sacks: number }) => sum + Number(row.sacks), 0));
      });
    // CB3: availability is in original sealed sacks, NOT the existing grams balance.
    (supabase as any).from('chocolate_sealed_stock').select('variant_id,sacks')
      .then(({ data, error }: any) => {
        if (error) { setChocolateSealedSacks(null); return; }
        setChocolateSealedSacks((data ?? []).reduce((acc: Record<string,number>, row: { variant_id:string; sacks:number }) => {
          acc[row.variant_id] = (acc[row.variant_id] ?? 0) + Number(row.sacks);
          return acc;
        }, {}));
      });
    (supabase as any).from('amendoim_sealed_stock').select('sacks')
      .then(({ data, error }: any) => {
        setAmendoimSealedSacks(error ? null
          : (data ?? []).reduce((sum: number, row: { sacks: number }) => sum + Number(row.sacks), 0));
      });
    // ET1: read ORIGINAL P100 stock by flavor. NULL means unavailable; never show EA as P100.
    (supabase as any).from('trufa_pack_sealed_stock').select('variant_id,packs')
      .then(({ data, error }: any) => {
        setTrufaSealedPacks(error ? null : sumTrufaSealedStock(data ?? []));
      });
    (supabase as any).from('maltodextrina_sealed_stock').select('sacks')
      .then(({ data, error }: any) => setMaltoSealedSacks(error ? null :
        (data ?? []).reduce((sum: number, row: { sacks: number })=>sum+Number(row.sacks),0)));
  }, [showSaleDialog]);

  useEffect(() => {
    scopeBusinessQuery(supabase.from('financial_accounts').select('id,name,type')).eq('is_active', true).order('name')
      .then(({ data }) => setFinancialAccounts(data || []));
  }, []);

  useEffect(() => {
    if (!showSaleDialog) return;
    (supabase as any).from('product_variants')
      .select('id, product_id, variant_name, sku, price_override, unit')
      .eq('is_active', true)
      .order('variant_name')
      .then(({ data }: { data: typeof saleVariants | null }) =>
        setSaleVariants((data ?? []).filter((variant) => isSaleVariantAllowed(variant.product_id, variant.id))));
  }, [showSaleDialog]);

  const [editingCostText, setEditingCostText] = useState('');
  const [editingPriceText, setEditingPriceText] = useState('');
  const [densityText,setDensityText]=useState('');
  const [densityStatus,setDensityStatus]=useState<'estimated'|'measured'>('estimated');
  const [densitySource,setDensitySource]=useState('');
  const densityReference=readLitreConversion(editingProduct?.attributes);
  const canEditDensity=appUser?.role?.trim().toUpperCase()==='ADMINISTRADOR' && editingProduct?.unit==='g' && (editingProduct.variation_mode??'sem_variacao')==='sem_variacao' && !!densityReference;

  // Sync text inputs with the product being edited
  useEffect(() => {
    if (editingProduct) {
      setEditingCostText(editingProduct.cost != null ? String(editingProduct.cost) : '');
      setEditingPriceText(editingProduct.price != null ? String(editingProduct.price) : '');
      const density=readLitreConversion(editingProduct.attributes);
      setDensityText(density?String(density.grams_per_litre):'');
      setDensityStatus(density?.status??'estimated');
      setDensitySource(density?.source??'');
    } else {
      setEditingCostText('');
      setEditingPriceText('');
    }
  }, [editingProduct?.id]);

  const getProductBalance = (productId: string) => {
    // O Biscoito BA3 tem caixas físicas (cx) e biscoitos (un) no mesmo Mestre.
    // Nunca somar unidades incompatíveis no agregado do Produto Mestre.
    if (productId === 'c4580ad6-e53a-4a36-9696-a65f2a95da00') {
      return getInventoryBalanceByIdentity(storeInventory, productId, 'fa0814a0-9cd0-4d8a-b01d-2febdd1d7dcc')
        + getInventoryBalanceByIdentity(storeInventory, productId, '34188174-5906-4f92-a16d-4e5207f37dd5');
    }
    return productBalances[productId] || 0;
  };

  const saleSubtotal = newSale.items.reduce((acc, item) => acc + getOrderItemLineTotal(item), 0);
  const saleTotal = Math.max(0, saleSubtotal - newSale.discount_amount + newSale.shipping_amount);
  const missingSaleVariantProduct = newSale.items
    .map(item => ({ item, product: rawProducts.find(product => product.id === item.product_id) }))
    .find(({ item, product }) => product?.variation_mode === 'variacoes_fisicas' && item.commercial_presentation?.composition_mode !== 'composite' && !item.variant_id)
    ?.product;

  const getSaleItemStockBalance = (item: NewSaleItem) => {
    if (item.product_id === '78fd74e2-1dc8-4c10-94a3-e661de6f8ba8' && item.commercial_presentation?.id === '2bad0e25-0000-4000-8000-000000002500') return maltoSealedSacks;
    if (isTrufaSealedP100(item.product_id, item.variant_id, item.commercial_presentation)) {
      return item.variant_id && trufaSealedPacks ? (trufaSealedPacks[item.variant_id] ?? 0) : null;
    }
    if (isGlucodryGD2(item.commercial_presentation?.id)) return glucodrySealedSacks;
    if (isChocolateCB3(item.commercial_presentation?.id)) return item.variant_id ? (chocolateSealedSacks?.[item.variant_id] ?? (chocolateSealedSacks ? 0 : null)) : null;
    if (isAmendoimAM3(item.commercial_presentation?.id)) return amendoimSealedSacks;
    const product = rawProducts.find(candidate => candidate.id === item.product_id);
    if (!product || (product.variation_mode === 'variacoes_fisicas' && !item.variant_id)) return null;
    return getInventoryBalanceByIdentity(storeInventory, item.product_id, item.variant_id);
  };

  const formatSaleItemStockBalance = (item: NewSaleItem) => {
    const balance = getSaleItemStockBalance(item);
    const product = rawProducts.find(candidate => candidate.id === item.product_id);
    if (balance === null) return '—';
    if (item.product_id === '78fd74e2-1dc8-4c10-94a3-e661de6f8ba8' && item.commercial_presentation?.id === '2bad0e25-0000-4000-8000-000000002500') return `${balance} saco(s) lacrado(s)`;
    if (isTrufaSealedP100(item.product_id, item.variant_id, item.commercial_presentation)) {
      return `${balance} pacote(s) P100 lacrado(s)`;
    }
    return isGlucodryGD2(item.commercial_presentation?.id) || isChocolateCB3(item.commercial_presentation?.id) || isAmendoimAM3(item.commercial_presentation?.id) ? `${balance} saco(s) lacrado(s)` : `${balance} ${product?.unit || 'un'}`;
  };

  const handleAddProduct = async () => {
    if (!newProduct.name?.trim()) { toast.error('Informe o nome do produto'); return; }
    if (!newProduct.sku?.trim()) { toast.error('Informe um SKU único para o produto'); return; }
    if (!newProduct.category) { toast.error('Selecione uma família válida'); return; }
    if (savingNewProduct) return;
    setSavingNewProduct(true);
    const family_id = canonicalFamilies.find(family => family.name === newProduct.category)?.id || null;
    if (!family_id) { toast.error('Selecione uma família válida'); setSavingNewProduct(false); return; }
    const result = await createProduct({ ...newProduct, family_id, variation_mode: newProductHasVariants ? 'variacoes_fisicas' : 'sem_variacao', is_purchased: newProductPurchased, is_manufactured: newProductManufactured, is_intermediate: newProductManufactured && newProductIntermediate, is_active: newProduct.is_active !== false });
    if (result) {
      const names = newVariantNames.split(/\n|,/).map(name => name.trim()).filter(Boolean);
      if (newProductHasVariants && names.length) {
        const { error } = await supabase.from('product_variants').insert(names.map((variant_name, index) => ({ product_id: result.id, variant_name, sku: `${result.sku}-${index + 1}`, attributes: {}, is_active: true })) as any);
        if (error) { toast.error('Produto criado, mas não foi possível criar as variações'); setSavingNewProduct(false); return; }
      }
      setNewProduct({ sku: '', name: '', min_stock: 0, price: 0, category: '', unit: 'un', media_urls: [], cover_image_url: null });
      setNewProductPriceText('');
      setNewProductCostText('');
      setNewProductHasVariants(false); setNewVariantNames(''); setNewProductPurchased(false); setNewProductManufactured(false); setNewProductIntermediate(false);
      setShowProductDialog(false);
    }
    setSavingNewProduct(false);
  };

  const handleUpdateProduct = async () => {
    if (!editingProduct) return;
    // Parse current text inputs to ensure latest values are saved even if blur didn't fire
    const parsedCost = parseDecimalInput(editingCostText, { min: 0, maxDecimals: 10 });
    const parsedPrice = parseDecimalInput(editingPriceText, { min: 0, maxDecimals: 10 });
    let attributes=editingProduct.attributes;
    if(canEditDensity&&densityReference){
      const density=parseDecimalInput(densityText,{min:0,maxDecimals:6});
      if(!density||density.number<=0||!densitySource.trim()){toast.error('Informe um fator positivo em g/L e a origem.');return;}
      if(density.number!==densityReference.grams_per_litre||densityStatus!==densityReference.status||densitySource.trim()!==densityReference.source){
        attributes={...attributes,conversao_litro_kg:densityStatus==='measured'?'medida':'estimada',receita_litro_para_g:{grams_per_litre:density.number,status:densityStatus,source:densitySource.trim(),date:new Date().toISOString().slice(0,10)}};
      }
    }
    const payload = {
      ...editingProduct,
      attributes,
      cost: editingCostText.trim() === '' ? null : (parsedCost ? parsedCost.number : editingProduct.cost),
      price: editingPriceText.trim() === '' ? null : (parsedPrice ? parsedPrice.number : editingProduct.price),
    };
    const updated = await updateProduct(editingProduct.id, payload);
    if (updated) setEditingProduct(null);
  };

  const handleDeleteProduct = async () => {
    if (!deletingProduct) return;
    await deleteProduct(deletingProduct.id);
    setDeletingProduct(null);
    setEditingProduct(null);
  };

  const importMlPdf = async (file:File) => {
    const epoch=++mlPdfEpoch.current;
    setMlPdfBusy(true);setMlPdfError('');setMlPdfConflict('');setMlPdfUnmapped([]);setMlPdfPriceConfirmed(false);
    setMlPdf(null);setMlPdfFile(null);setMlPdfCreatedId(null);
    setPendingSaleDocuments(current=>current.filter(d=>d.documentType!=='order_pdf'));
    try {
      const parsed=await readMercadoLivrePdf(file);
      const {data:accounts,error:accountsError}=await supabase.from('channel_accounts').select('id,name,platform_id,is_active,external_identifier').eq('platform_id',MERCADO_LIVRE_PLATFORM_ID).eq('is_active',true);
      if(accountsError)throw Error('Não foi possível consultar as lojas.');
      const account=accounts?.find(a=>a.external_identifier===parsed.sellerId);
      const {data:existing,error:existingError}=await supabase.from('orders').select('id,internal_order_number,order_number,operational_status,channel,channel_account_id,operational_destination_details')
        .is('deleted_at',null).or(`order_number.eq.ML-ENV-${parsed.shipmentId},marketplace_metadata->fin_op_marketplace_v1->>shipment_id.eq.${parsed.shipmentId},operational_destination_details->mercado_livre_pdf->>shipment_id.eq.${parsed.shipmentId}`).limit(10);
      if(existingError)throw Error('Não foi possível verificar duplicidade do envio.');
      const items:NewSaleItem[]=[]; const unmapped:string[]=[];
      for(const item of parsed.items) {
        const blank:NewSaleItem={product_id:'',variant_id:null,quantity:item.quantity,commercial_quantity:item.quantity,unit_price:0,commercial_presentation:null};
        if(!account){items.push(blank);unmapped.push(item.sku);continue;}
        const {data:mappings,error}=await supabase.from('marketplace_product_mappings')
          .select('product_id,variant_id,physical_multiplier').eq('marketplace','mercado_livre').eq('channel_account_id',account.id).eq('external_item_key',item.sku);
        if(error)throw Error('Não foi possível consultar o SKU '+item.sku);
        const mapping=mappings?.length===1?mappings[0]:null;
        const product=rawProducts.find(p=>p.id===mapping?.product_id);
        if(!mapping||!product){items.push(blank);unmapped.push(item.sku);continue;}
        const presentations=await commercialPresentations.listForProduct(product.id);
        const candidates=presentations.filter(p=>p.is_active&&p.composition_mode!=='composite'&&Number(p.conversion_factor)===Number(mapping.physical_multiplier)&&p.variant_id===(mapping.variant_id??null));
        const presentation=candidates.length===1?candidates[0]:null;
        const variant=mapping.variant_id?saleVariants.find(v=>v.id===mapping.variant_id):null;
        if(!presentation||(mapping.variant_id&&!variant)){items.push(blank);unmapped.push(item.sku);continue;}
        const price=Math.round(getDefaultCommercialUnitPrice(product,variant,presentation)*100)/100;
        items.push({product_id:product.id,variant_id:mapping.variant_id??null,quantity:item.quantity*Number(mapping.physical_multiplier),commercial_quantity:item.quantity,unit_price:price,commercial_presentation:presentation});
      }
      if(epoch!==mlPdfEpoch.current)return;
      setMlPdf(parsed);setMlPdfFile(file);setMlPdfUnmapped(unmapped);
      setMercadoLivreAccounts(accounts??[]);
      // Only an explicitly authorized recovery of the same immutable PDF can
      // enter the existing-order attachment path. Ordinary duplicates stay blocked.
      const candidate=existing?.length===1?existing[0]:null;
      const recovery=(candidate?.operational_destination_details as {mercado_livre_pdf_recovery?:{authorized?:boolean;shipment_id?:string;document_sha256?:string}}|null)?.mercado_livre_pdf_recovery;
      const authorizedRecovery=Boolean(candidate&&account&&candidate.channel==='mercado_livre'&&candidate.channel_account_id===account.id
        &&['todo','preparing'].includes(candidate.operational_status??'')&&recovery?.authorized===true
        &&recovery.shipment_id===parsed.shipmentId&&recovery.document_sha256===parsed.documentSha256);
      if(authorizedRecovery&&candidate)setMlPdfCreatedId(candidate.id);
      else if(existing?.length)setMlPdfConflict('Envio já associado a '+existing.map(o=>o.internal_order_number||o.order_number||o.id).join(', ')+'. Confira a origem; nenhum pedido duplicado será criado.');
      setPendingSaleDocuments(current=>[...current.filter(d=>d.documentType!=='order_pdf'),{id:crypto.randomUUID(),documentType:'order_pdf',file}]);
      setNewSale(current=>({...current,
        customer_name:'MERCADO LIVRE',contact_id:'9b2048f9-17e1-4d93-a0e9-a48e75c2cab6',
        channel:'mercado_livre',channel_account_id:account?.id??'',marketplace_account:account?.name??'',
        order_number:'ML-ENV-'+parsed.shipmentId,order_type:'stock',due_date:parsed.dispatchDate,
        payment_status:'pendente',payment_method:'marketplace',financial_account_id:'',
        discount_amount:0,discount_text:'',shipping_amount:0,shipping_text:'',register_logistics_cost:false,
        operational_destination:'marketplace_logistica',logistics_mode:'Mercado Livre',
        operational_destination_details:{mercado_livre_pdf:{schema:'v1',shipment_id:parsed.shipmentId,seller_id:parsed.sellerId,sender:parsed.sender,
          buyer:{name:parsed.buyer,city:parsed.city,address:parsed.address,postal_code:parsed.postalCode},
          items:parsed.items,document_date:parsed.documentDate,dispatch_date:parsed.dispatchDate,document_sha256:parsed.documentSha256, declaration:{number:parsed.declarationNumber,series:parsed.declarationSeries,access_key:parsed.declarationAccessKey},item_identifiers:parsed.itemIdentifiers,
          financial_state:'nominal_catalog_price_pending_marketplace_report'}},
        items}));
    }catch(error){if(epoch===mlPdfEpoch.current)setMlPdfError(error instanceof Error?error.message:'Não foi possível ler o PDF.');}
    finally{if(epoch===mlPdfEpoch.current)setMlPdfBusy(false);}
  };

  // OPE-ML02: persist only an explicitly reviewed Mercado Livre SKU.
  const confirmMlPdfSkuMapping = async (index:number) => {
    if(!mlPdf||!mlPdf.items[index]||mlPdfMappingBusy||mlPdfBusy||mlPdfConflict||mlPdfCreatedId)return;
    const pdfItem=mlPdf.items[index];
    setMlPdfMappingBusy(true);
    try {
      const {data:{user},error:authError}=await supabase.auth.getUser();
      if(authError||!user||!appUser?.is_active||appUser.auth_user_id!==user.id
        ||(appUser.role??'').trim().toUpperCase()!=='ADMINISTRADOR')
        throw Error('Somente administrador autenticado pode confirmar um vínculo reutilizável.');
      const account=mercadoLivreAccounts.find(a=>a.id===newSale.channel_account_id);
      const selected=newSale.items[index];
      if(!account||!selected)throw Error('Selecione a loja e o produto da linha do PDF.');
      const presentations=await commercialPresentations.listForProduct(selected.product_id);
      const presentation=presentations.find(p=>p.id===selected.commercial_presentation?.id);
      const payload=buildMercadoLivrePdfMapping({
        sku:pdfItem.sku,title:pdfItem.title,pdfQuantity:pdfItem.quantity,
        sellerId:mlPdf.sellerId,accountId:account.id,accountName:account.name,
        accountSellerId:account.external_identifier??null,
        selectedProductId:selected.product_id,selectedVariantId:selected.variant_id,
        selectedQuantity:selected.commercial_quantity,presentation,
      });
      if(!rawProducts.some(p=>p.id===payload.product_id))throw Error('Produto não encontrado no catálogo.');
      const read=()=>supabase.from('marketplace_product_mappings')
        .select('id,product_id,variant_id,physical_multiplier')
        .eq('marketplace','mercado_livre').eq('channel_account_id',account.id)
        .eq('external_item_key',pdfItem.sku);
      const before=await read();
      if(before.error)throw Error('Falha ao conferir vínculos existentes.');
      if(before.data?.length)throw Error('SKU já cadastrado nesta loja. Reimporte o PDF; não sobrescrever.');
      if(!window.confirm('Confirmar vínculo reutilizável de '+pdfItem.sku+' com o produto selecionado?'))return;
      const {data:{user:again},error:recheckError}=await supabase.auth.getUser();
      if(recheckError||again?.id!==user.id)throw Error('Sessão alterada. Repita a operação.');
      const check=await read();
      if(check.error||check.data?.length)throw Error('SKU alterado por outra operação. Reimporte o PDF.');
      const inserted=await supabase.from('marketplace_product_mappings').insert(payload);
      const after=await read();
      const actual=after.data?.length===1?after.data[0]:null;
      if(after.error||!actual||actual.product_id!==payload.product_id
        ||(actual.variant_id??null)!==(payload.variant_id??null)
        ||Number(actual.physical_multiplier)!==payload.physical_multiplier)
        throw Error(inserted.error?'Gravação não confirmada: '+inserted.error.message:'Vínculo não comprovado após gravação.');
      setMlPdfUnmapped(current=>current.filter(s=>s!==pdfItem.sku));
      toast.success('SKU confirmado: os próximos PDFs desta loja reconhecerão o produto.');
    }catch(error){toast.error(error instanceof Error?error.message:'Falha ao registrar SKU.');}
    finally{setMlPdfMappingBusy(false);}
  };

  const performCreateOrder = async () => {
    if(mlPdfCreatedId&&mlPdfFile){
      try{await uploadOrderDocument({orderId:mlPdfCreatedId,documentType:'order_pdf',file:mlPdfFile,source:'operacoes',expectedSha256:mlPdf?.documentSha256});await separation.refreshDocumentsForOrder(mlPdfCreatedId);await refetch();toast.success('PDF anexado ao pedido existente.');resetMlPdf();setPendingSaleDocuments([]);setShowSaleDialog(false);}
      catch{toast.error('O pedido já existe; tente novamente apenas o anexo.');}
      return;
    }
    if(mlPdfBusy||mlPdfError||mlPdfConflict){toast.error('Resolva a pendência do PDF antes de criar.');return;}
    if(mlPdf&&(!mlPdfFile||!pendingSaleDocuments.some(d=>d.file===mlPdfFile&&d.documentType==='order_pdf')||!mlPdfPriceConfirmed||newSale.items.length!==mlPdf.items.length||newSale.items.some((i,n)=>!i.product_id||!i.commercial_presentation||i.commercial_quantity!==mlPdf.items[n].quantity||i.unit_price<=0)||newSale.channel!=='mercado_livre'||newSale.payment_status!=='pendente'||!newSale.operational_destination_details.mercado_livre_pdf)){
      toast.error('Confira o PDF, os itens e o valor nominal antes de criar o pedido.');return;
    }
    let mercadoLivreIdentity: ReturnType<typeof validateMercadoLivreIdentity> | undefined;
    if (isMercadoLivre) {
      try { mercadoLivreIdentity = validateMercadoLivreIdentity(newSale, mercadoLivreAccounts); }
      catch (error) { toast.error(error instanceof Error ? error.message : 'Confira a loja e o número da venda Mercado Livre.'); return; }
    }
    if ((newSale.payment_status === 'pago' || newSale.financial_account_id) && !commercialCashAccounts(financialAccounts).some(a => a.id === newSale.financial_account_id)) {
      toast.error('Selecione uma conta bancária ou caixa válida para o recebimento.');
      return;
    }
    if (missingSaleVariantProduct) {
      toast.error(`Selecione a variante física de ${missingSaleVariantProduct.name}.`);
      return;
    }
    const {
      items,
      discount_text,
      shipping_text,
      register_logistics_cost,
      logistics_cost_amount,
      logistics_cost_text,
      logistics_cost_status,
      logistics_cost_account_id,
      logistics_cost_date,
      ...saleData
    } = newSale;
    const pricedItems = items.map(item => ({
      item,
      price: parseBrazilianCurrencyInput(item._unit_price_text ?? String(item.unit_price ?? '')),
    }));
    if (pricedItems.some(({ price }) => !price)) {
      toast.error('Informe um valor unitário válido para cada item.');
      return;
    }
    if (register_logistics_cost && logistics_cost_amount <= 0) {
      toast.error('Informe o custo real do frete.');
      return;
    }
    if (register_logistics_cost && logistics_cost_status === 'pago' && !commercialCashAccounts(financialAccounts).some(a => a.id === logistics_cost_account_id)) {
      toast.error('Selecione a conta que pagou o frete.');
      return;
    }
    const mappedItems = pricedItems.flatMap(({ item, price }) => {
      const product = rawProducts.find(candidate => candidate.id === item.product_id);
      const variant = item.variant_id ? saleVariants.find(candidate => candidate.id === item.variant_id) : null;
      if (!product) throw new Error('Produto não encontrado.');
      return expandCommercialOrderItem(product, variant, item.commercial_quantity || 0, price!.number, item.commercial_presentation, undefined, { products: rawProducts, variants: saleVariants });
    });
    const result=await createOrder(
        { ...saleData, ...(mercadoLivreIdentity ?? {}), contact_id: newSale.contact_id || undefined,
          ...(mlPdf?{sale_request_key:await shipmentRequestKey(mlPdf.shipmentId),notes:'Importado de PDF Mercado Livre. Valor nominal do catálogo, líquido e liberação aguardam relatório financeiro.'}:{}) },
        mappedItems as Partial<OrderItem>[]
      );
    if (!result) return;
    if(mlPdf)setMlPdfCreatedId(result.id);
    if (register_logistics_cost) {
      try {
        await upsertOrderLogisticsExpense({
          orderId: result.id,
          orderNumber: result.order_number,
          amount: logistics_cost_amount,
          status: logistics_cost_status,
          accountId: logistics_cost_status === 'pago' ? logistics_cost_account_id : null,
          paymentDate: logistics_cost_status === 'pago' ? logistics_cost_date : null,
          dueDate: logistics_cost_status === 'pendente' ? logistics_cost_date : null,
          providerLabel: newSale.logistics_mode || newSale.operational_destination || null,
        });
      } catch (error) {
        console.error('FIN-F17: falha ao registrar custo logístico', error);
        toast.error(error instanceof Error ? error.message : 'Pedido criado, mas o custo do frete não pôde ser registrado.');
      }
    }
    const documentResults = await Promise.allSettled(
      pendingSaleDocuments.map(document => uploadOrderDocument({
        orderId: result.id,
        documentType: document.documentType,
        file: document.file,
        source: 'operacoes',
        expectedSha256: mlPdf && document.file===mlPdfFile?mlPdf.documentSha256:undefined,
      })),
    );
    if (documentResults.some(result => result.status === 'rejected')) {
      toast.error('Pedido criado, mas um documento não pôde ser anexado.');
      if(mlPdf && pendingSaleDocuments.some((d,i)=>d.file===mlPdfFile&&documentResults[i].status==='rejected')){
        setMlPdfCreatedId(result.id);await refetch();return;
      }
    }
    await separation.refreshDocumentsForOrder(result.id);
    await refetch();
    setPendingSaleDocuments([]);
    resetMlPdf();
    if (crmContactId && newSale.contact_id) {
      const orderNum = result.order_number || result.id.slice(0, 8);
      await addEntry(crmContactId, 'conversao', `🧾 Lead convertido em pedido #${orderNum}`, new Date().toISOString());
      setCrmContactId(null);
    }
    setShowSaleDialog(false);
    setNewSale({
      customer_name: '',
      contact_id: null,
      channel: 'direto',
      order_type: 'stock',
      due_date: '',
      financial_due_date: new Date().toISOString().slice(0, 10),
      payment_status: 'pendente',
      payment_method: '',
      financial_account_id: '',
      marketplace_account: '',
      channel_account_id: '',
      order_number: '',
      discount_amount: 0,
      shipping_amount: 0,
      discount_text: '',
      shipping_text: '',
      register_logistics_cost: false,
      logistics_cost_amount: 0,
      logistics_cost_text: '',
      logistics_cost_status: 'pago',
      logistics_cost_account_id: '',
      logistics_cost_date: new Date().toISOString().slice(0, 10),
      operational_destination: null,
      logistics_mode: '',
      operational_destination_details: {},
      items: [],
    });
  };

  const handleCreateOrder = async () => {
    if(mlPdfSubmit.current)return;
    mlPdfSubmit.current=true;setCreatingSale(true);
    try{await performCreateOrder();}
    catch(error){toast.error(error instanceof Error?error.message:'Não foi possível concluir o pedido. Confira a fila antes de tentar novamente.');}
    finally{mlPdfSubmit.current=false;setCreatingSale(false);}
  };
  const discardMlPdfDraft = () => {
    if(mlPdfCreatedId||mlPdfSubmit.current)return;
    if(mlPdf||newSale.order_number.startsWith('ML-ENV-')||newSale.operational_destination_details.mercado_livre_pdf){
      setNewSale(current=>({...current,customer_name:'',contact_id:null,channel:'direto',channel_account_id:'',marketplace_account:'',order_number:'',items:[],due_date:'',payment_method:'',operational_destination:null,logistics_mode:'',operational_destination_details:{}}));
    }
    setPendingSaleDocuments(current=>current.filter(d=>d.file!==mlPdfFile));
    resetMlPdf();
  };

  const addItemToSale = () => {
    setNewSale({
      ...newSale,
      items: [...newSale.items, { product_id: '', variant_id: null, quantity: 1, commercial_quantity: 1, unit_price: 0, commercial_presentation: null }],
    });
  };

  const duplicateSaleItemForFlavor = (index: number) => {
    const source = newSale.items[index];
    if (source?.commercial_presentation?.variant_id
      && source.commercial_presentation.composition_mode !== 'composite') {
      toast.info('Apresentação vinculada ao sabor anterior: selecione nova apresentação e quantidade.');
    }
    setNewSale(current => ({
      ...current,
      items: duplicateCommercialSaleLine(current.items, index),
    }));
  };

  const updateSaleItem = (index: number, field: keyof NewSaleItem, value: string | number | null) => {
    setNewSale((current) => {
      const items = [...current.items];
      if (!items[index]) return current;
      const next = { ...items[index] };
      if (field === '_unit_price_text' && value === null) delete next._unit_price_text;
      else (next as Record<string, unknown>)[field] = value;

      if (field === 'commercial_presentation') {
        const presentation = value as unknown as CommercialPresentation | null;
        // A composed kit resolves each physical variant through its components.
        // A simple presentation resolves the explicitly linked physical variant.
        next.variant_id = presentation?.composition_mode === 'composite'
          ? null
          : presentation?.variant_id ?? next.variant_id;
      }
      if (field === 'product_id') {
        const product = rawProducts.find(p => p.id === value);
        next.variant_id = null;
        next.commercial_presentation = null;
        next.commercial_quantity = 1;
        next.unit_price = product ? getDefaultCommercialUnitPrice(product) : 0;
        delete next._unit_price_text;
      }

      items[index] = next;
      return { ...current, items };
    });
  };

  const presentationKey = (productId: string, _variantId: string | null) => productId;
  const loadPresentations = useCallback(async (productId: string, variantId: string | null) => {
    const key = presentationKey(productId, variantId);
    if (!productId || presentationsByIdentity[key]) return;
    try {
      const data = await commercialPresentations.listForProduct(productId);
      setPresentationsByIdentity(current => ({ ...current, [key]: data }));
    } catch (error) { console.error('Erro ao carregar apresentações comerciais', error); }
  }, [commercialPresentations, presentationsByIdentity]);

  useEffect(() => {
    newSale.items.forEach(item => {
      const product = rawProducts.find(candidate => candidate.id === item.product_id);
      if (product) {
        void loadPresentations(item.product_id, item.variant_id);
      }
    });
  }, [newSale.items, rawProducts, loadPresentations]);

  const removeSaleItem = (index: number) => {
    const items = newSale.items.filter((_, i) => i !== index);
    setNewSale({ ...newSale, items });
  };

  const handleTabChange = useCallback((tab: OperationsTab) => {
    setActiveTab(tab);
    resetFilters();
  }, [setActiveTab, resetFilters]);

  const statusList = Object.entries(ORDER_STATUS).map(([key, value]) => ({ key, label: value.label }));
  const operationalStatusList = ORDER_OPERATIONAL_STATUS_LIST;

  /** Fase 1: seletor principal de Pedidos opera na dimensão operacional. */
  const handleOperationalStatusChange = useCallback(async (order: Order, newStatus: string) => {
    try {
      if (newStatus === 'finalized') {
        const result = await finalizeOrderOperational(order.id);
        toast.success(result.stock_result?.already_applied
          ? 'Pedido finalizado; estoque já estava baixado.'
          : 'Pedido finalizado e saída física registrada.');
      } else {
        await setOrderOperationalStatus(order.id, newStatus as 'todo' | 'preparing' | 'cancelled');
        toast.success('Situação operacional atualizada.');
      }
      refetch();
    } catch (error) {
      toast.error(describeFinalizationError(error));
    }
  }, [refetch]);

  if (loading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <p className="text-muted-foreground">Carregando operações...</p>
      </div>
    );
  }

  const renderContent = () => {
    switch (activeTab) {
      case 'overview':
        return (
          <div className="space-y-4">
            <KPICards kpis={kpis} stockValue={stockValue} />
            
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base">Pedidos Recentes</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                {recentOperationalOrders.map(order => (
                  <OrderCard 
                    key={order.id}
                    order={order}
                    orderChannels={ORDER_CHANNELS}
                    onStatusChange={handleOperationalStatusChange}
                  />
                ))}
                {operationalOrders.length > 3 && (
                  <Button 
                    variant="ghost" 
                    className="w-full"
                    onClick={() => handleTabChange('orders')}
                  >
                    Ver todos ({operationalOrders.length})
                  </Button>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base flex items-center gap-2">
                  <AlertTriangle className="h-4 w-4 text-amber-500" />
                  Estoque Baixo ({kpis.lowStock.length})
                </CardTitle>
              </CardHeader>
              <CardContent>
                {kpis.lowStock.length === 0 ? (
                  <p className="text-sm text-muted-foreground py-4 text-center">
                    Nenhum produto com estoque baixo
                  </p>
                ) : (
                  <div className="space-y-2">
                    {kpis.lowStock.slice(0, 3).map((identity) => (
                      <div key={`${identity.productId}:${identity.variantId ?? 'simple'}`} className="flex items-center justify-between gap-3 rounded-md border p-3">
                        <div className="min-w-0">
                          <p className="text-sm font-medium truncate">
                            {identity.productName}{identity.variantName ? ` · ${identity.variantName}` : ''}
                          </p>
                          <p className="text-xs text-muted-foreground truncate">{identity.sku}</p>
                        </div>
                        <Badge variant="destructive" className="shrink-0">
                          {identity.balance} / mín. {identity.minStock} {identity.unit}
                        </Badge>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>

            <StockOverviewViewer
              products={rawProducts as Product[]}
              getBalance={getProductBalance}
              categories={productCategories}
            />

            <LocationsManager />
          </div>
        );

      case 'orders':
        return (
          <div className="space-y-3">
            <OperationsSearchBar
              searchTerm={searchTerm}
              onSearchChange={setSearchTerm}
              categoryFilter={categoryFilter}
              onCategoryChange={setCategoryFilter}
              statusFilter={statusFilter}
              onStatusChange={setStatusFilter}
              categories={productCategories}
              statuses={operationalStatusList}
              placeholder="Buscar pedidos..."
              showCategoryFilter={false}
            />

            <OrdersDateFilter value={ordersDateFilter} onChange={setOrdersDateFilter} />
            
            <div className="flex justify-between items-center">
              <h2 className="text-lg font-semibold">Pedidos ({filteredOrders.length})</h2>
              <div className="flex gap-2">
                <Button size="lg" variant="outline" className="h-12 px-5" onClick={() => setShowShopeeImport(true)}>
                  <FileSpreadsheet className="h-5 w-5 mr-1" />
                  Importar Pedidos
                </Button>
                <Button
                  size="lg"
                  className="h-12 px-6"
                  onClick={() => setShowSaleDialog(true)}
                >
                  <Plus className="h-5 w-5 mr-2" />
                  Novo Pedido
                </Button>
              </div>
            </div>

            <Dialog open={showSaleDialog} onOpenChange={open => { if(!open&&(mlPdfCreatedId||mlPdfSubmit.current)){toast.error('Finalize o anexo pendente antes de fechar.');return;} setShowSaleDialog(open); if (!open) {setPendingSaleDocuments([]);discardMlPdfDraft();} }}>
              <DialogContent className="w-[calc(100vw-1rem)] max-w-3xl max-h-[calc(100dvh-1rem)] sm:max-h-[85vh] flex flex-col gap-0 overflow-hidden p-0">
                <DialogHeader className="shrink-0 border-b bg-background px-4 py-4 sm:px-6">
                  <DialogTitle>Novo Pedido</DialogTitle>
                </DialogHeader>
                <div className="min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden px-4 py-4 sm:px-6">
                  <div className="space-y-5 pb-4">
                  <section className="space-y-4 rounded-xl border bg-muted/20 p-3 sm:p-4">
                  <div className="space-y-2 rounded-lg border bg-background p-3">
                    <Label htmlFor="ml-pdf-import">Importar PDF Mercado Livre</Label>
                    <Input id="ml-pdf-import" type="file" accept="application/pdf,.pdf" disabled={mlPdfBusy||creatingSale||Boolean(mlPdfCreatedId)} onChange={e=>{const file=e.target.files?.[0];if(file)void importMlPdf(file);e.target.value='';}}/>
                    <p className="text-xs text-muted-foreground">Etiqueta com folha de produtos. Leitura local; o PDF original segue para a Separação.</p>
                    {(mlPdf||mlPdfError)&&!mlPdfCreatedId&&<Button type="button" variant="ghost" size="sm" disabled={creatingSale} onClick={discardMlPdfDraft}>Limpar importação e voltar ao cadastro manual</Button>}
                    {mlPdfBusy&&<p role="status">Lendo documento e consultando catálogo…</p>}
                    {mlPdfError&&<p role="alert" className="text-sm text-destructive">{mlPdfError}</p>}
                    {mlPdfConflict&&<p role="alert" className="text-sm text-destructive">{mlPdfConflict}</p>}
                    {mlPdf&&<div className="space-y-2 text-sm">
                      {mlPdfFile&&<p className="font-medium text-emerald-700">PDF selecionado: {mlPdfFile.name} · seguirá para a Separação.</p>}
                      <p><strong>Envio {mlPdf.shipmentId}</strong> · Vendedor {mlPdf.sellerId}</p>
                      {!newSale.channel_account_id&&<p className="text-amber-700">Vendedor ainda não mapeado: selecione a loja de origem.</p>}
                      <p>{mlPdf.buyer||'Destinatário não identificado'} · {mlPdf.city} · {mlPdf.postalCode}</p>
                      <p>{mlPdf.address}</p>
                      {mlPdf.items.map((item,i)=><p key={i}>{item.quantity} × {item.title} · {item.sku}</p>)}
                      {!!mlPdfUnmapped.length&&<div className="space-y-2 rounded border border-amber-500/40 p-2">
                        <p className="text-amber-700">SKU não reconhecido: selecione produto e apresentação na linha abaixo.</p>
                        {mlPdf.items.map((pdfItem,index)=>mlPdfUnmapped.includes(pdfItem.sku)&&<div key={index} className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <span>{pdfItem.quantity} × {pdfItem.title} · {pdfItem.sku}</span>
                          {(appUser?.role??'').trim().toUpperCase()==='ADMINISTRADOR'&&<Button type="button" size="sm" variant="outline"
                            disabled={mlPdfMappingBusy||creatingSale||!newSale.items[index]?.product_id||!newSale.items[index]?.commercial_presentation}
                            onClick={()=>void confirmMlPdfSkuMapping(index)}>
                            {mlPdfMappingBusy?'Conferindo…':'Confirmar e reutilizar SKU'}
                          </Button>}
                        </div>)}
                        <p className="text-muted-foreground">Apenas o administrador confirma o vínculo. Não altera estoque, preços ou pedidos existentes.</p>
                      </div>}
                      <label className="flex items-start gap-2"><input type="checkbox" checked={mlPdfPriceConfirmed} onChange={e=>setMlPdfPriceConfirmed(e.target.checked)}/> <span>Conferi a loja, produtos, quantidades, valor e vencimento provisórios do catálogo. O PDF não comprova líquido nem data de liberação.</span></label>
                    </div>}
                    {mlPdfCreatedId&&<p role="alert" className="text-amber-700">Pedido existente. Anexe o PDF original pelo botão abaixo, sem criar outra venda.</p>}
                  </div>
                  <h3 className="text-sm font-semibold">Contexto do pedido</h3>
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <Label>Cliente</Label>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-7 px-2 text-xs text-green-700 hover:text-green-800 hover:bg-green-50"
                        onClick={() => setShowNewContactFromSale(true)}
                      >
                        <Plus className="h-3.5 w-3.5 mr-1" />
                        Novo Cliente
                      </Button>
                    </div>
                    <ContactAutocomplete
                      value={newSale.customer_name}
                      contactId={newSale.contact_id}
                      onSelect={(contact, manualName) => {
                        if (contact) {
                          setNewSale({ 
                            ...newSale, 
                            customer_name: contact.name,
                            contact_id: contact.id,
                            ...(isManualMercadoLivreSale({ customer_name: contact.name, contact_id: contact.id }) ? { channel: 'mercado_livre' } : {}),
                          });
                        } else {
                          setNewSale({ 
                            ...newSale, 
                            customer_name: manualName || '',
                            contact_id: null,
                          });
                        }
                      }}
                      placeholder="Digite o nome do cliente..."
                    />
                    <ContactFormDialog
                      open={showNewContactFromSale}
                      onOpenChange={setShowNewContactFromSale}
                      onSave={async (data) => {
                        const newContact = await createContact({ ...data, type: 'cliente' });
                        if (newContact) {
                          setNewSale({
                            ...newSale,
                            customer_name: newContact.name,
                            contact_id: newContact.id,
                          });
                          setShowNewContactFromSale(false);
                        }
                      }}
                    />
                  </div>
                  <div>
                    <Label>Origem comercial</Label>
                    <Select
                      value={newSale.channel}
                      onValueChange={(v) => setNewSale({ ...newSale, channel: v, marketplace_account: '', channel_account_id: '', order_number: '' })}
                    >
                      <SelectTrigger className="h-12">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {OPERATIONS_MANUAL_ORDER_ORIGINS.map(key => (
                          <SelectItem key={key} value={key}>{ORDER_CHANNEL_LABEL[key]}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <Label>Prazo de Entrega</Label>
                    <Input
                      type="date"
                      className="h-12"
                      value={newSale.due_date}
                      onChange={(e) => setNewSale({ ...newSale, due_date: e.target.value })}
                    />
                  </div>
                  <div>
                    <Label>Tipo de atendimento</Label>
                    <Select value={newSale.order_type} onValueChange={(value: 'stock' | 'production') => setNewSale({ ...newSale, order_type: value })}>
                      <SelectTrigger className="h-12"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="stock">
                          <div className="flex flex-col"><span>Atender do estoque</span><span className="text-xs text-muted-foreground">A saída física continua sendo registrada somente na expedição.</span></div>
                        </SelectItem>
                        <SelectItem value="production">
                          <div className="flex flex-col"><span>Produzir</span><span className="text-xs text-muted-foreground">Demanda comercial que será atendida pelo fluxo operacional de produção.</span></div>
                        </SelectItem>
                      </SelectContent>
                    </Select>
                    {newSale.order_type === 'stock' && <p className="mt-1 text-xs text-amber-600">A baixa física será registrada somente na expedição.</p>}
                  </div>
                  </section>

                  <section className="space-y-3 rounded-xl border bg-muted/20 p-3 sm:p-4"><h3 className="text-sm font-semibold">Logística e destino</h3>
                  <OperationalDestinationFields
                    destination={newSale.operational_destination}
                    logisticsMode={newSale.logistics_mode}
                    details={newSale.operational_destination_details}
                    onChange={({ destination, logisticsMode, details }) => setNewSale({
                      ...newSale,
                      operational_destination: destination,
                      logistics_mode: logisticsMode,
                      operational_destination_details: details,
                    })}
                  />
                  </section>

                  <section className="space-y-3 rounded-xl border p-3 sm:p-4"><h3 className="text-sm font-semibold">Documentos</h3>
                  <PendingOrderDocumentsFields value={pendingSaleDocuments} onChange={setPendingSaleDocuments} />
                  </section>

                  <section className="space-y-3 rounded-xl border p-3 sm:p-4"><h3 className="text-sm font-semibold">Financeiro</h3>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <Label>Vencimento Financeiro</Label>
                      <Input type="date" className="h-12" value={newSale.financial_due_date}
                        onChange={e => setNewSale({ ...newSale, financial_due_date: e.target.value })} />
                    </div>
                    <div>
                      <Label>Situação</Label>
                      <Select value={newSale.payment_status} onValueChange={v => setNewSale({ ...newSale, payment_status: v as 'pendente' | 'pago' })}>
                        <SelectTrigger className="h-12"><SelectValue /></SelectTrigger>
                        <SelectContent><SelectItem value="pendente">A receber</SelectItem><SelectItem value="pago">Já recebido</SelectItem></SelectContent>
                      </Select>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <Label>Forma de Pagamento</Label>
                      <Select value={newSale.payment_method} onValueChange={v => setNewSale({ ...newSale, payment_method: v })}>
                        <SelectTrigger className="h-12"><SelectValue placeholder="Selecione" /></SelectTrigger>
                        <SelectContent><SelectItem value="pix">PIX</SelectItem><SelectItem value="dinheiro">Dinheiro</SelectItem><SelectItem value="cartao">Cartão</SelectItem><SelectItem value="boleto">Boleto</SelectItem><SelectItem value="marketplace">Marketplace</SelectItem></SelectContent>
                      </Select>
                    </div>
                    <div>
                      <Label>{newSale.payment_status === 'pago' ? 'Conta bancária ou caixa que recebeu' : 'Conta prevista para receber'}</Label>
                      <Select value={newSale.financial_account_id} onValueChange={v => setNewSale({ ...newSale, financial_account_id: v })}>
                        <SelectTrigger className="h-12"><SelectValue placeholder="Selecione" /></SelectTrigger>
                        <SelectContent>{commercialCashAccounts(financialAccounts).map(account => <SelectItem key={account.id} value={account.id}>{commercialAccountLabel(account)}</SelectItem>)}</SelectContent>
                      </Select>
                    </div>
                  </div>

                  {isMercadoLivre && <div className="grid gap-3 rounded-md border p-3">
                    <div>
                      <Label>Loja Mercado Livre (obrigatória)</Label>
                      <Select value={newSale.channel_account_id} onValueChange={id => {
                        const account = mercadoLivreAccounts.find(a => a.id === id);
                        setNewSale(current => ({ ...current, channel: 'mercado_livre', channel_account_id: id, marketplace_account: account?.name ?? '' }));
                      }}>
                        <SelectTrigger className="h-12"><SelectValue placeholder={mercadoLivreLoading ? 'Carregando lojas...' : 'Selecione a loja'} /></SelectTrigger>
                        <SelectContent>{mercadoLivreAccounts.map(account => <SelectItem key={account.id} value={account.id}>{account.name}</SelectItem>)}</SelectContent>
                      </Select>
                      {!mercadoLivreLoading && !mercadoLivreAccounts.length && <p className="text-xs text-destructive">Não foi possível carregar lojas ativas. Reabra o formulário para tentar novamente.</p>}
                    </div>
                    <div>
                      <Label>Número original da venda Mercado Livre (ou envio do PDF)</Label>
                      <Input className="h-12" inputMode="numeric" value={newSale.order_number} onChange={e => setNewSale(current => ({ ...current, order_number: e.target.value }))} placeholder="Número da venda no marketplace" />
                      <p className="text-xs text-muted-foreground">Não use o número interno PED. Quando ausente no PDF, ML-ENV identifica apenas o envio.</p>
                    </div>
                  </div>}
                  {!isMercadoLivre && newSale.channel === 'marketplace' && <div>
                    <Label>Conta do Marketplace</Label>
                    <Input className="h-12" value={newSale.marketplace_account}
                      onChange={e => setNewSale({ ...newSale, marketplace_account: e.target.value })}
                      placeholder="Nome do marketplace não formalizado" />
                    <p className="text-xs text-muted-foreground">Shopee entra pelo Hub; use Mercado Livre com a loja identificada.</p>
                  </div>}
                  </section>

                  <section className="space-y-3 rounded-xl border p-3 sm:p-4">
                    <div className="flex justify-between items-center mb-2">
                      <h3 className="text-sm font-semibold">Itens</h3>
                      <Button size="sm" variant="outline" onClick={addItemToSale}>
                        <Plus className="h-3 w-3 mr-1" />
                        Item
                      </Button>
                    </div>
                    {newSale.items.map((item, i) => (
                      <div key={i} className="mb-3 min-w-0 space-y-2 rounded-lg border bg-muted/10 p-2.5">
                      <div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2 sm:items-center" data-testid="commercial-order-item-grid">
                        <Select
                          value={item.product_id}
                          onValueChange={(v) => updateSaleItem(i, 'product_id', v)}
                        >
                          <SelectTrigger className="h-10 min-w-0">
                            <SelectValue placeholder="Produto" />
                          </SelectTrigger>
                          <SelectContent>
                            {sortProductsByCategory(rawProducts).map((p) => (
                              <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <Select
                          value={item.commercial_presentation?.id ?? '__direct__'}
                          disabled={!item.product_id}
                          onValueChange={(value) => {
                            const presentation = value === '__direct__' ? null : (presentationsByIdentity[presentationKey(item.product_id, item.variant_id)] ?? []).find(candidate => candidate.id === value) ?? null;
                            updateSaleItem(i, 'commercial_presentation', presentation as any);
                            updateSaleItem(i, 'commercial_quantity', 1);
                            const product = rawProducts.find(candidate => candidate.id === item.product_id);
                            const selectedVariantId = presentation?.composition_mode === 'composite' ? null : presentation?.variant_id ?? item.variant_id;
                            const variant = selectedVariantId ? saleVariants.find(candidate => candidate.id === selectedVariantId) : null;
                            updateSaleItem(i, 'unit_price', product ? getDefaultCommercialUnitPrice(product, variant, presentation) : 0);
                            updateSaleItem(i, '_unit_price_text', null);
                          }}
                        >
                          <SelectTrigger className="h-10 min-w-0"><SelectValue placeholder="Apresentação" /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="__direct__">Unidade direta</SelectItem>
                            {(presentationsByIdentity[presentationKey(item.product_id, item.variant_id)] ?? []).map(presentation => {
                              const options = presentationsByIdentity[presentationKey(item.product_id, item.variant_id)] ?? [];
                              const sameNameAnotherVariant = options.some(candidate =>
                                candidate.id !== presentation.id &&
                                candidate.name === presentation.name &&
                                candidate.variant_id !== presentation.variant_id
                              );
                              const variantName = sameNameAnotherVariant && presentation.variant_id
                                ? saleVariants.find(candidate => candidate.id === presentation.variant_id)?.variant_name
                                : null;
                              return <SelectItem key={presentation.id} value={presentation.id}>{presentation.name}{variantName ? ` · ${variantName}` : ''}</SelectItem>;
                            })}
                          </SelectContent>
                        </Select>
                {rawProducts.find(product => product.id === item.product_id)?.variation_mode === 'variacoes_fisicas' && item.commercial_presentation?.composition_mode !== 'composite' ? (
                          <Select
                            value={item.commercial_presentation?.variant_id ?? item.variant_id ?? ''}
                            disabled={Boolean(item.commercial_presentation?.variant_id)}
                            onValueChange={(variantId) => {
                              const variant = saleVariants.find(candidate => candidate.id === variantId);
                              const product = rawProducts.find(candidate => candidate.id === item.product_id);
                              const canonicalPrice = product ? getDefaultCommercialUnitPrice(product, variant) : 0;
                              setNewSale(current => ({
                                ...current,
                                items: current.items.map((currentItem, index) => index === i
                                  ? selectCommercialSaleLineVariant(currentItem, variantId || null, canonicalPrice) : currentItem),
                              }));
                            }}
                          >
                            <SelectTrigger className="h-10 min-w-0">
                              <SelectValue placeholder="Variante física" />
                            </SelectTrigger>
                            <SelectContent>
                              {saleVariants.filter(variant => variant.product_id === item.product_id).map(variant => (
                                <SelectItem key={variant.id} value={variant.id}>{variant.variant_name} · {variant.sku}</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        ) : <div className="hidden sm:block" />}
                        <Input
                          type="number"
                          className="h-10"
                          placeholder="Qtd"
                          value={item.commercial_quantity}
                          onChange={(e) => updateSaleItem(i, 'commercial_quantity', Number(e.target.value) || 0)}
                        />
                        <CurrencyInput
                          className="h-10 w-full min-w-0 text-right tabular-nums"
                          aria-label="Valor unitário"
                          placeholder="R$ 0,00"
                          value={item._unit_price_text ?? formatBrazilianCurrencyInput(item.unit_price ?? 0)}
                          onValueChange={(v) => {
                            const parsed = parseBrazilianCurrencyInput(v);
                            setNewSale((current) => {
                              const items = [...current.items];
                              if (!items[i]) return current;
                              items[i] = { ...items[i], _unit_price_text: v, ...(parsed ? { unit_price: parsed.number } : {}) };
                              return { ...current, items };
                            });
                          }}
                          onValueCommit={(parsed) => {
                            if (parsed) updateSaleItem(i, 'unit_price', parsed.number);
                          }}
                        />
                      </div>
                      <div className="flex min-w-0 flex-wrap items-center justify-end gap-2" data-testid="commercial-order-item-actions">
                        <Button type="button" size="sm" variant="outline" className="h-9 min-w-0 gap-1.5"
                          aria-label="Duplicar item para outro sabor" title="Duplica o produto; selecione a nova variante física"
                          disabled={!item.product_id} onClick={() => duplicateSaleItemForFlavor(i)}>
                          <Copy className="h-4 w-4 shrink-0" />
                          Duplicar sabor
                        </Button>
                        <Button type="button" size="sm" variant="ghost" className="h-9 gap-1.5"
                          aria-label="Remover item" onClick={() => removeSaleItem(i)}>
                          <Trash2 className="h-4 w-4 shrink-0" />
                          Remover
                        </Button>
                      </div>
                      {item.commercial_presentation?.composition_mode === 'composite' ? (
                        <p className="text-xs text-muted-foreground">
                          Composição para separação: {(item.commercial_presentation.components ?? []).map(c => `${Number(c.quantity) * Number(item.commercial_quantity)} un. de ${saleVariants.find(v => v.id === c.variant_id)?.variant_name ?? 'variante'}`).join(' + ')}
                        </p>
                      ) : <p className="text-xs text-muted-foreground">Estoque: {formatSaleItemStockBalance(item)} · quantidade física: {(item.commercial_quantity || 0) * (item.commercial_presentation?.conversion_factor ?? 1)} {isAmendoimAM3(item.commercial_presentation?.id) ? 'saco' : getPhysicalIdentityUnit(rawProducts.find(product => product.id === item.product_id), item.variant_id ? saleVariants.find(variant => variant.id === item.variant_id) : null)}</p>}
                      </div>
                    ))}
                    {missingSaleVariantProduct && (
                      <p className="mt-2 text-sm text-destructive">
                        Selecione a variante física de {missingSaleVariantProduct.name}.
                      </p>
                    )}

                    <div className="grid grid-cols-1 gap-3 pt-2 sm:grid-cols-2">
                      <div>
                        <Label>Desconto</Label>
                        <DecimalInput
                          className="h-10"
                          placeholder="0,00"
                          value={newSale.discount_text}
                          onValueChange={(v) => setNewSale({ ...newSale, discount_text: v })}
                          onValueCommit={(parsed) => {
                            setNewSale((prev) => ({
                              ...prev,
                              discount_amount: parsed?.number ?? 0,
                              discount_text: parsed?.normalized ?? '',
                            }));
                          }}
                          min={0}
                          maxDecimals={2}
                        />
                      </div>
                      <div>
                        <Label>Frete cobrado do cliente</Label>
                        <DecimalInput
                          className="h-10"
                          placeholder="0,00"
                          value={newSale.shipping_text}
                          onValueChange={(v) => setNewSale({ ...newSale, shipping_text: v })}
                          onValueCommit={(parsed) => {
                            setNewSale((prev) => ({
                              ...prev,
                              shipping_amount: parsed?.number ?? 0,
                              shipping_text: parsed?.normalized ?? '',
                            }));
                          }}
                          min={0}
                          maxDecimals={2}
                        />
                      </div>
                    </div>

                    {(
                      <div className="space-y-3 rounded-lg border bg-muted/20 p-3">
                        <div className="flex items-center justify-between gap-3">
                          <div>
                            <Label>Registrar custo do frete no Financeiro</Label>
                            <p className="text-xs text-muted-foreground">
                              O frete cobrado já compõe o valor a receber. Registre aqui somente o custo real pago pela empresa.
                            </p>
                          </div>
                          <Switch
                            checked={newSale.register_logistics_cost}
                            onCheckedChange={(checked) => setNewSale(prev => ({
                              ...prev,
                              register_logistics_cost: checked,
                              // O custo efetivo é informado explicitamente, sem copiar o frete cobrado.
                            }))}
                          />
                        </div>

                        {newSale.register_logistics_cost && (
                          <div className="space-y-3">
                            <FreightMarginSummary charged={newSale.shipping_amount} cost={newSale.logistics_cost_amount > 0 ? newSale.logistics_cost_amount : null} />
                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                              <div>
                                <Label>Custo real do frete</Label>
                                <DecimalInput
                                  className="h-10"
                                  placeholder="0,00"
                                  value={newSale.logistics_cost_text}
                                  onValueChange={(v) => setNewSale({ ...newSale, logistics_cost_text: v })}
                                  onValueCommit={(parsed) => setNewSale(prev => ({
                                    ...prev,
                                    logistics_cost_amount: parsed?.number ?? 0,
                                    logistics_cost_text: parsed?.normalized ?? '',
                                  }))}
                                  min={0}
                                  maxDecimals={2}
                                />
                              </div>
                              <div>
                                <Label>Situação do custo</Label>
                                <Select
                                  value={newSale.logistics_cost_status}
                                  onValueChange={(value: 'pago' | 'pendente') => setNewSale({ ...newSale, logistics_cost_status: value })}
                                >
                                  <SelectTrigger className="h-10"><SelectValue /></SelectTrigger>
                                  <SelectContent>
                                    <SelectItem value="pago">Já pago</SelectItem>
                                    <SelectItem value="pendente">A pagar</SelectItem>
                                  </SelectContent>
                                </Select>
                              </div>
                            </div>
                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                              {newSale.logistics_cost_status === 'pago' && (
                                <div>
                                  <Label>Conta bancária ou caixa que pagou</Label>
                                  <Select
                                    value={newSale.logistics_cost_account_id}
                                    onValueChange={value => setNewSale({ ...newSale, logistics_cost_account_id: value })}
                                  >
                                    <SelectTrigger className="h-10"><SelectValue placeholder="Selecione" /></SelectTrigger>
                                    <SelectContent>
                                      {commercialCashAccounts(financialAccounts).map(account => <SelectItem key={account.id} value={account.id}>{commercialAccountLabel(account)}</SelectItem>)}
                                    </SelectContent>
                                  </Select>
                                </div>
                              )}
                              <div>
                                <Label>{newSale.logistics_cost_status === 'pago' ? 'Data do pagamento' : 'Vencimento'}</Label>
                                <Input
                                  type="date"
                                  className="h-10"
                                  value={newSale.logistics_cost_date}
                                  onChange={e => setNewSale({ ...newSale, logistics_cost_date: e.target.value })}
                                />
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {newSale.items.length > 0 && (
                      <div className="mt-3 space-y-1 text-sm">
                        <div className="flex items-center justify-between text-muted-foreground">
                          <span>Subtotal</span>
                          <span>{formatCurrency(saleSubtotal)}</span>
                        </div>
                        <div className="flex items-center justify-between text-muted-foreground">
                          <span>Desconto</span>
                          <span>- {formatCurrency(newSale.discount_amount)}</span>
                        </div>
                        <div className="flex items-center justify-between text-muted-foreground">
                          <span>Frete</span>
                          <span>{formatCurrency(newSale.shipping_amount)}</span>
                        </div>
                        <div className="flex items-center justify-between pt-2 border-t font-medium">
                          <span>Total</span>
                          <span>{formatCurrency(saleTotal)}</span>
                        </div>
                      </div>
                    )}
                  </section>

                </div>
                </div>
                <div className="shrink-0 border-t bg-background px-4 py-3 pb-safe-bottom sm:px-6">
                  <Button onClick={handleCreateOrder} disabled={creatingSale||mlPdfBusy||Boolean(mlPdfError)||Boolean(mlPdfConflict)||(!mlPdfCreatedId&&(Boolean(missingSaleVariantProduct) || (isMercadoLivre && (mercadoLivreLoading || !newSale.channel_account_id || (!/^\d{10,25}$/.test(newSale.order_number.trim().replace(/^#\s*/, '')) && !(mlPdf&&newSale.order_number==='ML-ENV-'+mlPdf.shipmentId)))) || Boolean(mlPdf&&!mlPdfPriceConfirmed)))} className="w-full h-12 text-base">
                    {creatingSale?'Salvando…':mlPdfCreatedId?'Anexar PDF ao pedido existente':'Criar Pedido'}
                  </Button>
                </div>
              </DialogContent>
            </Dialog>

            {/* View toggle */}
            <div className="flex justify-end">
              <ToggleGroup type="single" value={ordersViewMode} onValueChange={(v) => v && setOrdersViewMode(v as 'list' | 'grid')}>
                <ToggleGroupItem value="list" aria-label="Lista" className="gap-1.5 text-xs">
                  <List className="h-4 w-4" />
                  Lista
                </ToggleGroupItem>
                <ToggleGroupItem value="grid" aria-label="Cards" className="gap-1.5 text-xs">
                  <LayoutGrid className="h-4 w-4" />
                  Cards
                </ToggleGroupItem>
              </ToggleGroup>
            </div>

            {filteredOrders.length === 0 ? (
              <Card className="p-8 text-center">
                <p className="text-muted-foreground">
                  {searchTerm || statusFilter !== 'all' ? 'Nenhum pedido encontrado.' : 'Nenhum pedido ainda.'}
                </p>
              </Card>
            ) : ordersViewMode === 'list' ? (
              <div className="space-y-3">
                {filteredOrders.map((order) => (
                  <OrderCard
                    key={order.id}
                    order={order as Order}
                    orderChannels={ORDER_CHANNELS}
                    onStatusChange={handleOperationalStatusChange}
                    onClick={(o) => setEditingOrder(rawOrders.find(ord => ord.id === o.id) || null)}
                  />
                ))}
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
                {filteredOrders.map((order) => (
                  <OrderGridCard
                    key={order.id}
                    order={order as Order}
                    orderChannels={ORDER_CHANNELS}
                    onStatusChange={handleOperationalStatusChange}
                    onClick={(o) => setEditingOrder(rawOrders.find(ord => ord.id === o.id) || null)}
                  />
                ))}
              </div>
            )}
          </div>
        );

      case 'separation':
        return <OrderSeparationBoard
          orders={rawOrders}
          reading={separation.loading}
          readError={separation.readError}
          onRetryRead={separation.retryRead}
          onShopeeReconciled={async()=>{await Promise.all([refetch(),separation.refetch()]);}}
          showEconomicEvidence={appUser?.role?.trim().toLocaleUpperCase('pt-BR') === 'ADMINISTRADOR'}
          shopeeLogisticsSelection={shopeeLogisticsSelection}
          separationByOrderId={separation.separationByOrderId}
          documentsByOrderId={separation.documentsByOrderId}
          onPrint={async (order, document) => {
            if(isMercadoLivrePdfOrder(order)){
              const original=selectMercadoLivreOrderPdf(order,separation.documentsByOrderId.get(order.id)??[]);
              if(!document){
                printOrderSummary(order);
                toast.success('Composição interna aberta; separação preservada.');
                return;
              }
              if(document.id!==original?.id){
                await separation.openDocument(document);
                toast.success('Documento complementar aberto; separação preservada.');
                return;
              }
              await separation.openDocument(document,mercadoLivrePdfHash(order));
              await separation.markPrinted(order.id);
              toast.success('PDF original aberto para impressão.');
              return;
            }
            // Apenas a etiqueta oficial inicia a separação quando ela está disponível.
            const hasShippingLabel = (separation.documentsByOrderId.get(order.id) ?? [])
              .some(item => item.document_type === 'shipping_label');
            if (document) await separation.openDocument(document);
            else printOrderSummary(order);
            if ((order.sale_origin === 'shopee_open_platform' || hasShippingLabel)
                && document?.document_type !== 'shipping_label') {
              toast.success('Documento complementar aberto; separação preservada.');
              return;
            }
            // Falha ao abrir não marca impressão nem avança A FAZER → EM PREPARAÇÃO.
            await separation.markPrinted(order.id);
            toast.success(document ? 'Impressão registrada; documento aberto.' : 'Impressão registrada.');
          }}
          onPrintCombined={async (order, label) => {
            const toastId = toast.loading('Preparando etiqueta combinada. Aguarde nesta aba do Painel...');
            try {
              const pages = await prepareCombinedShopeeLabel(order, label);
              const urls = pages.map(page => URL.createObjectURL(page));
              setCombinedPrintPreview({ orderId: order.id, pages, urls, marketplace: isMercadoLivrePdfOrder(order)?'Mercado Livre':'Shopee' });
              toast.success('Etiqueta combinada pronta para conferência.');
            } finally {
              toast.dismiss(toastId);
            }
          }}
          onFinalize={async order => {
            if(isMercadoLivrePdfOrder(order)&&!selectMercadoLivreOrderPdf(order,separation.documentsByOrderId.get(order.id)??[]))throw Error('Anexe o PDF original antes de finalizar.');
            const result = await separation.finalize(order.id);
            toast.success(result.stock_result?.already_applied ? 'Separação finalizada; estoque já estava baixado.' : 'Separação finalizada e saída física registrada.');
            refetch();
          }}
          onSetDestination={async (orderId, destination) => {
            await separation.updateOrderOperationalDestination(orderId, destination);
            await refetch();
            toast.success('Destino operacional definido.');
          }}
          onAttachDocument={async document => {
            await separation.uploadDocument(document);
            toast.success('Documento anexado ao pedido.');
          }}
        />;

      case 'products':
        return (
          <div className="space-y-3">
            <OperationsSearchBar
              searchTerm={searchTerm}
              onSearchChange={setSearchTerm}
              categoryFilter={categoryFilter}
              onCategoryChange={setCategoryFilter}
              statusFilter={statusFilter}
              onStatusChange={setStatusFilter}
              categories={productCategories}
              onManageCategories={() => setShowCategoriesManager(true)}
              statuses={[]}
              placeholder="Buscar produtos..."
              showStatusFilter={false}
            />

            <details className="rounded-lg border p-3">
              <summary className="cursor-pointer font-medium">Grupos de matérias-primas e substituições</summary>
              <div className="mt-3"><SupplyGroupsManager /></div>
            </details>

            <ProductsSubFilters
              value={productsSubFilter}
              onChange={setProductsSubFilter}
            />

            <div className="flex flex-wrap justify-between items-center gap-2">
              <h2 className="text-lg font-semibold">Produtos ({productsTabList.length})</h2>
              <div className="flex flex-wrap items-center gap-2">
              <Button type="button" variant="outline" onClick={() => setShowProductConversion(true)}>
                <GitMerge className="mr-2 h-4 w-4" />
                Converter em Mestre + Variantes
              </Button>
              <ProductCatalogImportExport products={rawProducts as Product[]} categories={productCategories} onImported={refetch} />
              <Dialog open={showProductDialog} onOpenChange={setShowProductDialog}>
                <DialogTrigger asChild>
                  <Button size="lg" className="h-12 px-6">
                    <Plus className="h-5 w-5 mr-2" />
                    Novo
                  </Button>
                </DialogTrigger>
                <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
                  <DialogHeader>
                    <DialogTitle>Novo Produto</DialogTitle>
                  </DialogHeader>
                  <div className="space-y-4">
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <Label>SKU</Label>
                        <Input
                          className="h-12"
                          value={newProduct.sku || ''}
                          onChange={(e) => setNewProduct({ ...newProduct, sku: e.target.value })}
                          placeholder="Código único"
                        />
                      </div>
                      <div>
                        <Label>Unidade física de controle</Label>
                        <Input className="h-12" value={newProduct.unit || 'un'} onChange={(e) => setNewProduct({ ...newProduct, unit: e.target.value })} placeholder="Ex.: un, g, kg, ml, L, m ou cm" />
                        <p className="mt-1 text-xs text-muted-foreground">Usada por Estoque, BOM, Produção e MRP para controlar fisicamente este produto.</p>
                      </div>
                    </div>
                    <div>
                      <Label>Nome</Label>
                      <Input
                        className="h-12"
                        value={newProduct.name || ''}
                        onChange={(e) => setNewProduct({ ...newProduct, name: e.target.value })}
                      />
                    </div>
                    <div>
                      <Label>Categoria</Label>
                      <Select
                        value={newProduct.category || ''}
                        onValueChange={(v) => setNewProduct({ ...newProduct, category: v })}
                      >
                        <SelectTrigger className="h-12">
                          <SelectValue placeholder="Selecione..." />
                        </SelectTrigger>
                        <SelectContent>
                          {productCategories.map((cat) => (
                            <SelectItem key={cat} value={cat}>{cat}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div>
                      <Label>Descrição</Label>
                      <Textarea
                        value={newProduct.description || ''}
                        onChange={(e) => setNewProduct({ ...newProduct, description: e.target.value })}
                        rows={2}
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <Label>Estoque Mínimo</Label>
                        <Input
                          type="number"
                          className="h-12"
                          value={newProduct.min_stock || 0}
                          onChange={(e) => setNewProduct({ ...newProduct, min_stock: parseInt(e.target.value) || 0 })}
                        />
                      </div>
                      <div>
                        <Label>Preço (R$)</Label>
                        <DecimalInput
                          className="h-12"
                          value={newProductPriceText}
                          onValueChange={setNewProductPriceText}
                          onValueCommit={(parsed) => {
                            setNewProduct({ ...newProduct, price: parsed ? parsed.number : null });
                          }}
                          min={0}
                          maxDecimals={10}
                        />
                      </div>
                    </div>
                    <div>
                      <Label>Custo (R$)</Label>
                      <DecimalInput
                        className="h-12"
                        value={newProductCostText}
                        onValueChange={setNewProductCostText}
                        onValueCommit={(parsed) => {
                          setNewProduct({ ...newProduct, cost: parsed ? parsed.number : null });
                        }}
                        min={0}
                        maxDecimals={10}
                      />
                    </div>
                    <div className="rounded-lg border p-3 space-y-3">
                      <p className="font-medium">Como este produto funciona?</p>
                      <div className="flex items-center justify-between gap-3"><Label>Comprado de fornecedor</Label><Switch checked={newProductPurchased} onCheckedChange={setNewProductPurchased} /></div>
                      <div className="flex items-center justify-between gap-3"><Label>Fabricado por nós</Label><Switch checked={newProductManufactured} onCheckedChange={(value) => { setNewProductManufactured(value); if (!value) setNewProductIntermediate(false); }} /></div>
                      {newProductManufactured && <div className="flex items-center justify-between gap-3"><Label>Usado como componente de outros produtos</Label><Switch checked={newProductIntermediate} onCheckedChange={setNewProductIntermediate} /></div>}
                    </div>
                    <div className="rounded-lg border p-3 space-y-3">
                      <div className="flex items-center justify-between gap-3"><div><p className="font-medium">Possui versões físicas diferentes?</p><p className="text-xs text-muted-foreground">Ex.: sabores, pesos ou embalagens.</p></div><Switch checked={newProductHasVariants} onCheckedChange={setNewProductHasVariants} /></div>
                      {newProductHasVariants && <div><Label>Variantes iniciais</Label><Textarea value={newVariantNames} onChange={(e) => setNewVariantNames(e.target.value)} placeholder="Uma por linha ou separadas por vírgula&#10;Brigadeiro&#10;Morango" rows={3} /><p className="mt-1 text-xs text-muted-foreground">Você poderá complementar SKU, preço e atributos depois em Variações.</p></div>}
                    </div>
                    <div className="flex items-center justify-between gap-3"><Label>Ativar ao salvar</Label><Switch checked={newProduct.is_active !== false} onCheckedChange={(is_active) => setNewProduct({ ...newProduct, is_active })} /></div>
                    <Button onClick={handleAddProduct} disabled={savingNewProduct} className="w-full h-12 text-base">
                      {savingNewProduct ? 'Salvando...' : 'Salvar produto'}
                    </Button>
                  </div>
                </DialogContent>
              </Dialog>
              </div>
            </div>

            <div className="grid gap-3 grid-cols-1">
              {productsTabList.length === 0 ? (
                <Card className="p-8 text-center col-span-full">
                  <p className="text-muted-foreground">
                    {searchTerm || categoryFilter !== 'all' ? 'Nenhum produto encontrado.' : 'Nenhum produto ainda.'}
                  </p>
                </Card>
              ) : (
                productsTabList.map((product) => (
                  <ProductCard
                    key={product.id}
                    product={product as Product}
                    balance={getProductBalance(product.id)}
                    onEdit={setEditingProduct}
                    linkedIdeas={productIdeasMap[product.id]}
                    platformsMap={platformsById}
                  />
                ))
              )}
            </div>
          </div>
        );

      case 'inventory':
        return (
          <div className="space-y-3">
            <OperationsSearchBar
              searchTerm={searchTerm}
              onSearchChange={setSearchTerm}
              categoryFilter={categoryFilter}
              onCategoryChange={setCategoryFilter}
              statusFilter={statusFilter}
              onStatusChange={setStatusFilter}
              categories={productCategories}
              onManageCategories={() => setShowCategoriesManager(true)}
              statuses={[]}
              placeholder="Buscar no estoque..."
              showStatusFilter={false}
            />

            <div className="flex gap-2 overflow-x-auto pb-2">
              {locations.map(loc => (
                <Badge key={loc.id} variant="secondary" className="shrink-0">
                  <Warehouse className="h-3 w-3 mr-1" />
                  {loc.name}
                </Badge>
              ))}
            </div>
            
            <div className="flex justify-between items-center">
              <h2 className="text-lg font-semibold">Estoque ({filteredProducts.length})</h2>
              <Button 
                onClick={openStockCheckWizard}
                variant="outline"
                className="h-10 gap-2 border-amber-500 text-amber-600 hover:bg-amber-50"
              >
                <ClipboardCheck className="h-4 w-4" />
                Atualizar Estoque
              </Button>
            </div>

            <PurchasePresentationManager products={rawProducts} />
            <BiscuitBoxStockManager onConverted={refetch} />
            <GlucodrySealedStockManager onConverted={refetch} />
            <FourSealedStockManager onConverted={refetch} />
            <AmendoimPhysicalStockManager onConverted={refetch} />

            <div className="space-y-3">
              {filteredProducts.map((product) => {
                const isMaster = (product as any).variation_mode === 'variacoes_fisicas';
                if (isMaster) {
                  const variants = masterVariants[product.id] || [];
                  return (
                    <Card key={product.id} className="p-3 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-medium truncate">{product.name}</p>
                          <p className="text-xs text-muted-foreground">
                            Produto Mestre — movimente as variantes abaixo
                          </p>
                        </div>
                        <Badge variant="secondary">{variants.length} variante(s)</Badge>
                      </div>
                      <div className="space-y-2 pl-3 border-l-2 border-muted">
                        {variants.length === 0 && (
                          <p className="text-xs text-muted-foreground py-1">
                            Nenhuma variante ativa. Cadastre variações na aba Produtos.
                          </p>
                        )}
                        {variants.map((variant) => {
                          const vBalance = getVariantBalance(product.id, variant.id);
                          return (
                            <div
                              key={variant.id}
                              className="flex items-center justify-between gap-2 rounded-md bg-muted/40 p-2"
                            >
                              <div className="min-w-0">
                                <p className="text-sm font-medium truncate">
                                  {product.name} / {variant.variant_name}
                                </p>
                                <p className="text-xs text-muted-foreground truncate">{variant.sku}</p>
                              </div>
                              <div className="flex flex-wrap items-center justify-end gap-2">
                                <Badge title="Saldo da identidade na unidade física, sem somar outros estados" variant="secondary">
                                  Base: {vBalance} {getPhysicalIdentityUnit(product, variant)}
                                </Badge>
                                <Button type="button" size="sm" variant="outline" className="h-8" onClick={() => setStockCostIdentity({ productId: product.id, variantId: variant.id })}>
                                  Estoque e custos
                                </Button>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="h-8"
                                  onClick={() => setMovementProduct({
                                    id: product.id,
                                    name: `${product.name} / ${variant.variant_name}`,
                                    variantId: variant.id,
                                  })}
                                >
                                  <Warehouse className="h-3.5 w-3.5 mr-1" />
                                  Movimentar
                                </Button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </Card>
                  );
                }
                return (
                  <ProductCard
                    key={product.id}
                    product={product as Product}
                    balance={getInventoryBalanceByIdentity(storeInventory, product.id, null)}
                    onEdit={setEditingProduct}
                    onMovement={(p) => setMovementProduct({ id: p.id, name: p.name })}
                    onHistory={setHistoryProductId}
                    showInventoryActions
                    linkedIdeas={productIdeasMap[product.id]}
                    platformsMap={platformsById}
                  />
                );
              })}
            </div>
            <ProductCostMarginIntelligenceDialog
              productId={stockCostIdentity?.productId ?? null}
              variantId={stockCostIdentity?.variantId}
              open={stockCostIdentity !== null}
              onOpenChange={open => { if (!open) setStockCostIdentity(null); }}
              inventoryContext
            />
          </div>
        );

      case 'production':
        return <div className="space-y-4">
          {appUser?.role?.trim().toLocaleUpperCase('pt-BR') === 'ADMINISTRADOR' && (
            <Link to="/operacoes/nossa-producao" className="block">
              <Button className="h-14 w-full rounded-xl text-lg font-bold" type="button">
                <Factory className="mr-2 h-5 w-5" /> Nossa Produção — acompanhar equipe
              </Button>
            </Link>
          )}
          <ProductionTab products={rawProducts} onRefetch={refetch} showEconomicEvidence={appUser?.role?.trim().toLocaleUpperCase('pt-BR') === 'ADMINISTRADOR'} />
        </div>;

      case 'purchases':
        return <PurchasesTab products={rawProducts} />;

      case 'mrp':
        return <MRPTab />;

      case 'calendar':
        return (
          <OperationsCalendarTab
            orders={rawOrders}
            orderStatus={ORDER_STATUS}
            onOrderClick={setEditingOrder}
            onDateChange={updateOrderDueDate}
          />
        );

      default:
        return null;
    }
  };

  return (
    <div className="min-h-screen bg-background no-overflow-x">
      {/* Header - Sticky with safe area */}
      <header className="sticky top-0 z-40 bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/80 border-b safe-area-pt">
        <div className="flex items-center justify-between px-4 h-14">
          <div className="flex items-center gap-3 min-w-0">
            <Link to="/">
              <Button variant="ghost" size="icon" className="h-10 w-10 shrink-0">
                <ArrowLeft className="h-5 w-5" />
              </Button>
            </Link>
            <h1 className="text-lg sm:text-xl font-bold truncate">Operações</h1>
          </div>
          <div className="hidden sm:block">
            <KPICards kpis={kpis} compact />
          </div>
        </div>
      </header>

      {/* Main Content - with bottom padding for fixed nav */}
      <main className="px-4 pt-2 pb-bottom-nav space-y-4 no-overflow-x">
        <OperationsTopTabs activeTab={activeTab} onTabChange={handleTabChange} />
        {activeTab==='overview'&&appUser?.role?.trim().toLocaleUpperCase('pt-BR')==='ADMINISTRADOR'&&<Button variant="outline" asChild><Link to={COST_MANAGEMENT_PATH}><DollarSign className="mr-2 h-4 w-4"/>Gestão de Custos B1–B9</Link></Button>}
        {renderContent()}
      </main>

      {/* Bottom Navigation */}
      <OperationsBottomNav activeTab={activeTab} onTabChange={handleTabChange} />

      {/* Edit Product Dialog */}
      <Dialog open={!!editingProduct} onOpenChange={(open) => !open && setEditingProduct(null)}>
        <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Editar Produto</DialogTitle>
          </DialogHeader>
          {editingProduct && (
            <div className="space-y-4">
              <ProductGallery
                productId={editingProduct.id}
                mediaUrls={editingProduct.media_urls || []}
                coverImageUrl={editingProduct.cover_image_url}
                onUpdate={(urls, cover) => setEditingProduct({
                  ...editingProduct,
                  media_urls: urls,
                  cover_image_url: cover,
                })}
              />

              <div className="border-t pt-4">
                <BOMEditor
                  productId={editingProduct.id}
                  productName={editingProduct.name}
                  availableComponents={rawProducts.map(p => ({
                    id: p.id,
                    name: p.name,
                    sku: p.sku,
                    unit: p.unit,
                  }))}
                />
              </div>

              <ProductVariantsPanel product={editingProduct} />

              <CommercialPresentationManager product={editingProduct} />
              
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label>SKU</Label>
                  <Input
                    className="h-12"
                    value={editingProduct.sku}
                    onChange={(e) => setEditingProduct({ ...editingProduct, sku: e.target.value })}
                  />
                </div>
                <div>
                  <Label>Unidade física de controle</Label>
                  <Input className="h-12" value={editingProduct.unit} onChange={(e) => setEditingProduct({ ...editingProduct, unit: e.target.value })} placeholder="Ex.: un, g, kg, ml, L, m ou cm" />
                  <p className="mt-1 text-xs text-muted-foreground">Usada por Estoque, BOM, Produção e MRP para controlar fisicamente este produto.</p>
                </div>
              </div>
              
              {canEditDensity&&<div className="rounded border p-3 space-y-2">
                <Label>Conversão de receita: litros para gramas</Label>
                <Input aria-label="Gramas por litro" inputMode="decimal" value={densityText} onChange={e=>{setDensityText(e.target.value);setDensityStatus('estimated');setDensitySource('');}}/>
                <Select value={densityStatus} onValueChange={v=>setDensityStatus(v as 'estimated'|'measured')}><SelectTrigger><SelectValue/></SelectTrigger><SelectContent><SelectItem value="estimated">Referência estimada</SelectItem><SelectItem value="measured">Pesagem confirmada</SelectItem></SelectContent></Select>
                <Label>Origem da referência</Label><Input value={densitySource} onChange={e=>setDensitySource(e.target.value)}/>
                <p className="text-xs text-muted-foreground">Gramas de 1 litro. Ajustes valem para novas fabricações e projeções, sem alterar as receitas nem os fatos anteriores. Se pesar o insumo, atualize o fator, selecione pesagem confirmada e informe a origem.</p>
              </div>}
              <div>
                <Label>Nome</Label>
                <Input
                  className="h-12"
                  value={editingProduct.name}
                  onChange={(e) => setEditingProduct({ ...editingProduct, name: e.target.value })}
                />
              </div>
              
              <div>
                <Label>Categoria</Label>
                <Select
                  value={editingProduct.category || ''}
                  onValueChange={(v) => setEditingProduct({ ...editingProduct, category: v })}
                >
                  <SelectTrigger className="h-12">
                    <SelectValue placeholder="Selecione..." />
                  </SelectTrigger>
                  <SelectContent>
                    {productCategories.map((cat) => (
                      <SelectItem key={cat} value={cat}>{cat}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              
              <div>
                <Label>Descrição</Label>
                <Textarea
                  value={editingProduct.description || ''}
                  onChange={(e) => setEditingProduct({ ...editingProduct, description: e.target.value })}
                  rows={2}
                />
              </div>
              
                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <Label>Mínimo</Label>
                    <Input
                      type="number"
                      className="h-12"
                      value={editingProduct.min_stock}
                      onChange={(e) => setEditingProduct({ 
                        ...editingProduct, 
                        min_stock: parseInt(e.target.value) || 0 
                      })}
                    />
                  </div>
                  <div>
                    <Label>Custo</Label>
                    <DecimalInput
                      className="h-12"
                      value={editingCostText}
                      onValueChange={setEditingCostText}
                      onValueCommit={(parsed) => {
                        setEditingProduct({
                          ...editingProduct,
                          cost: parsed ? parsed.number : null,
                        });
                      }}
                      min={0}
                      maxDecimals={10}
                    />
                  </div>
                  <div>
                    <Label>Preço</Label>
                    <DecimalInput
                      className="h-12"
                      value={editingPriceText}
                      onValueChange={setEditingPriceText}
                      onValueCommit={(parsed) => {
                        setEditingProduct({
                          ...editingProduct,
                          price: parsed ? parsed.number : null,
                        });
                      }}
                      min={0}
                      maxDecimals={10}
                    />
                  </div>
                </div>

              <div className="rounded-lg border p-3 space-y-2">
                <Label className="text-sm font-semibold">Dimensões e Peso</Label>
                <div className="grid grid-cols-4 gap-2">
                  <div>
                    <Label className="text-xs">Altura (cm)</Label>
                    <Input
                      type="number"
                      step="any"
                      min={0}
                      className="h-10"
                      value={editingProduct.height_cm ?? ''}
                      onChange={(e) => setEditingProduct({
                        ...editingProduct,
                        height_cm: e.target.value === '' ? null : parseFloat(e.target.value),
                      })}
                    />
                  </div>
                  <div>
                    <Label className="text-xs">Largura (cm)</Label>
                    <Input
                      type="number"
                      step="any"
                      min={0}
                      className="h-10"
                      value={editingProduct.width_cm ?? ''}
                      onChange={(e) => setEditingProduct({
                        ...editingProduct,
                        width_cm: e.target.value === '' ? null : parseFloat(e.target.value),
                      })}
                    />
                  </div>
                  <div>
                    <Label className="text-xs">Comprimento (cm)</Label>
                    <Input
                      type="number"
                      step="any"
                      min={0}
                      className="h-10"
                      value={editingProduct.length_cm ?? ''}
                      onChange={(e) => setEditingProduct({
                        ...editingProduct,
                        length_cm: e.target.value === '' ? null : parseFloat(e.target.value),
                      })}
                    />
                  </div>
                  <div>
                    <Label className="text-xs">Peso (g)</Label>
                    <Input
                      type="number"
                      step="any"
                      min={0}
                      className="h-10"
                      value={editingProduct.weight_g ?? ''}
                      onChange={(e) => setEditingProduct({
                        ...editingProduct,
                        weight_g: e.target.value === '' ? null : parseFloat(e.target.value),
                      })}
                    />
                  </div>
                </div>
              </div>

              <div className="flex gap-2">
                <Button 
                  variant="outline" 
                  className="h-12"
                  onClick={() => setShowCostEditor(true)}
                >
                  <DollarSign className="h-5 w-5 mr-2" />
                  Custos
                </Button>
                <Button onClick={handleUpdateProduct} className="flex-1 h-12 text-base">
                  Salvar Alterações
                </Button>
                <Button 
                  variant="destructive" 
                  size="icon" 
                  className="h-12 w-12"
                  onClick={() => setDeletingProduct(editingProduct)}
                >
                  <Trash2 className="h-5 w-5" />
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Product Cost Editor */}
      {editingProduct && (
        <ProductCostEditor
          productId={editingProduct.id}
          productName={editingProduct.name}
          open={showCostEditor}
          onOpenChange={setShowCostEditor}
          onCostUpdated={refetch}
        />
      )}

      {/* Multi-Location Movement Dialog */}
      {movementProduct && (
        <MultiLocationMovementDialog
          open={!!movementProduct}
          onOpenChange={(open) => !open && setMovementProduct(null)}
          productId={movementProduct.id}
          variantId={movementProduct.variantId ?? null}
          productName={movementProduct.name}
          onSuccess={() => {
            refetch();
            setMovementProduct(null);
            getTotalBalance(movementProduct.id).then(balance => {
              updateProductBalance(movementProduct.id, balance);
            });
          }}
        />
      )}

      {/* Movement History Dialog */}
      <Dialog open={!!historyProductId} onOpenChange={(open) => !open && setHistoryProductId(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Histórico de Movimentos</DialogTitle>
          </DialogHeader>
          {historyProductId && (
            <ProductMovementHistory productId={historyProductId} />
          )}
        </DialogContent>
      </Dialog>

      {/* Product Delete Dialog */}
      <ProductDeleteDialog
        open={!!deletingProduct}
        onOpenChange={(open) => !open && setDeletingProduct(null)}
        productName={deletingProduct?.name || ''}
        onConfirm={handleDeleteProduct}
      />

      {/* A impressão combinada é montada enquanto o Painel está em primeiro plano.
          Somente depois de pronta o usuário pode abrir a aba de impressão. */}
      <Dialog
        open={!!combinedPrintPreview}
        onOpenChange={open => {
          if (!open && combinedPrintPreview) {
            combinedPrintPreview.urls.forEach(url => URL.revokeObjectURL(url));
            setCombinedPrintPreview(null);
          }
        }}
      >
        <DialogContent className="max-w-3xl max-h-[92vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Etiqueta {combinedPrintPreview?.marketplace ?? 'Shopee'} + Composição Interna</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            Documento preparado em {combinedPrintPreview?.pages.length ?? 0} folha(s) A4. Confira todas as páginas oficiais e a composição antes de abrir a impressão.
          </p>
          <div className="max-h-[58vh] space-y-3 overflow-y-auto rounded border bg-muted/40 p-2">
            {combinedPrintPreview?.urls.map((url, index) => (
              <img
                key={url}
                src={url}
                alt={`Página ${index + 1} da etiqueta combinada`}
                 title={`Folha ${index + 1} de ${combinedPrintPreview?.pages.length ?? 0}`}
                className="mx-auto w-full max-w-[550px] bg-white shadow-sm"
              />
            ))}
          </div>
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="outline" onClick={() => {
              if (!combinedPrintPreview) return;
              combinedPrintPreview.urls.forEach(url => URL.revokeObjectURL(url));
              setCombinedPrintPreview(null);
            }}>Fechar</Button>
            <Button disabled={!combinedPrintPreview || combinedPrintRecordingRef.current} onClick={async () => {
              const preview = combinedPrintPreview;
              if (!preview || combinedPrintRecordingRef.current) return;
              combinedPrintRecordingRef.current = true;
              try {
                // Equivalent to the official IMPRIMIR action: only a successfully
                // opened print document starts separation. Merely previewing does not.
                // Open synchronously on this click to satisfy Chrome popup policy.
                openPreparedCombinedShopeeLabel(preview.pages, preview.marketplace);
                setCombinedPrintPreview(null);
                preview.urls.forEach(url => URL.revokeObjectURL(url));
                await separation.markPrinted(preview.orderId);
                toast.success('Impressão combinada registrada; pedido em preparação.');
              } catch (error) {
                toast.error(error instanceof Error ? error.message : 'Não foi possível registrar a impressão combinada.');
              } finally {
                combinedPrintRecordingRef.current = false;
              }
            }}>Abrir impressão / Salvar PDF</Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Order Edit Dialog */}
      <OrderEditDialog
        open={!!editingOrder}
        onOpenChange={(open) => !open && setEditingOrder(null)}
        order={editingOrder}
        products={rawProducts}
        orderStatus={ORDER_STATUS}
        orderChannels={ORDER_CHANNELS}
        onSave={updateOrder}
        onDelete={deleteOrder}
      />

      <ProductCategoriesManager
        open={showCategoriesManager}
        onOpenChange={setShowCategoriesManager}
      />

      <ShopeeOrdersImportDialog
        open={showShopeeImport}
        onOpenChange={setShowShopeeImport}
        products={rawProducts.map(product => ({ id: product.id, name: product.name, sku: product.sku }))}
        onImported={refetch}
      />
      <ProductConversionDialog
        open={showProductConversion}
        onOpenChange={setShowProductConversion}
        products={rawProducts as Product[]}
        onConverted={refetch}
      />
    </div>
  );
}

