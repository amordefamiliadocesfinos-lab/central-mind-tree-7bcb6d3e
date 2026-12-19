/**
 * BOM flexível — plano de composição por execução.
 * Preserva receita padrão e gera snapshot independente da execução.
 * Alternativas autorizadas exclusivamente pelo catálogo canônico.
 * Não realiza baixa de estoque nem grava dados.
 */
import { canonicalSupplyAlternatives, type SupplyCatalog } from './canonicalSupplyGroups';

export type BomIngredient = {
  lineId: string;
  role: string;
  standardProductId: string;
  standardVariantId: string | null;
  groupId: string | null;
  quantityPerUnit: number;
  unit: string;
};
export type BomRecipe = {
  productId: string; variantId: string | null; revision: string;
  ingredients: BomIngredient[];
};
export type BomConsumption = {
  lineId: string; role: string; productId: string; variantId: string | null;
  quantity: number; unit: string; groupId: string | null;
};
export type BomExecution = {
  productId: string; variantId: string | null; recipeRevision: string;
  outputQuantity: number; consumptions: BomConsumption[];
};
const same = (a: {productId: string; variantId: string | null}, b: {productId: string; variantId: string | null}) =>
  a.productId === b.productId && a.variantId === b.variantId;
export function createBomExecution(recipe: BomRecipe, outputQuantity: number): BomExecution {
  if (!Number.isFinite(outputQuantity) || outputQuantity <= 0) throw Error('Quantidade produzida inválida');
  if (recipe.ingredients.some(i => !Number.isFinite(i.quantityPerUnit) || i.quantityPerUnit < 0 || !i.unit))
    throw Error('Componente padrão inválido');
  return {
    productId: recipe.productId, variantId: recipe.variantId, recipeRevision: recipe.revision,
    outputQuantity,
    consumptions: recipe.ingredients.map(i => ({
      lineId: i.lineId, role: i.role, productId: i.standardProductId,
      variantId: i.standardVariantId, quantity: i.quantityPerUnit * outputQuantity,
      unit: i.unit, groupId: i.groupId,
    })),
  };
}
export function reviseBomConsumption(
  execution: BomExecution, next: BomConsumption[], catalog: SupplyCatalog,
): BomExecution {
  const ids = new Set<string>();
  for (const line of next) {
    if (!line.lineId || ids.has(line.lineId)) throw Error('Linha duplicada ou sem identificação');
    ids.add(line.lineId);
    if (!line.role.trim() || !line.unit || !Number.isFinite(line.quantity) || line.quantity < 0)
      throw Error('Consumo inválido');
    if (line.groupId) {
      const options = canonicalSupplyAlternatives(catalog, line.groupId);
      if (!options.some(o => same(o, line) && o.unit === line.unit))
        throw Error('Insumo não vinculado ao grupo canônico: ' + line.role);
    } else {
      // Linhas legadas sem grupo mantêm a identidade explícita; não deduzir
      // equivalência por nome, categoria ou família comercial.
      if (!line.productId) throw Error('Produto não identificado');
    }
  }
  return { ...execution, consumptions: next.map(x => ({ ...x })) };
}
export function splitBomIngredient(
  execution: BomExecution, lineId: string,
  allocations: Array<{productId: string; variantId: string | null; quantity: number}>,
  catalog: SupplyCatalog,
): BomExecution {
  const current = execution.consumptions.find(x => x.lineId === lineId);
  if (!current?.groupId) throw Error('Componente sem grupo de substituição');
  if (!allocations.length) throw Error('Informe ao menos um insumo');
  const next = execution.consumptions.filter(x => x.lineId !== lineId);
  allocations.forEach((a, i) => next.push({
    ...current, lineId: lineId + ':' + i, productId: a.productId,
    variantId: a.variantId, quantity: a.quantity,
  }));
  return reviseBomConsumption(execution, next, catalog);
}
