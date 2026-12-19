import { resolveB1Evidence, type B1EvidenceBom } from './b1Evidence';
import { packConversionReference, type PackCatalog } from './b1PackConversion';
import { acquisitionReference, type Acquisition } from '../financial/industrialEvidence';

function equal(actual: unknown, expected: unknown, label: string) {
  if (!Object.is(actual, expected)) throw Error(label + ': ' + String(actual) + ' != ' + String(expected));
}
function near(actual: number | null | undefined, expected: number, label: string) {
  if (typeof actual !== 'number' || Math.abs(actual - expected) > 1e-9) throw Error(label + ': ' + String(actual) + ' != ' + String(expected));
}

// Identidades reais do piloto Alfajor (cadastro existente, sem nova apresentação).
const BISCUIT = 'c4580ad6-e53a-4a36-9696-a65f2a95da00';
const TRAD = 'fa0814a0-9cd0-4d8a-b01d-2febdd1d7dcc';
const TRAD_BOX = 'e25d7363-8c77-4cce-878d-af23fef3c333';
const CHOC = '34188174-5906-4f92-a16d-4e5207f37dd5';
const CHOC_BOX = 'a36f690f-39db-4ecd-a8f7-1cc27a266a44';
const P_TRAD = 'd9a8d55b-8891-46a3-914f-2a1f5ef1097f';
const P_TRAD_BOX = '3f42b83b-7c0f-402d-8e5c-736459e19636';

const catalog: PackCatalog = {
  variants: [
    { id: TRAD, product_id: BISCUIT, unit: 'un', is_active: true, attributes: { tipo: 'tradicional' } },
    { id: CHOC, product_id: BISCUIT, unit: 'un', is_active: true, attributes: { tipo: 'chocolate' } },
    { id: TRAD_BOX, product_id: BISCUIT, unit: 'cx', is_active: true, attributes: { physical_form: 'sealed_supplier_box', source_unit_variant_id: TRAD } },
    { id: CHOC_BOX, product_id: BISCUIT, unit: 'cx', is_active: true, attributes: { physical_form: 'sealed_supplier_box', source_unit_variant_id: CHOC } },
  ],
  presentations: [
    { id: P_TRAD, product_id: BISCUIT, variant_id: TRAD, conversion_factor: 880, stock_unit_label: 'un', purchase_unit_label: 'caixa', is_active: true },
    { id: P_TRAD_BOX, product_id: BISCUIT, variant_id: TRAD_BOX, conversion_factor: 1, stock_unit_label: 'cx', purchase_unit_label: 'caixa', is_active: true },
    { id: 'p-choc', product_id: BISCUIT, variant_id: CHOC, conversion_factor: 880, stock_unit_label: 'un', purchase_unit_label: 'caixa', is_active: true },
    { id: 'p-choc-box', product_id: BISCUIT, variant_id: CHOC_BOX, conversion_factor: 1, stock_unit_label: 'cx', purchase_unit_label: 'caixa', is_active: true },
  ],
};
const invoiced = { status: 'recebido', billing_status: 'invoiced', billed_at: '2026-12-19T00:48:17.430Z' };
const pc74: Acquisition = { id: 'pc74-trad', product_id: BISCUIT, variant_id: TRAD_BOX, unit_price: 144.56, conversion_factor: 1, stock_unit_label: 'cx', order: invoiced };
const pc74choc: Acquisition = { id: 'pc74-choc', product_id: BISCUIT, variant_id: CHOC_BOX, unit_price: 164.71, conversion_factor: 1, stock_unit_label: 'cx', order: invoiced };
const purchases = [pc74, pc74choc];
const cutoff = '2026-12-19T23:59:59.999Z';
const base = { purchases, catalog, componentId: BISCUIT, unitVariantId: TRAD, unit: 'un', cutoff };
const STANDARD = 144.56 / 880;

// Regra do proprietário: 1 caixa = 880 biscoitos; R$ 144,56 / 880.
const converted = packConversionReference(base);
equal(converted.state, 'converted', 'PC-00074 elegível');
if (converted.state !== 'converted') throw Error('unreachable');
equal(converted.cost, STANDARD, 'custo por biscoito');
equal(converted.packCost, 144.56, 'preço da caixa preservado');
equal(converted.unitsPerPack, 880, 'conversão padrão');
equal(converted.sourceId, 'pc74-trad', 'origem auditável');
equal(converted.packVariantId, TRAD_BOX, 'variante lacrada');
equal(converted.unitPresentationId, P_TRAD, 'apresentação existente reutilizada');
equal(converted.packPresentationId, P_TRAD_BOX, 'apresentação da caixa lacrada');
// 2 biscoitos por alfajor => 440 alfajores teóricos por caixa.
equal(converted.unitsPerPack / 2, 440, 'alfajores teóricos por caixa');

