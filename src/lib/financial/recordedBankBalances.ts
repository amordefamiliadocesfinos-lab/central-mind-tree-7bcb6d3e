/** FIN-UX14.3: read-only positions from the already-authorized bank management RPC.
 * Current_balance is a recorded position, NOT reconciled or necessarily available money.
 */
export type RecordedBankBalance={id:string;name:string;current_balance:string|null};
export type BankBalanceItem={id:string;name:string;amount:number|null};
export function recordedBankBalances(rows:readonly RecordedBankBalance[],selectedId:string='all'){
 const seen=new Set<string>();
 const balances:BankBalanceItem[]=[];
 let known=0,totalCents=0;
 for(const row of rows){
  if(!row.id||seen.has(row.id))throw Error('Contas bancárias duplicadas ou sem identificação.');
  seen.add(row.id);
  const raw=row.current_balance;
  const amount=raw===null||raw.trim()===''?null:Number(raw);
  const safeAmount=amount!==null&&Number.isFinite(amount)&&Number.isSafeInteger(Math.round(amount*100))?amount:null;
  balances.push({id:row.id,name:row.name,amount:safeAmount});
  if(safeAmount!==null){totalCents+=Math.round(safeAmount*100);known++;}
 }
 if(!Number.isSafeInteger(totalCents))throw Error('Soma das posições excede a faixa monetária segura.');
 if(selectedId!=='all'&&!seen.has(selectedId))throw Error('Conta bancária selecionada não está na consulta autorizada.');
 const selected=selectedId==='all'?balances:balances.filter(a=>a.id===selectedId);
 const displayedKnown=selected.filter(a=>a.amount!==null).length;
 const displayedTotalCents=selected.reduce((sum,a)=>sum+(a.amount===null?0:Math.round(a.amount*100)),0);
 if(!Number.isSafeInteger(displayedTotalCents))throw Error('Saldo exibido fora da faixa monetária segura.');
 const maxMagnitude=Math.max(0,...selected.map(a=>Math.abs(a.amount??0)));
 return {
  balances,
  selected,
  known,
  missing:balances.length-known,
  displayedKnown,
  displayedMissing:selected.length-displayedKnown,
  displayedTotal:displayedKnown===0?null:displayedTotalCents/100,
  allTotal:known===0?null:totalCents/100,
  maxMagnitude,
  scopeLabel:selectedId==='all'?'Todas as contas':selected[0]?.name??'Conta não localizada'
 };
}
