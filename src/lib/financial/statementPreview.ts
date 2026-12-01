type StatementLine = {id:string;date:string;description:string;type:'entrada'|'saida';value:number};
export function buildUnverifiedStatementPreview(rows:readonly StatementLine[],reason:string,limit=300){
 // Do not imply that an extracted row is a validated bank transaction.
 // Never expose import selections, hashes or candidates through this fallback.
 return {
  count:rows.length,
  reason:reason.trim()||'Conferência de duplicidade indisponível.',
  lines:rows.slice(0,limit).map(({id,date,description,type,value})=>({id,date,description,type,value})),
 };
}
