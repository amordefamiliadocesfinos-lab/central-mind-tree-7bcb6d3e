import { useMemo, useState } from 'react';
import { FileText, MapPin, PackageCheck, Printer, Truck, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';
import { OrderStockShortageError } from '@/lib/orderStock';
import { confirmedSeparationStatus } from '@/lib/orders/separationRead';
import { isSeparationEligible } from '@/lib/orders/operationalStatus';
import { OPERATIONAL_DESTINATION_LABELS, getOperationalDestinationLabel } from '@/lib/orders/operationalDestination';
import { ORDER_DOCUMENT_TYPE_LABELS, SUPPORTED_ORDER_DOCUMENT_MIME_TYPES } from '@/lib/orders/orderDocuments';
import { getOrderOperationalOrigin, getOrderPaymentPresentation } from './orderPresentation';
import { isMercadoLivrePdfOrder, selectMercadoLivreOrderPdf } from '@/lib/orders/mercadoLivrePdfSeparation';
import { createSeparationDisplayEntries } from '@/lib/orders/separationDisplay';
import { SeparationEconomicPreview } from './SeparationEconomicPreview';
import { ShopeeDispatchReconciliationPanel } from './ShopeeDispatchReconciliationPanel';
import { PreparationMetricsPanel } from './PreparationMetricsPanel';
import type { Order } from '@/hooks/useOrders';
import { presentShopeeLogistics } from '@/lib/orders/shopeeLogisticsPresentation.mjs';
import type { ShopeeLogisticsSelection } from '@/lib/orders/shopeeLogisticsPresentation.mjs';
import type { OperationalDestination } from '@/lib/orders/operationalDestination';
import type { OrderDocument, OrderSeparation, SeparationStatus } from '@/hooks/useOrderSeparation';

const COLUMNS: Array<{ status: SeparationStatus; title: string; color: string }> = [
  { status: 'todo', title: 'A FAZER', color: 'border-red-500/40 bg-red-500/5' },
  { status: 'preparing', title: 'EM PREPARAÇÃO', color: 'border-amber-500/40 bg-amber-500/5' },
  { status: 'finalized', title: 'FINALIZADO', color: 'border-emerald-500/40 bg-emerald-500/5' },
];

function documentTypeLabel(type: OrderDocument['document_type']) {
  return ORDER_DOCUMENT_TYPE_LABELS[type] ?? 'Outro';
}

function relevantDate(order: Order) {
  const dispatch = (order.operational_destination_details?.mercado_livre_pdf as {dispatch_date?:unknown}|undefined)?.dispatch_date;
  return isMercadoLivrePdfOrder(order) && typeof dispatch === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dispatch) ? dispatch : order.delivery_date || order.due_date || null;
}

function orderReference(order: Order) {
  return order.internal_order_number || order.order_number || order.id.slice(0, 8);
}

function groupedItems(order: Order) {
  return createSeparationDisplayEntries(order.items ?? []);
}

/** The internal printed summary mirrors what the operator sees on the cards. */
function htmlEscape(value: string) {
  return value.replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[char] || char);
}

function printOrderSummary(order: Order) {
  const entries = groupedItems(order);
  const lines = entries.map(entry => `<li><strong>${htmlEscape(entry.productName)}</strong>
    ${entry.presentationName ? `<div>${htmlEscape(entry.presentationName)}</div>` : ''}
    ${entry.commercialSummary ? `<div><b>${htmlEscape(entry.commercialSummary)}</b></div>` : ''}
    ${entry.composition ? `<div>${htmlEscape(entry.composition)}</div>` : ''}
    ${entry.components.map(component => `<div>${htmlEscape(component.label)}: ${htmlEscape(component.quantityText)}</div>`).join('')}
    ${entry.totalText ? `<div><b>${htmlEscape(entry.totalText)}</b></div>` : ''}
  </li>`);
  const page = window.open('', '_blank');
  if (!page) throw new Error('O navegador bloqueou a impressão do resumo interno.');
  page.opener = null;
  page.document.write(`<title>Pedido ${htmlEscape(orderReference(order))}</title><style>html,body{margin:0;min-height:100%;font-family:Arial,sans-serif}body{display:flex;align-items:center;justify-content:center;text-align:center}main{width:88%;max-width:900px;padding:48px 32px}h1{font-size:42px;margin:0 0 36px}h2{font-size:32px;margin:42px 0 20px}p,li{font-size:25px;line-height:1.45;margin:12px 0}ul{display:inline-block;text-align:left;padding-left:36px}li{margin-bottom:28px}@media print{main{padding:0}}</style><main><h1>Pedido ${htmlEscape(orderReference(order))}</h1><p>Cliente: ${htmlEscape(order.customer_name ?? 'Não informado')}</p><p>Canal: ${htmlEscape(order.channel ?? 'Não informado')}</p><h2>Itens para separação</h2><ul>${lines.join('')}</ul></main>`);
  page.document.close();
  page.focus();
  page.print();
}

