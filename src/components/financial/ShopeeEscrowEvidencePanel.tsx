import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { supabase } from '@/integrations/supabase/client';
import { fetchShopeeEscrowForScreen, type ShopeeEscrowScreenObservation } from '@/lib/financial/shopeeEscrowScreen';
import { formatCurrency } from '@/lib/utils';
import {ShopeeEscrowAccountingDetail} from './ShopeeEscrowAccountingDetail';

export function ShopeeEscrowEvidencePanel({orderId,onObserved,initialObservation}: {orderId: string;onObserved?:(value:ShopeeEscrowScreenObservation|null)=>void;initialObservation?:ShopeeEscrowScreenObservation|null}) {
  const controller = useRef<AbortController|null>(null);
  const [state, setState] = useState<'idle'|'loading'|'unavailable'|'observed'>(initialObservation?.orderId===orderId?'observed':'idle');
  const [value, setValue] = useState<ShopeeEscrowScreenObservation|null>(initialObservation?.orderId===orderId?initialObservation:null);
  useEffect(() => () => controller.current?.abort(), []);
  if (import.meta.env.VITE_SHOPEE_FINANCE_EVIDENCE_ENABLED !== 'true') return null;

  async function consult() {
    controller.current?.abort();
    const pending = new AbortController();
    controller.current = pending;
    const timeout = setTimeout(() => {
      if (!pending.signal.aborted) { pending.abort(); setState('unavailable'); }
    }, 15000);
    setValue(null);onObserved?.(null);
    setState('loading');
    try {
      const { data, error } = await supabase.auth.getSession();
      if (pending.signal.aborted) return;
      const result = !error && data.session?.access_token
        ? await fetchShopeeEscrowForScreen(orderId, data.session.access_token, pending.signal) : null;
      if (!pending.signal.aborted) {
        setValue(result);onObserved?.(result);
        setState(result ? 'observed' : 'unavailable');
      }
    } catch {
      if (!pending.signal.aborted) setState('unavailable');
    } finally {
      clearTimeout(timeout);
    }
  }

  return <section className="mt-3 space-y-2 rounded border p-2">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <strong>Escrow Shopee</strong>
      <Button type="button" variant="outline" size="sm" disabled={state==='loading'} onClick={consult}>
        {state==='loading' ? 'Consultando…' : 'Consultar escrow'}
      </Button>
    </div>
    <div aria-live="polite">
      {state==='unavailable' && <p className="text-amber-700">Evidência indisponível. Isso não indica valor zero nem ausência de repasse.</p>}
      {state==='observed' && value && <>
        <p>Valor observado na Shopee: <strong>{formatCurrency(value.platformEscrowCents/100)}</strong></p>
        <p className="text-xs text-muted-foreground">Consultado em {new Intl.DateTimeFormat('pt-BR',{dateStyle:'short',timeStyle:'short',timeZone:'America/Sao_Paulo'}).format(new Date(value.observedAt))}.</p><ShopeeEscrowAccountingDetail observations={[value]} expected={1}/>
      </>}
    </div>
    <p className="text-xs text-muted-foreground">Somente leitura. Não comprova repasse, crédito no banco ou liquidação e não altera esta conciliação.</p>
  </section>;
}
