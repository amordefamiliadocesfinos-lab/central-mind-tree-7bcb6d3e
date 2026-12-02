import {moneyCents} from './manualMoney.ts';
export type LegacyComparisonLine={id:string;evidence:string};
type StatementLine = {id:string;date:string;description:string;type:'entrada'|'saida';value:number};
export function buildUnverifiedStatementPreview(rows:readonly StatementLine[],reason:string,limit=300,comparison?:readonly LegacyComparisonLine[]){
 // Do not imply that an extracted row is a validated bank transaction.
 // Never expose import selections, hashes or candidates through this fallback.
 return {
  ...(comparison?{comparison:comparison.slice(0,limit)}:{}),
  count:rows.length,
  reason:reason.trim()||'Conferência de duplicidade indisponível.',
  lines:rows.slice(0,limit).map(({id,date,description,type,value})=>({id,date,description,type,value})),
 };
}

type LegacyLine=StatementLine&{hash:string};
type LegacyEntryHash={id:string;import_hash:string|null};
type LegacyMovement={id:string;account_id:string|null;movement_date:string;value:string|number;entry:{type:string;lifecycle_status:string}|null};
// This is a comparison of observed records only. Missing metadata never becomes
// evidence of uniqueness, eligibility or permission to import.
export function buildLegacyStatementComparison(rows:readonly LegacyLine[],entries:readonly LegacyEntryHash[],movements:readonly LegacyMovement[],accountId:string){
 const frequency=new Map<string,number>();
 for(const r of rows)frequency.set(r.hash,(frequency.get(r.hash)||0)+1);
 return rows.map(r=>{
  const amount=moneyCents(r.value);
  const count=amount===null||amount===0?0:movements.filter(m=>m.account_id===accountId&&m.movement_date===r.date&&m.entry?.lifecycle_status==='active'&&m.entry.type===(r.type==='entrada'?'receber':'pagar')&&moneyCents(String(m.value).replace(/(\.\d*?)0+$/,'$1').replace(/\.$/,''))===amount).length;
  const matchedHash=entries.filter(e=>e.import_hash===r.hash).length;
  const evidence=!r.date||amount===null||amount===0?'Linha inválida ou valor fora de centavos':(frequency.get(r.hash)||0)>1?'Identificador repetido no arquivo — revisar':matchedHash>0?'Identificador encontrado em lançamento existente — conferir':count>0?count+' movimento(s) com mesma conta, data, direção e valor — conferir':'Sem movimento exato encontrado na leitura; não comprova ausência de duplicidade';
  return {id:r.id,evidence};
 });
}
export function movementMetadataMissing(error:unknown){
 const e=error as {code?:string;message?:string}|null;
 return !!e&&['42703','PGRST204'].includes(e.code||'')&&/\b(import_hash|import_source|import_external_id|imported_at)\b/i.test(e.message||'');
}
