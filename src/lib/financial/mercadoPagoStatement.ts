// Native account statement (not the marketplace sales or card report).
// Monetary identity is taken only from named columns; summary is evidence, never a movement.
const SUMMARY=['INITIAL_BALANCE','CREDITS','DEBITS','FINAL_BALANCE'];
const DETAIL=['RELEASE_DATE','TRANSACTION_TYPE','REFERENCE_ID','TRANSACTION_NET_AMOUNT','PARTIAL_BALANCE'];
const header=(v:string)=>v.replace(/^\uFEFF/,'').trim().toUpperCase();
const fail=(msg:string):never=>{throw Error('Extrato Mercado Pago: '+msg);};
export type MercadoPagoRow={date:string;description:string;value:number;type:'entrada'|'saida';externalId:string};
function cents(raw:string):number{
 const s=raw.trim().replace(/^R\$\s*/,'').replace(/\u00a0/g,'');
 let normalized:string;
 if(/^[+-]?\d+(?:[.,]\d{1,2})?$/.test(s)) normalized=s.replace(',','.');
 else if(/^[+-]?\d{1,3}(?:\.\d{3})+,\d{2}$/.test(s)) normalized=s.replace(/\./g,'').replace(',','.');
 else if(/^[+-]?\d{1,3}(?:,\d{3})+\.\d{2}$/.test(s)) normalized=s.replace(/,/g,'');
 else return fail('valor monetário inválido ou ambíguo.');
 const [whole,fraction='']=normalized.replace(/^[+-]/,'').split('.');
 const value=Number(whole)*100+Number(fraction.padEnd(2,'0'));
 if(!Number.isSafeInteger(value))return fail('valor monetário fora da precisão suportada.');
 return normalized.startsWith('-')?-value:value;
}
function dateISO(raw:string):string{
 const s=raw.trim();
 const br=s.match(/^(\d{2})[/-](\d{2})[/-](\d{4})$/);
 const iso=br?br[3]+'-'+br[2]+'-'+br[1]:s;
 if(!/^\d{4}-\d{2}-\d{2}$/.test(iso))return fail('data de liberação inválida.');
 const d=new Date(iso+'T00:00:00Z');
 if(!Number.isFinite(d.getTime())||d.toISOString().slice(0,10)!==iso)return fail('data de liberação inválida.');
 return iso;
}
// Quoted CSV cells and embedded delimiters/newlines; preserve IDs as strings.
export function splitDelimited(text:string,delimiter:string):string[][]{
 const rows:string[][]=[];let row:string[]=[],cell='',quoted=false,closed=false;
 const push=()=>{row.push(cell);cell='';closed=false;};
 const line=()=>{push();rows.push(row);row=[];};
 for(let i=0;i<text.length;i++){
  const ch=text[i];
  if(quoted){if(ch==='"'){if(text[i+1]==='"'){cell+='"';i++;}else{quoted=false;closed=true;}}else cell+=ch;continue;}
  if(ch===delimiter){push();continue;}
  if(ch==='\n'||ch==='\r'){if(ch==='\r'&&text[i+1]==='\n')i++;line();continue;}
  if(closed){if(ch.trim())return fail('CSV com aspas inválidas.');continue;}
  if(ch==='"'){if(cell.trim())return fail('CSV com aspas inválidas.');cell='';quoted=true;continue;}
  cell+=ch;
 }
 if(quoted)return fail('CSV com aspas não encerradas.');
 if(row.length||cell||closed)line();
 return rows;
}
function matches(row:string[],fields:string[]):boolean{
 const h=row.map(header);return fields.every(k=>h.filter(c=>c===k).length===1);
}
function marker(row:string[]):boolean{
 const h=row.map(header);return h.includes('TRANSACTION_TYPE')||h.includes('TRANSACTION_NET_AMOUNT')||(h.includes('INITIAL_BALANCE')&&h.includes('CREDITS'));
}
export function parseMercadoPagoCells(cells:string[][]):MercadoPagoRow[]|null{
 const rows=cells.filter(row=>row.some(c=>c.trim()));
 if(!rows.some(marker))return null;
 const si=rows.findIndex(row=>matches(row,SUMMARY));
 const di=rows.findIndex(row=>matches(row,DETAIL));
 if(si!==0||di!==2||rows.filter(row=>matches(row,SUMMARY)).length!==1||rows.filter(row=>matches(row,DETAIL)).length!==1)
  return fail('estrutura de resumo e transações não reconhecida. Nenhuma linha será importada.');
 const get=(row:string[],fields:string[],key:string)=>row[fields.indexOf(key)]??'';
 const sh=rows[si].map(header),dh=rows[di].map(header),s=rows[si+1];
 const initial=cents(get(s,sh,'INITIAL_BALANCE')),credits=cents(get(s,sh,'CREDITS')),debits=cents(get(s,sh,'DEBITS')),final=cents(get(s,sh,'FINAL_BALANCE'));
 if(credits<0||initial+credits-Math.abs(debits)!==final)return fail('saldo inicial, créditos, débitos e saldo final não fecham.');
 let balance=initial,plus=0,minus=0;const result:MercadoPagoRow[]=[];
 for(const row of rows.slice(di+1)){
  const date=dateISO(get(row,dh,'RELEASE_DATE')),description=get(row,dh,'TRANSACTION_TYPE').trim(),externalId=get(row,dh,'REFERENCE_ID').trim();
  const amount=cents(get(row,dh,'TRANSACTION_NET_AMOUNT')),partial=cents(get(row,dh,'PARTIAL_BALANCE'));
  if(!description||!/^[A-Za-z0-9_-]+$/.test(externalId)||!amount)return fail('transação sem descrição, identificador ou valor válido.');
  balance+=amount;plus+=Math.max(0,amount);minus+=Math.max(0,-amount);
  if(![balance,plus,minus].every(Number.isSafeInteger)||balance!==partial)return fail('saldo parcial incompatível com o valor da transação.');
  result.push({date,description,externalId,value:Math.abs(amount)/100,type:amount>0?'entrada':'saida'});
 }
 if(plus!==credits||minus!==Math.abs(debits)||balance!==final)return fail('totais das transações não correspondem ao resumo.');
 return result;
}
export function parseMercadoPagoText(text:string,delimiter?:string):MercadoPagoRow[]|null{
 // Fail closed when recognizable report markers are present, rather than guessing indexes.
 if(!/\b(?:TRANSACTION_TYPE|TRANSACTION_NET_AMOUNT|INITIAL_BALANCE)\b/i.test(text))return null;
 for(const delim of delimiter?[delimiter]:[';','\t',',']){
  let cells:string[][];
  try{cells=splitDelimited(text.replace(/^\uFEFF/,''),delim);}catch{continue;}
  if(cells.some(row=>matches(row,DETAIL)))return parseMercadoPagoCells(cells);
 }
 return fail('colunas obrigatórias não reconhecidas. Confira o arquivo original.');
}
