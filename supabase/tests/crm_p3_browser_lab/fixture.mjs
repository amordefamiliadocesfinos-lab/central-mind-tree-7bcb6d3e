import {reviewPrivateOcr} from './contract.mjs';
import {rasterize,createWorker} from './adapter.mjs';
const encode=s=>new TextEncoder().encode(s);
const concat=chunks=>{const out=new Uint8Array(chunks.reduce((n,b)=>n+b.length,0));let i=0;for(const b of chunks){out.set(b,i);i+=b.length}return out};
async function image(mime,variant='document'){
 const c=document.createElement('canvas');c.width=1200;c.height=450;const ctx=c.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,c.width,c.height);ctx.font='48px sans-serif';ctx.fillStyle='black';
 if(variant==='low_contrast')ctx.fillStyle='#d8d8d8';
 if(variant==='payment_summary'){c.height=640;ctx.fillStyle='white';ctx.fillRect(0,0,c.width,c.height);ctx.font='48px sans-serif';ctx.fillStyle='black';['Resumo de pagamento','Valor do pagamento','R$ 123,45','Data e hora','03/12/2026 09:30:00'].forEach((s,i)=>ctx.fillText(s,50,75+i*110));}
 else if(variant==='observed_card'){c.height=760;ctx.fillStyle='white';ctx.fillRect(0,0,c.width,c.height);ctx.font='48px sans-serif';ctx.fillStyle='black';['Resumo do pagamento','Pagamento 1x R$ 123,45 (R$ 123,45)','Titular do cartão [omitido]','Cartão [omitido]','ID de cobrança [omitido]','Data de pagamento 10/11/2026 10:30'].forEach((s,i)=>ctx.fillText(s,50,75+i*110));}
 else if(variant==='card_preamble'){c.height=1420;ctx.fillStyle='white';ctx.fillRect(0,0,c.width,c.height);ctx.font='48px sans-serif';ctx.fillStyle='black';["Loja Exemplo","Compra realizada","Pedido de teste","Canal digital","Cartao de credito","Detalhes da compra","Resumo do pagamento","Pagamento 1x R$ 123,45 (R$ 123,45)","Titular do cartão [omitido]","Cartão [omitido]","ID de cobrança [omitido]","Data de pagamento 10/11/2026 10:30"].forEach((s,i)=>ctx.fillText(s,50,75+i*110));}
 else if(variant!=='blank')['Nome fantasia: Loja Exemplo','Cidade: Itapema','Produto: Trufas','Quantidade: 30'].forEach((s,i)=>ctx.fillText(s,50,75+i*80));
 const blob=await new Promise(resolve=>c.toBlob(resolve,mime,0.95));c.width=0;c.height=0;return new Uint8Array(await blob.arrayBuffer());
}
async function scannedPdf(){
 const jpg=await image('image/jpeg');const chunks=[encode('%PDF-1.4\n')],offsets=[0];let size=chunks[0].length;
 const obj=(n,content)=>{offsets[n]=size;const data=concat([encode(n+' 0 obj\n'),content,encode('\nendobj\n')]);chunks.push(data);size+=data.length};
 obj(1,encode('<< /Type /Catalog /Pages 2 0 R >>'));
 obj(2,encode('<< /Type /Pages /Kids [3 0 R] /Count 1 >>'));
 obj(3,encode('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 225] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>'));
 obj(4,concat([encode('<< /Type /XObject /Subtype /Image /Width 1200 /Height 450 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length '+jpg.length+' >>\nstream\n'),jpg,encode('\nendstream')]));
 const commands=encode('q 600 0 0 225 0 0 cm /Im0 Do Q\n');obj(5,concat([encode('<< /Length '+commands.length+' >>\nstream\n'),commands,encode('endstream')]));
 const xref=size;chunks.push(encode('xref\n0 6\n0000000000 65535 f \n'+offsets.slice(1).map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n'));
 return concat(chunks);
}
// A real text-layer PDF, built locally without additional dependencies.
function textualPdf(pix=false,items=false){
 const chunks=[encode('%PDF-1.4\n')],offsets=[0];let size=chunks[0].length;
 const obj=(n,content)=>{offsets[n]=size;const data=concat([encode(n+' 0 obj\n'),content,encode('\nendobj\n')]);chunks.push(data);size+=data.length};
 obj(1,encode('<< /Type /Catalog /Pages 2 0 R >>'));
 obj(2,encode('<< /Type /Pages /Kids [3 0 R] /Count 1 >>'));
 obj(3,encode('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 400] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>'));
 obj(4,encode('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'));
 const tableRows=[['Produto','Quantidade','Valor unitario','Valor total'],['Embalagem A','100 un','R$ 2,50','R$ 250,00'],['Embalagem B','200','R$ 1,50','R$ 300,00']];
 const tableCommands='BT /F1 10 Tf 1 0 0 1 40 360 Tm (Pedido 123) Tj '+tableRows.flatMap((row,i)=>row.map((cell,j)=>'1 0 0 1 '+[40,220,320,440][j]+' '+(330-i*22)+' Tm ('+cell+') Tj')).join(' ')+' 1 0 0 1 40 245 Tm (Total) Tj 1 0 0 1 440 245 Tm (R$ 550,00) Tj ET\n';
 const numberedRows=['Pedido de venda 123','Itens do pedido de venda','Descricao do produto/servico Codigo Un. Qtd.','Valor','unitario','Valor total','1','Embalagem de exemplo longa','COD001 PCT 100,00 7,7805 778,05','2 Caixa de exemplo COD002 CX 60,00 7,7805','466,83','Numero de itens','2,00','Total do pedido','1.244,88'];
 const numberedCommands='BT /F1 10 Tf '+numberedRows.map((v,i)=>'1 0 0 1 40 '+(370-i*20)+' Tm ('+v+') Tj').join(' ')+' ET\n';
 const commands=encode(items==='numbered'?numberedCommands:items?tableCommands:pix?'BT /F1 14 Tf 40 350 Td (Comprovante BB) Tj 0 -25 Td (R$ 123,45) Tj 0 -25 Td (02/12/2026 10:00:00) Tj 0 -25 Td (Pix Enviado) Tj 0 -25 Td (Recebedor) Tj 0 -25 Td (Empresa Ficticia) Tj 0 -25 Td (CNPJ) Tj 0 -25 Td (00.000.000/0001-00) Tj 0 -25 Td (Conta) Tj 0 -25 Td (000000000) Tj ET\n':'BT /F1 14 Tf 40 350 Td (Pedido 123) Tj 0 -25 Td (Produto: Trufas) Tj 0 -25 Td (Quantidade: 1000 un) Tj 0 -25 Td (Valor total: R$ 850,00) Tj ET\n');
 obj(5,concat([encode('<< /Length '+commands.length+' >>\nstream\n'),commands,encode('endstream')]));
 const xref=size;chunks.push(encode('xref\n0 6\n0000000000 65535 f \n'+offsets.slice(1).map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n'));
 return concat(chunks);
}
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
window.runSyntheticOcr=async(mime,variant='document')=>{
 const bytes=mime==='application/pdf'?await scannedPdf():await image(mime,variant);
 const ports={authorize:async()=>true,readPrivate:async()=>({bytes,mime}),rasterize,createWorker};
 const result=await reviewPrivateOcr({assetId:id(1),contactId:id(2),conversationId:id(3),confirmed:true},{labOnly:true,enabled:true},ports);
 return {hints:result.hints,pages:result.pages,partial:result.partial,source:result.source,imageQuality:result.imageQuality,documentKind:result.documentKind,textPages:result.textPages,bytesCleared:bytes.every(n=>n===0)};
};
window.syntheticTablePdf=()=>Array.from(textualPdf(false,'numbered'));
window.runSyntheticTextPdf=async(pix=false,items=false)=>{
 const bytes=textualPdf(pix,items);let workerCalls=0,authorizations=0;
 const result=await reviewPrivateOcr({assetId:id(1),contactId:id(2),conversationId:id(3),confirmed:true},{labOnly:true,enabled:true},{
  authorize:async()=>{authorizations++;return true},readPrivate:async()=>({bytes,mime:'application/pdf'}),rasterize,
  createWorker:async()=>{workerCalls++;throw Error('Text PDF must not initialize OCR')}
 });
 return {workerCalls,authorizations,result,bytesCleared:bytes.every(n=>n===0)};
};
window.rejectOversize=async()=>{
 const bytes=await image('image/png');new DataView(bytes.buffer).setUint32(16,100000);
 try{await rasterize(bytes,'image/png',{bytes:5242880},new AbortController().signal);return false}catch{return true}
};
window.labReady=true;

export {scannedPdf,image};
