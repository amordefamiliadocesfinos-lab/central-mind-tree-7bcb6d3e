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
 '183c7829-8537-439c-9a90-1a762766c089': {30:'T02',60:'T03',120:'T04'},
 '141908ce-a550-47c6-b19a-095cd3ee18e7': {7:'T06',30:'T07',60:'T08',120:'T09'},
 '92088a70-8cc0-40ef-a39d-564603df6866': {1000:'G11'},
 'f56418bc-9e5b-4291-971d-df2d70e1cba9': {1000:'P01',2000:'P02',3000:'P03',5000:'P04',10000:'P05',15000:'P06',25000:'P07'},
} as const;
type ShippingFamily = 'B01'|'B02'|'G01'|'G02'|'G03'|'G04'|'G05'|'G06'|'G07'|'G08'|'G09'|'G10'|'G12'|'A01'|'A02'|'A03'|'A04'|'T02'|'T03'|'T04'|'T06'|'T07'|'T08'|'T09'|'G11'|'P01'|'P02'|'P03'|'P04'|'P05'|'P06'|'P07';
/** Unidades fechadas podem ter o mesmo fator físico: 1 embalagem não é
 * 1 kg; 2 embalagens Porto Gel podem representar 2 kg ou 4 kg.
 * A apresentação comprovada decide o perfil, nunca o título ou o peso inferido.
 */
const EXACT_PACKAGE_PROFILES:Readonly<Record<string,{productId:string;factor:number;family:ShippingFamily}>>={
 '908ee0d8-c603-4e71-afb2-133994e89e7a':{productId:'6e757550-a9b6-4644-8164-8c802760e373',factor:2,family:'G07'},
 '7fe94e4f-a5f3-45b0-837f-b103b724ed5e':{productId:'6e757550-a9b6-4644-8164-8c802760e373',factor:2,family:'G09'},
 'c53b2af6-a106-4e71-8b2e-d51810b50ac8':{productId:'6e757550-a9b6-4644-8164-8c802760e373',factor:1,family:'G06'},
 '835c11b2-71e2-4f93-ab9a-d434dedf48a6':{productId:'6e757550-a9b6-4644-8164-8c802760e373',factor:1,family:'G10'},
 'cd0d4412-77ee-4629-b803-60f3b9df8aab':{productId:'6e757550-a9b6-4644-8164-8c802760e373',factor:1,family:'G08'},
 'd095c86c-a1b8-4675-ab1a-f8189e01d567':{productId:'788f7d5a-276c-49c8-8171-cccf7621e2fe',factor:1,family:'G04'},
 '8d3b07cf-21bf-4718-9193-9c12755495d6':{productId:'788f7d5a-276c-49c8-8171-cccf7621e2fe',factor:1,family:'G02'},
 '92b78b4a-0fad-4fbf-bae1-7bce6fd236c8':{productId:'788f7d5a-276c-49c8-8171-cccf7621e2fe',factor:1,family:'G05'},
 'c8c13269-ef16-4e46-ae94-5bb7dfad0fe7':{productId:'788f7d5a-276c-49c8-8171-cccf7621e2fe',factor:1,family:'G01'},
 '436f829d-d7a2-4c9f-96b9-cef094acc754':{productId:'788f7d5a-276c-49c8-8171-cccf7621e2fe',factor:1,family:'G03'},
 '8dd3b126-36bd-4bb2-a695-bdbfefdc8507':{productId:'92088a70-8cc0-40ef-a39d-564603df6866',factor:25000,family:'G12'},
 '99b06603-c353-4ac6-91ae-ec8a94c65600':{productId:'c4580ad6-e53a-4a36-9696-a65f2a95da00',factor:1,family:'B02'},
 'fe7a5361-d53e-44ba-a340-1ba3079a3b5b':{productId:'c4580ad6-e53a-4a36-9696-a65f2a95da00',factor:1,family:'B02'},
 'df51e803-6c4f-4937-ab89-d539e656673f':{productId:'c4580ad6-e53a-4a36-9696-a65f2a95da00',factor:22,family:'B01'},
 '7d58e96e-9ba6-462d-a27a-625d0f4de9bf':{productId:'c4580ad6-e53a-4a36-9696-a65f2a95da00',factor:22,family:'B01'},
};
export function matrixShippingFamily(evidence?:VerifiedPresentationPhysics,presentationId?:string|null):ShippingFamily|null {
  const f=evidence?.physicalPerPresentation;
  if(typeof f!=='number'||!Number.isFinite(f)||f<=0||!evidence?.productId)return null;
  const exact=presentationId?EXACT_PACKAGE_PROFILES[presentationId]:undefined;
  if(exact)return exact.productId===evidence.productId&&exact.factor===f?exact.family:null;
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
  const family=block==='B3'?matrixShippingFamily(verified,presentationId):null;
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
 const pending:[string,string][]=[
  ['fita',configuration.notes?.includes('[B3-FITA-NAO-INFORMADA]')?'Fita frágil — uso não informado no padrão':'Fita frágil — conversão de metros para rolo pendente'],
  ['tinta','Tinta preta — valor até R$ 0,03 por impressão é estimativa, não custo realizado'],
 ];
 if(configuration.notes?.includes('[B3-EMBALAGEM-NAO-INFORMADA]'))pending.push(['embalagem','Embalagem externa — material e quantidade não informados no padrão']);
 return pending.map(([code,label])=>({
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
