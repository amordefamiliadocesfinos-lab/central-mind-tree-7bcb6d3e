import {moneyCents} from './manualMoney.ts';
import {needsTransferReview} from './statementExactMatches.ts';

export type BankFact={external_id:string;type:'pagar'|'receber';description:string;value:string;movement_date:string;due_date:string;category_id?:string|null};
export type BankReview={fact:BankFact;cents:number;review:'ordinary'|'transfer'|'card'};
export type FinancialFileType='csv'|'ofx'|'pdf';
export type BankPreview={fileType:FinancialFileType;rows:BankReview[];pdfEvidence?:{opening:number|null;closing:number|null;layout:string;sourcePages:number}};
const normalized=(s:string)=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
export function reviewKind(description:string):BankReview['review']{
 const s=normalized(description);
 if(/\b(?:fatura|platinum|click|cartao|pagamento\s+cartao|pagto\s+cartao)\b/.test(s))return 'card';
 if(needsTransferReview(description)||/\b(?:pix|ted|doc|transferencia|transf\.?|resgate|aplicacao)\b/.test(s))return 'transfer';
 return 'ordinary';
}
function day(raw:string):string{
 const r=raw.trim(),m=r.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
 const iso=m?m[3]+'-'+m[2]+'-'+m[1]:r;
 if(!/^\d{4}-\d{2}-\d{2}$/.test(iso))throw Error('Data inválida.');
 const t=new Date(iso+'T00:00:00Z');
 if(!Number.isFinite(t.valueOf())||t.toISOString().slice(0,10)!==iso)throw Error('Data inválida.');
 return iso;
}
function row(id:string,date:string,desc:string,raw:string):BankReview{
 id=id.trim();desc=desc.trim();raw=raw.trim();
 const negative=raw.startsWith('-'),cents=moneyCents(raw.replace(/^[+-]/,''));
 if(!id||id.length>512||!desc||desc.length>1000||cents===null||!cents||cents>99999999999999)throw Error('Linha inválida: identificador, descrição ou valor.');
 const d=day(date);
 return {cents,review:reviewKind(desc),fact:{external_id:id,type:negative?'pagar':'receber',description:desc,value:(cents/100).toFixed(2),movement_date:d,due_date:d}};
}
// Strict reviewed interchange format; quoted semicolon fields are supported.
function csvCells(text:string):string[][]{
 const rows:string[][]=[];let cells:string[]=[],value='',quoted=false,closed=false;
 const endCell=()=>{cells.push(value);value='';closed=false;};
 const endRow=()=>{endCell();if(cells.some(c=>c.trim()))rows.push(cells);cells=[];};
 for(let i=0;i<text.length;i++){const c=text[i];
  if(quoted){if(c==='"'){if(text[i+1]==='"'){value+='"';i++;}else{quoted=false;closed=true;}}else value+=c;continue;}
  if(c==='"'){if(value||closed)throw Error('Aspas inválidas no CSV.');quoted=true;}
  else if(c===';')endCell();
  else if(c==='\n'||c==='\r'){if(c==='\r'&&text[i+1]==='\n')i++;endRow();}
  else{if(closed)throw Error('Campo CSV inválido.');value+=c;}
 }
 if(quoted)throw Error('Aspas não fechadas no CSV.');endRow();return rows;
}
export function parseOfxRows(text:string):BankReview[]{
  const count=(text.match(/<STMTTRN>/gi)||[]).length;
  const blocks=text.match(/<STMTTRN>[\s\S]*?<\/STMTTRN>/gi)||[];
  if(count!==blocks.length|| (text.match(/<BANKTRANLIST\b/gi)||[]).length!==1)throw Error('OFX incompleto ou com múltiplas contas.');
  const tag=(s:string,t:string)=>s.match(new RegExp('<'+t+'>([^<\\r\\n]+)','i'))?.[1]?.trim()||'';
  const rows=blocks.map(s=>{const d=tag(s,'DTPOSTED').slice(0,8);if(!/^\d{8}$/.test(d))throw Error('Data OFX inválida.');return row('ofx:'+tag(s,'FITID'),d.slice(0,4)+'-'+d.slice(4,6)+'-'+d.slice(6,8),tag(s,'MEMO')||tag(s,'NAME'),tag(s,'TRNAMT'));});
  if(rows.some(r=>r.fact.external_id==='ofx:'))throw Error('OFX sem identificador bancário FITID.');
 return rows;
}
export function parseBankPreview(text:string,fileType:'csv'|'ofx'):BankPreview{
 let rows:BankReview[];
 if(fileType==='csv'){
  const cells=csvCells(text.replace(/^\uFEFF/,''));
  if(cells.shift()?.map(s=>normalized(s.trim())).join(';')!=='id;data;descricao;valor')throw Error('CSV requer o cabeçalho id;data;descricao;valor, com valor assinado.');
  rows=cells.map((c,i)=>{if(c.length!==4)throw Error('Colunas inválidas na linha '+(i+2));return row(c[0],c[1],c[2],c[3]);});
 }else{
  if(!/<BANKTRANLIST\b/i.test(text)||/<CCSTMTTRNRS\b/i.test(text))throw Error('Selecione um OFX bancário, não uma fatura.');
  rows=parseOfxRows(text);
 }
 if(!rows.length||rows.length>300)throw Error('O arquivo deve conter entre 1 e 300 movimentos.');
 if(new Set(rows.map(r=>r.fact.external_id)).size!==rows.length)throw Error('Identificadores repetidos: confira o documento.');
 if(!Number.isSafeInteger(rows.reduce((sum,r)=>sum+r.cents,0)))throw Error('Total fora da precisão suportada.');
 return {fileType,rows};
}
export function signedCents(raw:unknown):number{
 const s=String(raw).replace(/(\.\d*?)0+$/,'$1').replace(/\.$/,'');const negative=s.startsWith('-'),n=moneyCents(negative?s.slice(1):s);
 if(n===null)throw Error('Saldo inválido.');return negative?-n:n;
}
export function previewDelta(rows:readonly BankReview[]):number{
 const n=rows.reduce((sum,r)=>sum+(r.fact.type==='receber'?r.cents:-r.cents),0);
 if(!Number.isSafeInteger(n))throw Error('Total fora da precisão suportada.');return n;
}
export function validateImportReceipt(raw:unknown,context:string,account:string,expected:number){
 const r=raw as {contract?:string;context_id?:string;account_id?:string;kind?:string;count?:number;new_count?:number;balance_after?:unknown;rows?:{entry_id?:string;movement_id?:string;hash?:string;replayed?:boolean}[]};
 if(!r||r.contract!=='fin-mc-new-facts-v1'||r.context_id!==context||r.account_id!==account||r.kind!=='bank'||r.count!==expected||!Number.isInteger(r.new_count)||r.new_count!<0||r.new_count!>expected||!Array.isArray(r.rows)||r.rows.length!==expected||r.rows.some(x=>!x.entry_id||!x.movement_id||!x.hash||typeof x.replayed!=='boolean')||r.rows.filter(x=>!x.replayed).length!==r.new_count)throw Error('Recibo inválido: confira o banco antes de repetir.');
 return {newCount:r.new_count!,balance:signedCents(r.balance_after)};
}
