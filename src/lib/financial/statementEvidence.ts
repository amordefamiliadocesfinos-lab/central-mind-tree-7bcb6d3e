import {moneyCents} from './manualMoney.ts';
export type EvidenceRow={id:string;hash:string;date:string;description:string;type:'entrada'|'saida';value:number;externalId?:string;status:string};
export type EvidenceMovement={id:string;entryId:string;date:string;description:string;type:'entrada'|'saida';value:string;accountId:string;eligible:boolean;legacyHash?:string|null;legacyDate?:string|null;legacyValue?:string|null;legacySource?:string|null;notes?:string|null};
export type EvidenceGroup={id:string;rows:EvidenceRow[];movements:EvidenceMovement[];kind:'single'|'repeated'|'composite'};
const cents=(v:string|number)=>moneyCents(String(v).replace(/(\.\d*?)0+$/,'$1').replace(/\.$/,''));
const norm=(v:string)=>v.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/\s+/g,' ');
const signed=(v:{type:'entrada'|'saida';value:string|number})=>{const c=cents(v.value);return c===null?null:(v.type==='entrada'?c:-c);};
// Legacy imports recorded evidence on the entry instead of the movement.
 // Reserve the exact movement; do not reserve unrelated instalments of the same entry.
export function legacyEvidenceState(rows:readonly Omit<EvidenceRow,'status'>[],movements:readonly EvidenceMovement[],accountId:string){
 const reserved=new Set<string>(),reviewRows=new Set<string>();
 for(const m of movements){
  if(m.accountId!==accountId||!m.eligible)continue;
  if(m.legacyHash&&m.legacySource==='extrato_arquivo'&&m.legacyDate===m.date&&cents(m.legacyValue||'')!==null&&cents(m.legacyValue||'')===cents(m.value))reserved.add(m.id);
  if(m.legacyHash&&rows.some(r=>r.hash===m.legacyHash&&r.date===m.date&&r.type===m.type&&signed(r)===signed(m)))reserved.add(m.id);
 }
 // An expressly documented reallocation can leave the hash on a cancelled
 // entry hidden by RLS. Do not claim a formal association from notes alone.
 for(const r of rows){
  if(!r.externalId||signed(r)===null)continue;
  const matches=movements.filter(m=>m.accountId===accountId&&m.eligible&&m.date===r.date&&m.type===r.type&&signed(m)===signed(r)&&
    /realoca[cç][aã]o autorizada/i.test(m.notes||'')&&/SHA256\s+[a-f0-9]{64}\b/i.test(m.notes||'')&&
    (m.notes||'').split(/\s+/).some((token,i,all)=>all[i-1]==='FITID'&&token.replace(/[;,.]$/,'')===r.externalId));
  if(matches.length){reviewRows.add(r.id);matches.forEach(m=>reserved.add(m.id));}
 }
 return {reserved,reviewRows};
}
const key=(v:{date:string;type:'entrada'|'saida';value:string|number})=>v.date+'|'+v.type+'|'+cents(v.value);
export function validEvidenceGroup(rows:readonly EvidenceRow[],movements:readonly EvidenceMovement[],accountId:string):boolean{
 if(!rows.length||!movements.length||rows.length>300||movements.length>300||new Set(rows.map(r=>r.hash)).size!==rows.length||new Set(movements.map(m=>m.id)).size!==movements.length)return false;
 if(rows.some(r=>!['nova','duplicada'].includes(r.status)||!r.hash||r.date!==rows[0].date||signed(r)===null)||movements.some(m=>!m.eligible||m.accountId!==accountId||m.date!==rows[0].date||signed(m)===null))return false;
 if(rows.length>1&&(rows.length!==movements.length||rows.some(r=>key(r)!==key(rows[0])||!r.externalId)||new Set(rows.map(r=>r.externalId)).size!==rows.length||movements.some(m=>key(m)!==key(rows[0]))))return false;
 return rows.reduce((n,r)=>n+signed(r)!,0)===movements.reduce((n,m)=>n+signed(m)!,0);
}
// Proposals are documentary suggestions, never writes. Equal-valued rows are
// matched as a set, not by inventing a one-to-one ordering.
export function proposeEvidenceGroups(rows:readonly EvidenceRow[],movements:readonly EvidenceMovement[],accountId:string):EvidenceGroup[]{
 const pending=rows.filter(r=>['nova','duplicada'].includes(r.status)&&signed(r)!==null);
 const available=movements.filter(m=>m.accountId===accountId&&m.eligible&&signed(m)!==null);
 const usedR=new Set<string>(),usedM=new Set<string>();const groups:EvidenceGroup[]=[];
 const add=(rs:EvidenceRow[],ms:EvidenceMovement[],kind:EvidenceGroup['kind'])=>{
  if(!validEvidenceGroup(rs,ms,accountId))return;
  groups.push({id:rs.map(r=>r.hash).sort().join(':'),rows:rs,movements:ms,kind});
  rs.forEach(r=>usedR.add(r.id));ms.forEach(m=>usedM.add(m.id));
 };
 for(const k of new Set(pending.map(key))){
  const rs=pending.filter(r=>key(r)===k),ms=available.filter(m=>key(m)===k);
  if(rs.length===1&&ms.length===1)add(rs,ms,'single');
  else if(rs.length>1&&rs.length===ms.length&&new Set(rs.map(r=>norm(r.description))).size===1&&new Set(ms.map(m=>norm(m.description))).size===1)add(rs,ms,'repeated');
 }
 for(const d of new Set(pending.map(r=>r.date))){
  const rs=pending.filter(r=>r.date===d&&!usedR.has(r.id));
  const ms=available.filter(m=>m.date===d&&!usedM.has(m.id));
  if(rs.length===1&&ms.length>1)add(rs,ms,'composite');
 }
 return groups;
}
export function buildEvidencePayload(groups:readonly EvidenceGroup[],accountId:string){
 const hashes=groups.flatMap(g=>g.rows.map(r=>r.hash)),ids=groups.flatMap(g=>g.movements.map(m=>m.id));
 if(!groups.length||hashes.length>300||ids.length>300||new Set(hashes).size!==hashes.length||new Set(ids).size!==ids.length||groups.some(g=>!validEvidenceGroup(g.rows,g.movements,accountId)))throw Error('Confira os grupos: documento ou movimento repetido, conta/data ou valor incompatível.');
 return groups.map(g=>({bank_rows:g.rows.map(r=>({hash:r.hash,movement_date:r.date,type:r.type==='entrada'?'receber':'pagar',description:r.description,value:r.value.toFixed(2),external_id:r.externalId||null})),movement_ids:g.movements.map(m=>m.id)}));
}