// acquisitionReference rigoroso preservado: nunca cruza variante nem unidade.
equal(acquisitionReference(purchases, BISCUIT, TRAD, 'un', cutoff), null, 'referência rigorosa não cruza variante');
equal(acquisitionReference(purchases, BISCUIT, TRAD_BOX, 'un', cutoff), null, 'referência rigorosa não cruza unidade');

// Variantes: a caixa de chocolate nunca alimenta o tradicional.
equal(packConversionReference({ ...base, purchases: [pc74choc] }).state, 'linked_no_purchase', 'chocolate não substitui tradicional');
const choc = packConversionReference({ ...base, unitVariantId: CHOC });
equal(choc.state === 'converted' ? choc.cost : null, 164.71 / 880, 'chocolate usa a própria caixa');
equal(packConversionReference({ ...base, unitVariantId: null }).state, 'not_applicable', 'sem variante não converte');

// Unidades.
equal(packConversionReference({ ...base, purchases: [{ ...pc74, stock_unit_label: 'un' }] }).state, 'linked_no_purchase', 'compra em unidade divergente da caixa');
equal(packConversionReference({ ...base, unit: 'g' }).state, 'pending', 'unidade do BOM diferente do cadastro');

// Status e corte.
for (const [label, order] of [
  ['não recebido', { ...invoiced, status: 'confirmado' }],
  ['cancelado', { ...invoiced, status: 'cancelado' }],
  ['não faturado', { ...invoiced, billing_status: 'pending', billed_at: null }],
] as const) {
  equal(packConversionReference({ ...base, purchases: [{ ...pc74, order }] }).state, 'linked_no_purchase', label);
}
equal(packConversionReference({ ...base, cutoff: '2026-12-18T23:59:59.999Z' }).state, 'linked_no_purchase', 'antes do faturamento');
equal(packConversionReference({ ...base, cutoff: '2026-12-19T00:48:17.430Z' }).state, 'converted', 'no instante do faturamento');

// Identidade não comprovável: nada é inferido, conversão fica pendente.
const withVariants = (variants: PackCatalog['variants']) => ({ ...base, catalog: { ...catalog, variants } });
const noLink = packConversionReference(withVariants(catalog.variants.map(v => v.id === TRAD_BOX ? { ...v, attributes: { physical_form: 'sealed_supplier_box' } } : v)));
equal(noLink.state === 'pending' ? noLink.reason : null, 'link_missing', 'sem vínculo declarado');
const twin = packConversionReference(withVariants([...catalog.variants, { ...catalog.variants[2]!, id: 'twin' }]));
equal(twin.state === 'pending' ? twin.reason : null, 'ambiguous_pack_variant', 'duas caixas para a mesma variante');
const foreign = packConversionReference(withVariants(catalog.variants.map(v => v.id === TRAD_BOX ? { ...v, product_id: 'outro' } : v)));
equal(foreign.state === 'pending' ? foreign.reason : null, 'identity_mismatch', 'caixa de outro produto');
const notSealed = packConversionReference(withVariants(catalog.variants.map(v => v.id === TRAD_BOX ? { ...v, attributes: { source_unit_variant_id: TRAD } } : v)));
equal(notSealed.state === 'pending' ? notSealed.reason : null, 'identity_mismatch', 'forma física não declarada');
const withPresentations = (presentations: PackCatalog['presentations']) => ({ ...base, catalog: { ...catalog, presentations } });
const noUnitPres = packConversionReference(withPresentations(catalog.presentations.map(p => p.id === P_TRAD ? { ...p, is_active: false } : p)));
equal(noUnitPres.state === 'pending' ? noUnitPres.reason : null, 'unit_presentation_missing', 'apresentação 880 inativa');
const twoUnitPres = packConversionReference(withPresentations([...catalog.presentations, { ...catalog.presentations[0]!, id: 'outra', conversion_factor: 900 }]));
equal(twoUnitPres.state === 'pending' ? twoUnitPres.reason : null, 'unit_presentation_ambiguous', 'duas conversões ativas');
const noPackPres = packConversionReference(withPresentations(catalog.presentations.filter(p => p.id !== P_TRAD_BOX)));
equal(noPackPres.state === 'pending' ? noPackPres.reason : null, 'pack_presentation_missing', 'caixa lacrada sem apresentação');
equal(packConversionReference(withVariants(catalog.variants.filter(v => v.product_id !== BISCUIT || v.id === TRAD))).state, 'not_applicable', 'produto sem caixa lacrada não é afetado');

