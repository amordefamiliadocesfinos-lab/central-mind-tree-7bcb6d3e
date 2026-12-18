import test from 'node:test';
import assert from 'node:assert/strict';
import { parseMercadoLivrePdf, shipmentRequestKey, type PdfText } from './mercadoLivrePdf';
import { validateMercadoLivreIdentity, MERCADO_LIVRE_PLATFORM_ID } from './manualMercadoLivre';

// Synthetic personal data, based on the two-page layout supplied for the pilot.
const cell=(str:string,x=20,y=720):PdfText=>({str,x,y});
const label=[cell('Loja teste #1234567890'),cell('Envio: 48796302530'),cell('Despachar: quinta 17/dec'),cell('DACE RESUMIDA'),cell('Nº 123456 SÉRIE 42'),cell('DATA DE EMISSÃO: 17-12-2026 18:08'),cell('NOME REMETENTE: Loja Teste'),cell('CIDADE-UF REMETENTE: Gravataí - RS'),cell('NOME DESTINATÁRIO: Pessoa Exemplo'),cell('CIDADE-UF DESTINATÁRIO: Recife - PE'),cell('ENDEREÇO DESTINATÁRIO: Rua Exemplo 100 - CEP: 52051280')];
const picking=[cell('Envio: 48796302530',31,713),cell('Glucose De Milho Em Pó - Glucodry - 1 Kg | Ml-001-006',260,723),cell('Quantidade: 1',260,713)];
test('two-page label resolves shipment, seller, customer, SKU, quantity and dispatch',()=>{
  const p=parseMercadoLivrePdf([label,picking]);
  assert.equal(p.shipmentId,'48796302530');assert.equal(p.sellerId,'1234567890');
  assert.equal(p.buyer,'Pessoa Exemplo');assert.equal(p.city,'Recife - PE');assert.equal(p.postalCode,'52051280');
  assert.equal(p.items.length,1);assert.equal(p.items[0].sku,'ML-001-006');assert.equal(p.items[0].quantity,1);
  assert.equal(p.dispatchDate,'2026-12-17');assert.equal(p.declarationSeries,'42');
});
test('multiple shipments, missing picking sheet and invalid quantity are rejected',()=>{
 assert.throws(()=>parseMercadoLivrePdf([label,picking,[cell('Envio: 12345678901')]]),/ambíguo/);
 assert.throws(()=>parseMercadoLivrePdf([label]),/sem página/);
 assert.throws(()=>parseMercadoLivrePdf([label,picking.map(x=>x.str==='Quantidade: 1'?{...x,str:'Quantidade: 0'}:x)]),/quantidade inválida/);
});
test('two picking rows preserve their separate quantities',()=>{
 const p=parseMercadoLivrePdf([label,[...picking,cell('Outro produto | ML-001-031',260,640),cell('Quantidade: 3',260,630)]]);
 assert.deepEqual(p.items.map(i=>[i.sku,i.quantity]),[['ML-001-006',1],['ML-001-031',3]]);
});
test('PDF uses an explicit shipment reference, never a fabricated sale number',async()=>{
 const account={id:'a',name:'Mercado Livre Adão',platform_id:MERCADO_LIVRE_PLATFORM_ID,is_active:true,external_identifier:'1234567890'};
 const sale={channel_account_id:'a',order_number:'ML-ENV-48796302530',operational_destination_details:{mercado_livre_pdf:{shipment_id:'48796302530',seller_id:'1234567890'}}};
 assert.equal(validateMercadoLivreIdentity(sale,[account]).order_number,sale.order_number);
 assert.throws(()=>validateMercadoLivreIdentity({...sale,operational_destination_details:undefined},[account]));
 assert.throws(()=>validateMercadoLivreIdentity(sale,[{...account,external_identifier:'9999999999'}]),/diverge/);
 assert.equal(await shipmentRequestKey('48796302530'),await shipmentRequestKey('48796302530'));
 assert.notEqual(await shipmentRequestKey('48796302530'),await shipmentRequestKey('48796302531'));
});

import { isMercadoLivrePdfOrder, mercadoLivrePdfHash, selectMercadoLivreOrderPdf } from './mercadoLivrePdfSeparation';
test('PDF importado: prioriza o original privado, nunca a composição interna ou outro documento',()=>{
 const hash='a'.repeat(64);
 const order={order_number:'ML-ENV-48796302530',operational_destination_details:{mercado_livre_pdf:{document_sha256:hash}}};
 const base={document_type:'order_pdf',storage_bucket:'order-documents',storage_path:'order/uuid-ml-pdf-'+hash+'.pdf',mime_type:'application/pdf',file_size:100};
 const original={...base,id:'original'};
 const invoice={...base,id:'invoice',document_type:'invoice'};
 const another={...base,id:'another',storage_path:'order/other.pdf'};
 assert.equal(isMercadoLivrePdfOrder(order),true);
 assert.equal(mercadoLivrePdfHash(order),hash);
 assert.equal(selectMercadoLivreOrderPdf(order,[invoice,another,original])?.id,'original');
 assert.equal(selectMercadoLivreOrderPdf(order,[invoice]),undefined);
 assert.equal(selectMercadoLivreOrderPdf(order,[{...original,storage_bucket:'public'}]),undefined);
 assert.equal(selectMercadoLivreOrderPdf(order,[another]),undefined);
 assert.equal(selectMercadoLivreOrderPdf(order,[another,{...another,id:'other'}]),undefined);
 assert.equal(selectMercadoLivreOrderPdf({order_number:'PED-123'},[original]),undefined);
 assert.equal(isMercadoLivrePdfOrder({order_number:'PED-123'}),false);
});

import { planCombinedCompositionPages } from './printCombinedShopeeLabelLayout.mjs';
test('Mercado Livre: duas folhas originais preservadas e composição interna em folha adicional',()=>{
 const plan=planCombinedCompositionPages({officialPageCount:2,rows:[{height:17,before:8},{height:14,before:0}],firstPageAvailableHeight:600,printableHeight:700,maxPages:16});
 assert.equal(plan.compactScale,null);
 assert.deepEqual(plan.compositionPages,[[0,1]]);
 assert.equal(plan.totalPages,3);
});

import {buildMercadoLivrePdfMapping} from './mercadoLivrePdfMapping';
test('PDF ML: SKU confirmado precisa de loja, apresentação física e quantidade exatas',()=>{
 const input={sku:'ML-004-006',title:'Glucodry 1 kg',pdfQuantity:2,sellerId:'620666300',
 accountId:'neto',accountName:'MERCADO LIVRE NETO',accountSellerId:'620666300',selectedProductId:'glucodry',
 selectedVariantId:null,selectedQuantity:2,presentation:{id:'p',product_id:'glucodry',variant_id:null,
 is_active:true,composition_mode:'simple',conversion_factor:1000}};
 const mapping=buildMercadoLivrePdfMapping(input);
 assert.equal(mapping.external_item_key,'ML-004-006');
 assert.equal(mapping.physical_multiplier,1000);
 assert.throws(()=>buildMercadoLivrePdfMapping({...input,accountSellerId:'incorrect'}),/Vendedor/);
 assert.throws(()=>buildMercadoLivrePdfMapping({...input,selectedQuantity:1}),/Quantidade/);
 assert.throws(()=>buildMercadoLivrePdfMapping({...input,presentation:{...input.presentation,composition_mode:'composite'}}),/apresentação/);
 assert.throws(()=>buildMercadoLivrePdfMapping({...input,sku:'SH-002-001'}),/SKU/);
});
