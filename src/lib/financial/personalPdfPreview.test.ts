import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {parsePersonalPdfPages,type PdfPage} from './personalPdfPreview.ts';
import {classifyCardRows} from './personalCardImport.ts';
const sha=async(s:string)=>createHash('sha256').update(s).digest('hex');
const row=(y:number,cols:string[],xs=[39,100,256,416,500])=>cols.flatMap((str,i)=>str?[{str,x:xs[i],y}]:[]);
const hdr=row(750,['Data','Lançamentos','Descrição','Valor (R$)','Saldo (R$)']);
const bank:PdfPage[]=[
 [...hdr,...row(720,['03/12/2026','','','','100,00']),...row(700,['03/12/2026','PIX RECEBIDO','EXEMPLO','20,00','']),...row(680,['03/12/2026','COMPRA','MERCADO','-10,00','']),...row(668,['','','CENTRAL','',''])],
 [...hdr,...row(720,['02/12/2026','','','','90,00']),...row(700,['02/12/2026','PIX RECEBIDO','OUTRO','40,00','']),...row(680,['01/12/2026','','','','50,00'])],
 [{str:'Posição consolidada',x:39,y:750},{str:'Limite disponível R$ 500,00',x:39,y:720}]
];
test('Itaú: saldo por dia, continuidade entre páginas e valores monetários exatos',async()=>{
 const p=await parsePersonalPdfPages(bank,'bank',sha);
 assert.equal(p.opening,5000);assert.equal(p.closing,10000);assert.equal(p.rows.length,3);assert.equal(p.sourcePages,2);
 assert.deepEqual(p.rows.map(r=>[r.fact.type,r.cents]),[['receber',2000],['pagar',1000],['receber',4000]]);
 assert.match(p.rows[1].fact.description,/MERCADO CENTRAL/);
 assert.deepEqual((await parsePersonalPdfPages(bank,'bank',sha)).rows,p.rows);
 assert.ok(p.rows.every(r=>/^pdf:[a-f0-9]{64}$/.test(r.fact.external_id)));
});
test('saldo divergente, página ausente e moeda ambígua não produzem prévia',async()=>{
 const broken=bank.map(p=>p.map(i=>i.str==='90,00'?{...i,str:'91,00'}:i));
 await assert.rejects(()=>parsePersonalPdfPages(broken,'bank',sha),/Saldos diários/);
 await assert.rejects(()=>parsePersonalPdfPages([bank[0],bank[2]],'bank',sha),/saldo inicial/);
 await assert.rejects(()=>parsePersonalPdfPages(bank.map(p=>p.map(i=>i.str==='Valor (R$)'?{...i,str:'Valor USD'}:i.str==='Saldo (R$)'?{...i,str:'Saldo USD'}:i)),'bank',sha),/Moeda BRL/);
});
test('fatura digital: compras separadas de créditos e pagamento',async()=>{
 const x=[40,160,420];const card=[{str:'Fatura cartão',x:40,y:780},...row(750,['Data','Descrição','Valor (R$)'],x),...row(730,['03/12/2026','MERCADO','35,70'],x),...row(710,['02/12/2026','ESTORNO','-5,00'],x),...row(690,['01/12/2026','PAGAMENTO','-30,70'],x)];
 const p=await parsePersonalPdfPages([card],'card',sha);
 const r=classifyCardRows(p.rows);
 assert.equal(r.filter(x=>x.kind==='purchase').length,1);
 assert.equal(r[0].cents,3570);assert.equal(r[0].fact.type,'pagar');
 assert.notEqual(r[1].kind,'purchase');assert.notEqual(r[2].kind,'purchase');
 await assert.rejects(()=>parsePersonalPdfPages([card.map(i=>i.str==='03/12/2026'?{...i,str:'03/12'}:i)],'card',sha),/data completa/);
});
test('PDF sem texto e layout desconhecido não liberam importação',async()=>{
 await assert.rejects(()=>parsePersonalPdfPages([[]],'bank',sha),/camada de texto/);
 await assert.rejects(()=>parsePersonalPdfPages([[{str:'Extrato',x:20,y:30}]],'bank',sha),/Layout PDF/);
});
