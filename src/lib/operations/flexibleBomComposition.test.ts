import { describe, expect, it } from 'vitest';
import { createBomExecution, reviseBomConsumption, splitBomIngredient } from './flexibleBomComposition';
import type { SupplyCatalog } from './canonicalSupplyGroups';

const catalog: SupplyCatalog = {
  groups: [{ id: 'recheio', name: 'Doce de leite', comparison_unit: 'g', is_active: true }],
  products: ['ivoti', 'aurea', 'tempos'].map(id => ({ id, name: id, unit: 'g', is_active: true })),
  variants: [],
  links: ['ivoti', 'aurea', 'tempos'].map(product_id => ({
    supply_group_id: 'recheio', product_id, variant_id: null, is_active: true,
  })),
};
const recipe = {
  productId: 'alfajor', variantId: null, revision: 'v1',
  ingredients: [{ lineId: 'recheio1', role: 'Recheio doce de leite',
    standardProductId: 'ivoti', standardVariantId: null,
    groupId: 'recheio', quantityPerUnit: 20, unit: 'g' }],
};
describe('BOM flexível sem alterar receita padrão', () => {
  it('usa padrão e altera consumo real para 22 g/unidade', () => {
    const execution = createBomExecution(recipe, 100);
    const changed = reviseBomConsumption(execution, [{ ...execution.consumptions[0], quantity: 2200 }], catalog);
    expect(execution.consumptions[0].quantity).toBe(2000);
    expect(changed.consumptions[0].quantity).toBe(2200);
    expect(recipe.ingredients[0].quantityPerUnit).toBe(20);
  });
  it('permite misturar marcas e aceitar nova marca vinculada sem editar motor', () => {
    const execution = createBomExecution(recipe, 100);
    const mixed = splitBomIngredient(execution, 'recheio1', [
      { productId: 'ivoti', variantId: null, quantity: 1000 },
      { productId: 'aurea', variantId: null, quantity: 700 },
      { productId: 'tempos', variantId: null, quantity: 500 },
    ], catalog);
    expect(mixed.consumptions.map(x => x.quantity)).toEqual([1000, 700, 500]);
    expect(execution.consumptions).toHaveLength(1);
  });
  it('rejeita alternativa não vinculada', () => {
    const execution = createBomExecution(recipe, 10);
    expect(() => splitBomIngredient(execution, 'recheio1', [
      { productId: 'outra', variantId: null, quantity: 200 },
    ], catalog)).toThrow('não vinculado');
  });
  it('permite remover linha e adicionar componente explicitamente cadastrado', () => {
    const execution = createBomExecution(recipe, 10);
    const empty = reviseBomConsumption(execution, [], catalog);
    expect(empty.consumptions).toHaveLength(0);
    const added = reviseBomConsumption(empty, [{
      lineId: 'novo', role: 'Recheio adicional', productId: 'tempos',
      variantId: null, quantity: 50, unit: 'g', groupId: 'recheio',
    }], catalog);
    expect(added.consumptions).toHaveLength(1);
  });
});
