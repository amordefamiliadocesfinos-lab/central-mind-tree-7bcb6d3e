import { useState, useEffect } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Package, ExternalLink } from 'lucide-react';
import { format, parseISO } from 'date-fns';
import { formatCurrency } from '@/lib/utils';
import { useNavigate } from 'react-router-dom';
import { ORDER_OPERATIONAL_STATUS, type OrderOperationalStatus } from '@/lib/orders/operationalStatus';

interface ContactOrder {
  id: string;
  order_number: string | null;
  status: string;
  operational_status: string | null;
  payment_status: string | null;
  total_value: number | null;
  order_date: string;
  order_type: string;
}

interface ContactOrdersListProps {
  contactId: string;
  onClose?: () => void;
}

export function ContactOrdersList({ contactId, onClose }: ContactOrdersListProps) {
  const [orders, setOrders] = useState<ContactOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const navigate = useNavigate();

  useEffect(() => {
    let active = true;
    const fetchOrders = async () => {
      setLoading(true); setFailed(false); setOrders([]);
      const { data, error } = await supabase
        .from('orders')
        .select('id, order_number, status, operational_status, payment_status, total_value, order_date, order_type')
        .eq('contact_id', contactId)
        .is('deleted_at', null)
        .order('order_date', { ascending: false });
      if (!active) return;
      setFailed(Boolean(error));
      setOrders(error ? [] : (data || []) as ContactOrder[]);
      setLoading(false);
    };
    fetchOrders();
    return () => { active = false; };
  }, [contactId]);

  if (loading) {
    return (
      <div className="space-y-2">
        <Skeleton className="h-16 w-full" />
        <Skeleton className="h-16 w-full" />
      </div>
    );
  }

  if (failed) return <p role="alert" className="text-sm text-muted-foreground">Não foi possível consultar os pedidos vinculados.</p>;

  if (orders.length === 0) {
    return (
      <p className="text-sm text-muted-foreground text-center py-4">
        Nenhum pedido vinculado a este contato.
      </p>
    );
  }

  return (
    <div className="space-y-2">
      {orders.map((order) => {
        const operational = order.status === 'cancelado' ? 'cancelled' : order.operational_status;
        const operationalLabel = operational && Object.prototype.hasOwnProperty.call(ORDER_OPERATIONAL_STATUS, operational) ? ORDER_OPERATIONAL_STATUS[operational as OrderOperationalStatus].label : 'Não informado';
        const paymentLabel = order.payment_status === 'pago' ? 'Pago' : order.payment_status === 'parcial' ? 'Parcial' : order.payment_status === 'pendente' ? 'A receber' : 'Não informado';
        return (
          <div
            key={order.id}
            className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-lg border bg-card hover:bg-accent/50 cursor-pointer transition-colors"
            onClick={() => {
              onClose?.();
              navigate(`/operacoes?tab=orders&orderId=${order.id}`);
            }}
          >
            <div className="flex items-center gap-3 min-w-0">
              <Package className="h-4 w-4 text-muted-foreground shrink-0" />
              <div className="min-w-0">
                <div className="font-medium text-sm">
                  Pedido {order.order_number ? `#${order.order_number}` : order.id.slice(0, 8)}
                </div>
                <div className="text-xs text-muted-foreground">
                  {format(parseISO(order.order_date), 'dd/MM/yyyy')}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span className="font-semibold text-sm">
                {formatCurrency(order.total_value || 0)}
              </span>
              <div className="flex flex-col gap-1"><Badge variant="outline" className="text-xs">Financeiro: {paymentLabel}</Badge>
              <Badge variant="outline" className="text-xs">Operações: {operationalLabel}</Badge></div>
              <ExternalLink className="h-3.5 w-3.5 text-muted-foreground" />
            </div>
          </div>
        );
      })}
    </div>
  );
}
