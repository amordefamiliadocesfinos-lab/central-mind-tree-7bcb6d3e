import { describe, expect, it, vi } from 'vitest';
import { admitApprovedShopeeReceivable, type ShopeeFinanceApproval } from './shopeeReceivableAdmission';

const approval: ShopeeFinanceApproval = {
  orderId: '11111111-1111-4111-8111-111111111111',
  channelAccountId: '22222222-2222-4222-8222-222222222222',
  externalOrderId: 'SHOPEE-NEW-001',
  sourceReference: 'finance-reviewed-document-001',
  verifiedAt: '2026-12-19T13:00:00-03:00',
  commercialObligationConfirmed: true,
  financeApproved: true,
};

describe('FIN-RC01-C finance admission boundary', () => {
  it('calls only the finance RPC with independently approved evidence', async () => {
    const receipt = {
      status: 'created', order_id: approval.orderId,
      financial_entry_id: '33333333-3333-4333-8333-333333333333',
      forecast_due_date: '2027-01-09', forecast_days: 21,
      cash_movement_created: false,
    };
    const rpc = vi.fn().mockResolvedValue({ data: receipt, error: null });
    await expect(admitApprovedShopeeReceivable({ rpc }, approval)).resolves.toEqual(receipt);
    expect(rpc).toHaveBeenCalledOnce();
    expect(rpc).toHaveBeenCalledWith('fin_rc01_c_admit_new_shopee_receivable_v1', {
      p_order_id: approval.orderId,
      p_evidence: {
        source: 'shopee_order_detail_verified',
        order_id: approval.orderId,
        channel_account_id: approval.channelAccountId,
        external_order_id: approval.externalOrderId,
        source_reference: approval.sourceReference,
        verified_at: approval.verifiedAt,
        commercial_obligation_confirmed: true,
        finance_approved: true,
      },
    });
  });

  it('fails closed without explicit independent finance approval', async () => {
    const rpc = vi.fn();
    await expect(admitApprovedShopeeReceivable({ rpc }, {
      ...approval, financeApproved: false,
    } as unknown as ShopeeFinanceApproval)).rejects.toThrow('approval_required');
    expect(rpc).not.toHaveBeenCalled();
  });

  it('accepts a blocked existing cancelled receivable without rewriting it', async () => {
    const rpc = vi.fn().mockResolvedValue({ data: {
      status: 'blocked_existing_cancelled', order_id: approval.orderId,
      financial_entry_id: '33333333-3333-4333-8333-333333333333',
    }, error: null });
    await expect(admitApprovedShopeeReceivable({ rpc }, approval))
      .resolves.toMatchObject({ status: 'blocked_existing_cancelled' });
  });

  it('rejects a success receipt that reports cash or the wrong forecast', async () => {
    const rpc = vi.fn().mockResolvedValue({ data: {
      status: 'created', order_id: approval.orderId,
      financial_entry_id: '33333333-3333-4333-8333-333333333333',
      forecast_days: 21, cash_movement_created: true,
    }, error: null });
    await expect(admitApprovedShopeeReceivable({ rpc }, approval))
      .rejects.toThrow('invalid_forecast_or_cash_receipt');
  });
});
