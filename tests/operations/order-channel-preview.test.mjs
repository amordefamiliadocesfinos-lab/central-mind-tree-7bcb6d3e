import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../../'+p,import.meta.url),'utf8');
test('Operations opens the existing Finance consultation only for the canonical selected Shopee order',()=>{
  const preview=read('src/components/operations/OrderChannelEconomicPreview.tsx');
  assert.match(preview,/import \{ShopeeEscrowEvidencePanel\} from '@\/components\/financial\/ShopeeEscrowEvidencePanel'/);
  assert.match(preview,/!loading&&!error\?contextualShopeeEscrowOrderId\(order,data\?\.order\):null/);
  assert.match(preview,/escrowOrderId&&<ShopeeEscrowEvidencePanel[^>]*orderId=\{escrowOrderId\}/);
  assert.match(preview,/Subtotal documental B5: \{money\(e\.b5Subtotal\)\}/);
  assert.match(preview,/order\.channel==='mercado_livre'&&<MercadoLivreEstimate/);
  assert.doesNotMatch(preview,/\.rpc\(|\.insert\(|\.update\(|fetchShopeeEscrowForScreen|fetch\(/);
});
test('no new operator access, automatic call, feature flag or writer; central Finance panel remains the same',()=>{
  assert.match(read('src/pages/Operacoes.tsx'),/showEconomicEvidence=\{appUser\?\.role\?\.trim\(\)\.toLocaleUpperCase\('pt-BR'\) === 'ADMINISTRADOR'\}/);
  assert.match(read('src/components/operations/OrderSeparationBoard.tsx'),/showEconomicEvidence && <Dialog[^\n]*<SeparationEconomicPreview/);
  const panel=read('src/components/financial/ShopeeEscrowEvidencePanel.tsx');
  assert.match(panel,/VITE_SHOPEE_FINANCE_EVIDENCE_ENABLED !== 'true'/);
  assert.match(panel,/onClick=\{consult\}/);
  assert.doesNotMatch(panel,/useEffect\([^\n]*consult\(/);
  assert.match(panel,/Não comprova repasse, crédito no banco ou liquidação/);
  assert.match(read('src/components/financial/ShopeeEscrowLookupDialog.tsx'),/<ShopeeEscrowEvidencePanel[^>]*orderId=\{selected\}/);
});
