import { scopeBusinessQuery } from '@/lib/financial/businessContext';
import { useCallback, useState } from 'react';
import {directOrderCash} from '@/lib/financial/economicCashEvidence';
import {readFinancialPages} from '@/lib/financial/readFinancialPages';
import {attributedOrderCost,type CostAttribution} from '@/lib/financial/commercialEvidence';
import { supabase } from '@/integrations/supabase/client';
import { reconcileEconomicPrediction } from '@/lib/economic-engine/reconciliation';
import { reconcileGeneralEconomicSnapshot, type ObservedEconomicBlock } from '@/lib/economic-engine/generalReconciliation';
import type { GeneralEconomicSnapshot } from '@/lib/economic-engine/snapshot';
import { readOrderChannelEvidence } from './useOrderChannelEvidence';
import {readOrderDispatchCost} from './useOrderDispatchCost';
import { readOrderLogisticsEvidence } from './useOrderLogisticsEvidence';
import { ORDER_LOGISTICS_EXPENSE_MARKER } from '@/lib/financial/orderLogisticsExpense';

export type EconomicPredictionSnapshotRecord = {
  id: string;
  snapshot_key: string;
  snapshot_schema_version: string;
  engine_key: string;
  engine_version: string;
  rule_version_id: string | null;
  rule_version: string | null;
  marketplace: string;
  channel_account_id: string | null;
  marketplace_product_mapping_id: string | null;
  product_id: string | null;
  variant_id: string | null;
  commercial_presentation_id: string | null;
  effective_at: string;
  confidence: 'high' | 'medium' | 'low';
  input_snapshot: Record<string, any>;
  result_snapshot: Record<string, any>;
  evidence_snapshot: Record<string, any>;
  pending_snapshot: any[];
  created_at: string;
};

export type ReconciliationOrderCandidate = {
  id: string;
  order_number: string | null;
  total_value: number | null;
  order_date: string;
  marketplace_account: string | null;
  channel_account_id: string | null;
  items: Array<{
    product_id: string;
    variant_id: string | null;
    quantity: number;
    unit_price: number | null;
    commercial_quantity: number | null;
    commercial_conversion_factor: number | null;
    commercial_presentation_id: string | null;
  }>;
};

export type ReconciliationSaveResult = {
  reconciliationId: string;
  status: 'pending' | 'partial' | 'reconciled' | 'inconclusive';
  comparison: ReturnType<typeof reconcileEconomicPrediction>;
  economicComparison: ReturnType<typeof reconcileGeneralEconomicSnapshot> | null;
};

const db = supabase as any;

