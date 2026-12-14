import { strategicPosition, type PositionAccount, type PositionEntry } from './strategicPosition.ts';
import { projectCashResilience } from './cashProjection.ts';
import { readFinancialPages } from './readFinancialPages.ts';

type Scoped = {context_id:string};
export type ScopedAccount = PositionAccount & Scoped;
export type ScopedEntry = PositionEntry & Scoped & {lifecycle_status:string};
type Page<T> = {data:T[]|null;count:number|null;error:unknown};
export type ContextPositionSource = {
 authorize:(contextId:string)=>PromiseLike<boolean>;
 accounts:(contextId:string,from:number,to:number)=>PromiseLike<Page<ScopedAccount>>;
 entries:(contextId:string,from:number,to:number)=>PromiseLike<Page<ScopedEntry>>;
};
const validContext = (id:string)=>typeof id==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);

// Defense in depth: the source must enforce context at the server; never
// silently filter a mixed or incomplete result and present it as reliable.
export async function loadContextPosition(contextId:string,source:ContextPositionSource,today:string,signal?:AbortSignal){
 if(!validContext(contextId))throw Error('Contexto financeiro obrigatório.');
 if(signal?.aborted)throw Error('Consulta cancelada.');
 if(!await source.authorize(contextId))throw Error('Contexto financeiro indisponível ou não autorizado.');
 const [accounts,entries]=await Promise.all([
  readFinancialPages((from,to)=>source.accounts(contextId,from,to),signal),
  readFinancialPages((from,to)=>source.entries(contextId,from,to),signal),
 ]);
 if(signal?.aborted)throw Error('Consulta cancelada.');
 if([...accounts,...entries].some(row=>row.context_id!==contextId))throw Error('Origem financeira fora do contexto.');
 if(entries.some(row=>row.lifecycle_status!=='active'))throw Error('Obrigação fora do recorte ativo.');
 if(!await source.authorize(contextId))throw Error('Contexto financeiro indisponível ou não autorizado.');
 if(signal?.aborted)throw Error('Consulta cancelada.');
 const accountIds=new Set(accounts.map(row=>row.id));
 if(entries.some(row=>row.account_id&&!accountIds.has(row.account_id)))throw Error('Vínculo financeiro fora da leitura do contexto.');
 return {contextId,position:strategicPosition(accounts,entries,today),projection:projectCashResilience(accounts,entries,today)};
}
