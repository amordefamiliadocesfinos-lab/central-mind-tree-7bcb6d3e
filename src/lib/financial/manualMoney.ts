// Monetary boundary for new manual obligations and settlements; no legacy rounding.
export function moneyCents(value:number|string):number|null{
 if(typeof value!=='number'&&typeof value!=='string')return null;
 const raw=String(value).trim().replace(',','.');
 if(!/^\d+(?:\.\d{1,2})?$/.test(raw))return null;
 const [whole,fraction='']=raw.split('.');
 const cents=Number(whole)*100+Number(fraction.padEnd(2,'0'));
 return Number.isSafeInteger(cents)&&cents>=0&&cents/100===Number(raw)?cents:null;
}
// Postgres numeric readback may serialize exact cents with trailing zeroes
// (15.6100000000000000). Strip ONLY insignificant fractional zeroes.
// Preserve the strict manual input boundary and reject fractional cents.
export function storedMoneyCents(value:unknown):number|null{
 if(typeof value!=='number'&&typeof value!=='string')return null;
 const raw=String(value).trim().replace(',','.');
 const m=/^(\d+)(?:\.(\d+))?$/.exec(raw);
 if(!m)return null;
 const fraction=m[2]??'';
 if(fraction.slice(2).replace(/0/g,''))return null;
 return moneyCents(m[1]+'.'+fraction.slice(0,2).padEnd(2,'0'));
}
export function remainingCents(value:number|string,paid:number|string):number|null{
 const principal=moneyCents(value),settled=moneyCents(paid);
 return principal===null||settled===null||settled>principal?null:principal-settled;
}
export function requirePositiveMoney(value:number|string):number{
 const cents=moneyCents(value);
 if(cents===null||cents===0)throw new Error('Informe um valor positivo em centavos exatos, sem arredondar registros históricos.');
 return cents;
}
export function validateManualPayment(value:number|string,principal:number|string,paid:number|string){
 const payment=requirePositiveMoney(value);
 const remaining=remainingCents(principal,paid);
 if(remaining===null)throw new Error('Saldo histórico fracionado ou inconsistente. Confira a integridade financeira antes de dar baixa.');
 if(payment>remaining)throw new Error('A baixa não pode superar o saldo de '+(remaining/100).toFixed(2)+'.');
 return {amount:payment/100,fullyPaid:payment===remaining};
}

export function balanceAdjustment(current:number|string,target:number|string){
 const signed=(value:number|string)=>{
  const raw=String(value).trim(),negative=raw.startsWith('-');
  const amount=moneyCents(negative?raw.slice(1):raw);
  if(amount===null)throw Error('Saldo fracionado ou inválido. Confira a integridade financeira; não arredonde o histórico.');
  return negative?-amount:amount;
 };
 const before=signed(current),after=signed(target),delta=after-before;
 if(!Number.isSafeInteger(delta))throw Error('Diferença fora da precisão suportada.');
 return {type:delta>=0?'receber' as const:'pagar' as const,value:Math.abs(delta)/100,target:after/100};
}

