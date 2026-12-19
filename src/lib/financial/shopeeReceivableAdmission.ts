/**
 * FIN-RC01-C — explicit Finance-owned admission of a Shopee receivable.
 * The operational Shopee writer, Push and Hub MUST NOT invoke this adapter.
 * An authenticated administrator must independently verify the commercial
 * obligation and approve the source evidence before invoking the SQL RPC.
 * SQL is the final authority for identity, historical cutoff and uniqueness.
 */
export type ShopeeFinanceApproval = Readonly<{
  orderId: string;
  channelAccountId: string;
  externalOrderId: string;
  sourceReference: string;
  verifiedAt: string;
  commercialObligationConfirmed: true;
  financeApproved: true;
}>;

export type ShopeeReceivableResult = Readonly<{
  status: 'created' | 'already_registered' | 'blocked_existing_cancelled';
  order_id: string;
  financial_entry_id: string;
  forecast_due_date?: string;
  forecast_days?: number;
  cash_movement_created?: false;
}>;

type RpcClient = {
  rpc: (name: string, args: Record<string, unknown>) =>
    Promise<{ data: unknown; error: { message: string } | null }>;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const nonEmpty = (s: unknown): s is string => typeof s === 'string' && s.trim().length > 0;

/** Does not infer approval from Shopee payment, status, or logistics events. */
export async function admitApprovedShopeeReceivable(
  client: RpcClient,
  approval: ShopeeFinanceApproval,
): Promise<ShopeeReceivableResult> {
  if (!UUID.test(approval?.orderId ?? '')
    || !UUID.test(approval?.channelAccountId ?? '')
    || !nonEmpty(approval?.externalOrderId)
    || !nonEmpty(approval?.sourceReference)
    || !nonEmpty(approval?.verifiedAt)
    || !Number.isFinite(Date.parse(approval.verifiedAt))
    || approval.commercialObligationConfirmed !== true
    || approval.financeApproved !== true) {
    throw new Error('fin_rc01_c_independent_finance_approval_required');
  }
  const { data, error } = await client.rpc('fin_rc01_c_admit_new_shopee_receivable_v1', {
    p_order_id: approval.orderId,
    p_evidence: {
      source: 'shopee_order_detail_verified',
      order_id: approval.orderId,
      channel_account_id: approval.channelAccountId,
      external_order_id: approval.externalOrderId,
      source_reference: approval.sourceReference.trim(),
      verified_at: approval.verifiedAt,
      commercial_obligation_confirmed: true,
      finance_approved: true,
    },
  });
  if (error) throw new Error('fin_rc01_c_rpc_failed: ' + error.message);
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error('fin_rc01_c_invalid_rpc_response');
  }
  const result = data as Record<string, unknown>;
  if (!['created', 'already_registered', 'blocked_existing_cancelled'].includes(String(result.status))
    || result.order_id !== approval.orderId
    || !UUID.test(String(result.financial_entry_id ?? ''))) {
    throw new Error('fin_rc01_c_unverified_rpc_receipt');
  }
  if (result.status === 'created'
    && (result.forecast_days !== 21 || result.cash_movement_created !== false)) {
    throw new Error('fin_rc01_c_invalid_forecast_or_cash_receipt');
  }
  return data as ShopeeReceivableResult;
}
