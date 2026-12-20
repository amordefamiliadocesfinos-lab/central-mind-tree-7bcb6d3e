import { useState, useEffect } from 'react';
import { FullScreenDialog } from '@/components/ui/responsive-dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { DecimalInput } from '@/components/ui/decimal-input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Plus, Trash2, Calendar, Factory, ExternalLink, Package } from 'lucide-react';
import { Order, OrderItem, Product, OrderType } from '@/hooks/useOrders';
import { formatCurrency } from '@/lib/utils';
import { supabase } from '@/integrations/supabase/client';
import { ContactAutocomplete } from './ContactAutocomplete';
import { OperationalDestinationFields } from './OperationalDestinationFields';
import { OrderDispatchCostPanel } from './OrderDispatchCostPanel';
import { OrderFreightCostPanel } from './OrderFreightCostPanel';

const asRecord = (value: unknown): Record<string, string> =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, string> : {};

const maskDocument = (value?: string) => {
  const digits = (value || '').replace(/\D/g, '');
  if (digits.length < 5) return value || '';
  return `${digits.slice(0, 3)}.***.***-${digits.slice(-2)}`;
};

const ORDER_TYPE_LABELS: Record<OrderType, { label: string; icon: typeof Factory; className: string }> = {
  stock: { label: 'Venda de Estoque', icon: Package, className: 'border-green-500 text-green-600' },
  production: { label: 'Produção', icon: Factory, className: 'border-amber-500 text-amber-600' },
};
interface OrderEditDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  order: Order | null;
  products: Product[];
  orderChannels: Record<string, string>;
  orderStatus: Record<string, { label: string; color: string }>;
  onSave: (orderId: string, updates: Partial<Order>, items: Partial<OrderItem>[]) => Promise<void>;
  onDelete?: (orderId: string) => Promise<void>;
}

