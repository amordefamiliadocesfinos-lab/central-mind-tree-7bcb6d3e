import { moneyCents } from './manualMoney';

export type ShopeeIncomeReport = {
 seller:string; bankEnding:string; bankName:string; from:string; to:string;
 orders:{orderSn:string;releaseDay:string;amountCents:number}[];
};
const str=(v:unknown)=>String(v??'').trim();
export function shopeeReportDay(v:unknown):string|null {
 let s=v instanceof Date?(Number.isFinite(v.getTime())?v.toISOString().slice(0,10):''):str(v);
 const br=s.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
 if(br)s=br[3]+'-'+br[2]+'-'+br[1];
 if(!/^\d{4}-\d{2}-\d{2}$/.test(s))return null;
 const d=new Date(s+'T00:00:00Z');
 return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===s?s:null;
}
export function parseShopeeIncomeRows(summary:unknown[][],renda:unknown[][]):ShopeeIncomeReport {
 // The released-income workbook has both Order and Sku rows. Never add both.
 const info=new Map(summary.map(r=>[str(r[0]),r[1]]));
 const seller=str(info.get('Nome de usuário (Vendedor)'));
 const bankEnding=str(info.get('Conta bancária')).match(/(\d{4})$/)?.[1]||'';
 const bankName=str(info.get('Nome do Banco'));
 const from=shopeeReportDay(info.get('De')),to=shopeeReportDay(info.get('Para'));
 if(!seller||!bankEnding||!bankName||!from||!to||from>to)throw Error('O relatório não contém identificação da loja, do banco e do período.');
 const headers=['Ver','ID do pedido','Data de conclusão do pagamento','Canal de liberação','Quantia total lançada (R$)'];
 const h=renda.findIndex(r=>headers.every(v=>r.some(x=>str(x)===v)));
 if(h<0)throw Error('Use o Excel de rendimentos lançados da Shopee, com as abas Summary e Renda.');
 const indices=headers.map(v=>renda[h].findIndex(x=>str(x)===v));
 const seen=new Set<string>(),orders:ShopeeIncomeReport['orders']=[];
 for(const row of renda.slice(h+1)){
  if(!row.some(v=>str(v)))continue;
  const [kind,sn,d,channel,value]=indices.map(i=>row[i]);
  if(str(kind)==='Sku')continue;
  if(str(kind)!=='Order')throw Error('O relatório contém linhas de tipo desconhecido. Confira o arquivo oficial.');
  const orderSn=str(sn),releaseDay=shopeeReportDay(d);
  const raw=str(value),negative=raw.startsWith('-'),unsigned=moneyCents(negative?raw.slice(1):raw);
  const amountCents=unsigned===null?null:negative?-unsigned:unsigned;
  if(!/^[A-Za-z0-9_-]{6,64}$/.test(orderSn)||seen.has(orderSn)||!releaseDay||releaseDay<from||releaseDay>to||
     str(channel)!=='Carteira do vendedor'||amountCents===null)throw Error('Identidade, data, canal ou valor de pedido incompatível no relatório.');
  seen.add(orderSn);orders.push({orderSn,releaseDay,amountCents});
 }
 if(!orders.length)throw Error('Não foram encontrados pedidos liberados neste relatório.');
 return {seller,bankName,bankEnding,from,to,orders};
}
export function shopeeIncomeForDay(report:ShopeeIncomeReport,day:string){
 if(!shopeeReportDay(day)||day<report.from||day>report.to)throw Error('A data do saque precisa constar no período do relatório.');
 const orders=report.orders.filter(o=>o.releaseDay===day);
 const totalCents=orders.reduce((sum,o)=>sum+o.amountCents,0);
 if(!Number.isSafeInteger(totalCents))throw Error('Total fora da precisão suportada.');
 return {orders,totalCents};
}
