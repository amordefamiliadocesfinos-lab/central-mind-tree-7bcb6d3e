/** CRM C1 — complemento fiel ao estado informado, sem alterar o Pedido. */
export function formatCrmSaleFeedback(params: {
  paymentStatus: string;
  documentsTotal: number;
  documentsAttached: number;
}): string {
  const { paymentStatus, documentsTotal, documentsAttached } = params;
  const payment = paymentStatus === 'pago' ? 'pagamento marcado como pago' : 'pagamento a receber';
  const documents = documentsTotal ? ` · documentos anexados: ${documentsAttached}/${documentsTotal}` : '';
  return `${payment}${documents}`;
}