export function OrderEditDialog({
  open,
  onOpenChange,
  order,
  products,
  orderChannels,
  orderStatus,
  onSave,
  onDelete,
}: OrderEditDialogProps) {
  const [formData, setFormData] = useState<Partial<Order>>({});
  const [items, setItems] = useState<Partial<OrderItem>[]>([]);
  const [saving, setSaving] = useState(false);
  const [linkedProductionOrders, setLinkedProductionOrders] = useState<any[]>([]);
  const [variants, setVariants] = useState<Array<{ id: string; product_id: string; variant_name: string; sku: string; price_override: number | null }>>([]);

  // Fetch linked production orders
  useEffect(() => {
    if (!order?.id) {
      setLinkedProductionOrders([]);
      return;
    }

    const fetchLinkedOrders = async () => {
      const { data } = await supabase
        .from('production_orders')
        .select('id, order_number, status, target_quantity, product_id, products(name)')
        .eq('source_order_id', order.id);
      
      setLinkedProductionOrders(data || []);
    };

    fetchLinkedOrders();
  }, [order?.id]);

  useEffect(() => {
    if (!open) return;
    (supabase as any).from('product_variants').select('id,product_id,variant_name,sku,price_override').eq('is_active', true).order('variant_name')
      .then(({ data }: any) => setVariants(data || []));
  }, [open]);

  useEffect(() => {
    if (order) {
      setFormData({
        order_number: order.order_number,
        customer_name: order.customer_name,
        customer_contact: order.customer_contact,
        contact_id: order.contact_id,
        channel: order.channel,
        status: order.status,
        order_date: order.order_date,
        due_date: order.due_date,
        notes: order.notes,
        operational_destination: order.operational_destination ?? null,
        logistics_mode: order.logistics_mode ?? '',
        operational_destination_details: order.operational_destination_details ?? {},
      });
      setItems(order.items?.map(i => ({
        id: i.id,
        product_id: i.product_id,
        variant_id: i.variant_id || null,
        quantity: i.quantity,
        unit_price: i.unit_price,
        notes: i.notes,
        commercial_presentation_id: i.commercial_presentation_id ?? null,
        commercial_group_id: i.commercial_group_id ?? null,
        commercial_presentation_name: i.commercial_presentation_name ?? null,
        commercial_unit_label: i.commercial_unit_label ?? null,
        commercial_conversion_factor: i.commercial_conversion_factor ?? null,
        commercial_quantity: i.commercial_quantity ?? null,
        physical_unit_label: i.physical_unit_label ?? null,
      })) || []);
    }
  }, [order]);

  const handleSave = async () => {
    if (!order) return;
    setSaving(true);
    await onSave(order.id, formData, items);
    setSaving(false);
    onOpenChange(false);
  };

  const handleDelete = async () => {
    if (!order || !onDelete) return;
    if (confirm('Excluir este pedido?')) {
      await onDelete(order.id);
      onOpenChange(false);
    }
  };

  const addItem = () => {
    setItems([...items, { product_id: '', variant_id: null, quantity: 1, unit_price: 0 }]);
  };

  const updateItem = (index: number, field: string, value: string | number) => {
    const newItems = [...items];
    (newItems[index] as any)[field] = value;
    
    if (field === 'product_id') {
      const product = products.find(p => p.id === value);
      (newItems[index] as any).variant_id = null;
      (newItems[index] as any).commercial_presentation_id = null;
      (newItems[index] as any).commercial_group_id = null;
      (newItems[index] as any).commercial_presentation_name = null;
      (newItems[index] as any).commercial_unit_label = null;
      (newItems[index] as any).commercial_conversion_factor = null;
      (newItems[index] as any).commercial_quantity = null;
      (newItems[index] as any).physical_unit_label = null;
      if (product?.price) {
        newItems[index].unit_price = product.price;
      }
    }
    if (field === 'variant_id') {
      (newItems[index] as any).commercial_presentation_id = null;
      (newItems[index] as any).commercial_presentation_name = null;
      (newItems[index] as any).commercial_unit_label = null;
      (newItems[index] as any).commercial_conversion_factor = null;
      (newItems[index] as any).commercial_quantity = null;
      (newItems[index] as any).physical_unit_label = null;
    }
    
    setItems(newItems);
  };

  const removeItem = (index: number) => {
    setItems(items.filter((_, i) => i !== index));
  };

  const calculateTotal = () => {
    return items.reduce((acc, item) => {
      return acc + (item.commercial_quantity ?? item.quantity ?? 0) * (item.unit_price || 0);
    }, 0);
  };

  if (!order) return null;

  const delivery = asRecord(order.delivery_snapshot);
  const marketplace = asRecord(order.marketplace_metadata);
  const isShopee = order.channel === 'shopee';
  const buyerMessage = typeof marketplace.buyer_message === 'string' ? marketplace.buyer_message.trim() : null;

  return (
    <FullScreenDialog 
      open={open} 
      onOpenChange={onOpenChange}
      title={`Editar Pedido #${order.order_number || order.id.slice(0, 8)}`}
    >
        <div className="space-y-4 p-4">
          {/* Order Type Badge */}
          {(() => {
            const orderType = order.order_type || 'production';
            const typeInfo = ORDER_TYPE_LABELS[orderType];
            const Icon = typeInfo.icon;
            return (
              <div className="flex items-center gap-2 p-3 rounded-lg bg-muted/50 border">
                <Badge variant="outline" className={`gap-1 ${typeInfo.className}`}>
                  <Icon className="h-3 w-3" />
                  {typeInfo.label}
                </Badge>
                <span className="text-xs text-muted-foreground">
                  {orderType === 'stock' 
                    ? 'Consumiu do estoque acabado' 
                    : 'Gerou ordens de produção'}
                </span>
              </div>
            );
          })()}

          {isShopee && (
            <Card className="border-emerald-200 bg-emerald-50/40">
              <CardContent className="grid gap-3 pt-4 text-sm md:grid-cols-2">
                <div><Label>Entrega</Label><div className="mt-1 font-medium">{delivery.recipient_name || order.customer_name || 'Destinatário não informado'}</div><div className="text-muted-foreground">{[delivery.phone || order.customer_contact, delivery.document ? `Documento ${maskDocument(delivery.document)}` : ''].filter(Boolean).join(' · ')}</div><div className="text-muted-foreground">{[delivery.address, delivery.number, delivery.complement, delivery.neighborhood, [delivery.city, delivery.state].filter(Boolean).join('/') , delivery.zip_code].filter(Boolean).join(' · ') || 'Endereço não informado'}</div></div>
                <div><Label>Shopee / logística</Label><div className="mt-1 font-medium">Shopee · {marketplace.account || order.marketplace_account || 'Conta não informada'}</div><div className="text-muted-foreground">Usuário: {marketplace.buyer_username || 'Não informado'}</div><div className="text-muted-foreground">Rastreio: {marketplace.tracking_number || 'Não informado'}</div><div className="text-muted-foreground">Pagamento: {marketplace.paid_at || 'Não informado'} · Envio: {marketplace.shipping_at || order.delivery_date || 'Não informado'}</div></div>
              </CardContent>
            </Card>
          )}

          {/* Editable Order Number */}
          <div>
            <Label>Número do Pedido</Label>
            <Input
              className="h-12 font-medium"
              value={formData.order_number || ''}
              onChange={(e) => setFormData({ ...formData, order_number: e.target.value })}
              placeholder="Ex: PED-001"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Cliente</Label>
              <ContactAutocomplete
                value={formData.customer_name || ''}
                contactId={formData.contact_id}
                onSelect={(contact, manualName) => {
                  if (contact) {
                    setFormData({ 
                      ...formData, 
                      customer_name: contact.name,
                      contact_id: contact.id,
                      customer_contact: contact.phone || contact.whatsapp || formData.customer_contact,
                    });
                  } else {
                    setFormData({ 
                      ...formData, 
                      customer_name: manualName || '',
                      contact_id: undefined,
                    });
                  }
                }}
                placeholder="Digite o nome do cliente..."
              />
            </div>
            <div>
              <Label>Contato</Label>
              <Input
                className="h-12"
                value={formData.customer_contact || ''}
                onChange={(e) => setFormData({ ...formData, customer_contact: e.target.value })}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Canal</Label>
              <Select
                value={formData.channel || 'direto'}
                onValueChange={(v) => setFormData({ ...formData, channel: v })}
              >
                <SelectTrigger className="h-12">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Object.entries(orderChannels).map(([key, label]) => (
                    <SelectItem key={key} value={key}>{label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>Status</Label>
              <Select
                value={formData.status || 'pendente'}
                onValueChange={(v) => setFormData({ ...formData, status: v })}
              >
                <SelectTrigger className="h-12">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Object.entries(orderStatus).map(([key, val]) => (
                    <SelectItem key={key} value={key}>{val.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label className="flex items-center gap-2">
                <Calendar className="h-4 w-4" />
                Data do Pedido
              </Label>
              <Input
                type="date"
                className="h-12"
                value={formData.order_date || ''}
                onChange={(e) => setFormData({ ...formData, order_date: e.target.value })}
              />
              <p className="text-xs text-muted-foreground mt-1">
                Data real do movimento (retroativa permitida)
              </p>
            </div>
            <div>
              <Label className="flex items-center gap-2">
                <Calendar className="h-4 w-4" />
                Prazo de Entrega
              </Label>
              <Input
                type="date"
                className="h-12"
                value={formData.due_date || ''}
                onChange={(e) => setFormData({ ...formData, due_date: e.target.value })}
              />
            </div>
          </div>

          {isShopee && buyerMessage && <div className="rounded-md border border-blue-300/50 bg-blue-500/5 p-3">
            <Label>Observação do comprador Shopee (somente leitura)</Label>
            <p className="whitespace-pre-wrap text-sm text-muted-foreground mt-2">{buyerMessage}</p>
          </div>}

          <div>
            <Label>Observações internas do pedido</Label>
            <Textarea
              value={formData.notes || ''}
              onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
              rows={2}
            />
          </div>

          <OperationalDestinationFields
            destination={formData.operational_destination}
            logisticsMode={formData.logistics_mode}
            details={formData.operational_destination_details}
            onChange={({ destination, logisticsMode, details }) => setFormData({
              ...formData,
              operational_destination: destination,
              logistics_mode: logisticsMode || null,
              operational_destination_details: details,
            })}
          />

          {open && <OrderDispatchCostPanel order={order} />}

          {/* Registro financeiro independente: não salva ou altera itens do pedido. */}
          {open && order.channel === 'direto' && order.status !== 'cancelado' && order.operational_status !== 'cancelled' && (
            <OrderFreightCostPanel key={order.id} order={order} />
          )}

          {/* Linked Production Orders */}
          {linkedProductionOrders.length > 0 && (
            <Card className="border-primary/20 bg-primary/5">
              <CardContent className="pt-4">
                <div className="flex items-center gap-2 mb-3">
                  <Factory className="h-4 w-4 text-primary" />
                  <Label className="text-base font-semibold">Ordens de Produção</Label>
                  <Badge variant="secondary" className="ml-auto">
                    {linkedProductionOrders.length} OP{linkedProductionOrders.length > 1 ? 's' : ''}
                  </Badge>
                </div>
                <div className="space-y-2">
                  {linkedProductionOrders.map((op) => (
                    <div 
                      key={op.id} 
                      className="flex items-center justify-between p-2 bg-background rounded-md border"
                    >
                      <div className="flex-1">
                        <div className="font-medium text-sm">{op.order_number}</div>
                        <div className="text-xs text-muted-foreground">
                          {(op.products as any)?.name || 'Produto'} • {op.target_quantity} un
                        </div>
                      </div>
                      <Badge 
                        variant={op.status === 'concluido' ? 'default' : 'outline'}
                        className="text-xs"
                      >
                        {op.status}
                      </Badge>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          )}

          {/* Items */}
          <Card>
            <CardContent className="pt-4">
              <div className="flex justify-between items-center mb-3">
                <Label className="text-base font-semibold">Itens</Label>
                <Button size="sm" variant="outline" onClick={addItem}>
                  <Plus className="h-3 w-3 mr-1" />
                  Item
                </Button>
              </div>

              {items.length === 0 ? (
                <p className="text-sm text-muted-foreground text-center py-4">
                  Nenhum item adicionado
                </p>
              ) : (
                <div className="space-y-2">
                  {items.map((item, i) => (
                    <div key={item.id ?? i} className="space-y-1">
                      {item.commercial_group_id && !items.slice(0, i).some(previous => previous.commercial_group_id === item.commercial_group_id) && (
                        <div className="rounded-md border bg-muted/30 px-3 py-2 text-sm">
                          <strong>{item.commercial_presentation_name ?? 'Apresentação comercial'}</strong>
                          <span className="ml-2 text-muted-foreground">· {item.commercial_quantity} {item.commercial_unit_label ?? 'kit(s)'} · componentes físicos abaixo</span>
                        </div>
                      )}
                    <div className="flex gap-2">
                      <Select
                        value={item.product_id || ''}
                        disabled={Boolean(item.commercial_group_id)}
                        onValueChange={(v) => updateItem(i, 'product_id', v)}
                      >
                        <SelectTrigger className="flex-1 h-10">
                          <SelectValue placeholder="Produto" />
                        </SelectTrigger>
                        <SelectContent>
                          {products.map((p) => (
                            <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      {variants.some(variant => variant.product_id === item.product_id) && (
                        <Select
                          value={item.variant_id || '__none__'}
                          disabled={Boolean(item.commercial_group_id)}
                          onValueChange={(value) => {
                            const variant = variants.find(itemVariant => itemVariant.id === value);
                            updateItem(i, 'variant_id', value === '__none__' ? '' : value);
                            if (variant?.price_override != null) updateItem(i, 'unit_price', variant.price_override);
                          }}
                        >
                          <SelectTrigger className="w-40 h-10"><SelectValue placeholder="Variante" /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="__none__">Sem variante</SelectItem>
                            {variants.filter(variant => variant.product_id === item.product_id).map(variant => (
                              <SelectItem key={variant.id} value={variant.id}>{variant.variant_name} · {variant.sku}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      )}
                      <Input
                        type="number"
                        className="w-16 h-10"
                        placeholder="Qtd"
                        value={item.quantity || ''}
                        disabled={Boolean(item.commercial_group_id)}
                        onChange={(e) => updateItem(i, 'quantity', parseInt(e.target.value) || 1)}
                      />
                      <DecimalInput
                        className="w-24 h-10"
                        placeholder="R$"
                        value={(item as any)._unit_price_text ?? String(item.unit_price ?? '')}
                        onValueChange={(v) => updateItem(i, '_unit_price_text', v)}
                        onValueCommit={(parsed) => updateItem(i, 'unit_price', parsed?.number ?? 0)}
                        min={0}
                        maxDecimals={10}
                      />
                      <Button size="icon" variant="ghost" className="h-10 w-10" disabled={Boolean(item.commercial_group_id)} onClick={() => removeItem(i)}>
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                    </div>
                  ))}
                </div>
              )}

              <div className="flex justify-between items-center mt-4 pt-3 border-t">
                <span className="font-medium">Total</span>
                <span className="text-xl font-bold">
                  {formatCurrency(calculateTotal())}
                </span>
              </div>
            </CardContent>
          </Card>

          <div className="flex gap-2">
            <Button onClick={handleSave} disabled={saving} className="flex-1 h-12">
              {saving ? 'Salvando...' : 'Salvar Alterações'}
            </Button>
            {onDelete && (
              <Button variant="destructive" size="icon" className="h-12 w-12" onClick={handleDelete}>
                <Trash2 className="h-5 w-5" />
              </Button>
            )}
          </div>
      </div>
    </FullScreenDialog>
  );
}
