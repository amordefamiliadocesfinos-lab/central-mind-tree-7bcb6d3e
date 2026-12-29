import { CRM_MANUAL_ORDER_ORIGINS, ORDER_CHANNEL_LABEL } from '@/lib/salesChannels';
import { scopeBusinessQuery } from '@/lib/financial/businessContext';
import { commercialCashAccounts, commercialAccountLabel, type CommercialAccount } from '@/lib/financial/commercialAccounts';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { CurrencyInput } from '@/components/ui/currency-input';
import { formatBrazilianCurrencyInput, parseBrazilianCurrencyInput } from '@/lib/currencyInput';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Plus, Trash2, ShoppingCart, Loader2, Copy } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useProductsList } from '@/hooks/useProductsList';
import { getInventoryBalanceByIdentity, useInventorySync } from '@/hooks/useInventorySync';
import { useAppStore } from '@/stores/appStore';
import { formatCurrency } from '@/lib/utils';
import { toast } from 'sonner';
import { createUnifiedSale, SalePaymentStatus } from '@/lib/unifiedSales';
import { OperationalDestinationFields } from '@/components/operations/OperationalDestinationFields';
import { PendingOrderDocumentsFields } from '@/components/operations/PendingOrderDocumentsFields';
import type { OperationalDestination } from '@/lib/orders/operationalDestination';
import { uploadOrderDocument } from '@/lib/orders/orderDocuments';
import { formatCrmSaleFeedback } from '@/lib/crm/saleFeedback';
import type { PendingOrderDocument } from '@/lib/orders/orderDocuments';
import { useCommercialPresentations } from '@/hooks/useCommercialPresentations';
import type { CommercialPresentation } from '@/lib/products/commercialPresentation';
import { expandCommercialOrderItem, getDefaultCommercialUnitPrice, getOrderItemLineTotal, isSaleVariantAllowed, isGlucodryGD2, isChocolateCB3, isAmendoimAM3 } from '@/lib/orders/commercialOrderItem';
import { duplicateCommercialSaleLine, selectCommercialSaleLineVariant } from '@/lib/orders/commercialSaleDraft';
import { getPhysicalIdentityUnit } from '@/lib/productVariants';
import { isTrufaSealedP100, sumTrufaSealedStock } from '@/lib/orders/trufaSealedP100';
import { upsertOrderLogisticsExpense } from '@/lib/financial/orderLogisticsExpense';
import { FreightMarginSummary } from '@/components/operations/FreightMarginSummary';
import { recordInboxCampaignSaleTrace } from '@/lib/crm/campaignSalesIO';
import { readOfficialWhatsappPriceRows, type CrmCommercialPriceRow, findRecentAcceptedCrmProposal, acceptedProposalSalePatch, prepareAcceptedProposalItems, buildAcceptedProposalDraftPatch, reviewAcceptedProposalDraft, type AcceptedCrmProposalReference } from '@/lib/crm/commercialPriceContext';
import { CrmPrivateDocumentPilot } from './CrmPrivateDocumentPilot';
import { getCrmSaleDocumentReference, getCrmSaleReceiptReference, type CrmDocumentAssistantEvidence } from '@/lib/crm/privateDocumentAssistantEvidence';
import { getSaleDiscountBasis, discountForNegotiatedTotal, isSaleDiscountReviewRequired } from '@/lib/crm/saleIntegrity';
import { approximateSaleCandidates, matchesSaleProduct, reusableQuoteQuantity, findSalePresentationCandidates, resolveExactSaleCode } from '@/lib/crm/saleProductSearch';
import { resolveDirectSalePriceAdvice, directCommercialDate } from '@/lib/operations/commercialPricing';

interface SaleItem {
  product_id: string;
  variant_id?: string | null;
  quantity: number;
  unit_price: number;
  commercial_quantity: number;
  commercial_presentation: CommercialPresentation | null;
  _unit_price_text?: string;
}

interface InboxSaleDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  contactId: string;
  conversationId?: string | null;
  contactName: string;
  contactHandle?: string | null;
  onCreated?: () => void;
  onSaleCreated?: () => void;
  documentEvidence?: CrmDocumentAssistantEvidence | null;
}

const CHANNELS = CRM_MANUAL_ORDER_ORIGINS.map(value => [value, ORDER_CHANNEL_LABEL[value]] as const);

