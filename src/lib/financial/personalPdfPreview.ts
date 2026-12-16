import {parseBankPreview,previewDelta,type BankReview} from './personalBankImport.ts';
export type PdfTextItem={str:string;x:number;y:number};
export type PdfPage=readonly PdfTextItem[];
type Line={y:number;items:PdfTextItem[];text:string};
type Fact={date:string;description:string;signed:number;page:number};
type Anchor={date:string;cents:number;facts:Fact[]};
const norm=(s:string)=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/\s+/g,' ').trim();
function lines(page:PdfPage):Line[]{
 const groups:Line[]=[];
 for(const item of [...page].filter(x=>x.str.trim()).sort((a,b)=>b.y-a.y||a.x-b.x)){
  if(!Number.isFinite(item.x)||!Number.isFinite(item.y))throw Error('Coordenada inválida no PDF.');
  const previous=groups.at(-1);
  if(previous&&Math.abs(previous.y-item.y)<=2.6)previous.items.push(item);else groups.push({y:item.y,items:[item],text:''});
 }
 return groups.map(g=>({...g,items:g.items.sort((a,b)=>a.x-b.x),text:g.items.map(i=>i.str.trim()).join(' ')}));
}
function cents(raw:string):number{
 const s=raw.trim().replace(/^R\$\s*/,'').replace(/\s/g,'');
 if(!/^[+-]?(?:\d{1,3}(?:\.\d{3})+|\d+),\d{2}$/.test(s))throw Error('Valor PDF não inequívoco: confira o documento.');
 const n=Number(s.replace(/\./g,'').replace(',',''));
 if(!Number.isSafeInteger(n)||Math.abs(n)>99999999999999)throw Error('Valor PDF fora da precisão.');
 return n;
}
const date=(s:string)=>{
 const m=s.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);if(!m)throw Error('PDF exige data completa com ano.');
 const d=m[3]+'-'+m[2]+'-'+m[1];if(!Number.isFinite(Date.parse(d))||new Date(d+'T00:00:00Z').toISOString().slice(0,10)!==d)throw Error('Data inválida no PDF.');return d;
};
function header(l:Line,labels:string[]):number[]|null{
 const positions=labels.map(label=>l.items.find(x=>norm(x.str).startsWith(label))?.x);
 if(positions.some(x=>x===undefined))return null;
 const p=positions as number[];return p.every((x,i)=>i===0||x>p[i-1]+10)?p:null;
}
function cells(l:Line,positions:number[]):string[]{
 const out=positions.map(()=>[] as string[]);
 for(const i of l.items){let k=positions.length-1;while(k>0&&i.x<positions[k]-11)k--;out[k].push(i.str.trim());}
 return out.map(x=>x.join(' ').replace(/\s+/g,' ').trim());
}
const quote=(s:string)=>'"'+s.replace(/"/g,'""')+'"';
export async function parsePersonalPdfPages(pages:readonly PdfPage[],kind:'bank'|'card',digest:(text:string)=>Promise<string>):Promise<{rows:BankReview[];opening:number|null;closing:number|null;layout:string;sourcePages:number}>{
 if(!pages.length||pages.length>30||pages.some(p=>!p.some(i=>i.str.trim())))throw Error('PDF sem camada de texto completa ou acima de 30 páginas. Use documento digital original.');
 const anchors:Anchor[]=[],facts:Fact[]=[];let recognized=0;
 for(let p=0;p<pages.length;p++){
  const ls=lines(pages[p]);const labels=kind==='bank'?['data','lancamentos','descricao','valor','saldo']:['data','descricao','valor'];
  const hi=ls.findIndex(l=>header(l,labels)!==null);
  if(hi<0){
   if(kind==='bank'&&recognized&&p===pages.length-1&&ls.some(l=>norm(l.text)==='posicao consolidada')&&!ls.some(l=>/^\d{2}\/\d{2}\/\d{4}\b/.test(l.text)))continue;
   throw Error('Layout PDF não homologado na página '+(p+1)+'. Utilize CSV/OFX original.');
  }
  if(kind==='card'&&(ls.some(l=>header(l,['data','lancamentos','descricao','valor','saldo']))||!ls.some(l=>/\bfatura\b|\bcartao\b/.test(norm(l.text)))))throw Error('Selecione uma fatura com tabela Data, Descrição, Valor e identificação de cartão.');
  if(!/r\$|brl/i.test(ls[hi].text))throw Error('Moeda BRL não identificada no cabeçalho.');
  recognized++;const pos=header(ls[hi],labels)!;let last:Fact|undefined;
  for(const l of ls.slice(hi+1)){
   const c=cells(l,pos),d=c[0],desc=kind==='bank'?[c[1],c[2]].filter(Boolean).join(' · '):c[1],v=kind==='bank'?c[3]:c[2],balance=kind==='bank'?c[4]:'';
   if(!d){
    if(!last||v||balance||!desc)throw Error('Linha de continuação não reconhecida na página '+(p+1)+'.');
    last.description+=' '+desc.replace(/^ · /,'');continue;
   }
   // A known card footer terminates the table; never parse it as a transaction.
   if(kind==='card'&&/^(total da fatura|total de lancamentos|total de compras)$/.test(norm(d))&&!desc&&v){cents(v);break;}
   const dt=date(d);
   if(kind==='bank'&&balance&&!desc&&!v){anchors.push({date:dt,cents:cents(balance),facts:[]});last=undefined;continue;}
   if(!desc||!v||balance)throw Error('Colunas de lançamento ambíguas na página '+(p+1)+'.');
   const amount=cents(v);if(!amount)throw Error('Lançamento com valor zero no PDF.');
   // Bank signs represent cash direction; card printed positive is purchase.
   last={date:dt,description:desc,signed:kind==='card'?-amount:amount,page:p+1};
   if(kind==='bank'){const a=anchors.at(-1);if(!a||a.date!==dt)throw Error('Data sem saldo diário correspondente.');a.facts.push(last);}
   facts.push(last);
  }
 }
 if(!recognized||!facts.length||facts.length>300)throw Error('PDF deve conter de 1 a 300 lançamentos reconhecidos.');
 let opening:number|null=null,closing:number|null=null;
 if(kind==='bank'){
  if(anchors.length<2||anchors.at(-1)!.facts.length)throw Error('Extrato sem saldo inicial verificável.');
  for(let i=0;i<anchors.length-1;i++){const a=anchors[i],b=anchors[i+1];if(a.date<=b.date||a.cents-a.facts.reduce((s,f)=>s+f.signed,0)!==b.cents)throw Error('Saldos diários não conciliam: nenhum lançamento será disponibilizado.');}
  opening=anchors.at(-1)!.cents;closing=anchors[0].cents;
 }
 const csv=['id;data;descricao;valor'];
 for(const f of facts){const id=await digest(JSON.stringify([kind,f.date,norm(f.description),f.signed]));if(!/^[a-f0-9]{64}$/.test(id))throw Error('Identidade PDF inválida.');csv.push([quote('pdf:'+id),f.date,quote(f.description),(f.signed/100).toFixed(2)].join(';'));}
 const rows=parseBankPreview(csv.join('\n'),'csv').rows;
 if(kind==='bank'&&opening!+previewDelta(rows)!==closing)throw Error('Total do extrato diverge.');
 return {rows,opening,closing,layout:kind==='bank'?'Itaú — saldos diários':'Fatura — data completa, descrição e valor BRL (positivo = compra)',sourcePages:recognized};
}
