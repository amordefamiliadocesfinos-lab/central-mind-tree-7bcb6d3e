import type { EconomicConfiguration } from './configuration';

type Delivery = {channel:string|null|undefined;destination:string|null|undefined};
type Choice = Pick<EconomicConfiguration,'id'|'code'|'block'|'commercialPresentationId'|'isZeroConfirmed'>;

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
  const prefix = block+'-MATRIZ-V11-';
  const candidates=choices.filter(c=>c.block===block && c.commercialPresentationId===presentationId
    && c.isZeroConfirmed!==true && c.code.startsWith(prefix));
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
