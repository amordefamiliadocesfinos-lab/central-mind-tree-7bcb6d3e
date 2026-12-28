import type { EconomicConfiguration } from './configuration';
import type { EconomicComponent } from './domain';

type Delivery = {channel:string|null|undefined;destination:string|null|undefined};
type Choice = Pick<EconomicConfiguration,'id'|'code'|'block'|'commercialPresentationId'|'isZeroConfirmed'>;
export type VerifiedPresentationPhysics={
  productId:string|null|undefined;
  physicalPerPresentation:number|null|undefined;
};

/** Perfis comprovados pela matriz V1.1: produto/quantidade física da
 * apresentação previamente validada. B3 pertence ao pedido, não à oferta. */
const SHIPPING_FAMILIES = {
 '62cf9f63-be04-4261-ad11-569028dd1125': {6:'A01',18:'A02',36:'A03',72:'A04'},
 '183c7829-8537-439c-9a90-1a762766c089': {8:'T01',30:'T02',60:'T03',120:'T04'},
 '141908ce-a550-47c6-b19a-095cd3ee18e7': {7:'T06',30:'T07',60:'T08',120:'T09'},
 '92088a70-8cc0-40ef-a39d-564603df6866': {1000:'G11'},
 'f56418bc-9e5b-4291-971d-df2d70e1cba9': {1000:'P01',2000:'P02',3000:'P03',5000:'P04',10000:'P05',15000:'P06',25000:'P07'},
} as const;
type ShippingFamily = 'A01'|'A02'|'A03'|'A04'|'T01'|'T02'|'T03'|'T04'|'T06'|'T07'|'T08'|'T09'|'G11'|'P01'|'P02'|'P03'|'P04'|'P05'|'P06'|'P07';
export function matrixShippingFamily(evidence?:VerifiedPresentationPhysics):ShippingFamily|null {
  const f=evidence?.physicalPerPresentation;
  if(typeof f!=='number'||!Number.isFinite(f)||f<=0||!evidence?.productId)return null;
  const families:Record<string,Readonly<Record<number,ShippingFamily>>> = SHIPPING_FAMILIES;
  return families[evidence.productId]?.[f]??null;
}

/**
 * Sugere apenas a regra V1.1 já cadastrada na autoridade econômica existente.
 * Não deduz material por título, quantidade física ou canal. Ausência ou
 * múltiplas opções não autorizam preenchimento automático nem custo zero.
 */
export function preferredPresentationConfiguration(
  choices: readonly Choice[],
  block: 'B2'|'B3',
  presentationId: string|null,
  commercialQuantity: number,
  delivery: Delivery,
  verified?: VerifiedPresentationPhysics,
): string|null {
  if (!presentationId || !Number.isSafeInteger(commercialQuantity) || commercialQuantity < 1) return null;
  if (block === 'B3') {
    // Embalagem B3 é material por pedido real, não por cada linha ou
    // apresentação. Pedidos com mais de uma oferta exigem consolidação.
    if (commercialQuantity !== 1) return null;
    if (delivery.destination === 'retirada_fabrica') return null;
    const shipped = [
      'transportadora','correios','marketplace_logistica','uber_entrega',
      'academia_ponto_logistico',
    ].includes(delivery.destination ?? '') ||
      (delivery.destination == null && ['shopee','mercado_livre'].includes(delivery.channel ?? ''));
    if (!shipped) return null;
  }
  const family=block==='B3'?matrixShippingFamily(verified):null;
  if(block==='B3'&&!family)return null;
  const candidates=choices.filter(c=>c.block===block && c.isZeroConfirmed!==true && (
    block==='B2'
      ? c.commercialPresentationId===presentationId && c.code.startsWith('B2-MATRIZ-V11-')
      : c.commercialPresentationId===null && c.code==='B3-MATRIZ-V11-'+family
  ));
  return candidates.length===1 ? candidates[0].id : null;
}

export type MaterialConfigurationRow={
 configuration_id:string;component_product_id:string;component_variant_id:string|null;
 quantity:number;incidence:string;
};

/** Prepara um rascunho físico a partir da mesma configuração usada no cálculo.
 * Falha fechada para qualquer incidência cujo direcionador não esteja comprovado.
 * Não registra consumo nem cria movimento de estoque.
 */
export function materialDraftFromConfiguration(
 rows:readonly MaterialConfigurationRow[],selected:{b2:string|null;b3:string|null},
 commercialQuantity:number,
):Array<{key:string;block:'B2'|'B3';quantity:string}>|null {
 if(!Number.isSafeInteger(commercialQuantity)||commercialQuantity<1)return null;
 if(!rows.length)return null;
 const draft:Array<{key:string;block:'B2'|'B3';quantity:string}>=[];
 for(const row of rows){
  const block=row.configuration_id===selected.b2?'B2':row.configuration_id===selected.b3?'B3':null;
  const factor=row.incidence==='I-A'?commercialQuantity:row.incidence==='I-P'?1:null;
  const quantity=Number(row.quantity)*(factor??NaN);
  if(!block||!row.component_product_id||factor===null||!Number.isFinite(quantity)||quantity<=0)return null;
  const key=row.component_variant_id??row.component_product_id;
  if(draft.some(line=>line.block===block&&line.key===key))return null;
  draft.push({key,block,quantity:String(quantity)});
 }
 return draft;
}

/**
 * A matriz V1.1 informa fita em metros e tinta por impressão estimada, mas o
 * catálogo contém rolos em unidades e tinta em litros. Enquanto não houver
 * fonte de conversão/custo, esses componentes são pendências econômicas reais.
 * Usado em todos os consumidores do motor, não apenas na interface.
 */
export function pendingMatrixB3Costs(configuration:Pick<EconomicConfiguration,'id'|'block'|'notes'>):EconomicComponent[] {
 if(configuration.block!=='B3'||!configuration.notes?.includes('[B3-PARCIAL]'))return [];
 return ([
  ['fita',configuration.notes?.includes('[B3-FITA-NAO-INFORMADA]')?'Fita frágil — uso não informado no padrão':'Fita frágil — conversão de metros para rolo pendente'],
  ['tinta','Tinta preta — valor até R$ 0,03 por impressão é estimativa, não custo realizado'],
 ] as const).map(([code,label])=>({
  id:'cfg-b3-pending:'+configuration.id+':'+code,
  economicKey:'cfg-b3-pending:'+configuration.id+':'+code,
  block:'B3' as const,
  itemName:label,
  amount:null,
  currency:'BRL',
  numericNature:'FUTURE_UNDEFINED' as const,
  costState:'APPLICABLE_VALUE_PENDING' as const,
  knowledgeState:'UNKNOWN' as const,
  incidence:'I-P' as const,
  effect:'COST' as const,
  sourceDomain:'Operações/Separação',
  sourceEntity:'economic_cost_configurations',
  sourceId:configuration.id,
  notes:configuration.notes,
 }));
}
