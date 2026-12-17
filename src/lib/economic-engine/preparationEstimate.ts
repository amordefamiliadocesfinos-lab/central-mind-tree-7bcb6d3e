import type { EconomicComponent } from './domain';
import type { EconomicConfiguration } from './configuration';

export const PREPARATION_ESTIMATE_ID = 'b3-estimate-v1';
export const PREPARATION_ESTIMATE_VERSION = 'B3-estimate-2026-12-17-v1';
export type PreparationEstimateInput = {
 sourcePreset?:string;
 laborMode:'fixed'|'time'; laborPerOrder:string; minutes:string; hourlyCost:string;
 tapeMode:'fixed'|'fraction'; tapePerOrder:string; rollPrice:string; rollMeters:string; usedCm:string;
};
export const EMPTY_PREPARATION_ESTIMATE:PreparationEstimateInput = {
 laborMode:'fixed',laborPerOrder:'',minutes:'',hourlyCost:'',
 tapeMode:'fixed',tapePerOrder:'',rollPrice:'',rollMeters:'',usedCm:''
};
export function historicalPreparationEstimate(productId:string,physicalQty:number) {
 const alfajor=productId==='62cf9f63-be04-4261-ad11-569028dd1125'&&physicalQty===18;
 const trufa=productId==='183c7829-8537-439c-9a90-1a762766c089'&&physicalQty===30;
 const isopor=productId==='141908ce-a550-47c6-b19a-095cd3ee18e7'&&physicalQty===25;
 if(!alfajor&&!trufa&&!isopor)return null;
 const sourcePreset=alfajor?'alfajor18':trufa?'trufa30':'trufa40-isopor25';
 return {label:alfajor?'Alfajor 18 — referência histórica':trufa?'Trufa 30 g, 30 unidades — referência histórica':'Trufa 40 g, 25 unidades em isopor — referência histórica (somente se aplicável)',
  sourceId:alfajor?'CAIXA E-COMMERCE.xlsx/VALORES CUSTO EMBALAGEM/G7:H7':trufa?'CAIXA E-COMMERCE.xlsx/VALORES CUSTO EMBALAGEM/B7:C7':'CAIXA E-COMMERCE.xlsx/VALORES CUSTO EMBALAGEM/B21:C21; J4:L4',
  tapeSourceId:isopor?'CAIXA E-COMMERCE.xlsx/VALORES CUSTO EMBALAGEM/B19 (7,9/1000 × 4; unidade histórica não comprovada)':null,
  value:{...EMPTY_PREPARATION_ESTIMATE,sourcePreset,laborPerOrder:isopor?'1.30':'1.00',tapePerOrder:isopor?'0.0316':''} as PreparationEstimateInput};
}
function positive(s:string){const n=Number(s);return s.trim()!==''&&Number.isFinite(n)&&n>0?n:null;}
function product(a:number|null,b:number|null){if(a===null||b===null)return null;const n=a*b;return Number.isFinite(n)&&n>0?n:null;}
export function buildPreparationEstimate(input:PreparationEstimateInput,physicalQty:number,productId:string,variantId:string|null):EconomicComponent[]{
 const preset=historicalPreparationEstimate(productId,physicalQty);
 const valid=Number.isFinite(physicalQty)&&physicalQty>0&&(!input.sourcePreset||input.sourcePreset===preset?.value.sourcePreset);
 const timeProduct=product(positive(input.minutes),positive(input.hourlyCost));
 const labor=input.laborMode==='fixed'?positive(input.laborPerOrder):timeProduct===null?null:timeProduct/60;
 const roll=positive(input.rollPrice),meters=positive(input.rollMeters),cm=positive(input.usedCm);
 const tape=input.tapeMode==='fixed'?positive(input.tapePerOrder):roll!==null&&meters!==null&&cm!==null?roll*(cm/100)/meters:null;
 const historical=historicalPreparationEstimate(productId,physicalQty);
 const fromHistory=!!historical&&input.sourcePreset===historical.value.sourcePreset&&input.laborMode==='fixed'&&input.laborPerOrder===historical.value.laborPerOrder;
 const tapeFromHistory=!!historical?.tapeSourceId&&input.sourcePreset===historical.value.sourcePreset&&input.tapeMode==='fixed'&&input.tapePerOrder===historical.value.tapePerOrder;
 const component=(key:string,name:string,value:number|null,notes:string,sourceId?:string):EconomicComponent=>{
  const amount=valid&&value!==null&&Number.isFinite(value)&&value>0?value:null;
  return {id:'b3:estimate:'+key,economicKey:'b3:estimate:'+key,block:'B3',itemName:name,amount,currency:'BRL',unit:'pedido_simulado',effect:'COST',numericNature:amount===null?'FUTURE_UNDEFINED':'ESTIMATED',costState:amount===null?'METHODOLOGY_PENDING':'APPLICABLE_WITH_VALUE',knowledgeState:amount===null?'UNKNOWN':'KNOWN',incidence:'I-P',scope:productId+':'+(variantId??'base'),sourceDomain:'Operações/Precificação',sourceEntity:sourceId?'historical_reference':'simulation_input',sourceId:sourceId??null,ruleVersion:PREPARATION_ESTIMATE_VERSION,confidence:amount===null?'unknown':'low',notes};
 };
 return [
  component('labor','Mão de obra de preparação — estimativa',labor,'Apropriação econômica por pedido; não representa desembolso. '+(input.laborMode==='time'?'Minutos × custo-hora / 60.':'Valor informado por pedido.')+(fromHistory?' Referência histórica selecionada; não é custo atual comprovado.':''),fromHistory?historical!.sourceId:undefined),
  component('tape','Fita — estimativa',tape,input.tapeMode==='fraction'?'Preço do rolo × comprimento usado em metros / comprimento do rolo; nenhuma baixa.':'Valor aproximado informado por pedido; sem comprovação de consumo.',tapeFromHistory?historical!.tapeSourceId!:undefined),
  component('coverage','Demais materiais / cobertura B3 pendente',null,'Estimativa parcial: caixa, proteção, impressão e outras etapas não presumidas. Não combinar esta alternativa com outra configuração B3.')
 ];
}
export function preparationEstimateConfiguration(productId:string,variantId:string|null):EconomicConfiguration{
 return {id:PREPARATION_ESTIMATE_ID,block:'B3',code:'B3-EST-V1',name:'Estimativa parcial de preparação — ajustar parâmetros',isZeroConfirmed:false,productId,variantId,commercialPresentationId:null};
}
// If a salary pool has not been split by responsibility, do not count it again.
// Preserve original source references but make the structural amount pending.
export function excludeUnreconciledStructuralCost(rows:EconomicComponent[],estimatedB3:EconomicComponent[]){
 if(!estimatedB3.some(c=>c.id==='b3:estimate:labor'&&c.amount!==null))return rows;
 return rows.map(c=>c.block==='B8'&&c.amount!==null&&c.amount>0?{...c,amount:null,costState:'METHODOLOGY_PENDING' as const,knowledgeState:'UNKNOWN' as const,notes:(c.notes??'')+' Rateio B8 não conciliado com mão de obra B3; valor não somado até excluir a parcela já atribuída.'}:c);
}
