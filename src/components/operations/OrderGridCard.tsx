import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Package, Factory } from 'lucide-react';
import { cn } from '@/lib/utils';
import { format, parseISO } from 'date-fns';
import { OrderPriorityBadge } from './OrderPriorityBadge';
import { LateProductionBadge } from './LateProductionBadge';
import { getOrderCustomerName, getOrderOperationalOrigin, getOrderPaymentPresentation, getOrderReference } from './orderPresentation';
import { ORDER_OPERATIONAL_STATUS, ORDER_OPERATIONAL_STATUS_LIST, getOperationalStatus } from '@/lib/orders/operationalStatus';

const formatDate = (dateStr: string | null | undefined): string => {
  if (!dateStr) return '';
  try {
    return format(parseISO(dateStr), 'dd/MM/yyyy');
  } catch {
    return dateStr;
  }
};

interface OrderItem {
  quantity: number;
  product?: { name: string };
  variant?: { variant_name: string } | null;
}

interface Order {
  id: string;
  order_number?: string | null;
  internal_order_number?: string | null;
  operational_status?: string | null;
  customer_name?: string | null;
  status: string;
  channel?: string | null;
  marketplace_account?: string | null;
  payment_status?: 'pendente' | 'pago' | 'parcial' | null;
  financial_loss_reason?: 'avaria' | null;
  order_date: string;
  due_date?: string | null;
  total_value?: number | null;
  order_type?: 'stock' | 'production';
  items?: OrderItem[];
}

interface OrderGridCardProps {
  order: Order;
  /** Catálogo legado — mantido apenas por compatibilidade nesta fase. */
  orderStatus?: Record<string, { label: string; color: string }>;
  orderChannels: Record<string, string>;
  onStatusChange: (order: Order, newStatus: string) => void;
  onClick?: (order: Order) => void;
}

export function OrderGridCard({ order, orderStatus, orderChannels, onStatusChange, onClick }: OrderGridCardProps) {
  const operationalStatus = getOperationalStatus(order);
  const statusInfo = ORDER_OPERATIONAL_STATUS[operationalStatus];
  const isStockOrder = order.order_type === 'stock';
  const borderColor = statusInfo.border;
  const customerName = getOrderCustomerName(order);
  const orderReference = getOrderReference(order);
  const channelLabel = order.channel ? orderChannels[order.channel] : undefined;
  const operationalOrigin = getOrderOperationalOrigin(order);
  const payment = getOrderPaymentPresentation(order.payment_status, order.financial_loss_reason);

  return (
    <Card
      className={cn(
        'cursor-pointer hover:shadow-md transition-all border-l-4',
        borderColor
      )}
      onClick={() => onClick?.(order)}
    >
      <CardContent className="p-4 space-y-3">
        {/* Line 1 - Customer */}
        <h3 className="font-semibold text-base truncate">
          {customerName}
        </h3>

        {/* Line 2 - Status + type (consolidated) */}
        <div className="flex items-center gap-1.5 flex-wrap">
          <Badge className={cn('text-xs', statusInfo?.color)}>
            {statusInfo.label}
          </Badge>
          <Badge variant="outline" className={cn('text-[10px]', payment.className)}>{payment.label}</Badge>
          <span
            className={cn(
              'inline-flex items-center gap-1 text-[11px]',
              isStockOrder ? 'text-emerald-600' : 'text-amber-600'
            )}
          >
            {isStockOrder ? <Package className="h-3 w-3" /> : <Factory className="h-3 w-3" />}
            {isStockOrder ? 'Estoque' : 'Produção'}
          </span>
        </div>

        {/* Line 3 - Fixed order reference + useful context */}
        <div className="text-xs text-muted-foreground space-y-0.5">
          <p><span className="font-medium">Pedido:</span> {orderReference}</p>
          <p>
            {channelLabel && <><span className="font-medium">Canal:</span> {channelLabel} · </>}
            {formatDate(order.order_date)}
          </p>
          {operationalOrigin && <p><span className="font-medium">Origem:</span> {operationalOrigin}</p>}
          {order.due_date && (
            <div className="flex items-center gap-1.5">
              <span><span className="font-medium text-amber-600">Entrega:</span> {formatDate(order.due_date)}</span>
              <OrderPriorityBadge dueDate={order.due_date} />
              <LateProductionBadge dueDate={order.due_date} status={order.status} operationalStatus={operationalStatus} />
            </div>
          )}
        </div>

        {/* Line 4 - Products */}
        {order.items && order.items.length > 0 && (
          <p className="text-xs text-muted-foreground line-clamp-2">
            {order.items.map(item =>
              `${item.quantity}x ${item.product?.name || 'Produto'}${item.variant?.variant_name ? ` · ${item.variant.variant_name}` : ''}`
            ).join(', ')}
          </p>
        )}

        {/* Line 5 - Value */}
        <p className="text-xl font-bold">
          R$ {(order.total_value || 0).toFixed(2)}
        </p>

        {/* Line 6 - Action */}
        <Select
          value={operationalStatus}
          onValueChange={(v) => onStatusChange(order, v)}
        >
          <SelectTrigger className="w-full h-9 text-xs" onClick={(e) => e.stopPropagation()}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {ORDER_OPERATIONAL_STATUS_LIST.map(({ key, label }) => (
              <SelectItem key={key} value={key}>{label}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </CardContent>
    </Card>
  );
}
