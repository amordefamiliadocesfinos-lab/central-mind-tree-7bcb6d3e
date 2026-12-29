// A business-only workspace. The existing /financeiro protected route and data
// permissions are unchanged; personal/family context routes never enter here.
export const COST_MANAGEMENT_PATH = '/financeiro?custos=1';
export const COST_AREAS = ['orders','industrial','commercial','structure','capital','simulation'] as const;
export type CostArea = typeof COST_AREAS[number];
export function costManagementPath(area: CostArea = 'orders') {
  return COST_MANAGEMENT_PATH + (area === 'orders' ? '' : '&area=' + area);
}
export function isCostManagement(search: string) {
  const p = new URLSearchParams(search);
  return p.get('custos') === '1' && !['central','gestao','tipo','contexto'].some(k => p.has(k));
}
export function costArea(search: string): CostArea {
  const area = new URLSearchParams(search).get('area') as CostArea;
  return COST_AREAS.includes(area) ? area : 'orders';
}
// The two simulators are different contracts. Preserve the original
// default URL for Shopee and offer an explicit deep link to the manual tool.
export const COST_SIMULATION_MODES = ['shopee','manual'] as const;
export type CostSimulationMode = typeof COST_SIMULATION_MODES[number];
export function costSimulationPath(mode: CostSimulationMode = 'shopee') {
  return costManagementPath('simulation') + (mode === 'manual' ? '&simulador=manual' : '');
}
export function costSimulationMode(search: string): CostSimulationMode {
  const params = new URLSearchParams(search);
  return isCostManagement(search) && costArea(search) === 'simulation' && params.get('simulador') === 'manual'
    ? 'manual' : 'shopee';
}
export const COST_BLOCK_GUIDE = [
  { id:'B1', title:'Produto e fabricação', area:'industrial', source:'Compras, Produtos, Fabricação', boundary:'Aquisição e consumo por identidade; referência não é custo de lote.' },
  { id:'B2', title:'Apresentação comercial', area:'orders', source:'Produtos e Separação', boundary:'Kit, bandeja, rótulo e apresentação; não confundir unidade comercial e física.' },
  { id:'B3', title:'Preparação e expedição', area:'orders', source:'Separação', boundary:'Caixa, fita, volumes e tempo observados; estimativa não é realizado.' },
  { id:'B4', title:'Logística e distribuição', area:'commercial', source:'Pedido e Financeiro', boundary:'Frete e deslocamento da empresa separados; sem rateio presumido.' },
  { id:'B5', title:'Canal de venda', area:'commercial', source:'Financeiro e Integrações', boundary:'Tarifa, repasse e crédito separados; evidência do Financeiro.' },
  { id:'B6', title:'Financeiro e fiscal direto', area:'commercial', source:'Financeiro', boundary:'Atribuição explícita à venda; tributos ainda não homologados.' },
  { id:'B7', title:'Ocorrências e perdas', area:'structure', source:'Operações e Financeiro', boundary:'Incidente não é perda monetária sem vínculo comprovado.' },
  { id:'B8', title:'Estrutura', area:'structure', source:'Financeiro', boundary:'Estrutura e folha por competência; rateio gerencial por receita comparável, condicionado à cobertura.' },
  { id:'B9', title:'Capital', area:'capital', source:'Estoque e Financeiro', boundary:'Posições de capital de giro, taxa mensal configurável e cobertura; não é custo realizado.' },
] as const satisfies readonly {id:string;title:string;area:CostArea;source:string;boundary:string}[];
