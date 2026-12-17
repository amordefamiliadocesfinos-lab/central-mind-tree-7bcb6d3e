import { scopeBusinessQuery } from '@/lib/financial/businessContext';
import { supabase } from '@/integrations/supabase/client';
import { resolvePhysicalIdentity } from '@/lib/products/physicalIdentity';
import { refreshCrmLiveContext } from '@/lib/crm/liveContext';
import { confirmedUnifiedReceipt } from '@/lib/financial/paymentReadback';
import { executeExternalCrmFact } from '@/lib/crm/externalFactExecutor';
import type { OperationalDestination } from '@/lib/orders/operationalDestination';
import { isManualMercadoLivreSale, validateMercadoLivreIdentity, MERCADO_LIVRE_PLATFORM_ID } from '@/lib/orders/manualMercadoLivre';

export type SalePaymentStatus = 'pendente' | 'pago' | 'parcial';

export interface UnifiedSaleItem {
  product_id: string;
  variant_id?: string | null;
  /** Always physical/canonical. Commercial entry is kept separately below. */
  quantity: number;
  /** Price per commercial unit (or physical unit for direct/legacy entries). */
  unit_price: number;
  notes?: string | null;
  commercial_presentation_id?: string | null;
  commercial_group_id?: string | null;
  commercial_presentation_name?: string | null;
  commercial_unit_label?: string | null;
  commercial_conversion_factor?: number | null;
  commercial_quantity?: number | null;
  physical_unit_label?: string | null;
}

export interface UnifiedSaleInput {
  order_number?: string | null;
  customer_name?: string | null;
  customer_contact?: string | null;
  contact_id?: string | null;
  channel?: string;
  order_type?: 'stock' | 'production';
  order_date?: string;
  delivery_date?: string | null;
  financial_due_date?: string | null;
  notes?: string | null;
  discount_amount?: number;
  shipping_amount?: number;
  payment_status?: SalePaymentStatus;
  payment_method?: string | null;
  financial_account_id?: string | null;
  payment_date?: string | null;
  marketplace_account?: string | null;
  channel_account_id?: string | null;
  /** Identifica a origem sem criar uma segunda entidade de Venda. */
  sale_origin?: string | null;
  /** Chave opcional para retries/dobro clique do mesmo comando comercial. */
  sale_request_key?: string | null;
  /** Quando a venda nasce no CRM, produz o fato canônico Pedido confirmado. */
  crm_order_confirmed?: boolean;
  /** Destino operacional canônico do pedido, separado do status comercial. */
  operational_destination?: OperationalDestination | null;
  logistics_mode?: string | null;
  operational_destination_details?: Record<string, unknown> | null;
}

export interface UnifiedSaleResult {
  order_id: string;
  order_number: string;
  financial_entry_id: string;
  total_value: number;
  already_registered?: boolean;
  crm_fact_warning?: boolean;
}

async function emitCrmSaleFacts(order: UnifiedSaleInput, result: UnifiedSaleResult, receipt:ReturnType<typeof confirmedUnifiedReceipt>, conversationId?:string|null, reconcileOrderResultId?: string | null) {
  if (!order.contact_id || result.already_registered) return;

  const occurredAt = new Date().toISOString();
  const commonMetadata = {
    orderId: result.order_id,
    orderNumber: result.order_number,
    financialEntryId: result.financial_entry_id,
    saleOrigin: order.sale_origin || 'operacoes',
  };

  if (order.crm_order_confirmed) {
    try {
      const orderFact = await executeExternalCrmFact({
        source: 'frontend',
        eventType: 'order_confirmed',
        timestamp: occurredAt,
        contactId: order.contact_id,
        conversationId: conversationId??undefined,
        externalId: result.order_id,
        metadata: commonMetadata,
      }, reconcileOrderResultId);
      if (orderFact.status !== 'applied') {
        result.crm_fact_warning = true;
        console.warn('F6-J: order_confirmed não materializado no CRM', orderFact);
      }
    } catch (orderFactError) {
      result.crm_fact_warning = true;
      console.error('F6-J: falha ao reconciliar/materializar Pedido confirmado; pagamento segue em fluxo próprio.', orderFactError);
    }
  }

  if (receipt) {
    const paymentFact = await executeExternalCrmFact({
      source:'frontend',eventType:'payment_confirmed',
      timestamp:occurredAt,contactId:receipt.contactId,conversationId:conversationId??undefined,externalId:receipt.externalId,
      metadata:{...commonMetadata,...receipt.metadata},
    });
    if (paymentFact.status !== 'applied') {
      result.crm_fact_warning = true;
      console.warn('F6-I: payment_confirmed da venda unificada não materializado no CRM',paymentFact);
    }
  }
}

