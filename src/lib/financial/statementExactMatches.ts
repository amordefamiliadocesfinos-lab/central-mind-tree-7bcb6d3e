import {moneyCents} from './manualMoney.ts';
type Candidate={id:string;entryId:string;mode:'entry'|'movement';date:string;value:string;accountId:string|null;eligible:boolean;description:string};
type Row={id:string;status:string;date:string;value:number;candidates?:Candidate[]};
const amount=(v:string|number)=>moneyCents(String(v).replace(/(\.\d*?)0+$/,'$1').replace(/\.$/,''));
function exact(row:Row,accountId:string){
 return (row.candidates??[]).filter(c=>c.mode==='movement'&&c.accountId===accountId&&c.date===row.date&&amount(row.value)!==null&&amount(c.value)===amount(row.value));
}
// Candidates already filtered by direction by the importer. Only one exact
// movement, one destination per batch; never automatically settle obligations.
export function suggestExactMovements(rows:readonly Row[],accountId:string):Map<string,Candidate>{
 const matches=new Map<string,Candidate[]>();
 const destinations=new Map<string,Set<string>>();
 for(const row of rows){
  if(row.status!=='duplicada')continue;
  const candidates=exact(row,accountId);matches.set(row.id,candidates);
  for(const c of candidates){
   if(!destinations.has(c.entryId))destinations.set(c.entryId,new Set());
   destinations.get(c.entryId)!.add(row.id);
  }
 }
 const result=new Map<string,Candidate>();
 for(const [id,candidates] of matches){
  if(candidates.length!==1)continue;
  const c=candidates[0];
  if(c.eligible&&destinations.get(c.entryId)?.size===1)result.set(id,c);
 }
 return result;
}
export function isTransferDescription(description:string){
 return /\btransfer[eê]ncia\b/i.test(description);
}
// PIX counterparties are not evidence of a supplier. Avoid fuzzy history
// suggestions for unidentified transfers; the user can classify a new fact.
export function needsTransferReview(description:string){
 return isTransferDescription(description)||/\bpix\s+(?:enviado|recebido)\b/i.test(description);
}

// Same duplicate predicate as the transactional bank writer (0060):
// an obligation larger than the bank row is a possible partial settlement,
// not evidence that the bank fact already exists.
export function hasExistingStatementFact(value:number,entries:readonly {value:unknown;value_paid:unknown}[],movementCount:number):boolean{
 const v=amount(value);
 if(movementCount>0)return true;
 if(v===null)return false;
 return entries.some(e=>{
  const total=amount(String(e.value)),paid=amount(String(e.value_paid??0));
  return total===v||(total!==null&&paid!==null&&total-paid===v);
 });
}
