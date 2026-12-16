// Keep the legacy company route and all existing operational deep links.
export const FINANCE_BUSINESS_PATH = "/financeiro";
export const FINANCE_CENTRAL_PATH = "/financeiro?central=1";
export function financialGlobalDestination(path:string):string {
 return path===FINANCE_BUSINESS_PATH ? FINANCE_CENTRAL_PATH : path;
}
export function isFinancialCentral(search:string):boolean {
 return new URLSearchParams(search).get("central")==="1";
}

export const FINANCE_MANAGEMENT_PATH = "/financeiro?gestao=1";
const financialContextIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export type FinancialContextKind = 'personal'|'family';
export function financialContextPath(kind: FinancialContextKind, id: string):string {
  if (!financialContextIdPattern.test(id)) throw Error('Identificador do contexto inválido.');
  return `/financeiro?tipo=${kind}&contexto=${encodeURIComponent(id)}`;
}
export function readFinancialContextRoute(search:string):{kind:FinancialContextKind;id:string}|null {
  const params=new URLSearchParams(search);
  const kind=params.get('tipo'),id=params.get('contexto');
  return (kind==='personal'||kind==='family')&&id!==null&&financialContextIdPattern.test(id) ? {kind,id} : null;
}
