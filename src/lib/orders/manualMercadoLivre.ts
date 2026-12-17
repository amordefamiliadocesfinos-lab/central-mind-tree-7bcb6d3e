// FIN-OP: identify manual Mercado Livre sales without using the universal contact as a shop.
export const MERCADO_LIVRE_PLATFORM_ID = 'd4c36799-b1cd-43e5-b9fa-0ab310e45b41';
const UNIVERSAL_CONTACT_ID = '9b2048f9-17e1-4d93-a0e9-a48e75c2cab6';
type ManualSale = { channel?: string | null; contact_id?: string | null; customer_name?: string | null; marketplace_account?: string | null; channel_account_id?: string | null; order_number?: string | null; operational_destination_details?: Record<string, unknown> | null };
export type MercadoLivreAccount = { id: string; name: string; platform_id: string; is_active: boolean; external_identifier?: string | null };
const isMercadoLivreName = (value?: string | null) => /^mercado\s+livre(?:\s|$)/i.test((value ?? '').trim());
export const isManualMercadoLivreSale = (sale: ManualSale) =>
  sale.channel === 'mercado_livre' || sale.contact_id === UNIVERSAL_CONTACT_ID || isMercadoLivreName(sale.customer_name) || isMercadoLivreName(sale.marketplace_account);
export const activeMercadoLivreAccounts = (accounts: MercadoLivreAccount[]) =>
  accounts.filter(a => a.is_active && a.platform_id === MERCADO_LIVRE_PLATFORM_ID);
export function validateMercadoLivreIdentity(sale: ManualSale, accounts: MercadoLivreAccount[]) {
  const account = activeMercadoLivreAccounts(accounts).find(a => a.id === sale.channel_account_id);
  if (!account) throw new Error('Selecione a loja Mercado Livre de origem.');
  const externalNumber = (sale.order_number ?? '').trim().replace(/^#\s*/, '');
  const pdf = sale.operational_destination_details?.mercado_livre_pdf as {shipment_id?:string; seller_id?:string}|undefined;
  const shipment = pdf?.shipment_id ?? '';
  const validShipment = /^\d{9,15}$/.test(shipment) && externalNumber === 'ML-ENV-' + shipment;
  if (pdf && account.external_identifier && account.external_identifier !== pdf.seller_id) throw new Error('Vendedor do PDF diverge da loja selecionada.');
  if (!validShipment && !/^\d{10,25}$/.test(externalNumber)) throw new Error('Informe o número original da venda Mercado Livre (somente dígitos).');
  return { channel: 'mercado_livre' as const, channel_account_id: account.id, marketplace_account: account.name, order_number: externalNumber };
}
