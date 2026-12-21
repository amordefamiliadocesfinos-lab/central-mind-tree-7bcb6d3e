import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { formatCurrency } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ShopeeEscrowEvidencePanel } from './ShopeeEscrowEvidencePanel';

type Order = { id: string; order_number: string | null; order_date: string | null; total_value: number | null };
const ORDER_SN = /^[A-Za-z0-9_-]{6,64}$/;

export function ShopeeEscrowLookupDialog({ accountId, onClose }: { accountId: string; onClose: () => void }) {
  const [orders, setOrders] = useState<Order[]>([]);
  const [orderId, setOrderId] = useState('');
  const [input, setInput] = useState('');
  const [filter, setFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    const load = async () => {
      setLoading(true);
      setOrders([]);
      setOrderId('');
      setFailed(false);
      try {
        let query = supabase.from('orders')
          .select('id,order_number,order_date,total_value')
          .eq('channel', 'shopee').eq('channel_account_id', accountId).is('deleted_at', null)
          .order('order_date', { ascending: false }).order('id').limit(50);
        if (filter) query = query.eq('order_number', filter);
        const { data, error } = await query.abortSignal(controller.signal);
        if (!controller.signal.aborted) {
          setOrders(data ?? []);
          setFailed(Boolean(error));
        }
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    };
    void load();
    return () => controller.abort();
  }, [accountId, filter]);

  const safeFilter = input.trim();
  const validFilter = !safeFilter || ORDER_SN.test(safeFilter);
  const selected = !loading && !failed && safeFilter === filter && orders.some(order => order.id === orderId) ? orderId : null;
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[90vh] max-w-xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Escrow do pedido Shopee</DialogTitle>
          <DialogDescription>Somente leitura. Não exige previsão congelada nem registra conciliação.</DialogDescription>
        </DialogHeader>
        <form className="space-y-2" onSubmit={(event) => { event.preventDefault(); if (validFilter) setFilter(safeFilter); }}>
          <Label htmlFor="shopee-escrow-order-number">Número do pedido Shopee (opcional)</Label>
          <div className="flex gap-2">
            <Input id="shopee-escrow-order-number" value={input} onChange={(event) => setInput(event.target.value)} maxLength={64} placeholder="Deixe vazio para ver pedidos recentes" />
            <Button type="submit" variant="outline" disabled={!validFilter}>Buscar</Button>
          </div>
        </form>
        <div className="space-y-2">
          <Label htmlFor="shopee-escrow-order">Pedido da conta selecionada</Label>
          <Select value={orderId} onValueChange={setOrderId} disabled={loading || failed || safeFilter !== filter || orders.length === 0}>
            <SelectTrigger id="shopee-escrow-order"><SelectValue placeholder={loading ? 'Carregando pedidos…' : 'Selecione o pedido'} /></SelectTrigger>
            <SelectContent>
              {orders.map(order => <SelectItem key={order.id} value={order.id}>
                {order.order_number ?? order.id.slice(0, 8)} · {order.order_date?.split('-').reverse().join('/') ?? 'data indisponível'}
                {order.total_value !== null ? ' · ' + formatCurrency(order.total_value) : ''}
              </SelectItem>)}
            </SelectContent>
          </Select>
          {failed && <p role="alert" className="text-destructive">Não foi possível consultar os pedidos desta conta.</p>}
          {!loading && !failed && orders.length === 0 && <p className="text-muted-foreground">Nenhum pedido disponível para essa busca.</p>}
        </div>
        {selected && <ShopeeEscrowEvidencePanel key={selected} orderId={selected} />}
        <div className="flex justify-end"><Button type="button" variant="outline" onClick={onClose}>Fechar</Button></div>
      </DialogContent>
    </Dialog>
  );
}