function numeric(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

export function useEconomicReconciliation() {
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const listSnapshots = useCallback(async (channelAccountId: string | null, productId: string | null) => {
    setLoading(true);
    setError(null);

    let query = db
      .from('economic_prediction_snapshots')
      .select('*')
      .eq('engine_key', 'shopee-economic-v2')
      .eq('marketplace', 'shopee')
      .order('created_at', { ascending: false })
      .limit(25);

    if (channelAccountId) query = query.eq('channel_account_id', channelAccountId);
    if (productId) query = query.eq('product_id', productId);

    const { data, error: queryError } = await query;
    setLoading(false);

    if (queryError) {
      setError(queryError.message || 'Não foi possível carregar snapshots econômicos.');
      return [];
    }

    return (data ?? []) as EconomicPredictionSnapshotRecord[];
  }, []);

  const listCandidateOrders = useCallback(async (snapshot: EconomicPredictionSnapshotRecord) => {
    setLoading(true);
    setError(null);

    let query = db
      .from('orders')
      .select('id,order_number,total_value,order_date,marketplace_account,channel_account_id,order_items(product_id,variant_id,quantity,unit_price,commercial_quantity,commercial_conversion_factor,commercial_presentation_id)')
      .eq('channel', 'shopee')
      .is('deleted_at', null)
      .gte('order_date', snapshot.created_at.slice(0, 10))
      .order('order_date', { ascending: false })
      .limit(100);

    if (snapshot.channel_account_id) query = query.eq('channel_account_id', snapshot.channel_account_id);

    const { data, error: queryError } = await query;
    setLoading(false);

    if (queryError) {
      setError(queryError.message || 'Não foi possível carregar Pedidos Shopee para reconciliação.');
      return [];
    }

    const rows = (data ?? []) as any[];
    return rows.flatMap((order): ReconciliationOrderCandidate[] => {
      const items = (order.order_items ?? []) as ReconciliationOrderCandidate['items'];
      const matches = items.some((item) =>
        (!snapshot.product_id || item.product_id === snapshot.product_id) &&
        (!snapshot.variant_id || item.variant_id === snapshot.variant_id),
      );
      if (!matches) return [];
      return [{
        id: order.id,
        order_number: order.order_number,
        total_value: numeric(order.total_value),
        order_date: order.order_date,
        marketplace_account: order.marketplace_account,
        channel_account_id: order.channel_account_id,
        items,
      }];
    });
  }, []);

  const reconcileSnapshotWithOrder = useCallback(async (
    snapshot: EconomicPredictionSnapshotRecord,
    order: ReconciliationOrderCandidate,
  ): Promise<ReconciliationSaveResult | null> => {
    setSaving(true);
    setError(null);

    try {
      const channelRead=await readOrderChannelEvidence(order.id);
      if(channelRead.order.channel!=='shopee'||channelRead.order.channel_account_id!==order.channel_account_id||
         numeric(channelRead.order.total_value)!==numeric(order.total_value))throw Error('Pedido ou base comercial alterada. Consulte novamente.');
      const normalizedLinks=channelRead.links;
      const settlementLink=normalizedLinks[0]??null;
      const settlementOrderCount=channelRead.count;
      const channelEvidence=channelRead.evidence;

      const directEntries=await readFinancialPages<any>((from,to)=>scopeBusinessQuery(db.from('financial_entries')
        .select('id,type,value,value_paid:value_paid::text,is_conciliated,conciliated_at,payment_date,order_id,lifecycle_status',{count:'exact'}))
        .eq('type','receber').eq('order_id',order.id).order('id').range(from,to));
      const [logisticsRead,dispatchRead]=await Promise.all([readOrderLogisticsEvidence(order.id),readOrderDispatchCost(order.id,null)]);
      const logisticsEntries=logisticsRead.entries;

      const attributionColumns='id,order_id,block,subcategory,effect,allocated_value:allocated_value::text,financial_entry_id,incident_id,notes,financial_entry:financial_entries(value:value::text,type,lifecycle_status,notes),incident:operational_incidents(id,source_type,source_id)';
      const economicAttributions=await readFinancialPages<CostAttribution>((from,to)=>db.from('economic_financial_attributions').select(attributionColumns,{count:'exact'}).eq('order_id',order.id).order('id').range(from,to));
      const sourceIds=[...new Set(economicAttributions.map(r=>r.financial_entry_id))];
      const allAttributions:CostAttribution[]=[];
      for(let i=0;i<sourceIds.length;i+=50){
        allAttributions.push(...await readFinancialPages<CostAttribution>((from,to)=>db.from('economic_financial_attributions').select(attributionColumns,{count:'exact'}).in('financial_entry_id',sourceIds.slice(i,i+50)).order('id').range(from,to)));
      }
      if(economicAttributions.some(r=>!allAttributions.some(a=>a.id===r.id&&a.order_id===r.order_id&&String(a.allocated_value)===String(r.allocated_value))))throw Error('Atribuições alteradas durante a leitura; consulte novamente.');
      const logisticsSourceIds=[...new Set([...logisticsEntries.map(e=>e.id),...dispatchRead.facts.map(f=>f.entryId),...allAttributions.filter(r=>r.financial_entry?.notes?.toLowerCase().includes(ORDER_LOGISTICS_EXPENSE_MARKER.toLowerCase())).map(r=>r.financial_entry_id)])];

      const linkedRows=await readFinancialPages<any>((from,to)=>db.from('financial_order_links')
        .select('id,allocated_value,financial_entry:financial_entries(id,type,value,value_paid,is_conciliated,conciliated_at,payment_date,order_id,lifecycle_status)',{count:'exact'})
        .eq('order_id',order.id).order('id').range(from,to));
      const activeDirect=directEntries.filter(e=>e.lifecycle_status==='active');
      // Read relations by entry, not just this order, so a shared obligation
      // cannot be counted as exclusive direct cash.
      const movements:any[]=[],allLinks:any[]=[];
      for(const entry of activeDirect){
        const [m,l]=await Promise.all([
          readFinancialPages<any>((from,to)=>scopeBusinessQuery(db.from('financial_movements').select('id,entry_id,account_id,value:value::text,movement_date',{count:'exact'})).eq('entry_id',entry.id).order('id').range(from,to)),
          readFinancialPages<any>((from,to)=>db.from('financial_order_links').select('id,financial_entry_id,order_id',{count:'exact'}).eq('financial_entry_id',entry.id).order('id').range(from,to)),
        ]);
        movements.push(...m);allLinks.push(...l);
      }
      const cash=directOrderCash(order.id,activeDirect,movements,allLinks);
      const financialFactsById=new Map<string,{entry:any;source:'direct'|'linked';allocatedValue:number|null;attributableRealized:number|null}>();
      for(const entry of activeDirect)financialFactsById.set(entry.id,{entry,source:'direct',allocatedValue:null,attributableRealized:cash?.entryAmounts[entry.id]??null});
      for(const row of linkedRows){
        const entry=row.financial_entry;
        if(!entry?.id||entry.lifecycle_status!=='active'||financialFactsById.has(entry.id))continue;
        financialFactsById.set(entry.id,{entry,source:'linked',allocatedValue:numeric(row.allocated_value),attributableRealized:null});
      }
      const financialFacts=[...financialFactsById.values()];
      const financialEntries=financialFacts.map(f=>f.entry);
      const financialAttributionComplete=Boolean(cash?.complete&&financialFacts.length>0&&financialFacts.every(f=>f.attributableRealized!==null)&&linkedRows.length===0);
      // Existing Core has no explicit net-payout movement/fee allocation for
      // this consumer. Preserve the subtotal and leave net unknown.
      const financialGrossRealized=null;
      const financialConciliated=financialAttributionComplete&&financialEntries.every(e=>e.is_conciliated===true);
      const settlement=settlementLink?.settlement??null;
      const identifiedSettlement=Boolean(channelEvidence.settlement&&(!snapshot.channel_account_id||snapshot.channel_account_id===order.channel_account_id));
      const frozenTicket=numeric(snapshot.result_snapshot?.ticket);
      const comparableSettlement=identifiedSettlement&&channelEvidence.comparisonEligible&&frozenTicket!==null&&channelEvidence.settlement?.gross===frozenTicket;
      const predictedRepasse = numeric(snapshot.result_snapshot?.repasse);

      const comparison = reconcileEconomicPrediction({
        predictedRepasse,
        orderGross: numeric(order.total_value),
        settlementOrderGross: comparableSettlement?numeric(settlementLink?.gross_value):null,
        settlementOrderFee: comparableSettlement?numeric(settlementLink?.fee_value):null,
        settlementOrderNet: comparableSettlement?numeric(settlementLink?.net_value):null,
        settlementGross: comparableSettlement?numeric(settlement?.gross_value):null,
        settlementFee: comparableSettlement?numeric(settlement?.fee_value):null,
        settlementNet: comparableSettlement?numeric(settlement?.net_value):null,
        settlementOrderCount,
        financialGrossRealized,
        financialCashObserved:cash?.amount??null,
        financialNetEvidence:null,
        financialConciliated,
        financialAttributionComplete,
      });

      const pending = [...comparison.pending];
      if (normalizedLinks.length > 1) pending.push('multiple_settlements');
      if(settlement&&!identifiedSettlement)pending.push('settlement_identity');
      if(identifiedSettlement&&!comparableSettlement)pending.push('settlement_gross_basis');
      const effectiveStatus = normalizedLinks.length > 1 && comparison.status === 'reconciled'
        ? 'partial'
        : comparison.status;
      const effectiveComparison = {
        ...comparison,
        status: effectiveStatus,
        pending: [...new Set(pending)],
      };

      const observedSnapshot = {
        order: { id: order.id, orderNumber: order.order_number, orderDate: order.order_date, grossValue: numeric(order.total_value), marketplaceAccount: order.marketplace_account },
        settlement: settlement ? {
          id: settlement.id, settlementDate: settlement.settlement_date, grossValue: numeric(settlement.gross_value),
          feeValue: numeric(settlement.fee_value), netValue: numeric(settlement.net_value), status: settlement.status, orderCount: settlementOrderCount,
        } : null,
        settlementOrder: settlementLink ? { id: settlementLink.id, grossValue: numeric(settlementLink.gross_value), feeValue: numeric(settlementLink.fee_value), netValue: numeric(settlementLink.net_value) } : null,
        settlementLinkCountForOrder: normalizedLinks.length,
        channelEvidence,
      };

      const financialSnapshot = {
        entries: financialFacts.map((fact) => ({
          id: fact.entry.id,
          source: fact.source,
          value: numeric(fact.entry.value),
          valuePaid: numeric(fact.entry.value_paid),
          allocatedValue: fact.allocatedValue,
          attributableRealized: fact.attributableRealized,
          isConciliated: Boolean(fact.entry.is_conciliated),
          conciliatedAt: fact.entry.conciliated_at,
          paymentDate: fact.entry.payment_date,
          lifecycleStatus: fact.entry.lifecycle_status,
        })),
        grossRealized: financialGrossRealized,
        cashObserved:cash?.amount??null,
        cashEvidence:cash,
        financialNetEvidence:null,
        economicAttributions: economicAttributions ?? [],
        logisticsEntries: logisticsEntries ?? [],
        logisticsEvidence: logisticsRead.evidence,
        dispatchEvidence: {amount:dispatchRead.amount,facts:dispatchRead.facts,pending:dispatchRead.pending},
        attributionComplete: financialAttributionComplete,
        conciliated: financialConciliated,
      };

      const predictedEconomic = snapshot.result_snapshot?.economic as GeneralEconomicSnapshot | undefined;
      const observedEconomicBlocks: ObservedEconomicBlock[] = [];

      const logistics=logisticsRead.evidence;
      if(logistics||dispatchRead.facts.length) {
        const dispatchOverlap=dispatchRead.facts.some(f=>logisticsEntries.some(e=>e.id===f.entryId));
        const known=logistics?.cost!=null||dispatchRead.amount!=null;
        const amount=known&&!dispatchOverlap?Math.round((logistics?.cost??0)*100)/100+(dispatchRead.amount??0):null;
        observedEconomicBlocks.push({block:'B4',amount:amount===null?null:Math.round(amount*100)/100,complete:false,source:'financial_entries',
          sourceIds:[...new Set([...(logistics?.ids??[]),...dispatchRead.facts.map(f=>f.entryId)])],
          notes:['Subtotal parcial: obrigação FIN-F17 e deslocamento pago vinculado, sem somar a referência mensal.',
            ...(logistics?.issue?[logistics.issue]:[]),
            ...(dispatchOverlap?['Origem repetida; conferir antes de totalizar.']:[]),
            ...(dispatchRead.pending?['Há deslocamento sem baixa ou vínculo confirmado.']:[])]});
      }
      if(channelEvidence.b5Subtotal!==null) observedEconomicBlocks.push({block:'B5',amount:channelEvidence.b5Subtotal,complete:false,source:'orders.marketplace_metadata',sourceIds:[order.id],notes:['Subtotal documental de tarifa de venda; não equivale a todas as deduções, fretes ou caixa.']});
      const financial=attributedOrderCost(allAttributions,logisticsSourceIds,order.id,'B6');
      if(financial) observedEconomicBlocks.push({block:'B6',amount:financial.amount,source:'economic_financial_attributions',sourceIds:financial.ids,notes:['Subtotal financeiro atribuído; tributos fora deste ciclo.']});
      const incidents=attributedOrderCost(allAttributions,logisticsSourceIds,order.id,'B7');
      if(incidents) observedEconomicBlocks.push({block:'B7',amount:incidents.amount,source:'economic_financial_attributions',sourceIds:incidents.ids,notes:['Subtotal de ocorrências com vínculo de incidente e obrigação ativa. Não comprova impacto integral.']});

      const economicComparison = predictedEconomic
        ? reconcileGeneralEconomicSnapshot(predictedEconomic, observedEconomicBlocks)
        : null;

      const comparisonSnapshot = {
        schemaVersion: '2.0.0',
        predictedRepasse, observedNet: comparison.observedNet, financialNet: comparison.financialNet,
        financialCashObserved:comparison.financialCashObserved,
        predictedVsObservedDelta: comparison.predictedVsObservedDelta, predictedVsFinancialDelta: comparison.predictedVsFinancialDelta,
        observedVsFinancialDelta: comparison.observedVsFinancialDelta, notes: comparison.notes,
        economic: economicComparison,
      };

      const primaryFinancialEntryId = financialEntries.length === 1 ? financialEntries[0].id : null;
      const { data: reconciliationId, error: rpcError } = await db.rpc('create_economic_prediction_reconciliation', {
        p_prediction_snapshot_id: snapshot.id,
        p_status: effectiveStatus,
        p_order_id: order.id,
        p_marketplace_settlement_id: settlement?.id ?? null,
        p_financial_entry_id: primaryFinancialEntryId,
        p_observed_snapshot: observedSnapshot,
        p_financial_snapshot: financialSnapshot,
        p_comparison_snapshot: comparisonSnapshot,
        p_pending_snapshot: effectiveComparison.pending,
        p_notes: normalizedLinks.length > 1
          ? 'Pedido possui múltiplos settlements; a reconciliação usa o settlement mais recente e mantém a multiplicidade como pendência.'
          : null,
      });
      if (rpcError) throw rpcError;

      setSaving(false);
      return { reconciliationId: String(reconciliationId), status: effectiveStatus, comparison: effectiveComparison, economicComparison };
    } catch (caught: any) {
      setSaving(false);
      setError(caught?.message || 'Não foi possível reconciliar a previsão econômica.');
      return null;
    }
  }, []);

  return { loading, saving, error, listSnapshots, listCandidateOrders, reconcileSnapshotWithOrder };
}