interface Props {
  orders: Order[];
  reading: boolean;
  readError: boolean;
  onRetryRead: () => Promise<void>;
  onShopeeReconciled?: () => Promise<void>;
  showEconomicEvidence?: boolean;
  /** Verified Hub selection, never populated from stale marketplace metadata. */
  shopeeLogisticsSelection?: ShopeeLogisticsSelection | null;
  separationByOrderId: Map<string, OrderSeparation>;
  documentsByOrderId: Map<string, OrderDocument[]>;
  onPrint: (order: Order, document?: OrderDocument) => Promise<void>;
  onPrintCombined: (order: Order, document: OrderDocument) => Promise<void>;
  onFinalize: (order: Order) => Promise<void>;
  onSetDestination: (orderId: string, destination: OperationalDestination) => Promise<void>;
  onAttachDocument: (input: { orderId: string; documentType: OrderDocument['document_type']; file: File }) => Promise<void>;
}

export function OrderSeparationBoard({ orders, reading, readError, onRetryRead, onShopeeReconciled, showEconomicEvidence = false, shopeeLogisticsSelection = null, separationByOrderId, documentsByOrderId, onPrint, onPrintCombined, onFinalize, onSetDestination, onAttachDocument }: Props) {
  const [metricsOpen,setMetricsOpen] = useState(false);
  const [economicOrderId, setEconomicOrderId] = useState<string | null>(null);
  const economicOrder = orders.find(order=>order.id===economicOrderId);
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [documentOrder, setDocumentOrder] = useState<Order | null>(null);
  const [documentType, setDocumentType] = useState<OrderDocument['document_type']>('other');
  const [documentFile, setDocumentFile] = useState<File | null>(null);
  const [printSelectionOrder, setPrintSelectionOrder] = useState<Order | null>(null);
  const [stockShortages, setStockShortages] = useState<OrderStockShortageError | null>(null);
  const operationalOrders = useMemo(() => orders.filter(isSeparationEligible), [orders]);
  const [channelFilter, setChannelFilter] = useState('all');
  const [destinationFilter, setDestinationFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'all' | SeparationStatus>('all');
  const [logisticsModeFilter, setLogisticsModeFilter] = useState('all');
  const availableChannels = useMemo(() => [...new Set(operationalOrders.map(order => order.channel).filter(Boolean))].sort(), [operationalOrders]);
  const availableDestinations = useMemo(() => [...new Set(operationalOrders.map(order => order.operational_destination).filter(Boolean))] as OperationalDestination[], [operationalOrders]);
  const availableLogisticsModes = useMemo(() => [...new Set(operationalOrders.map(order => order.logistics_mode?.trim()).filter(Boolean))] as string[], [operationalOrders]);
  const hasFilters = channelFilter !== 'all' || destinationFilter !== 'all' || statusFilter !== 'all' || logisticsModeFilter !== 'all';
  const columnStatusByOrderId = useMemo(() => new Map(operationalOrders.map(order => [
    order.id, confirmedSeparationStatus(order.operational_status, separationByOrderId.get(order.id)?.separation_status),
  ])), [operationalOrders, separationByOrderId]);
  const unresolvedCount = operationalOrders.filter(order => columnStatusByOrderId.get(order.id) === null).length;
  const filteredOrders = useMemo(() => operationalOrders.filter(order => {
    const separationStatus = columnStatusByOrderId.get(order.id);
    return separationStatus != null
      && (channelFilter === 'all' || order.channel === channelFilter)
      && (destinationFilter === 'all' || order.operational_destination === destinationFilter)
      && (statusFilter === 'all' || separationStatus === statusFilter)
      && (logisticsModeFilter === 'all' || order.logistics_mode === logisticsModeFilter);
  }), [channelFilter, destinationFilter, logisticsModeFilter, operationalOrders, columnStatusByOrderId, statusFilter]);

  const resetDocumentDialog = () => {
    setDocumentOrder(null);
    setDocumentFile(null);
    setDocumentType('other');
  };

  const selectDocumentFile = (file: File | null) => {
    if (!file) {
      setDocumentFile(null);
      return;
    }
    if (!SUPPORTED_ORDER_DOCUMENT_MIME_TYPES.includes(file.type as typeof SUPPORTED_ORDER_DOCUMENT_MIME_TYPES[number])) {
      toast.error('Selecione um arquivo PDF, JPG, PNG ou WebP.');
      return;
    }
    setDocumentFile(file);
  };

  const requestPrint = (order: Order, documents: OrderDocument[]) => {
    if(isMercadoLivrePdfOrder(order)){
      const original=selectMercadoLivreOrderPdf(order,documents);
      if(!original){toast.error('PDF original pendente. Anexe o documento para imprimir.');return;}
      void run(order.id,()=>onPrint(order,original));return;
    }
    // A etiqueta oficial é o documento principal quando disponível.
    const shippingLabel = documents.find(document => document.document_type === 'shipping_label');
    if (shippingLabel) {
      void run(order.id, () => onPrint(order, shippingLabel));
      return;
    }
    if (documents.length > 1) {
      setPrintSelectionOrder(order);
      return;
    }
    void run(order.id, () => onPrint(order, documents[0]));
  };

  const run = async (orderId: string, action: () => Promise<void>) => {
    setBusyOrderId(orderId);
    try {
      await action();
    } catch (error) {
      if (error instanceof OrderStockShortageError) {
        setStockShortages(error);
        toast.error('Separação não finalizada: estoque insuficiente.');
        return;
      }
      const message =
        error instanceof Error
          ? error.message
          : typeof error === 'object' && error !== null && 'message' in error && typeof (error as { message?: unknown }).message === 'string'
            ? (error as { message: string }).message
            : 'Não foi possível concluir esta operação.';
      toast.error(/estoque|insuficiente/i.test(message)
        ? `Separação não finalizada: ${message}`
        : message);
    } finally {
      setBusyOrderId(null);
    }
  };

  if (reading) return <p role="status" className="rounded-md border p-4 text-sm">Conferindo status e documentos da Separação…</p>;
  if (readError) return <div role="alert" className="space-y-2 rounded-md border border-amber-500 p-4 text-sm">
    <p>Não foi possível confirmar os status e documentos da Separação. Nenhum pedido foi movido por esta consulta.</p>
    <Button variant="outline" size="sm" onClick={() => void onRetryRead()}>Tentar novamente</Button>
  </div>;

  return <div className="space-y-4">
    {unresolvedCount > 0 && <p role="status" className="rounded-md border border-amber-500 p-2 text-sm">
      {unresolvedCount} {unresolvedCount === 1 ? 'pedido sem status confirmado está fora' : 'pedidos sem status confirmado estão fora'} das colunas.
    </p>}
    <div>
      <h2 className="text-lg font-semibold">Central de Separação</h2>
      <p className="text-sm text-muted-foreground">A finalização encerra somente a responsabilidade física da separação — não conclui o pedido.</p>
    </div>
    <div className="flex flex-wrap items-end gap-2 rounded-lg border bg-muted/20 p-3">
      <div className="min-w-36 flex-1"><Label className="text-xs">Canal</Label><Select value={channelFilter} onValueChange={setChannelFilter}><SelectTrigger className="h-9"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">Todos</SelectItem>{availableChannels.map(channel => <SelectItem key={channel} value={channel}>{channel}</SelectItem>)}</SelectContent></Select></div>
      <div className="min-w-48 flex-1"><Label className="text-xs">Destino operacional</Label><Select value={destinationFilter} onValueChange={setDestinationFilter}><SelectTrigger className="h-9"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">Todos</SelectItem>{availableDestinations.map(destination => <SelectItem key={destination} value={destination}>{getOperationalDestinationLabel(destination)}</SelectItem>)}</SelectContent></Select></div>
      <div className="min-w-36 flex-1"><Label className="text-xs">Status</Label><Select value={statusFilter} onValueChange={value => setStatusFilter(value as 'all' | SeparationStatus)}><SelectTrigger className="h-9"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">Todos</SelectItem>{COLUMNS.map(column => <SelectItem key={column.status} value={column.status}>{column.title}</SelectItem>)}</SelectContent></Select></div>
      {availableLogisticsModes.length > 0 && <div className="min-w-44 flex-1"><Label className="text-xs">Modalidade logística</Label><Select value={logisticsModeFilter} onValueChange={setLogisticsModeFilter}><SelectTrigger className="h-9"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">Todas</SelectItem>{availableLogisticsModes.map(mode => <SelectItem key={mode} value={mode}>{mode}</SelectItem>)}</SelectContent></Select></div>}
      {hasFilters && <Button variant="ghost" size="sm" onClick={() => { setChannelFilter('all'); setDestinationFilter('all'); setStatusFilter('all'); setLogisticsModeFilter('all'); }}>Limpar filtros</Button>}
    </div>
    {showEconomicEvidence&&<ShopeeDispatchReconciliationPanel onReconciled={onShopeeReconciled}/>}
    {showEconomicEvidence&&<div><Button type="button" variant="outline" size="sm" onClick={()=>setMetricsOpen(v=>!v)}>{metricsOpen?"Ocultar":"Consultar"} métricas da preparação</Button>{metricsOpen&&<PreparationMetricsPanel orders={filteredOrders.map(o=>({id:o.id,channel:o.channel}))}/>}</div>}
    <div className="grid gap-2.5 xl:grid-cols-3">
      {COLUMNS.map(column => {
        const columnOrders = filteredOrders.filter(order => columnStatusByOrderId.get(order.id) === column.status);
        return <section key={column.status} className={cn('rounded-xl border p-2.5 min-h-48', column.color)}>
          <div className="mb-2 flex items-center justify-between"><h3 className="font-semibold text-sm">{column.title}</h3><Badge variant="secondary">{columnOrders.length}</Badge></div>
          <div className="space-y-2">{columnOrders.map(order => {
            const separation = separationByOrderId.get(order.id);
            const documents = documentsByOrderId.get(order.id) ?? [];
            const hasShippingLabel = documents.some(document => document.document_type === 'shipping_label');
            const isMlPdf = isMercadoLivrePdfOrder(order);
            const originalMlPdf = selectMercadoLivreOrderPdf(order,documents);
            const mlPdfPending = isMlPdf && !originalMlPdf;
            const isShopeeOrder = order.sale_origin === 'shopee_open_platform';
            const isShopeeAdao = order.channel_account_id === 'b4027369-5abf-4ac1-ab24-862334fae892' && isShopeeOrder;
            const shopeeLogistics = isShopeeOrder
              ? presentShopeeLogistics(shopeeLogisticsSelection, order.order_number, order.channel_account_id)
              : null;
            const busy = busyOrderId === order.id;
            const itemGroups = groupedItems(order);
            const payment = getOrderPaymentPresentation(order.payment_status);
            return <Card key={order.id} className={cn("bg-background", isShopeeAdao && "border-purple-700 border-l-4 bg-purple-50 dark:border-purple-500 dark:bg-purple-950/35")}><CardContent className="space-y-2 p-2.5">
              <div className="flex items-start justify-between gap-2"><div className="min-w-0 flex-1"><p className="font-semibold leading-tight">{order.customer_name ?? 'Cliente não informado'}</p><p className="mt-0.5 text-xs text-muted-foreground">{order.channel ?? 'Origem não informada'} · {orderReference(order)}</p>{getOrderOperationalOrigin(order) && <p className="mt-0.5 text-xs text-muted-foreground">{getOrderOperationalOrigin(order)}</p>}</div><div className="flex shrink-0 flex-wrap justify-end gap-1"><Badge variant="outline" className={cn('text-[10px]', payment.className)}>Pagamento: {payment.label}</Badge>{isShopeeOrder ? <Badge variant="outline" className="gap-1 text-[10px]"><FileText className="h-3 w-3" />{hasShippingLabel ? 'Etiqueta Shopee: PDF disponível' : 'Etiqueta Shopee: PDF pendente'}</Badge> : documents.length > 0 && <Badge variant="outline" className="gap-1"><FileText className="h-3 w-3" /> Documento</Badge>}</div></div>
              {shopeeLogistics && <div className="rounded-md border bg-muted/20 px-2 py-1 text-xs" role="status"><span className="font-medium">Shopee: {shopeeLogistics.label}</span><p className="text-muted-foreground">Consulta logística informativa. A separação física e a emissão de etiqueta são processos distintos.</p></div>}
              <div className="space-y-1.5">
                 {itemGroups.length > 0 ? itemGroups.map(group => (
                   <div key={group.key} className="space-y-0.5 text-sm">
                     <p className="font-semibold leading-tight">{group.productName}</p>
                     {group.presentationName && <p className="pl-2 text-xs font-medium leading-4 text-muted-foreground">{group.presentationName}</p>}
                     {group.commercialSummary && <p className="pl-2 text-xs font-semibold leading-4 text-foreground">{group.commercialSummary}</p>}
                     {group.composition && <p className="pl-2 text-xs leading-4 text-muted-foreground">{group.composition}</p>}
                     {group.components.map(component => (
                       <div key={component.key} className="flex items-baseline justify-between gap-2 pl-2 text-xs leading-4">
                         <span className="min-w-0 text-muted-foreground">{component.label}</span>
                         <span className="shrink-0 font-semibold tabular-nums text-foreground">{component.quantityText}</span>
                       </div>
                     ))}
                     {group.totalText && <p className="pl-2 text-xs font-semibold leading-4 tabular-nums text-foreground">{group.totalText}</p>}
                   </div>
                 )) : <p className="text-sm text-muted-foreground">Sem itens</p>}
               </div>
              {order.notes?.trim() && <div className="rounded-md border bg-muted/30 p-1.5 text-xs"><p className="mb-0.5 font-medium">Observação do pedido</p><p className="whitespace-pre-wrap text-muted-foreground">{order.notes}</p></div>}
              {typeof order.marketplace_metadata?.buyer_message === 'string' && order.marketplace_metadata.buyer_message.trim() && <div className="rounded-md border border-blue-300/50 bg-blue-500/5 p-1.5 text-xs"><p className="mb-0.5 font-medium">Observação do comprador Shopee</p><p className="whitespace-pre-wrap text-muted-foreground">{order.marketplace_metadata.buyer_message}</p></div>}
              <div className="space-y-0.5 rounded-md border border-primary/20 bg-primary/5 px-2 py-1.5 text-xs"><div className="flex items-center gap-1 font-medium"><MapPin className="h-3.5 w-3.5" />{getOperationalDestinationLabel(order.operational_destination) ?? 'Destino operacional a definir'}</div><div className="flex items-center gap-1 text-muted-foreground"><Truck className="h-3.5 w-3.5" />{order.logistics_mode || 'Modalidade não informada'}</div>{relevantDate(order) && <div className="text-muted-foreground">Prazo: {new Date(`${relevantDate(order)}T00:00:00`).toLocaleDateString('pt-BR')}</div>}</div>
              {column.status !== 'finalized' && <Select value={order.operational_destination ?? ''} onValueChange={value => void run(order.id, () => onSetDestination(order.id, value as OperationalDestination))}><SelectTrigger className="h-8 text-xs"><SelectValue placeholder="Definir destino" /></SelectTrigger><SelectContent>{Object.entries(OPERATIONAL_DESTINATION_LABELS).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent></Select>}
              {isMlPdf && <div className={cn("rounded-md border p-1.5 text-xs",mlPdfPending?"text-amber-700":"text-emerald-700")} role="status">{mlPdfPending?'PDF original pendente — anexe para imprimir e finalizar.':'PDF original Mercado Livre disponível para impressão.'}</div>}
              {documents.length > 0 && <div className="space-y-0.5 rounded-md border p-1.5"><p className="text-xs font-medium">Documentos anexados</p>{documents.map(document => <div key={document.id} className="flex items-center justify-between gap-2 text-xs"><span className="min-w-0 truncate">{documentTypeLabel(document.document_type)} · {document.file_name ?? 'Documento'}{document.created_at ? ` · ${new Date(document.created_at).toLocaleDateString('pt-BR')}` : ''}</span><Button variant="link" className="h-auto p-0 text-xs" disabled={busy} onClick={() => void run(order.id, () => onPrint(order, document))}>Abrir / Imprimir</Button></div>)}</div>}
              {column.status === 'todo' && isShopeeOrder && !hasShippingLabel && <p className="text-xs text-amber-700">Etiqueta Shopee pendente. Aguarde a sincronização do documento oficial.</p>}
              {column.status === 'todo' && <div className="flex gap-1.5"><Button className="flex-1" size="sm" disabled={busy || mlPdfPending || (isShopeeOrder && !hasShippingLabel)} onClick={() => requestPrint(order, documents)}><Printer className="mr-1 h-4 w-4" />{mlPdfPending?'PDF PENDENTE':isMlPdf?'ETIQUETA ORIGINAL':isShopeeOrder && !hasShippingLabel ? 'ETIQUETA PENDENTE' : 'IMPRIMIR'}</Button><Button variant="outline" size="icon" aria-label="Anexar documento" disabled={busy} onClick={() => {setDocumentOrder(order);if(isMlPdf)setDocumentType('order_pdf');}}><Upload className="h-4 w-4" /></Button></div>}
              {column.status === 'preparing' && <div className="flex gap-1.5"><Button variant="outline" className="flex-1" size="sm" disabled={busy||mlPdfPending} onClick={() => requestPrint(order, documents)}><Printer className="mr-1 h-4 w-4" />{isMlPdf?'IMPRIMIR PDF':'IMPRIMIR'}</Button><Button className="flex-1" size="sm" disabled={busy||mlPdfPending} onClick={() => void run(order.id, () => onFinalize(order))}><PackageCheck className="mr-1 h-4 w-4" />FINALIZAR</Button><Button variant="outline" size="icon" aria-label="Anexar documento" disabled={busy} onClick={() => {setDocumentOrder(order);if(isMlPdf)setDocumentType('order_pdf');}}><Upload className="h-4 w-4" /></Button></div>}
              {(hasShippingLabel || isShopeeOrder || isMlPdf) && <Button variant="ghost" size="sm" className="w-full text-xs" disabled={busy} onClick={() => void run(order.id, () => onPrint(order))}><Printer className="mr-1 h-3.5 w-3.5" />IMPRIMIR COMPOSIÇÃO INTERNA</Button>}
              {isMlPdf && <Button variant="outline" size="sm" className="w-full text-xs" disabled={busy||!originalMlPdf} onClick={()=>{if(originalMlPdf)void run(order.id,()=>onPrintCombined(order,originalMlPdf));}}><Printer className="mr-1 h-4 w-4" />IMPRIMIR ETIQUETA + COMPOSIÇÃO</Button>}
              {isShopeeOrder && hasShippingLabel && <Button variant="outline" size="sm" className="w-full text-xs" disabled={busy} onClick={() => { const label = documents.find(document => document.document_type === 'shipping_label'); if (label) void run(order.id, () => onPrintCombined(order, label)); }}><Printer className="mr-1 h-3.5 w-3.5" />IMPRIMIR ETIQUETA + COMPOSIÇÃO</Button>}
              {column.status === 'finalized' && <div className="space-y-1"><p className="text-xs text-emerald-700">Finalizado em {separation?.finalized_at ? new Date(separation.finalized_at).toLocaleString('pt-BR') : '—'} · Impressões: {separation?.print_count ?? 0}</p><div className="flex gap-2"><Button variant="outline" className="flex-1" size="sm" disabled={busy||mlPdfPending} onClick={() => requestPrint(order, documents)}><Printer className="mr-1 h-4 w-4" />{isMlPdf?'REIMPRIMIR ETIQUETA':'REIMPRIMIR'}</Button><Button variant="outline" size="icon" aria-label="Anexar documento" disabled={busy} onClick={() => {setDocumentOrder(order);if(isMlPdf)setDocumentType('order_pdf');}}><Upload className="h-4 w-4" /></Button></div></div>}
              {showEconomicEvidence && <Button type="button" size="sm" variant="ghost" className="w-full text-xs" onClick={()=>setEconomicOrderId(order.id)}>Consultar B2/B3</Button>}
            </CardContent></Card>;
          })}{columnOrders.length === 0 && <p className="py-8 text-center text-sm text-muted-foreground">Nenhum pedido</p>}</div>
        </section>;
      })}
    </div>
    {showEconomicEvidence && <Dialog open={!!economicOrder} onOpenChange={open=>{if(!open)setEconomicOrderId(null);}}><DialogContent className="max-h-[85vh] overflow-y-auto"><DialogHeader><DialogTitle>Economia da preparação · {economicOrder?orderReference(economicOrder):''}</DialogTitle></DialogHeader>{economicOrder && <SeparationEconomicPreview key={economicOrder.id} order={economicOrder} separation={separationByOrderId.get(economicOrder.id)} />}</DialogContent></Dialog>}
    <Dialog open={Boolean(documentOrder)} onOpenChange={open => !open && resetDocumentDialog()}><DialogContent><DialogHeader><DialogTitle>Anexar documento do pedido</DialogTitle></DialogHeader><div className="space-y-3"><div><Label>Tipo do documento</Label><Select value={documentType} onValueChange={value => setDocumentType(value as OrderDocument['document_type'])}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="order_pdf">Pedido em PDF</SelectItem><SelectItem value="shipping_label">Etiqueta de envio</SelectItem><SelectItem value="invoice">Nota fiscal</SelectItem><SelectItem value="declaration">Declaração</SelectItem><SelectItem value="receipt">Comprovante</SelectItem><SelectItem value="other">Outro</SelectItem></SelectContent></Select></div><div className="space-y-2" onDragOver={event => event.preventDefault()} onDrop={event => { event.preventDefault(); selectDocumentFile(event.dataTransfer.files?.[0] ?? null); }}><Label htmlFor="order-document-file">Arquivo</Label><Input id="order-document-file" type="file" accept="application/pdf,image/jpeg,image/png,image/webp" onChange={event => selectDocumentFile(event.target.files?.[0] ?? null)} /><p className="text-xs text-muted-foreground">Selecione ou arraste um PDF, JPG, PNG ou WebP. {documentFile ? `Selecionado: ${documentFile.name}` : ''}</p></div><div className="flex gap-2"><Button variant="outline" onClick={resetDocumentDialog}>Cancelar</Button><Button disabled={!documentOrder || !documentFile || Boolean(busyOrderId)} onClick={() => { if (!documentOrder || !documentFile) return; const order = documentOrder; const file = documentFile; void run(order.id, async () => { await onAttachDocument({ orderId: order.id, documentType, file }); resetDocumentDialog(); toast.success('Documento anexado ao pedido.'); }); }}>Anexar documento</Button></div></div></DialogContent></Dialog>
    <Dialog open={Boolean(printSelectionOrder)} onOpenChange={open => !open && setPrintSelectionOrder(null)}><DialogContent><DialogHeader><DialogTitle>Escolha o documento para imprimir</DialogTitle></DialogHeader><div className="space-y-2">{printSelectionOrder && (documentsByOrderId.get(printSelectionOrder.id) ?? []).map(document => <Button key={document.id} variant="outline" className="h-auto w-full justify-start whitespace-normal text-left" onClick={() => { const order = printSelectionOrder; setPrintSelectionOrder(null); void run(order.id, () => onPrint(order, document)); }}><FileText className="mr-2 h-4 w-4 shrink-0" />{documentTypeLabel(document.document_type)} · {document.file_name ?? 'Documento'}</Button>)}</div></DialogContent></Dialog>
    <Dialog open={Boolean(stockShortages)} onOpenChange={open => !open && setStockShortages(null)}><DialogContent><DialogHeader><DialogTitle>Estoque insuficiente para finalizar</DialogTitle></DialogHeader><div className="space-y-2 text-sm"><p className="text-muted-foreground">Nenhuma saída física foi registrada. Ajuste o estoque antes de tentar novamente.</p>{stockShortages?.shortages.map(shortage => <div key={`${shortage.product_id}:${shortage.variant_id ?? 'simple'}`} className="rounded-md border p-3"><p className="font-medium">{shortage.product_name ?? 'Produto'}{shortage.variant_name ? ` · ${shortage.variant_name}` : ''}</p><p className="text-muted-foreground">Necessário: {shortage.required_quantity} · Disponível: {shortage.available_quantity} · Faltam: {shortage.missing_quantity}</p></div>)}</div></DialogContent></Dialog>
  </div>;
}

export { printOrderSummary };
