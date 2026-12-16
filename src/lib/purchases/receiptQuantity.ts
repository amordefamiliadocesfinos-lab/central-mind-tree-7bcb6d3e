export type ReceiptQuantityEvidence = {
  receipts?: Array<{ status: string; items?: Array<{ purchase_order_item_id: string; received_purchase_qty: number | string }> | null }> | null;
};
export function getConfirmedPurchaseQuantity(order: ReceiptQuantityEvidence, itemId: string) {
  return (order.receipts ?? [])
    .filter(receipt => receipt.status === 'confirmed')
    .flatMap(receipt => receipt.items ?? [])
    .filter(item => item.purchase_order_item_id === itemId)
    .reduce((total, item) => total + Number(item.received_purchase_qty), 0);
}


