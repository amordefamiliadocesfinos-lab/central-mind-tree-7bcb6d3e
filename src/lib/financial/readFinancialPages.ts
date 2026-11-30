type Page<T>={data:T[]|null;count:number|null;error:unknown};
export async function readFinancialPages<T extends {id:string}>(load:(from:number,to:number)=>PromiseLike<Page<T>>,signal?:AbortSignal):Promise<T[]>{
 const size=500,rows:T[]=[],seen=new Set<string>();let expected:number|null=null;
 for(let from=0;;from+=size){
  if(signal?.aborted)throw Error('Consulta cancelada.');
  const {data,count,error}=await load(from,from+size-1);
  if(signal?.aborted)throw Error('Consulta cancelada.');
  if(error||!Array.isArray(data)||count===null||!Number.isSafeInteger(count)||count<0||(expected!==null&&expected!==count))throw Error('Leitura financeira incompleta ou alterada. Consulte novamente.');
  expected=count;
  for(const row of data){
   if(!row.id||seen.has(row.id))throw Error('Registros duplicados ou inconsistentes durante a leitura. Consulte novamente.');
   seen.add(row.id);rows.push(row);
  }
  if(rows.length===expected)return rows;
  if(data.length!==size||rows.length>expected)throw Error('Leitura financeira incompleta. Consulte novamente.');
 }
}
