/** FIN-UX14.2 — presentation-only analysis of actual business bank movements.
 * Do not confuse movement amounts with bank balance or reconciled availability. */
export const UNCATEGORIZED_BANK_MOVEMENT='__fin_ux14_2_no_category__';
export type BankMovementType='all'|'receber'|'pagar';
export type BankMovementRow={
 id:string; account_id:string|null; movement_date:string; value:number|string|null;
 entry:{id:string;type:'receber'|'pagar';category_id:string|null;category:{id:string;name:string}|null}|null;
};
export type BankMovementFilters={accountId:string;type:BankMovementType;categoryIds:readonly string[]};
export type BankMovementCategory={id:string;name:string;entradas:number;saidas:number;total:number};
export const bankMovementMoney=(v:unknown):number=>{
 if((typeof v!=='number'&&typeof v!=='string')||String(v).trim()==='')throw Error('Movimentação sem valor válido: análise indisponível.');
 const amount=Number(v);
 if(!Number.isFinite(amount)||amount<0)throw Error('Movimentação com valor inválido: análise indisponível.');
 return amount;
};
const categoryFor=(row:BankMovementRow)=>{
 const id=row.entry?.category_id??UNCATEGORIZED_BANK_MOVEMENT;
 const name=id===UNCATEGORIZED_BANK_MOVEMENT?'Sem categoria':row.entry?.category?.name?.trim()||'Categoria não identificada';
 return {id,name};
};
export function bankMovementAnalysis(rows:readonly BankMovementRow[],bankIds:readonly string[],filters:BankMovementFilters){
 const bankSet=new Set(bankIds);
 const candidate:BankMovementRow[]=[];
 for(const r of rows){
  if(!r.id||!r.entry||!['receber','pagar'].includes(r.entry.type)||!r.movement_date||!r.account_id)throw Error('Movimentação sem vínculo íntegro: análise indisponível.');
  bankMovementMoney(r.value);
  if(!bankSet.has(r.account_id))continue; // exclude cashboxes and credit-card accounts
  if(filters.accountId!=='all'&&r.account_id!==filters.accountId)continue;
  if(filters.type!=='all'&&r.entry.type!==filters.type)continue;
  candidate.push(r);
 }
 const optionsMap=new Map<string,string>();
 for(const row of candidate){const category=categoryFor(row);optionsMap.set(category.id,category.name);}
 const categoryOptions=[...optionsMap.entries()].map(([id,name])=>({id,name})).sort((a,b)=>a.name.localeCompare(b.name,'pt-BR'));
 const selected=new Set(filters.categoryIds);
 const filtered=candidate.filter(row=>selected.size===0||selected.has(categoryFor(row).id));
 const groups=new Map<string,BankMovementCategory>();
 let entradas=0,saidas=0;
 for(const row of filtered){
  const category=categoryFor(row),amount=bankMovementMoney(row.value);
  const entry=groups.get(category.id)??{id:category.id,name:category.name,entradas:0,saidas:0,total:0};
  if(row.entry!.type==='receber'){entry.entradas+=amount;entradas+=amount;} else {entry.saidas+=amount;saidas+=amount;}
  entry.total+=amount;
  groups.set(category.id,entry);
 }
 const ordered=[...groups.values()].sort((a,b)=>b.total-a.total||a.name.localeCompare(b.name,'pt-BR'));
 const top=ordered.slice(0,5);
 if(ordered.length>5){
  const other=ordered.slice(5).reduce((acc,v)=>({id:'__other__',name:'Outras categorias',entradas:acc.entradas+v.entradas,saidas:acc.saidas+v.saidas,total:acc.total+v.total}),
   {id:'__other__',name:'Outras categorias',entradas:0,saidas:0,total:0});
  top.push(other);
 }
 return {categories:top,categoryOptions,entradas,saidas,total:entradas+saidas,movementCount:filtered.length,distinctCategories:ordered.length};
}
