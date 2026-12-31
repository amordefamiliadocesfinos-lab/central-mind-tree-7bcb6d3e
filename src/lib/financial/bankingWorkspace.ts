import { businessDestination } from './businessWorkspace.ts';
import { recordedBankBalances } from './recordedBankBalances.ts';

export type BankingView = 'saldos' | 'extrato' | 'cartoes';
type Account = { id: string; name: string; type: string; is_active: boolean; current_balance: number | null };

export function bankingView(params: URLSearchParams): BankingView {
  const panel = params.get('painel');
  return params.get('tab') === 'contas' && (panel === 'extrato' || panel === 'cartoes') ? panel : 'saldos';
}

export function bankingDestination(params: URLSearchParams, panel: BankingView) {
  const next = businessDestination(params, 'contas');
  if (panel !== 'saldos') next.set('painel', panel);
  return next;
}

// Credit limits and card balances never enter the registered cash position.
export function cashPosition(accounts: readonly Account[]) {
  const liquid = accounts.filter(a => a.is_active && (a.type === 'caixa' || a.type === 'banco'));
  const rows = liquid.map(a => ({ ...a, current_balance: a.current_balance == null ? null : String(a.current_balance) }));
  const total = (list: typeof rows) => {
    const projection = recordedBankBalances(list);
    return projection.missing ? null : projection.allTotal;
  };
  return {
    total: total(rows),
    banks: total(rows.filter(a => a.type === 'banco')),
    cash: total(rows.filter(a => a.type === 'caixa')),
    liquid,
  };
}

export function statementOrigin(accounts: readonly Account[], id?: string) {
  const account = accounts.find(a => a.id === id && a.is_active && ['banco', 'caixa', 'cartao'].includes(a.type));
  return { accountId: account?.id ?? '', origin: account?.type === 'cartao' ? 'cartao' as const : 'banco' as const };
}

export function transferSource(accounts: readonly Account[], id: string) {
  const source = statementOrigin(accounts, id);
  return source.origin === 'banco' ? source.accountId : '';
}
