import type { EconomicConfiguration } from './configuration';
import type { EconomicComponent } from './domain';

type Delivery = {channel:string|null|undefined;destination:string|null|undefined};
type Choice = Pick<EconomicConfiguration,'id'|'code'|'block'|'commercialPresentationId'|'isZeroConfirmed'>;
/** Normalize the database row once; the selection contract uses camelCase. */
export function matrixChoiceFromRow(row:{id:string;code:string;block:'B2'|'B3';commercial_presentation_id:string|null;is_zero_confirmed:boolean}):Choice {
 return {id:row.id,code:row.code,block:row.block,commercialPresentationId:row.commercial_presentation_id,isZeroConfirmed:row.is_zero_confirmed};
}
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

/** Rótulos confirmados por família de produto: um por apresentação da matriz.
 * As identidades cadastradas são reutilizadas sem replicar 166 configurações.
 * Não amplia propagações para composições ainda não validadas. */
export function matrixProductLabelCode(evidence?:VerifiedPresentationPhysics,presentationId?:string|null):string|null {
 if(!presentationId)return null;
 const family=matrixShippingFamily(evidence,presentationId);
 if(!family)return null;
 const group=family.startsWith('P')?'DUPORTO':
  family==='B01'||family==='B02'?'BISCOITOS':
  ['G01','G02','G03','G04','G05'].includes(family)?'GLUCOSE':
  ['G06','G07','G08','G09','G10'].includes(family)?'PORTOGEL':
  ['G11','G12'].includes(family)?'GLUCODRY':null;
 return group?'B2-MATRIZ-V11-ROTULO-'+group:null;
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
  if(block==='B2'){
    const exact=choices.filter(c=>c.block==='B2'&&c.commercialPresentationId===presentationId);
    const matrix=exact.filter(c=>c.isZeroConfirmed!==true&&c.code.startsWith('B2-MATRIZ-V11-'));
    if(matrix.length)return matrix.length===1?matrix[0].id:null;
    // An explicit, non-matrix setting (including confirmed zero) must not
    // be silently overridden by a family fallback.
    if(exact.length)return null;
    const labelCode=matrixProductLabelCode(verified,presentationId);
    if(!labelCode)return null;
    const label=choices.filter(c=>c.block==='B2'&&c.commercialPresentationId===null&&c.code===labelCode&&c.isZeroConfirmed!==true);
    return label.length===1?label[0].id:null;
  }
  const family=matrixShippingFamily(verified,presentationId);
  if(!family)return null;
  const candidates=choices.filter(c=>c.block===block && c.isZeroConfirmed!==true &&
    c.commercialPresentationId===null && c.code==='B3-MATRIZ-V11-'+family);
  return candidates.length===1 ? candidates[0].id : null;
}

export const FRAGILE_TAPE_PRODUCT_ID='f58c1c71-bcd6-4105-b642-59bd989783e8';
/** Only this explicitly confirmed tape identity uses roll-to-metre entry.
 * Other units and unconfirmed lengths are not inferred from product titles. */
