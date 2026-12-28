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
