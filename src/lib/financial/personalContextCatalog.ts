export type PersonalContext={id:string;name:string;model:'personal';policy:'standard';active:true};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// No silently dropped rows or implicit choice of a context when several are available.
export function validatePersonalContexts(rows:unknown,count:unknown):PersonalContext[]{
 if(!Array.isArray(rows)||count!==rows.length)throw Error('Catálogo pessoal incompleto.');
 const seen=new Set<string>();
 for(const row of rows){
  if(!row||typeof row.id!=='string'||!uuid.test(row.id)||typeof row.name!=='string'||!row.name.trim()||row.model!=='personal'||row.policy!=='standard'||row.active!==true||seen.has(row.id))throw Error('Contexto pessoal inválido ou fora do escopo.');
  seen.add(row.id);
 }
 return rows as PersonalContext[];
}

// A singleton authorized catalog needs no manual choice. Never guess among multiple contexts.
export function defaultPersonalContextId(contexts:readonly PersonalContext[]):string{
 return contexts.length===1?contexts[0].id:'';
}
