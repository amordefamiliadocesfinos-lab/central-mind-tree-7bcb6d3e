/** Format a decimal ratio (0.25 = 25%), not a percentage-point input. */
export function formatEconomicRatio(ratio: number, minimumFractionDigits = 0): string {
  return new Intl.NumberFormat('pt-BR', {
    style: 'percent',
    minimumFractionDigits,
    maximumFractionDigits: 2,
  }).format(ratio);
}