// B1 do Alfajor: 2 biscoitos por unidade, Branco e Meio Amargo usam o tradicional.
const line = (id: string, output: string): B1EvidenceBom => ({
  id, component_id: BISCUIT, variant_id: TRAD, product_variant_id: output, qty_per_unit: 2,
  component: { id: BISCUIT, name: 'Biscoito', category: 'MATÉRIA PRIMA', unit: 'un', cost: null },
  component_variant: { id: TRAD, variant_name: 'Tradicional', unit: 'un', cost_override: 0.17 },
});
const b1 = (variantId: string, extra: Partial<Parameters<typeof resolveB1Evidence>[0]> = {}) => resolveB1Evidence({
  productId: 'alfajor', variantId, bom: [line('branco', 'white'), line('meio-amargo', 'dark')], processes: [],
  purchases, cutoff, lossMode: 'provisional-zero-open', packCatalog: catalog, ...extra,
});
for (const output of ['white', 'dark']) {
  const result = b1(output);
  equal(result.lines.length, 1, output + ': só a variante selecionada');
  const row = result.lines[0]!;
  equal(row.resolved.source, 'latest_purchase', output + ': compra faturada');
  equal(row.resolved.unitCost, STANDARD, output + ': R$144,56/880');
  equal(row.resolved.sourceId, 'pc74-trad', output + ': origem PC-00074');
  equal(row.conversion.state, 'converted', output + ': conversão explícita');
  equal(row.counted, true, output + ': contado no B1');
  near(row.component?.amount, 2 * STANDARD, output + ': 2 biscoitos por alfajor');
  if (!row.component?.notes?.includes(TRAD_BOX) || !row.component.notes.includes(P_TRAD)) throw Error(output + ': nota auditável ausente');
}
// Sem cadastro informado: comportamento anterior idêntico (fallback cadastral).
const legacy = b1('white', { packCatalog: null }).lines[0]!;
equal(legacy.resolved.source, 'variant_override', 'sem cadastro mantém fallback');
equal(legacy.resolved.unitCost, 0.17, 'fallback preservado');
// Não elegível por data/status: fallback preservado, sem pendência.
const early = b1('white', { cutoff: '2026-12-18T23:59:59.999Z' }).lines[0]!;
equal(early.resolved.source, 'variant_override', 'antes do corte usa fallback');
equal(early.conversion.state, 'linked_no_purchase', 'vínculo comprovado sem compra elegível');
// Identidade não comprovável: fallback preservado e pendência exposta.
const unproven = b1('white', { packCatalog: { ...catalog, variants: catalog.variants.map(v => v.id === TRAD_BOX ? { ...v, attributes: { physical_form: 'sealed_supplier_box' } } : v) } }).lines[0]!;
equal(unproven.resolved.source, 'variant_override', 'sem vínculo usa fallback');
equal(unproven.resolved.unitCost, 0.17, 'sem vínculo não infere custo');
equal(unproven.conversion.state, 'pending', 'conversão pendente indicada');
// Vale a aquisição faturada mais recente; em empate, a compra direta em unidades.
const directAt = (billed_at: string): Acquisition => ({ id: 'un-direct', product_id: BISCUIT, variant_id: TRAD, unit_price: 150, conversion_factor: 880, stock_unit_label: 'un', order: { ...invoiced, billed_at } });
const older = b1('white', { purchases: [...purchases, directAt('2026-10-30T14:26:29Z')] }).lines[0]!;
equal(older.resolved.sourceId, 'pc74-trad', 'PC-00074 mais recente que compra direta antiga');
equal(older.resolved.unitCost, STANDARD, 'custo da caixa mais recente');
for (const at of [invoiced.billed_at, '2026-12-19T12:00:00Z']) {
  const direct = b1('white', { purchases: [...purchases, directAt(at)] }).lines[0]!;
  equal(direct.resolved.sourceId, 'un-direct', 'compra direta igual ou mais recente prevalece');
  equal(direct.resolved.unitCost, 150 / 880, 'custo da compra direta');
  equal(direct.conversion.state, 'not_applicable', 'sem conversão quando a compra direta prevalece');
}
// Uma compra avulsa mais recente com fator aproximado não mascara a estimativa configurada.
const approximate = { ...directAt('2026-12-19T12:00:00Z'), presentation_snapshot: { is_approximate: true } };
const estimated = b1('white', { purchases: [...purchases, approximate] }).lines[0]!;
equal(estimated.resolved.sourceId, 'pc74-trad', 'fator aproximado não substitui a caixa lacrada');
equal(estimated.conversion.state, 'converted', 'conversão consultiva permanece disponível');
if (!estimated.component?.notes?.includes('Estimativa de custo padrão')) throw Error('estimativa não identificada');
const approximateOnly = b1('white', { purchases: [approximate] }).lines[0]!;
equal(approximateOnly.resolved.source, 'variant_override', 'sem caixa elegível preserva fallback cadastral');

// Outros produtos não mudam com o cadastro presente.
const other = resolveB1Evidence({
  productId: 'x', variantId: null, processes: [], purchases, cutoff, lossMode: 'unknown', packCatalog: catalog,
  bom: [{ id: 'l', component_id: 'acucar', variant_id: null, product_variant_id: null, qty_per_unit: 1,
    component: { id: 'acucar', name: 'Açúcar', category: 'MATÉRIA PRIMA', unit: 'g', cost: 0.005 }, component_variant: null }],
}).lines[0]!;
equal(other.resolved.source, 'product_cost', 'outro produto inalterado');
equal(other.conversion.state, 'not_applicable', 'outro produto sem conversão');
console.log('economic-engine/b1PackConversion.test: OK');