export function InboxSaleDialog({ open, onOpenChange, contactId, conversationId, contactName, contactHandle, onCreated, onSaleCreated, documentEvidence }: InboxSaleDialogProps) {
  const receiptReference = open ? getCrmSaleReceiptReference(documentEvidence, contactId, conversationId) : null;
  const documentReference = open ? getCrmSaleDocumentReference(documentEvidence, contactId, conversationId) : null;
  const { products, loading:productsLoading } = useProductsList();
  const commercialPresentations = useCommercialPresentations();
  const inventory = useAppStore((state) => state.inventory);
  useInventorySync();
  const [items, setItems] = useState<SaleItem[]>([]);
  const [productSearch, setProductSearch] = useState('');
  const [onlyFinishedProducts, setOnlyFinishedProducts] = useState(true);
  const [officialPriceRows, setOfficialPriceRows] = useState<CrmCommercialPriceRow[]>([]);
  const [channel, setChannel] = useState('whatsapp');
  const [orderType, setOrderType] = useState<'stock' | 'production'>('stock');
  const [dueDate, setDueDate] = useState('');
  const [financialDueDate, setFinancialDueDate] = useState(new Date().toISOString().slice(0, 10));
  const [paymentStatus, setPaymentStatus] = useState<SalePaymentStatus>('pendente');
  const [paymentMethod, setPaymentMethod] = useState('');
  const [accountId, setAccountId] = useState('');
  const [discount, setDiscount] = useState(0);
  const [shipping, setShipping] = useState(0);
  const [registerLogisticsCost, setRegisterLogisticsCost] = useState(false);
  const [logisticsCost, setLogisticsCost] = useState(0);
  const [logisticsCostStatus, setLogisticsCostStatus] = useState<'pago' | 'pendente'>('pago');
  const [logisticsCostAccountId, setLogisticsCostAccountId] = useState('');
  const [logisticsCostDate, setLogisticsCostDate] = useState(new Date().toISOString().slice(0, 10));
  const [negotiatedTotal, setNegotiatedTotal] = useState('');
  const [discountBasis, setDiscountBasis] = useState<string | null>(null);
  const [paymentDate, setPaymentDate] = useState(new Date().toISOString().slice(0, 10));
  const [marketplaceAccount, setMarketplaceAccount] = useState('');
  const [accounts, setAccounts] = useState<CommercialAccount[]>([]);
  const [variants, setVariants] = useState<Array<{ id: string; product_id: string; variant_name: string; sku: string; price_override: number | null; unit: string | null }>>([]);
  const [glucodrySealedSacks, setGlucodrySealedSacks] = useState<number | null>(null);
  const [chocolateSealedSacks, setChocolateSealedSacks] = useState<Record<string,number> | null>(null);
  const [amendoimSealedSacks, setAmendoimSealedSacks] = useState<number | null>(null);
  const [maltoSealedSacks, setMaltoSealedSacks] = useState<number | null>(null);
  const [trufaSealedPacks, setTrufaSealedPacks] = useState<Record<string, number> | null>(null);
  const [notes, setNotes] = useState('');
  const [operationalDestination, setOperationalDestination] = useState<OperationalDestination | null>(null);
  const [logisticsMode, setLogisticsMode] = useState('');
  const [operationalDestinationDetails, setOperationalDestinationDetails] = useState<Record<string, unknown>>({});
  const [pendingDocuments, setPendingDocuments] = useState<PendingOrderDocument[]>([]);
  const [presentationsByIdentity, setPresentationsByIdentity] = useState<Record<string, CommercialPresentation[]>>({});
  const [saving, setSaving] = useState(false);
  const [savePhase, setSavePhase] = useState<'idle' | 'order' | 'extras'>('idle');
  const saveInFlightRef = useRef(false);
  const saleRequestKeyRef = useRef<string | null>(null);

  const [previousOrderResults, setPreviousOrderResults] = useState<Array<{id: string; created_at: string}>>([]);
  const [previousResultChoice, setPreviousResultChoice] = useState('');
  const [previousResultsState, setPreviousResultsState] = useState<'loading' | 'ready' | 'error'>('loading');
  useEffect(() => {
    let active = true;
    setPreviousOrderResults([]); setPreviousResultChoice(''); setPreviousResultsState('loading');
    if (!open) return () => { active = false; };
    if (!conversationId) { setPreviousResultsState('ready'); return () => { active = false; }; }
    void (async () => {
      try {
        const { data, error } = await supabase.from('contact_history').select('id,created_at')
          .eq('contact_id', contactId).eq('event_type', 'contact')
          .eq('event_metadata->>source', 'inbox_canonical_result')
          .eq('event_metadata->>conversation_id', conversationId)
          .eq('event_metadata->>result_code', 'CRM-RES-021')
          .eq('event_metadata->>selection_origin', 'manual')
          .is('event_metadata->>order_id', null)
          .order('created_at', { ascending: false }).limit(10);
        if (!active) return;
        if (error) throw error;
        setPreviousOrderResults(data ?? []); setPreviousResultsState('ready');
      } catch { if (active) setPreviousResultsState('error'); }
    })();
    return () => { active = false; };
  }, [open, contactId, conversationId]);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const [presentationSearchRows,setPresentationSearchRows]=useState<CommercialPresentation[]>([]);
  const [presentationSearchState,setPresentationSearchState]=useState<'idle'|'loading'|'ready'|'error'>('idle');
  useEffect(()=>{
    let active=true;
    setPresentationSearchRows([]);setPresentationSearchState('idle');
    if(!open||!productSearch.trim())return ()=>{active=false;};
    setPresentationSearchState('loading');
    void (async()=>{
      try {
        const rows:CommercialPresentation[]=[];
        for(let offset=0;offset<5000;offset+=500){
          const {data,error}=await (supabase as any).from('commercial_presentations')
            .select('id,product_id,variant_id,name,commercial_unit_label,conversion_factor,is_active,composition_mode')
            .eq('is_active',true).order('id').range(offset,offset+499);
          if(!active)return;
          if(error)throw error;
          rows.push(...(data??[]));
          if((data??[]).length<500){setPresentationSearchRows(rows);setPresentationSearchState('ready');return;}
        }
        throw Error('Limite de pesquisa de apresentações atingido.');
      } catch {if(active)setPresentationSearchState('error');}
    })();
    return ()=>{active=false;};
  },[open,Boolean(productSearch.trim())]);
  const presentationMatches=useMemo(()=>products.filter(p=>!onlyFinishedProducts||p.category==='Doces').flatMap(product=>findSalePresentationCandidates(product,variants,presentationSearchRows,productSearch).map(presentation=>({product,presentation}))),[products,variants,presentationSearchRows,productSearch,onlyFinishedProducts]);
  const exactCodeMatch = useMemo(()=>resolveExactSaleCode(products,variants,productSearch),[products,variants,productSearch]);
  const searchMatches = useMemo(() => products.filter(product => (!onlyFinishedProducts || product.category==='Doces') && (matchesSaleProduct(product,variants,productSearch)||presentationMatches.some(m=>m.product.id===product.id))),[products,variants,productSearch,onlyFinishedProducts,presentationMatches]);
  const [quoteSelection,setQuoteSelection]=useState<{messageId:string;line:number}|null>(null);
  const selectedQuoteRow=documentReference?.messageId===quoteSelection?.messageId?documentReference?.quoteRows.find(row=>row.line===quoteSelection?.line):undefined;
  useEffect(()=>{setQuoteSelection(null)},[contactId,conversationId,open,documentReference?.messageId]);
  const searchQuoteLine = (row: {description:string;line:number}) => {if(!documentReference)return;setQuoteSelection({messageId:documentReference.messageId,line:row.line});setProposalSelection(null);setProductSearch(row.description);setOnlyFinishedProducts(false);searchInputRef.current?.focus();};
  // Reference loaded on demand, bound to this open dialog and conversation.
  const proposalScope=JSON.stringify([open,contactId,conversationId]);
  const proposalScopeRef=useRef(proposalScope);
  proposalScopeRef.current=proposalScope;
  const proposalReadRef=useRef(0);
  const [proposalReading,setProposalReading]=useState(false);
  const [proposalRead,setProposalRead]=useState<{scope:string;reference:AcceptedCrmProposalReference|null}|null>(null);
  const [proposalSelection,setProposalSelection]=useState<number|null>(null);
  const [proposalUsed,setProposalUsed]=useState<number[]>([]);
  const proposalUsedRef=useRef<{scope:string;proposalId:string;lines:number[]}|null>(null);
  useEffect(()=>{proposalReadRef.current++;proposalUsedRef.current=null;setProposalRead(null);setProposalReading(false);setProposalSelection(null);setProposalUsed([])},[proposalScope]);
  const proposalReference=proposalRead?.scope===proposalScope?proposalRead.reference:null;
  const selectedProposalLine=proposalSelection!==null&&!proposalUsed.includes(proposalSelection)?proposalReference?.lines[proposalSelection]:undefined;
  const readAcceptedProposal=async()=>{
    if(!open||!conversationId||proposalReading)return;
    const sequence=++proposalReadRef.current;
    const scope=proposalScope;
    setProposalReading(true);setProposalRead(null);setProposalSelection(null);
    try{
      const {data,error}=await supabase.from('service_messages')
        .select('id,conversation_id,direction,sender,message_type,delivery_status,source,content,created_at')
        .eq('conversation_id',conversationId).order('created_at',{ascending:false}).order('id',{ascending:false}).limit(40);
      if(sequence!==proposalReadRef.current||scope!==proposalScopeRef.current)return;
      if(error)throw error;
      const reference=findRecentAcceptedCrmProposal([...(data??[])].reverse(),conversationId);
      setProposalRead({scope,reference});
      const used=proposalUsedRef.current;
      setProposalUsed(used&&reference&&used.scope===scope&&used.proposalId===reference.proposalId?used.lines:[]);
    }catch{
      if(sequence===proposalReadRef.current&&scope===proposalScopeRef.current)toast.error('Não foi possível consultar a proposta nesta conversa.');
    }finally{
      if(sequence===proposalReadRef.current&&scope===proposalScopeRef.current)setProposalReading(false);
    }
  };
  const preparedProposalItems=proposalReference&&channel==='whatsapp'&&!items.length
    ?prepareAcceptedProposalItems(proposalReference,products,variants):null;
  const proposalDraftItems=items.length?items:preparedProposalItems??[];
  const integratedProposal=proposalReference&&channel==='whatsapp'
    ?buildAcceptedProposalDraftPatch(proposalReference,proposalDraftItems,products,variants,{discount,shipping,paymentMethod,paymentStatus}):null;
  const proposalReview=proposalReference&&channel==='whatsapp'
    ?reviewAcceptedProposalDraft(proposalReference,items,products,variants,{discount,shipping,paymentMethod,paymentStatus}):null;
  const applyIntegratedProposal=()=>{
    if(!proposalReference||!integratedProposal?.ok||saving||proposalReading)return;
    setItems(integratedProposal.items);
    if(integratedProposal.discount!==undefined){
      setDiscount(integratedProposal.discount);
      setDiscountBasis(getSaleDiscountBasis(integratedProposal.items, integratedProposal.shipping ?? shipping));
      if(integratedProposal.negotiatedTotal===undefined)setNegotiatedTotal('');
    }
    if(integratedProposal.shipping!==undefined)setShipping(integratedProposal.shipping);
    if(integratedProposal.paymentMethod!==undefined)setPaymentMethod(integratedProposal.paymentMethod);
    if(integratedProposal.negotiatedTotal!==undefined){
      setNegotiatedTotal(integratedProposal.negotiatedTotal);
      setDiscountBasis(getSaleDiscountBasis(integratedProposal.items, integratedProposal.shipping ?? shipping));
    }
    const used=proposalReference.lines.map((_,i)=>i);
    proposalUsedRef.current={scope:proposalScope,proposalId:proposalReference.proposalId,lines:used};
    setProposalUsed(used);setProposalSelection(null);setQuoteSelection(null);
    toast.success('Proposta aproveitada no formulário. Confira o total, a disponibilidade e o pagamento antes de registrar.');
  };
  const prepareIntegratedProposal=()=>{
    if(!preparedProposalItems?.length||items.length||saving||proposalReading)return;
    setItems(preparedProposalItems);setProposalSelection(null);setQuoteSelection(null);
    toast.info('Itens preparados. Complete as variantes e apresentações indicadas e aplique a proposta.');
  };
  const proposalPatchFor=(item:SaleItem)=>{
    if(!selectedProposalLine||channel!=='whatsapp')return null;
    const product=products.find(p=>p.id===item.product_id);
    const variant=variants.find(v=>v.id===item.variant_id&&v.product_id===item.product_id);
    return acceptedProposalSalePatch(selectedProposalLine,product,variant,item);
  };
  const searchProposalLine=(index:number)=>{
    if(!proposalReference?.lines[index]||proposalUsed.includes(index))return;
    setQuoteSelection(null);setProposalSelection(index);setProductSearch(proposalReference.lines[index].productName);setOnlyFinishedProducts(false);searchInputRef.current?.focus();
  };
  const approximateMatches=useMemo(()=>productSearch.trim()&&searchMatches.length===0?approximateSaleCandidates(products.filter(p=>!onlyFinishedProducts||p.category==='Doces'),variants,productSearch):[],[products,variants,productSearch,onlyFinishedProducts,searchMatches]);
  const quoteQuantityFor=(item:SaleItem)=>{
    if(!selectedQuoteRow||!item.product_id)return null;
    const product=products.find(p=>p.id===item.product_id);
    const variant=variants.find(v=>v.id===item.variant_id&&v.product_id===item.product_id);
    if(!product||(product.variation_mode==='variacoes_fisicas'&&!variant))return null;
    return reusableQuoteQuantity(selectedQuoteRow,variant?.unit||product.unit,item.commercial_presentation);
  };
  const visibleProducts = useMemo(() => {
    return products.filter(product => searchMatches.some(match=>match.id===product.id)||items.some(item=>item.product_id===product.id));
  },[products,searchMatches,items]);
  // A condição derivada pertence à composição e ao frete que o operador conferiu.
  const currentDiscountBasis = getSaleDiscountBasis(items, shipping);
  const subtotal = useMemo(() => items.reduce((acc, item) => acc + getOrderItemLineTotal(item), 0), [items]);
  const recalculatedDiscount = discountForNegotiatedTotal(subtotal, shipping, negotiatedTotal);
  const discountNeedsReview = isSaleDiscountReviewRequired(discountBasis, currentDiscountBasis, subtotal, shipping, negotiatedTotal, discount);
  const total = Math.max(0, subtotal - discount + shipping);
  const getOfficialPriceAdvice = (item: SaleItem, rows=officialPriceRows, today=directCommercialDate()): { amount: number; totalQuantity: number; unitLabel: string; presentationLabel: string; equivalentUnits: number; basePrice: number } | null => {
    if (channel !== 'whatsapp' || !item.product_id) return null;
    const product = products.find(candidate => candidate.id === item.product_id);
    if (!product) return null;
    // Preço oficial só deve aparecer após identidade física e quantidade conferíveis.
    if ((product.variation_mode === 'variacoes_fisicas' && !item.variant_id
      && item.commercial_presentation?.composition_mode !== 'composite')
      || !Number.isFinite(item.commercial_quantity) || item.commercial_quantity <= 0) return null;
    // Do not price a composite whose registered physical components do not
    // reconcile with the master and factor. Never infer a cross-family pack.
    const validLine=(line:SaleItem)=>{
      const selected=line.commercial_presentation;
      if(!selected)return true;
      if(selected.product_id!==line.product_id||!selected.is_active)return false;
      if((selected.composition_mode??'single')==='single')return selected.variant_id===line.variant_id;
      if(selected.composition_mode!=='composite'||line.variant_id!==null&&line.variant_id!==undefined&&line.variant_id!=='')return false;
      const parts=selected.components??[];
      return parts.length>0&&parts.every(c=>c.product_id===line.product_id&&Number.isSafeInteger(Number(c.quantity))&&Number(c.quantity)>0)&&parts.reduce((n,c)=>n+Number(c.quantity),0)===Number(selected.conversion_factor);
    };
    if(!validLine(item)||items.some(line=>line.product_id===item.product_id&&!validLine(line)))return null;
    const quote = resolveDirectSalePriceAdvice(
      rows, product, item, items, today,
    );
    return quote ? {
      amount: quote.presentationUnitPrice,
      totalQuantity: quote.quantity,
      unitLabel: quote.unit === 'bandeja' ? 'bandeja' : 'unidade',
      presentationLabel: item.commercial_presentation?.commercial_unit_label ?? 'unidade',
      equivalentUnits: quote.equivalentUnitsPerPresentation,
      basePrice: quote.unitPrice,
    } : null;
  };

  useEffect(() => {
    if (!open) return;
    setProductSearch(''); setOnlyFinishedProducts(true);
    scopeBusinessQuery(supabase.from('financial_accounts').select('id,name,type')).eq('is_active', true).order('name')
      .then(({ data }) => setAccounts(data || []));
    (supabase as any).from('product_variants').select('id,product_id,variant_name,sku,price_override,unit').eq('is_active', true).order('variant_name')
      .then(({ data }: any) => setVariants((data || []).filter((variant: { product_id: string; id: string }) =>
        isSaleVariantAllowed(variant.product_id, variant.id))));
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
    // Consulta de leitura da tabela aprovada. Não reescreve preços ou pedidos.
    setOfficialPriceRows([]);
    void readOfficialWhatsappPriceRows().then(setOfficialPriceRows,()=>setOfficialPriceRows([]));
    saleRequestKeyRef.current = crypto.randomUUID();
  }, [open]);

  const addItem = () => setItems((current) => [...current, { product_id: '', variant_id: null, quantity: 1, commercial_quantity: 1, unit_price: 0, commercial_presentation: null }]);
  const duplicateItemForFlavor = (index: number) => {
    const source = items[index];
    if (source?.commercial_presentation?.variant_id
      && source.commercial_presentation.composition_mode !== 'composite') {
      toast.info('Apresentação vinculada ao sabor anterior: selecione nova apresentação e quantidade.');
    }
    setItems(current => duplicateCommercialSaleLine(current, index));
  };

  // Somente altera valores na tela após um clique explícito. Fonte de preço: Operações.
  // A referência de cada linha considera o mix inteiro antes da aplicação em lote.
  const [checkingOfficialPrices,setCheckingOfficialPrices]=useState(false);
  const officialPriceCheckRef=useRef(false);
  const priceDraftRef=useRef({open,channel,items,contactId,conversationId});
  priceDraftRef.current={open,channel,items,contactId,conversationId};
  // Refresh before an explicit application. If the displayed reference changed,
  // show the new reference instead of silently applying a different amount.
  const applyOfficialPrices=async(index?:number)=>{
    if(channel!=='whatsapp'||officialPriceCheckRef.current)return;
    officialPriceCheckRef.current=true;setCheckingOfficialPrices(true);
    const draft=priceDraftRef.current;
    const today=directCommercialDate();
    const target=(i:number)=>index===undefined||index===i;
    try{
      const rows=await readOfficialWhatsappPriceRows();
      const presentationIds=[...new Set(draft.items.flatMap(item=>item.commercial_presentation?.id?[item.commercial_presentation.id]:[]))];
      if(presentationIds.length){
        const {data,error}=await (supabase as any).from('commercial_presentations')
          .select('id,product_id,variant_id,is_active,commercial_unit_label,conversion_factor,composition_mode')
          .in('id',presentationIds);
        if(error||!Array.isArray(data))throw Error('apresentações indisponíveis');
        const mismatch=draft.items.some(item=>{
          const selected=item.commercial_presentation;
          if(!selected)return false;
          const live=data.find((p:any)=>p.id===selected.id);
          return !live||!live.is_active||live.product_id!==item.product_id||live.variant_id!==selected.variant_id||
            live.commercial_unit_label!==selected.commercial_unit_label||
            Number(live.conversion_factor)!==Number(selected.conversion_factor)||live.composition_mode!==selected.composition_mode;
        });
        if(mismatch){toast.info('A apresentação cadastrada mudou. Selecione a apresentação atual antes de aplicar preços.');return;}
        const compositeIds=[...new Set(draft.items.flatMap(item=>item.commercial_presentation?.composition_mode==='composite'&&item.commercial_presentation.id?[item.commercial_presentation.id]:[]))];
        if(compositeIds.length){
          const {data:components,error:componentError}=await (supabase as any).from('commercial_presentation_components')
            .select('presentation_id,product_id,variant_id,quantity').in('presentation_id',compositeIds);
          if(componentError||!Array.isArray(components))throw Error('componentes indisponíveis');
          const key=(parts:Array<{product_id:string;variant_id:string|null;quantity:number}>)=>parts.map(c=>JSON.stringify([c.product_id,c.variant_id,Number(c.quantity)])).sort().join('|');
          if(draft.items.some(item=>{
            const p=item.commercial_presentation;
            return p?.composition_mode==='composite'&&key(p.components??[])!==key(components.filter((c:any)=>c.presentation_id===p.id));
          })){toast.info('A composição cadastrada mudou. Selecione a apresentação atual antes de aplicar preços.');return;}
        }
      }
      const current=priceDraftRef.current;
      if(!current.open||current.items!==draft.items||current.channel!==draft.channel||
        current.contactId!==draft.contactId||current.conversationId!==draft.conversationId)return;
      setOfficialPriceRows(rows);
      const before=items.map((item,i)=>target(i)?getOfficialPriceAdvice(item,officialPriceRows,today):null);
      const after=items.map((item,i)=>target(i)?getOfficialPriceAdvice(item,rows,directCommercialDate()):null);
      if(JSON.stringify(before)!==JSON.stringify(after)){
        toast.info('A referência oficial mudou. Confira os novos valores antes de aplicar.');
        return;
      }
      let changed=0;
      const next=items.map((item,i)=>{
        const advice=after[i];
        if(!advice||!Number.isFinite(advice.amount)||advice.amount<=0||Math.abs(Number(item.unit_price)-advice.amount)<=0.005)return item;
        changed++;return {...item,unit_price:advice.amount,_unit_price_text:undefined};
      });
      if(!changed){toast.info('Nenhuma linha elegível com diferença de preço oficial.');return;}
      setItems(previous=>previous===draft.items?next:previous);
      toast.success('Tabela oficial aplicada em '+changed+' item(ns). Confira o total negociado.');
    }catch{
      if(priceDraftRef.current.open&&priceDraftRef.current.contactId===draft.contactId&&priceDraftRef.current.conversationId===draft.conversationId){
        setOfficialPriceRows([]);toast.error('Não foi possível atualizar a tabela oficial. Valores negociados preservados.');
      }
    }finally{officialPriceCheckRef.current=false;setCheckingOfficialPrices(false);}
  };
  const applyOfficialPricesToAll=()=>void applyOfficialPrices();

  const updateItem = (index: number, patch: Partial<SaleItem>) => {
    setItems((current) => current.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  };

  const addExactCodeItem = () => {
    if(saving||!exactCodeMatch)return;
    const {product,variant}=exactCodeMatch;
    if(variant&&!isSaleVariantAllowed(product.id,variant.id))return;
    // Explicit operator selection; master SKU does not resolve a physical variant.
    setItems(current=>[...current,{product_id:product.id,variant_id:variant?.id??null,quantity:1,commercial_quantity:1,unit_price:getDefaultCommercialUnitPrice(product,variant),commercial_presentation:null}]);
    setProductSearch('');setQuoteSelection(null);setProposalSelection(null);
  };

  const pickProduct = (index: number, productId: string) => {
    const product = products.find((p) => p.id === productId);
    updateItem(index, { product_id: productId, variant_id: null, unit_price: product ? getDefaultCommercialUnitPrice(product) : 0, _unit_price_text: undefined, commercial_presentation: null, commercial_quantity: 1 });
  };

  const pickVariant = (index: number, variantId: string) => {
    const variant = variants.find((item) => item.id === variantId);
    const product = products.find((item) => item.id === items[index]?.product_id);
    const canonicalPrice = product ? getDefaultCommercialUnitPrice(product, variant) : 0;
    setItems(current => current.map((item, i) => i === index
      ? selectCommercialSaleLineVariant(item, variantId || null, canonicalPrice) : item));
  };

  const presentationKey = (productId: string, _variantId: string | null) => productId;
  const loadPresentations = async (productId: string, variantId: string | null) => {
    if (!productId || presentationsByIdentity[presentationKey(productId, variantId)]) return;
    try {
      const data = await commercialPresentations.listForProduct(productId);
      setPresentationsByIdentity(current => ({ ...current, [presentationKey(productId, variantId)]: data }));
    } catch (error) { console.error('Erro ao carregar apresentações comerciais', error); }
  };

  useEffect(() => {
    items.forEach((item) => {
      const product = products.find(candidate => candidate.id === item.product_id);
      if (product) {
        void loadPresentations(item.product_id, item.variant_id ?? null);
      }
    });
  }, [items, products]);

  const getItemStockBalance = (item: SaleItem) => {
    if (item.product_id === '78fd74e2-1dc8-4c10-94a3-e661de6f8ba8' && item.commercial_presentation?.id === '2bad0e25-0000-4000-8000-000000002500') return maltoSealedSacks;
    if (isTrufaSealedP100(item.product_id, item.variant_id, item.commercial_presentation)) {
      return item.variant_id && trufaSealedPacks ? (trufaSealedPacks[item.variant_id] ?? 0) : null;
    }
    if (isGlucodryGD2(item.commercial_presentation?.id)) return glucodrySealedSacks;
    if (isChocolateCB3(item.commercial_presentation?.id)) return item.variant_id ? (chocolateSealedSacks?.[item.variant_id] ?? (chocolateSealedSacks ? 0 : null)) : null;
    if (isAmendoimAM3(item.commercial_presentation?.id)) return amendoimSealedSacks;
    const product = products.find((candidate) => candidate.id === item.product_id);
    if (!product || (product.variation_mode === 'variacoes_fisicas' && !item.variant_id)) return null;
    return getInventoryBalanceByIdentity(inventory, item.product_id, item.variant_id ?? null);
  };

  const formatStockBalance = (item: SaleItem) => {
    const balance = getItemStockBalance(item);
    const product = products.find((candidate) => candidate.id === item.product_id);
    if (balance === null) return '—';
    if (item.product_id === '78fd74e2-1dc8-4c10-94a3-e661de6f8ba8' && item.commercial_presentation?.id === '2bad0e25-0000-4000-8000-000000002500') return `${balance} saco(s) lacrado(s)`;
    if (isTrufaSealedP100(item.product_id, item.variant_id, item.commercial_presentation)) {
      return `${balance} pacote(s) P100 lacrado(s)`;
    }
    return isGlucodryGD2(item.commercial_presentation?.id) || isChocolateCB3(item.commercial_presentation?.id) || isAmendoimAM3(item.commercial_presentation?.id) ? `${balance} saco(s) lacrado(s)` : `${balance} ${product?.unit || 'un'}`;
  };

  const handleSave = async () => {
    if (saveInFlightRef.current) return;
    if (previousResultsState === 'loading') return toast.info('Aguarde a consulta do histórico comercial.');
    if ((previousOrderResults.length > 0 || previousResultsState === 'error') && !previousResultChoice) return toast.error('Confirme se esta venda corresponde a um Resultado anterior ou a um novo fato.');
    if (discountNeedsReview) return toast.error('Confira o desconto e o total negociado após alterar a composição ou o frete.');
    const validItems = items.filter(item => item.product_id && item.quantity > 0);
    if (!validItems.length) return toast.error('Adicione ao menos um produto para registrar a venda.');
    const missingVariant = validItems.map(item => ({ item, product: products.find(product => product.id === item.product_id) }))
      .find(({ item, product }) => product?.variation_mode === 'variacoes_fisicas' && !item.variant_id && item.commercial_presentation?.composition_mode !== 'composite');
    if (missingVariant?.product) return toast.error(`Selecione a variante física de ${missingVariant.product.name}.`);
    const pricedItems = validItems.map((item) => ({ item, price: parseBrazilianCurrencyInput(item._unit_price_text ?? String(item.unit_price ?? '')) }));
    if (pricedItems.some(({ price }) => !price)) return toast.error('Informe um valor unitário válido para cada item.');
    if (paymentStatus === 'pago' && !commercialCashAccounts(accounts).some(a => a.id === accountId)) return toast.error('Selecione a conta que recebeu o pagamento.');
    if (registerLogisticsCost && logisticsCost <= 0) return toast.error('Informe o custo real do frete.');
    if (registerLogisticsCost && logisticsCostStatus === 'pago' && !commercialCashAccounts(accounts).some(a => a.id === logisticsCostAccountId)) {
      return toast.error('Selecione a conta que pagou o frete.');
    }
    saveInFlightRef.current = true;
    setSaving(true);
    setSavePhase('order');
    try {
      const result = await createUnifiedSale({
        customer_name: contactName, customer_contact: contactHandle || null, contact_id: contactId,
        channel, order_type: orderType, delivery_date: dueDate || null,
        financial_due_date: financialDueDate, notes: notes || null,
        discount_amount: discount, shipping_amount: shipping, payment_status: paymentStatus,
        payment_method: paymentMethod || null, financial_account_id: paymentStatus === 'pago' ? accountId : null,
        payment_date: paymentStatus === 'pago' ? paymentDate : null,
        marketplace_account: channel === 'marketplace' ? marketplaceAccount || null : null,
        operational_destination: operationalDestination,
        logistics_mode: logisticsMode,
        operational_destination_details: operationalDestinationDetails,
        sale_origin: 'crm_inbox', sale_request_key: saleRequestKeyRef.current,
        crm_order_confirmed: true,
      }, pricedItems.flatMap(({ item, price }) => {
        const product = products.find(candidate => candidate.id === item.product_id);
        const variant = item.variant_id ? variants.find(candidate => candidate.id === item.variant_id) : null;
        if (!product) throw new Error('Produto não encontrado.');
        return expandCommercialOrderItem(product, variant, item.commercial_quantity || 0, price!.number, item.commercial_presentation, undefined, { products, variants });
      }),conversationId, previousResultChoice && previousResultChoice !== 'new' ? previousResultChoice : null);
      setSavePhase('extras');
      if (result.crm_fact_warning) toast.warning('Venda registrada; houve falha na materialização do Resultado CRM. Confira o histórico antes de repetir.');
      // F5-C: aproveita o ato REAL de registrar Venda na Inbox.
      // A consulta valida envio + resposta na mesma conversa + Pedido real.
      // Um erro no vínculo jamais causa novo createUnifiedSale ou falso rollback.
      try {
        await recordInboxCampaignSaleTrace({
          contactId,
          conversationId: conversationId ?? null,
          orderId: result.order_id,
        });
      } catch (traceError) {
        console.warn('F5-C: venda confirmada, vínculo com campanha não registrado:', traceError);
        toast.warning('Venda registrada; não foi possível comprovar vínculo com campanha.');
      }
      if (registerLogisticsCost) {
        try {
          await upsertOrderLogisticsExpense({
          orderId: result.order_id,
          orderNumber: result.order_number,
          amount: logisticsCost,
          status: logisticsCostStatus,
          accountId: logisticsCostStatus === 'pago' ? logisticsCostAccountId : null,
          paymentDate: logisticsCostStatus === 'pago' ? logisticsCostDate : null,
          dueDate: logisticsCostStatus === 'pendente' ? logisticsCostDate : null,
          providerLabel: logisticsMode || operationalDestination || null,
          });
        } catch (logisticsError) {
          console.warn('Pedido confirmado; custo logístico não registrado:', logisticsError);
          toast.warning('Venda registrada, mas o custo logístico não foi confirmado. Confira o Financeiro antes de tentar novamente.');
        }
      }
      const documentResults = await Promise.allSettled(
        pendingDocuments.map(document => uploadOrderDocument({
          orderId: result.order_id,
          documentType: document.documentType,
          file: document.file,
          source: 'crm_inbox',
        })),
      );
      const saleFeedback = formatCrmSaleFeedback({
        paymentStatus,
        documentsTotal: pendingDocuments.length,
        documentsAttached: documentResults.filter(item => item.status === 'fulfilled').length,
      });
      toast.success(result.already_registered
        ? `Pedido já registrado · ${result.order_number} · ${saleFeedback}`
        : `Pedido registrado · ${result.order_number} · ${saleFeedback}`);
      if (documentResults.some(result => result.status === 'rejected')) {
        toast.error('Pedido criado, mas um documento não pôde ser anexado.');
      }
      setItems([]); setNotes(''); setDueDate('');
      setFinancialDueDate(new Date().toISOString().slice(0, 10));
      setPaymentStatus('pendente'); setPaymentMethod(''); setAccountId('');
      setDiscount(0); setDiscountBasis(null); setShipping(0); setMarketplaceAccount('');
      setProductSearch(''); setOnlyFinishedProducts(true);
      setRegisterLogisticsCost(false); setLogisticsCost(0); setLogisticsCostStatus('pago');
      setLogisticsCostAccountId(''); setLogisticsCostDate(new Date().toISOString().slice(0, 10));
      setNegotiatedTotal(''); setPaymentDate(new Date().toISOString().slice(0, 10));
      setOperationalDestination(null); setLogisticsMode(''); setOperationalDestinationDetails({});
      setPendingDocuments([]);
      onOpenChange(false); onCreated?.(); onSaleCreated?.();
    } catch (error: any) {
      console.error(error);
      toast.error(error?.message || 'Não foi possível registrar a venda completa.');
    } finally { saveInFlightRef.current = false; setSaving(false); setSavePhase('idle'); }
  };

  return (
    <Dialog open={open} onOpenChange={nextOpen => { if (!nextOpen) setPendingDocuments([]); onOpenChange(nextOpen); }}>
      <DialogContent className="w-[calc(100vw-1rem)] max-w-3xl max-h-[calc(100dvh-1rem)] sm:max-h-[85vh] flex flex-col gap-0 overflow-hidden p-0">
        <DialogHeader className="shrink-0 border-b px-4 py-4 sm:px-6">
          <DialogTitle className="flex items-center gap-2 text-base">
            <ShoppingCart className="h-4 w-4 text-emerald-600" /> Registrar venda
          </DialogTitle>
          <DialogDescription className="text-xs">
            {contactName} · o pedido entra em Operações e no funil como Fechado.
          </DialogDescription>
        </DialogHeader>

        <div className="min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden px-4 py-4 sm:px-6">
        <div className="space-y-5 pb-4">
          {conversationId&&<section className="space-y-2 rounded-xl border p-3 text-xs" aria-label="Proposta aceita na conversa">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold">Aproveitar proposta aceita</h3>
              <Button type="button" size="sm" variant="outline" disabled={proposalReading||saving} onClick={()=>void readAcceptedProposal()}>{proposalReading?'Consultando…':'Consultar proposta na conversa'}</Button>
            </div>
            <p className="text-muted-foreground">Use os valores negociados nas linhas correspondentes, após conferir o produto, a variante e a apresentação. Não registra a venda nem confirma pagamento.</p>
            {proposalRead?.scope===proposalScope&&!proposalReference&&<p>Não foi identificada proposta imediatamente anterior com aceite explícito e envio verificável.</p>}
            {proposalReference&&<>
              <details className="rounded border p-2"><summary className="cursor-pointer font-medium">Conferir proposta e aceite originais</summary><p className="whitespace-pre-wrap break-words">{proposalReference.original}</p><p className="mt-1 font-medium">Cliente: {proposalReference.accepted}</p></details>
              {!!proposalReference.lines.length&&channel==='whatsapp'&&<div className="space-y-2 rounded-md border p-2">
                <p className="font-medium">Aproveitamento integrado da proposta</p>
                <p>Aplica quantidades, preços e condições expressas aos itens correspondentes. Valores já preenchidos nesses campos serão substituídos; condições não informadas e situação do pagamento serão preservadas.</p>
                {integratedProposal?.ok?<><p>Subtotal: {formatCurrency(integratedProposal.subtotalCents/100)} · Total previsto no formulário: {formatCurrency(integratedProposal.totalCents/100)}</p><Button type="button" size="sm" variant="default" disabled={saving||proposalReading} onClick={applyIntegratedProposal}>Aplicar proposta ao formulário</Button></>:<>
                  {integratedProposal?.ok===false&&<p className="text-muted-foreground">{integratedProposal.reason}</p>}
                  {preparedProposalItems?.length&&!items.length&&<Button type="button" size="sm" variant="outline" disabled={saving||proposalReading} onClick={prepareIntegratedProposal}>Preparar itens da proposta</Button>}
                </>}
                <p className="text-muted-foreground">Não registra venda, não confirma recebimento e não altera conta bancária ou custo logístico.</p>
              </div>}
              {proposalReference.terms&&<div className="space-y-1 rounded border p-2">
                <p className="font-medium">Condições expressas na proposta — confira antes de preencher</p>
                <p>{proposalReference.terms.productsOnly?'Total dos produtos':'Total informado'}: {formatCurrency(proposalReference.terms.totalCents/100)}</p>
                {proposalReference.terms.shippingCents!==undefined&&<p>Frete cobrado informado: {formatCurrency(proposalReference.terms.shippingCents/100)}</p>}
                {proposalReference.terms.discountCents!==undefined&&<p>Desconto informado: {formatCurrency(proposalReference.terms.discountCents/100)}</p>}
                {proposalReference.terms.paymentMethod&&<p>Forma indicada: {proposalReference.terms.paymentMethod}. Não comprova recebimento.</p>}
                <p className="text-muted-foreground">Condições disponíveis para aproveitamento integrado após conferência; o registro e a situação do pagamento continuam sob decisão do operador.</p>
              </div>}
              {!proposalReference.lines.length?<p>O texto não contém linhas inequívocas de produto, quantidade, valor unitário e total. Confira a referência e preencha manualmente.</p>:proposalReference.lines.map((line,index)=><div key={index} className="flex flex-wrap items-center gap-2 border-t pt-2">
                <span className="flex-1">{line.label}{line.variantLabel?' · sabor '+line.variantLabel:''} · {line.quantity} {line.unit==='bandeja'?'bandeja(s)':'un.'} × {formatCurrency(line.unitCents/100)}</span>
                <Button type="button" variant="outline" size="sm" disabled={proposalUsed.includes(index)} onClick={()=>searchProposalLine(index)}>{proposalUsed.includes(index)?'Reaproveitada':'Buscar produto'}</Button>
              </div>)}
            </>}
          </section>}
          {documentReference && (
            <details className="rounded-xl border bg-muted/20 p-3 text-xs" open>
              <summary className="cursor-pointer font-semibold">{documentReference.operatorPurpose??documentReference.kind} conferido nesta conversa · referência para a venda</summary>
              <p className="mt-2 text-muted-foreground">Somente leitura da sessão. Confira no documento original; não preenche itens, preços, pagamento ou estoque automaticamente.{documentReference.partial ? ' Leitura parcial.' : ''}{documentReference.origin === 'historical_reference' ? ' Referência histórica; autenticidade não verificada.' : ''}</p>
              {documentReference.operatorPurpose && <p>Finalidade indicada pelo operador: {documentReference.operatorPurpose}. Tipo automático: {documentReference.kind}.</p>}
              {documentReference.quoteRows.length>0 && <section aria-label="Lista OCR para cotação" className="mt-2 space-y-1"><p className="font-medium">{documentReference.quoteRows.length} linhas reconhecidas para cotação</p><p>Confira o original. Nenhuma correspondência com o catálogo ou preço foi inferida.</p>{documentReference.quoteRows.map(row=><div key={row.line} className="flex flex-wrap items-center gap-2 border-t py-1"><p className="flex-1 break-words">{row.description} · {row.unit} · {row.quantity} · pág. {row.page}, linha {row.line} (OCR)</p><Button type="button" size="sm" variant="outline" onClick={()=>searchQuoteLine(row)}>Buscar no catálogo</Button></div>)}</section>}
              {documentReference.referenceOnly && !documentReference.quoteRows.length && <p className="mt-2 font-medium">Texto reconhecido sem campos estruturados. Consulte o original ou analise novamente abaixo, sem sair da venda.</p>}
              {conversationId && <CrmPrivateDocumentPilot key={documentReference.messageId} contactId={contactId} conversationId={conversationId} messageId={documentReference.messageId} entryPoint="conversation" historical={documentReference.origin==='historical_reference'} />}
              {documentReference.items.length > 0 && <div className="mt-2 space-y-1">
                <p className="font-medium">Itens identificados no PDF</p>
                {documentReference.items.map((item,index)=><p key={index} className="break-words">{item.product} · {item.quantity} {item.unit ?? '(unidade não indicada)'} · valor unitário declarado {item.unitPrice} · página {item.page}, linha {item.row}</p>)}
              </div>}
              {documentReference.sections.map(section=><div key={section.id} className="mt-2 space-y-1">
                <p className="font-medium">{section.title}{section.id==='unlinked' ? ' — sem associação entre campos' : ''}</p>
                {section.fields.map(field=><div key={field.label}>
                  {field.distinctLiteralValues && <p className="text-amber-700 dark:text-amber-300">Valores distintos: confira o original.</p>}
                  {field.occurrences.map((value,index)=><p key={index} className="break-words">{field.label}: {value.value} · pág. {value.page}, linha {value.line} ({value.source==='ocr'?'OCR':'PDF'})</p>)}
                </div>)}
              </div>)}
            </details>
          )}
          <section className="space-y-3 rounded-xl border bg-muted/20 p-3 sm:p-4">
          <h3 className="text-sm font-semibold">Contexto da venda</h3>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label className="text-[11px] text-muted-foreground">Origem comercial</Label>
              <Select value={channel} onValueChange={v=>{setChannel(v);setMarketplaceAccount('');}}>
                <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {CHANNELS.map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label className="text-[11px] text-muted-foreground">Tipo</Label>
              <Select value={orderType} onValueChange={(v) => setOrderType(v as 'stock' | 'production')}>
                <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="stock">Venda de estoque</SelectItem>
                  <SelectItem value="production">Produção</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          </section>

          <section className="space-y-3 rounded-xl border p-3 sm:p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold">Itens</h3>
            <div className="flex flex-wrap gap-2">
              {channel === 'whatsapp' && items.length > 0 && (
                <Button type="button" size="sm" variant="outline" className="h-8 text-xs" onClick={applyOfficialPricesToAll} disabled={checkingOfficialPrices}
                  title="Substitui os valores negociados das linhas elegíveis pela tabela oficial de Operações">
                  Aplicar tabela aos itens
                </Button>
              )}
              <Button type="button" size="sm" variant="outline" className="h-8 gap-1 text-xs" onClick={addItem}>
                <Plus className="h-3.5 w-3.5" /> Adicionar item
              </Button>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Input ref={searchInputRef} aria-label="Buscar produto para venda" className="h-8 min-w-[180px] flex-1 text-xs" placeholder="Buscar produto, variante, SKU ou apresentação..." value={productSearch} onChange={e => setProductSearch(e.target.value)} />
            <label className="flex items-center gap-1.5 whitespace-nowrap text-xs text-muted-foreground">
              <input type="checkbox" checked={onlyFinishedProducts} onChange={e => setOnlyFinishedProducts(e.target.checked)} />
              Somente doces
            </label>
          </div>
          {productSearch.trim() && <div role="status" className="text-xs space-y-1">{productsLoading?'Consultando produtos…':`${searchMatches.length} produto(s) encontrado(s) no filtro atual.`}{!productsLoading&&searchMatches.length===0&&<p>Sem correspondência nesta busca. Edite os termos ou confira o filtro; não significa ausência definitiva no catálogo.</p>}{searchMatches.slice(0,8).map(p=><p key={p.id}>{p.name} · {p.sku} · {p.unit}</p>)}</div>}
          {exactCodeMatch&&<div className="rounded border p-2 text-xs space-y-1"><p className="font-medium">Código exato do catálogo</p><p>{exactCodeMatch.product.name}{exactCodeMatch.variant?' · '+exactCodeMatch.variant.variant_name:''}</p>{onlyFinishedProducts&&exactCodeMatch.product.category!=='Doces'?<Button type="button" size="sm" variant="outline" onClick={()=>setOnlyFinishedProducts(false)}>Mostrar todos os produtos</Button>:<Button type="button" size="sm" variant="outline" disabled={saving} onClick={addExactCodeItem}>Adicionar identidade encontrada</Button>}<p className="text-muted-foreground">Confira apresentação, quantidade e preço. Código mestre não identifica variante física.</p></div>}
          {productSearch.trim()&&presentationSearchState==='loading'&&<p className="text-xs text-muted-foreground">Consultando apresentações comerciais…</p>}
          {productSearch.trim()&&presentationSearchState==='error'&&<p role="status" className="text-xs text-muted-foreground">Não foi possível consultar apresentações; a pesquisa de produtos permanece disponível.</p>}
          {presentationMatches.length>0&&<div className="space-y-1 text-xs rounded border p-2"><p className="font-medium">Apresentações cadastradas ({presentationMatches.length})</p><p>Confira a variante e a unidade antes de selecionar o item. Nenhuma quantidade ou preço é aplicado automaticamente.</p>{presentationMatches.slice(0,12).map(({product,presentation})=><div key={presentation.id} className="flex flex-wrap items-center gap-2 border-t pt-1"><span className="flex-1">{product.name} · {presentation.name} · {presentation.variant_id?variants.find(v=>v.id===presentation.variant_id)?.variant_name: presentation.composition_mode==='composite'?'Composição cadastrada':'Sem variante'} · fator {presentation.conversion_factor}</span><Button type="button" size="sm" variant="outline" onClick={()=>setProductSearch(product.sku||product.name)}>Localizar produto</Button></div>)}</div>}
          {selectedQuoteRow&&<div className="rounded border p-2 text-xs"><p>Solicitado: {selectedQuoteRow.description} · {selectedQuoteRow.quantity} {selectedQuoteRow.unit}</p><Button type="button" variant="ghost" size="sm" onClick={()=>setQuoteSelection(null)}>Limpar referência de quantidade</Button></div>}
          {approximateMatches.length>0&&<div className="space-y-1 text-xs"><p>Possíveis correspondências — confira o original, não são equivalências confirmadas.</p>{approximateMatches.map(({product:p})=><div key={p.id} className="flex flex-wrap items-center gap-2"><span>{p.name} · {p.sku} · {p.unit}</span><Button type="button" size="sm" variant="outline" onClick={()=>setProductSearch(p.sku||p.name)}>Consultar candidato</Button></div>)}</div>}
          <div className="space-y-1">
            <Label className="text-[11px] text-muted-foreground">Total negociado</Label>
            <Input type="number" min="0" step="0.01" className="h-9" value={negotiatedTotal} placeholder="Opcional — calcula o desconto" onChange={e => {
              const value = e.target.value;
              setNegotiatedTotal(value);
              if (value === '') { setDiscount(0); setDiscountBasis(null); return; }
              const nextDiscount = discountForNegotiatedTotal(subtotal, shipping, value);
              if (nextDiscount !== null) { setDiscount(nextDiscount); setDiscountBasis(currentDiscountBasis); }
            }} />
            <p className="text-[10px] text-muted-foreground">Mantém o preço unitário base e calcula o desconto para atingir o total combinado.</p>
            {discountNeedsReview && <div role="alert" className="rounded border border-amber-400 p-2 text-xs space-y-1"><p>A composição ou o frete mudou. Confira o desconto antes de registrar.</p><div className="flex flex-wrap gap-2"><Button type="button" size="sm" variant="outline" disabled={recalculatedDiscount===null} onClick={() => { if (recalculatedDiscount !== null) { setDiscount(recalculatedDiscount); setDiscountBasis(currentDiscountBasis); } }}>Recalcular pelo total negociado</Button><Button type="button" size="sm" variant="outline" onClick={() => { setDiscountBasis(discount===0?null:currentDiscountBasis); setNegotiatedTotal(''); }}>Manter desconto atual</Button><Button type="button" size="sm" variant="ghost" onClick={() => { setDiscount(0); setDiscountBasis(null); setNegotiatedTotal(''); }}>Remover desconto</Button></div></div>}
          </div>

          <div className="space-y-2">
            {items.length === 0 && (
              <p className="rounded-md border border-dashed p-3 text-center text-xs text-muted-foreground">
                Nenhum item. Adicione o produto vendido.
              </p>
            )}
            {items.map((item, index) => (
              <div key={index} className="min-w-0 space-y-1">
                {index > 0 && !item.variant_id && products.find(product => product.id === item.product_id)?.variation_mode === 'variacoes_fisicas'
                  && item.commercial_presentation?.composition_mode !== 'composite' && (
                    <p className="text-[11px] text-amber-700 dark:text-amber-300">Selecione a variante física deste item antes de registrar a venda.</p>
                  )}
                <div className="grid min-w-0 grid-cols-1 items-center gap-2 sm:grid-cols-2 sm:gap-2" data-testid="commercial-order-item-grid">
                <Select value={item.product_id} onValueChange={(v) => pickProduct(index, v)}>
                  <SelectTrigger className="h-8 min-w-0 text-xs"><SelectValue placeholder="Produto" /></SelectTrigger>
                  <SelectContent>
                    {visibleProducts.map((product) => (
                      <SelectItem key={product.id} value={product.id} className="text-xs">{product.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Select value={item.commercial_presentation?.id ?? '__direct__'} onValueChange={(value) => {
                  const presentation = value === '__direct__' ? null : (presentationsByIdentity[presentationKey(item.product_id, item.variant_id ?? null)] ?? []).find(candidate => candidate.id === value) ?? null;
                  const product = products.find(candidate => candidate.id === item.product_id);
                  const variant = item.variant_id ? variants.find(candidate => candidate.id === item.variant_id) : null;
                  updateItem(index, { commercial_presentation: presentation, variant_id: presentation?.composition_mode === 'composite' ? null : item.variant_id, commercial_quantity: 1, unit_price: product ? getDefaultCommercialUnitPrice(product, variant, presentation) : 0, _unit_price_text: undefined });
                }} disabled={!item.product_id}>
                  <SelectTrigger className="h-8 min-w-0 text-xs"><SelectValue placeholder="Apresentação" /></SelectTrigger>
                  <SelectContent><SelectItem value="__direct__">Unidade direta</SelectItem>{(presentationsByIdentity[presentationKey(item.product_id, item.variant_id ?? null)] ?? []).filter(p => p.composition_mode === 'composite' || p.variant_id === item.variant_id).map(presentation => <SelectItem key={presentation.id} value={presentation.id}>{presentation.name}</SelectItem>)}</SelectContent>
                </Select>
                {products.find(product => product.id === item.product_id)?.variation_mode === 'variacoes_fisicas' && item.commercial_presentation?.composition_mode !== 'composite' ? (
                  <Select value={item.variant_id || ''} onValueChange={(value) => pickVariant(index, value)}>
                    <SelectTrigger className="h-8 min-w-0 text-xs"><SelectValue placeholder="Variante" /></SelectTrigger>
                    <SelectContent>
                      {variants.filter((variant) => variant.product_id === item.product_id).map((variant) => (
                        <SelectItem key={variant.id} value={variant.id} className="text-xs">{variant.variant_name} · {variant.sku}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : <div className="hidden sm:block" />}
                <Input
                  type="number" inputMode="decimal" className="h-8 text-xs" value={item.commercial_quantity}
                  onChange={(e) => updateItem(index, { commercial_quantity: Number(e.target.value) })}
                />
                {selectedProposalLine&&item.product_id&&<div className="text-xs space-y-1">{proposalPatchFor(item)?<Button type="button" variant="outline" size="sm" disabled={saving} onClick={()=>{
                  const patch=proposalPatchFor(item);
                  if(!patch||proposalSelection===null)return;
                  updateItem(index,patch);const used=[...proposalUsed,proposalSelection];proposalUsedRef.current={scope:proposalScope,proposalId:proposalReference!.proposalId,lines:used};setProposalUsed(used);setProposalSelection(null);
                }}>Usar {selectedProposalLine.quantity} · {formatCurrency(selectedProposalLine.unitCents/100)} negociado</Button>:<p>Selecione o produto, a variante e a unidade comercial correspondentes à proposta.</p>}</div>}
                {selectedQuoteRow&&item.product_id&&<div className="text-xs">{quoteQuantityFor(item)!==null?<Button type="button" size="sm" variant="outline" onClick={()=>{const q=quoteQuantityFor(item);if(q!==null){updateItem(index,{commercial_quantity:q,quantity:q});setQuoteSelection(null);}}}>Usar {selectedQuoteRow.quantity} {selectedQuoteRow.unit} nesta linha</Button>:<p>Confira variante e unidade comercial; quantidade da lista não reaproveitável diretamente.</p>}</div>}
                <CurrencyInput
                  className="h-8 w-full min-w-0 text-right text-xs tabular-nums"
                  aria-label="Valor unitário"
                  placeholder="R$ 0,00"
                  value={item._unit_price_text ?? formatBrazilianCurrencyInput(item.unit_price ?? 0)}
                  onValueChange={(value) => {
                    const parsed = parseBrazilianCurrencyInput(value);
                    updateItem(index, { _unit_price_text: value, ...(parsed ? { unit_price: parsed.number } : {}) });
                  }}
                  onValueCommit={(parsed) => {
                    if (parsed) updateItem(index, { unit_price: parsed.number });
                  }}
                />
                <div className="flex flex-wrap items-center justify-end gap-1">
                  <Button size="icon" variant="outline" className="h-8 w-8" disabled={!item.product_id} aria-label="Duplicar linha para outro sabor" title="Duplicar produto e apresentação para outro sabor" onClick={() => duplicateItemForFlavor(index)}>
                    <Copy className="h-3.5 w-3.5" />
                  </Button>
                  <Button size="icon" variant="ghost" className="h-8 w-8" aria-label="Remover linha" onClick={() => setItems((c) => c.filter((_, i) => i !== index))}>
                    <Trash2 className="h-3.5 w-3.5 text-destructive" />
                  </Button>
                </div>
                </div>
                {item.commercial_presentation?.composition_mode === 'composite' ? (
                  <p className="text-[11px] text-muted-foreground">
                    Composição: {(item.commercial_presentation.components ?? []).map(c => `${Number(c.quantity) * Number(item.commercial_quantity)} un. de ${variants.find(v => v.id === c.variant_id)?.variant_name ?? 'variante'}`).join(' + ')}
                  </p>
                ) : <p className="text-[11px] text-muted-foreground">Estoque: {formatStockBalance(item)} · quantidade física: {(item.commercial_quantity || 0) * (item.commercial_presentation?.conversion_factor ?? 1)} {isAmendoimAM3(item.commercial_presentation?.id) ? 'saco' : getPhysicalIdentityUnit(products.find(product => product.id === item.product_id), item.variant_id ? variants.find(variant => variant.id === item.variant_id) : null)}</p>}
                {getOfficialPriceAdvice(item) && (
                  <div className="flex flex-wrap items-center gap-2 text-[11px]">
                    <span className="text-muted-foreground">Tabela WhatsApp: {formatCurrency(getOfficialPriceAdvice(item)!.amount)} por {getOfficialPriceAdvice(item)!.presentationLabel} · {getOfficialPriceAdvice(item)!.equivalentUnits > 1 && <>{formatCurrency(getOfficialPriceAdvice(item)!.basePrice)} por {getOfficialPriceAdvice(item)!.unitLabel} de referência · </>}{getOfficialPriceAdvice(item)!.totalQuantity} {getOfficialPriceAdvice(item)!.unitLabel === 'bandeja' ? 'bandejas' : 'unidades'} desta família</span>
                    {Math.abs(Number(item.unit_price) - getOfficialPriceAdvice(item)!.amount) > 0.005 && (
                      <>
                        <span className="font-medium text-amber-700 dark:text-amber-300">Preço diferente da tabela: confirme condição negociada.</span>
                        <Button type="button" size="sm" variant="outline" className="h-6 px-2 text-[11px]" disabled={checkingOfficialPrices} onClick={() => void applyOfficialPrices(index)}>
                          Aplicar preço oficial
                        </Button>
                      </>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
          </section>

          <section className="space-y-3 rounded-xl border bg-muted/20 p-3 sm:p-4"><h3 className="text-sm font-semibold">Logística e destino</h3>
          <OperationalDestinationFields
            destination={operationalDestination}
            logisticsMode={logisticsMode}
            details={operationalDestinationDetails}
            onChange={({ destination, logisticsMode: nextLogisticsMode, details }) => {
              setOperationalDestination(destination);
              setLogisticsMode(nextLogisticsMode);
              setOperationalDestinationDetails(details);
            }}
          />
          </section>

          <section className="space-y-3 rounded-xl border p-3 sm:p-4"><h3 className="text-sm font-semibold">Financeiro</h3>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="text-[11px] text-muted-foreground">Desconto</Label>
              <Input type="number" min="0" step="0.01" className="h-9" value={discount} onChange={e => { setDiscount(Number(e.target.value)); setDiscountBasis(Number(e.target.value)===0?null:currentDiscountBasis); setNegotiatedTotal(''); }} />
            </div>
            <div className="space-y-1">
              <Label className="text-[11px] text-muted-foreground">Frete cobrado</Label>
              <Input type="number" min="0" step="0.01" className="h-9" value={shipping} onChange={e => setShipping(Number(e.target.value))} />
            </div>
          </div>

          {<div className="space-y-3 rounded-lg border bg-muted/20 p-3">
            <label className="flex items-center gap-2 text-sm font-medium">
              <input
                type="checkbox"
                checked={registerLogisticsCost}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setRegisterLogisticsCost(checked);
                  // O custo efetivo é informado explicitamente; não assumir a cotação cobrada.
                }}
              />
              Registrar custo do frete no Financeiro
            </label>
            <p className="text-[11px] text-muted-foreground">
              O frete cobrado já compõe o valor a receber. Aqui registre apenas o custo real pago pela empresa.
            </p>
            {registerLogisticsCost && <>
              <FreightMarginSummary charged={shipping} cost={logisticsCost > 0 ? logisticsCost : null} />
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label className="text-[11px] text-muted-foreground">Custo real do frete</Label>
                  <Input type="number" min="0" step="0.01" className="h-9" value={logisticsCost} onChange={e => setLogisticsCost(Number(e.target.value))} />
                </div>
                <div className="space-y-1">
                  <Label className="text-[11px] text-muted-foreground">Situação do custo</Label>
                  <Select value={logisticsCostStatus} onValueChange={v => setLogisticsCostStatus(v as 'pago' | 'pendente')}>
                    <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
                    <SelectContent><SelectItem value="pago">Já pago</SelectItem><SelectItem value="pendente">A pagar</SelectItem></SelectContent>
                  </Select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                {logisticsCostStatus === 'pago' && <div className="space-y-1">
                  <Label className="text-[11px] text-muted-foreground">Conta bancária ou caixa que pagou</Label>
                  <Select value={logisticsCostAccountId} onValueChange={setLogisticsCostAccountId}>
                    <SelectTrigger className="h-9"><SelectValue placeholder="Selecione" /></SelectTrigger>
                    <SelectContent>{commercialCashAccounts(accounts).map(account => <SelectItem key={account.id} value={account.id}>{commercialAccountLabel(account)}</SelectItem>)}</SelectContent>
                  </Select>
                </div>}
                <div className="space-y-1">
                  <Label className="text-[11px] text-muted-foreground">{logisticsCostStatus === 'pago' ? 'Data do pagamento' : 'Vencimento'}</Label>
                  <Input type="date" className="h-9" value={logisticsCostDate} onChange={e => setLogisticsCostDate(e.target.value)} />
                </div>
              </div>
            </>}
          </div>}

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="text-[11px] text-muted-foreground">Entrega prevista</Label>
              <Input type="date" className="h-9" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label className="text-[11px] text-muted-foreground">{paymentStatus === 'pago' ? 'Data do recebimento' : 'Vencimento financeiro'}</Label>
              <Input type="date" className="h-9" value={paymentStatus === 'pago' ? paymentDate : financialDueDate} onChange={e => paymentStatus === 'pago' ? setPaymentDate(e.target.value) : setFinancialDueDate(e.target.value)} />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="text-[11px] text-muted-foreground">Situação do pagamento</Label>
              <Select value={paymentStatus} onValueChange={v => setPaymentStatus(v as SalePaymentStatus)}>
                <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="pendente">A receber</SelectItem><SelectItem value="pago">Já recebido</SelectItem></SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label className="text-[11px] text-muted-foreground">Forma de pagamento</Label>
              <Select value={paymentMethod} onValueChange={setPaymentMethod}>
                <SelectTrigger className="h-9"><SelectValue placeholder="Selecione" /></SelectTrigger>
                <SelectContent><SelectItem value="pix">PIX</SelectItem><SelectItem value="dinheiro">Dinheiro</SelectItem><SelectItem value="cartao">Cartão</SelectItem><SelectItem value="boleto">Boleto</SelectItem><SelectItem value="marketplace">Marketplace</SelectItem></SelectContent>
              </Select>
            </div>
          </div>

          {receiptReference && <div className="space-y-2 rounded-md border p-2 text-xs" aria-label="Comprovante conferido na conversa">
            <p className="font-medium">Comprovante conferido na conversa</p>
            {[receiptReference.amount, receiptReference.date, receiptReference.description, receiptReference.installments].filter(Boolean).map((field,index)=><p key={index}>{field!.label}: {field!.value} · pág. {field!.page}, linha {field!.line}</p>)}
            <p className="text-muted-foreground">Referência documental: não confirma quitação, conta de liquidação ou valor comercial. Confira o original e o recebimento efetivo.</p>
            {receiptReference.method && paymentMethod!==receiptReference.method && <Button type="button" size="sm" variant="outline" disabled={saving} onClick={()=>{if(receiptReference.method)setPaymentMethod(receiptReference.method)}}>Usar forma indicada: {receiptReference.method==='pix'?'PIX':'Cartão'}</Button>}
          </div>}
          {paymentStatus === 'pago' && <div className="space-y-1">
            <Label className="text-[11px] text-muted-foreground">Conta bancária ou caixa que recebeu</Label>
            <Select value={accountId} onValueChange={setAccountId}>
              <SelectTrigger className="h-9"><SelectValue placeholder="Selecione a conta" /></SelectTrigger>
              <SelectContent>{commercialCashAccounts(accounts).map(account => <SelectItem key={account.id} value={account.id}>{commercialAccountLabel(account)}</SelectItem>)}</SelectContent>
            </Select>
          </div>}

          {channel === 'marketplace' && <div className="space-y-1">
            <Label className="text-[11px] text-muted-foreground">Conta do marketplace</Label>
            <Input className="h-9" value={marketplaceAccount} onChange={e => setMarketplaceAccount(e.target.value)} placeholder="Nome do marketplace não formalizado" />
            <p className="text-xs text-muted-foreground">Shopee entra pelo Hub; Mercado Livre usa a venda em Operações com loja identificada.</p>
          </div>}
          </section>

          {(previousOrderResults.length > 0 || previousResultsState === 'error') && <section className="space-y-2 rounded-xl border p-3 sm:p-4">
            <h3 className="text-sm font-semibold">Resultado comercial anterior</h3>
            <p className="text-xs text-muted-foreground">{previousResultsState === 'error' ? 'Não foi possível consultar os Resultados anteriores. Confira o histórico antes de confirmar um novo fato.' : 'Se esta venda corresponde ao mesmo Pedido confirmado já registrado, vincule o Resultado existente. Para outra compra, escolha Novo fato comercial.'}</p>
            <Select value={previousResultChoice} onValueChange={setPreviousResultChoice}>
              <SelectTrigger className="h-9"><SelectValue placeholder="Identifique o fato comercial" /></SelectTrigger>
              <SelectContent><SelectItem value="new">Novo fato comercial</SelectItem>{previousOrderResults.map(row => <SelectItem key={row.id} value={row.id}>Pedido confirmado · {new Date(row.created_at).toLocaleString('pt-BR')}</SelectItem>)}</SelectContent>
            </Select>
          </section>}
          <section className="space-y-3 rounded-xl border p-3 sm:p-4"><h3 className="text-sm font-semibold">Documentos</h3>
          <PendingOrderDocumentsFields value={pendingDocuments} onChange={setPendingDocuments} />
          </section>

          {proposalReview&&<section className="space-y-2 rounded-xl border p-3 sm:p-4" aria-label="Conferência da proposta aceita">
            <h3 className="text-sm font-semibold">Conferência da proposta aceita</h3>
            <p className="text-xs text-muted-foreground">Comparação com os campos atuais do formulário. Não altera valores, não confirma pagamento e não impede ajustes comerciais legítimos.</p>
            <p className="text-xs font-medium" aria-live="polite">{proposalReview.differences?proposalReview.differences+' diferença(s) para conferir.':'Nenhuma diferença nos campos comparáveis.'} {proposalReview.unverified>0?proposalReview.unverified+' campo(s) sem confirmação ou referência comparável.':''}</p>
            <div className="space-y-1 text-xs">
              {proposalReview.rows.map((row,i)=><div key={i} className="grid grid-cols-1 gap-1 border-t py-2 sm:grid-cols-3 sm:gap-2">
                <span className="font-medium break-words">{row.label}</span>
                <span className="break-words"><span className="text-muted-foreground">Proposta: </span>{row.expected}</span>
                <span className="break-words"><span className="text-muted-foreground">Venda: </span>{row.actual} <span className={row.status==='difference'?'font-medium text-amber-700 dark:text-amber-300':row.status==='match'?'text-emerald-700 dark:text-emerald-300':'text-muted-foreground'}>· {row.status==='difference'?'Diferença':row.status==='match'?'Igual':'A conferir'}</span></span>
              </div>)}
            </div>
            <p className="text-xs text-muted-foreground">A situação financeira, a disponibilidade e a logística continuam sujeitas à conferência existente.</p>
          </section>}
          <div className="flex items-center justify-between rounded-md border bg-muted/30 px-3 py-2 text-sm">
            <span>Subtotal {formatCurrency(subtotal)} · desconto {formatCurrency(discount)} · frete {formatCurrency(shipping)}</span>
            <strong>{formatCurrency(total)}</strong>
          </div>

          <div className="space-y-1">
            <Label className="text-[11px] text-muted-foreground">Observações da venda</Label>
            <Textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Combinações, forma de pagamento, prazo..." />
          </div>

        </div>
        </div>
        <div className="shrink-0 border-t bg-background px-4 py-3 sm:px-6"><div className="flex gap-2"><Button variant="outline" className="flex-1" onClick={() => onOpenChange(false)} disabled={saving}>Cancelar</Button><Button onClick={handleSave} disabled={saving} className="flex-[2] gap-1.5">{saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShoppingCart className="h-4 w-4" />}{savePhase === 'order' ? 'Registrando pedido...' : savePhase === 'extras' ? 'Finalizando documentos e custos...' : 'Registrar venda'}</Button></div></div>
      </DialogContent>
    </Dialog>
  );
}
