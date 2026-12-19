import { canonicalSupplyAlternatives, validateSupplyGroupLink, type SupplyCatalog } from './canonicalSupplyGroups';
const assert = (v: boolean, label: string) => { if (!v) throw Error(label); };
const group = { id: 'recheio', name: 'Recheios de doce de leite', comparison_unit: 'g', is_active: true };
const catalog: SupplyCatalog = {
  groups: [group],
  products: [
    { id: 'ivoti', name: 'Ivoti', unit: 'g', is_active: true },
    { id: 'aurea', name: 'Áurea', unit: 'g', is_active: true },
    { id: 'tempos', name: 'Doce Tempos', unit: 'g', is_active: true },
    { id: 'chocolate', name: 'Chocolate', unit: 'g', is_active: true },
    { id: 'caixa', name: 'Caixa', unit: 'un', is_active: true },
  ],
  variants: [],
  links: [
    { supply_group_id: 'recheio', product_id: 'ivoti', variant_id: null, is_active: true },
    { supply_group_id: 'recheio', product_id: 'aurea', variant_id: null, is_active: true },
  ],
};
assert(canonicalSupplyAlternatives(catalog, 'recheio').length === 2, 'duas alternativas vinculadas');
catalog.links.push({ supply_group_id: 'recheio', product_id: 'tempos', variant_id: null, is_active: true });
assert(canonicalSupplyAlternatives(catalog, 'recheio').length === 3, 'terceira marca aparece sem editar motor');
assert(!canonicalSupplyAlternatives(catalog, 'recheio').some(x => x.productId === 'chocolate'), 'categoria/unidade não cria equivalência');
catalog.links.push({ supply_group_id: 'recheio', product_id: 'caixa', variant_id: null, is_active: true });
assert(canonicalSupplyAlternatives(catalog, 'recheio').length === 3, 'unidade incompatível excluída');
assert(validateSupplyGroupLink({ group, product: catalog.products[4]! }) !== null, 'cadastro rejeita unidade incompatível');
catalog.links.push({ supply_group_id: 'recheio', product_id: 'tempos', variant_id: null, is_active: true });
assert(canonicalSupplyAlternatives(catalog, 'recheio').length === 3, 'duplicidade não repete alternativa');
catalog.links[0]!.is_active = false;
assert(canonicalSupplyAlternatives(catalog, 'recheio').length === 2, 'desativação remove opção');
assert(canonicalSupplyAlternatives({ ...catalog, groups: [{ ...group, is_active: false }] }, 'recheio').length === 0, 'grupo inativo');
console.log('canonicalSupplyGroups: cenários de grupo e marcas dinâmicas OK');