export async function createUnifiedSale(order: UnifiedSaleInput, items: UnifiedSaleItem[], conversationId?:string|null, reconcileOrderResultId?: string | null) {
  const validItems = items.filter(item => item.product_id && item.quantity > 0);
  if (!validItems.length) throw new Error('Adicione ao menos um produto à venda.');
  // Shared frontend guard: even an ML universal contact submitted as ecommerce/direto
  // must resolve a live commercial account, never an inferred shop.
  if (isManualMercadoLivreSale(order)) {
    const { data: accounts, error: accountError } = await supabase.from('channel_accounts')
      .select('id,name,platform_id,is_active,external_identifier').eq('platform_id', MERCADO_LIVRE_PLATFORM_ID).eq('is_active', true);
    if (accountError) throw new Error('Não foi possível conferir as lojas Mercado Livre.');
    const identity = validateMercadoLivreIdentity(order, accounts ?? []);
    const pdf = order.operational_destination_details?.mercado_livre_pdf as {shipment_id?:string}|undefined;
    const keys = [
      `order_number.eq.${identity.order_number}`,
      `marketplace_metadata->fin_op_marketplace_v1->>sale_report_order_id.eq.${identity.order_number}`,
      `marketplace_metadata->fin_op_marketplace_v1->>mp_report_order_id.eq.${identity.order_number}`,
    ];
    if (pdf?.shipment_id && /^\d{9,15}$/.test(pdf.shipment_id)) keys.push(
      `marketplace_metadata->fin_op_marketplace_v1->>shipment_id.eq.${pdf.shipment_id}`,
      `operational_destination_details->mercado_livre_pdf->>shipment_id.eq.${pdf.shipment_id}`,
    );
    const { data: duplicate, error: duplicateError } = await supabase.from('orders').select('id,sale_request_key')
      .is('deleted_at', null).or(keys.join(',')).limit(10);
    if (duplicateError) throw new Error('Não foi possível conferir duplicidade da venda Mercado Livre.');
    if (duplicate?.some(existing => !order.sale_request_key || existing.sale_request_key !== order.sale_request_key)) throw new Error('Venda ou envio já associado a outro pedido. Confira a identidade antes de criar.');
    order = { ...order, ...identity };
  }
  await Promise.all(validItems.map(item => resolvePhysicalIdentity(item.product_id, item.variant_id)));

  const { data, error } = await (supabase.rpc as any)('create_unified_sale', {
    p_order: {
      ...order,
      delivery_date: order.delivery_date || null,
      financial_due_date: order.financial_due_date || new Date().toISOString().slice(0, 10),
      payment_status: order.payment_status || 'pendente',
    },
    p_items: validItems,
  });
  if (error) throw error;
  const result = data as UnifiedSaleResult;

  let receipt:ReturnType<typeof confirmedUnifiedReceipt>=null;
  if(order.payment_status==='pago'&&order.contact_id&&order.financial_account_id&&!result.already_registered){
    try{
      const [entry,movements]=await Promise.all([
        scopeBusinessQuery(supabase.from('financial_entries').select('id,type,lifecycle_status,value,value_paid,payment_date,contact_id,order_id')).eq('id',result.financial_entry_id).maybeSingle(),
        scopeBusinessQuery(supabase.from('financial_movements').select('entry_id,account_id,value,movement_date')).eq('entry_id',result.financial_entry_id).limit(2),
      ]);
      if(!entry.error&&!movements.error&&movements.data)receipt=confirmedUnifiedReceipt(entry.data,movements.data,{entryId:result.financial_entry_id,contactId:order.contact_id,orderId:result.order_id,accountId:order.financial_account_id,value:result.total_value,date:order.payment_date||undefined});
      if(!receipt)console.warn('F6-I: recebimento da venda não confirmado por readback; fato CRM não emitido.');
    }catch(e){console.warn('F6-I: leitura financeira da venda indisponível',e);}
  }
  try {
    await emitCrmSaleFacts(order, result, receipt, conversationId, reconcileOrderResultId);
  } catch (factError) {
    // A venda já foi confirmada transacionalmente. Não fabricar rollback lógico.
    // O erro fica explícito para observação/reprocessamento sem reintroduzir writer paralelo no banco.
    result.crm_fact_warning = true;
    console.error('Não foi possível materializar fato CRM da venda unificada', factError);
  }

  if (order.contact_id && !result.already_registered) {
    refreshCrmLiveContext({
      contactId: order.contact_id,
      type: receipt ? 'payment' : 'sale',
      occurredAt: new Date().toISOString(),
      summary: receipt ? 'Pagamento de venda confirmado.' : 'Nova venda registrada.',
      memory: {
        purchase_pattern: {
          last_purchase_at: order.order_date || new Date().toISOString(),
          recurring_product_ids: validItems.map((item) => item.product_id),
        },
      },
    });
  }
  return result;
}
