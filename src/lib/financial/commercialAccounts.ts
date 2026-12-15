export type CommercialAccount = { id: string; name: string; type: string };
export function isCashAccount(account: CommercialAccount): boolean {
  return account.type === 'banco' || account.type === 'caixa';
}
export function commercialAccountLabel(account: CommercialAccount): string {
  const prefix = account.type === 'banco' ? 'Banco' : account.type === 'cartao' ? 'Cartão de crédito' : account.type === 'caixa' ? 'Caixa' : account.type;
  return account.type === 'caixa' && /^caixa\b/i.test(account.name.trim()) ? account.name.trim() : prefix + ' — ' + account.name.trim();
}
export function commercialCashAccounts(accounts: readonly CommercialAccount[]): CommercialAccount[] {
  return accounts.filter(isCashAccount);
}
