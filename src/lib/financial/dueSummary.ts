// E6.11: keep the existing due-date summary contract; not realized cash or profit.
type Profile={is_active:boolean;access_model:string|null;role:string|null};
export function canReadFinancialSummary(profile:Profile|null|undefined){
 return Boolean(profile?.is_active&&profile.access_model==='legacy'&&(profile.role??'').trim().toLocaleUpperCase('pt-BR')!=='PRODUÇÃO');
}
export function validateDuePeriod(from:string,to:string){
 const valid=(v:string)=>/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;
 if(!valid(from)||!valid(to)||from>to)throw Error('Período de vencimentos inválido.');
}
export type DueSummaryRow={id:string;type:string;value:number|string;value_paid:number|string;value_supplier_credit?:number|string|null;value_historical_settlement?:number|string|null;due_date:string};
export function summarizeDuePeriod(rows:DueSummaryRow[],from:string,to:string){
 validateDuePeriod(from,to);
 const raw=(v:number|string)=>{const s=String(v);if(!/^\d+(\.\d+)?$/.test(s))throw Error('Valor financeiro inválido.');return s;};
 const scale=rows.reduce((max,r)=>Math.max(max,(raw(r.value).split('.')[1]||'').length,(raw(r.value_paid).split('.')[1]||'').length,(raw(r.value_supplier_credit??0).split('.')[1]||'').length,(raw(r.value_historical_settlement??0).split('.')[1]||'').length),2);
 const factor=10n**BigInt(scale);
 const units=(v:number|string)=>{const [w,f='']=raw(v).split('.');return BigInt(w)*factor+BigInt(f.padEnd(scale,'0'));};
 const sums={receber_total:0n,receber_pago:0n,receber_aberto:0n,pagar_total:0n,pagar_pago:0n,pagar_aberto:0n};
 const seen=new Set<string>();let overpaid=0;let supplierCredits=0n;let historicalSettlements=0n;
 for(const r of rows){
  if(seen.has(r.id)||!r.id||!['receber','pagar'].includes(r.type)||r.due_date<from||r.due_date>to)throw Error('Obrigação incompatível com o recorte.');
  seen.add(r.id);const t=r.type as 'receber'|'pagar',v=units(r.value),p=units(r.value_paid);
  const credit=units(r.value_supplier_credit??0);
  if(credit>0n&&(t!=='pagar'||p+credit!==v))throw Error('Crédito de fornecedor inconsistente.');
  const historical=units(r.value_historical_settlement??0);
  if(historical>0n&&(t!=='pagar'||historical!==v||p!==0n||credit!==0n))throw Error('Quitação histórica inconsistente.');
  supplierCredits+=credit;historicalSettlements+=historical;
  sums[t+'_total' as keyof typeof sums]+=v;sums[t+'_pago' as keyof typeof sums]+=p;
  sums[t+'_aberto' as keyof typeof sums]+=v>p+credit+historical?v-p-credit-historical:0n;
  if(p>v)overpaid++;
 }
 const n=(v:bigint)=>{const amount=Number(v)/Number(factor);if(!Number.isFinite(amount))throw Error('Total financeiro fora da precisão suportada.');return amount;};
 return {receber_total:n(sums.receber_total),receber_pago:n(sums.receber_pago),pagar_total:n(sums.pagar_total),pagar_pago:n(sums.pagar_pago),pagar_credito_fornecedor:n(supplierCredits),pagar_quitacao_historica:n(historicalSettlements),count:seen.size,receber_aberto:n(sums.receber_aberto),pagar_aberto:n(sums.pagar_aberto),obrigacoes_pagamento_excedente:overpaid,base_temporal:'due_date',data_inicial:from,data_final:to,fonte:'financial_entries ativas visíveis à sessão',ressalva:'Pago/recebido acumulado das obrigações com vencimento no recorte; não é caixa realizado no período nem lucro. Leitura paginada não transacional.'};
}