export function hasConvertedTapeLine(lines:readonly {componentProductId:string;componentVariantId:string|null;unit?:string|null;incidence:string;quantity:number}[]):boolean {
 return lines.some(l=>l.componentProductId===FRAGILE_TAPE_PRODUCT_ID&&l.componentVariantId===null&&l.unit==='un'&&l.incidence==='I-P'&&Number.isFinite(l.quantity)&&l.quantity>0);
}
export function confirmedTapeRollLength(productId:string,unit:string,attrs:unknown):number|null {
 if(productId!==FRAGILE_TAPE_PRODUCT_ID||unit!=='un'||!attrs||typeof attrs!=='object')return null;
 const length=(attrs as Record<string,unknown>).comprimento_rolo_m;
 return typeof length==='number'&&Number.isFinite(length)&&length>0?length:null;
}
export function tapeQuantityForDisplay(rolls:string,length:number|null):string {
 if(!length||rolls.trim()==='')return rolls;
 const n=Number(rolls);
 return Number.isFinite(n)?String(Math.round(n*length*1e6)/1e6):rolls;
}
export function tapeQuantityFromDisplay(metres:string,length:number|null):string {
 if(!length||metres.trim()==='')return metres;
 const n=Number(metres);
 return Number.isFinite(n)?String(Math.round(n/length*1e12)/1e12):metres;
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

/** Identity and separate estimate policy for the V1.1 label-print pattern. */
export const PREPARATION_PRINT_ENGINE='ope-preparation-print';
export const PREPARATION_PRINT_RULE='label-impression';
export const A4_PRINT_PRODUCT_ID='e1c58323-86d6-48d9-9753-0059fc72cf68';
export const EPSON_INK_PRODUCT_ID='dc0156f5-56d2-4f8f-94b3-f433649c313e';
export type PrintPolicyRow={id:string;rule_version:string;effective_from:string;effective_to:string|null;parameters:unknown};
export type PrintReference={id:string;version:string;cents:number;effectiveFrom:string};
export function currentPrintDate(){return new Date().toLocaleDateString('sv-SE',{timeZone:'America/Sao_Paulo'});}
export function resolvePrintReference(rows:readonly PrintPolicyRow[],date:string):PrintReference|null {
 if(!/^\d{4}-\d{2}-\d{2}$/.test(date))return null;
 const matches=rows.filter(r=>r.effective_from<=date&&(!r.effective_to||r.effective_to>=date));
 if(matches.length!==1)return null;
 const row=matches[0],p=row.parameters as {centsPerPrint?:unknown}|null;
 const cents=p?.centsPerPrint;
 if(typeof cents!=='number'||!Number.isSafeInteger(cents)||cents<1||cents>100000000)return null;
 return {id:row.id,version:row.rule_version,cents,effectiveFrom:row.effective_from};
}
type PrintLine={componentProductId:string;componentVariantId:string|null;unit?:string|null;quantity:number;incidence:string};
export function hasLabelPrintPattern(lines:readonly PrintLine[]):boolean {
 const paper=lines.filter(l=>l.componentProductId===A4_PRINT_PRODUCT_ID);
 return paper.length===1&&paper[0].componentVariantId===null&&paper[0].unit==='un'&&paper[0].quantity===2&&paper[0].incidence==='I-P'&&!lines.some(l=>l.componentProductId===EPSON_INK_PRODUCT_ID);
}

/** A single projected label impression belongs to the verified B3 order profile,
 * not to a physical quantity of ink or to an individual product/presentation.
 * The separate editable policy is never an acquisition cost per litre. */
export function pendingMatrixB3Costs(configuration:Pick<EconomicConfiguration,'id'|'block'|'notes'>,hasConvertedTape=false,print?:{rate:PrintReference|null;lines:readonly PrintLine[]}):EconomicComponent[] {
 if(configuration.block!=='B3'||!configuration.notes?.includes('[B3-PARCIAL]'))return [];
 const pending:[string,string][]=[];
 if(!configuration.notes?.includes('[B3-FITA-CONVERTIDA]')||!hasConvertedTape)pending.push(['fita',configuration.notes?.includes('[B3-FITA-NAO-INFORMADA]')?'Fita frágil — uso não informado no padrão':'Fita frágil — conversão de metros para rolo pendente']);
 const rate=print?.rate&&hasLabelPrintPattern(print.lines)?print.rate:null;
 if(!rate)pending.push(['tinta','Tinta da etiqueta — referência por impressão não apurada']);
 if(configuration.notes?.includes('[B3-EMBALAGEM-NAO-INFORMADA]'))pending.push(['embalagem','Embalagem externa — material e quantidade não informados no padrão']);
 const rows:EconomicComponent[]=pending.map(([code,label])=>({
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
 if(rate)rows.push({
  id:'cfg-b3-print:'+configuration.id,economicKey:'cfg-b3-print:'+configuration.id,
  block:'B3',itemName:'Tinta da etiqueta · estimativa por impressão',
  amount:rate.cents/100,currency:'BRL',unit:'impressão',quantity:1,incidence:'I-P',
  numericNature:'ESTIMATED',knowledgeState:'KNOWN',costState:'APPLICABLE_WITH_VALUE',effect:'COST',
  sourceDomain:'Gestão de Custos',sourceEntity:'economic_rule_versions',sourceId:rate.id,
  effectiveFrom:rate.effectiveFrom,ruleVersion:rate.version,notes:'Estimativa gerencial por pedido expedido (duas folhas A4). Não é consumo em litros, custo de aquisição, baixa ou custo realizado.',
 });
 return rows;
}
