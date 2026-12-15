// Keep the legacy company route and all existing operational deep links.
export const FINANCE_BUSINESS_PATH = "/financeiro";
export const FINANCE_CENTRAL_PATH = "/financeiro?central=1";
export function financialGlobalDestination(path:string):string {
 return path===FINANCE_BUSINESS_PATH ? FINANCE_CENTRAL_PATH : path;
}
export function isFinancialCentral(search:string):boolean {
 return new URLSearchParams(search).get("central")==="1";
}
