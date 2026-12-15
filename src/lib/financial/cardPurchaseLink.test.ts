import test from 'node:test';
import assert from 'node:assert/strict';
import { importedPurchaseCandidates } from './cardPurchaseLink.ts';
import type { ImportedCardPurchase } from './cardPurchaseLink.ts';
const e=(patch:Partial<ImportedCardPurchase>={}):ImportedCardPurchase=>({id:'existing',description:'Mercado Livre 3/6',account_id:'card',value:'38.75',due_date:'2026-11-29',import_transaction_date:'2026-11-29',import_hash:'hash',import_source:'extrato_cartao',purchase_order_id:null,order_id:null,value_paid:0,payment_date:null,is_conciliated:false,type:'pagar',lifecycle_status:'active',...patch});
test('extrato antes da compra: admite a parcela existente com vencimento divergente',()=>assert.equal(importedPurchaseCandidates([e()], 'card',38.75,'2026-12-10')[0].id,'existing'));
test('não sugere outro cartão, compra já vinculada, valor diferente ou parcela distante',()=>assert.equal(importedPurchaseCandidates([e({account_id:'other'}),e({purchase_order_id:'pc'}),e({value:38.76}),e({due_date:'2026-09-10'}),e({order_id:'order'}),e({import_hash:null})],'card',38.75,'2026-12-10').length,0));
test('parcela quitada: apenas vínculo no vencimento original, sem retificar a baixa',()=>{
 assert.equal(importedPurchaseCandidates([e({value_paid:38.75,payment_date:'2026-11-29'})],'card',38.75,'2026-12-10').length,0);
 assert.equal(importedPurchaseCandidates([e({value_paid:38.75,payment_date:'2026-11-29',due_date:'2026-12-10'})],'card',38.75,'2026-12-10').length,1);
});
