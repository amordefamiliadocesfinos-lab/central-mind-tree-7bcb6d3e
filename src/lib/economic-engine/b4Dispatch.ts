export const DISPATCH_CATEGORY_NAME = 'Deslocamento para expedição';

type Amount = number | string | null;
export type DispatchEntry = {id:string; order_id:string|null; value:Amount; value_paid:Amount};
export type DispatchMovement = {id:string; entry_id:string; value:Amount; movement_date:string};
export type DispatchAllocation = {id:string; financial_entry_id:string; order_id:string|null; allocated_value:Amount};
export type DispatchAttribution = {id:string; financial_entry_id:string};

export function dispatchEligibility(destination: string|null|undefined) {
  if (destination === 'retirada_fabrica') return 'pickup';
  if (destination === 'entrega_propria' || destination === 'academia_ponto_logistico') return 'candidate';
  if (['transportadora','correios','marketplace_logistica','uber_entrega'].includes(destination ?? '')) return 'verify';
  return 'unknown';
}

export const DISPATCH_MODES = ['company_dropoff','carrier_pickup','unknown'] as const;
export type DispatchMode = typeof DISPATCH_MODES[number];
export const DISPATCH_MODE_LABELS: Record<DispatchMode,string> = {
  company_dropoff:'Empresa leva ao ponto de coleta',
  carrier_pickup:'Transportadora coleta na fábrica',
  unknown:'Modalidade a confirmar',
};
export function isDispatchMode(value: unknown): value is DispatchMode {
  return typeof value==='string' && DISPATCH_MODES.includes(value as DispatchMode);
}

// A rota padrão é previsão para pedidos abertos, jamais prova de viagem ou de custo.
// A modalidade específica é independente do frete e prevalece sobre o cadastro da conta.
export function resolveDispatchApplicability(input:{
  destination?:string|null; orderMode?:unknown; accountMode?:unknown;
  accountActive?:boolean; operationalStatus?:string|null; orderStatus?:string|null;
}):{eligibility:ReturnType<typeof dispatchEligibility>|'no_company_trip';source:'order_mode'|'order_destination'|'account_default'|'unresolved';mode:DispatchMode|null} {
  const {destination,orderMode,accountMode,accountActive,operationalStatus,orderStatus}=input;
  if (orderStatus==='cancelado'||operationalStatus==='cancelled')
    return {eligibility:'unknown',source:'unresolved',mode:null};
  const fromMode=(mode:DispatchMode,source:'order_mode'|'account_default') => ({
    eligibility:mode==='company_dropoff'?'candidate' as const:mode==='carrier_pickup'?'no_company_trip' as const:'unknown' as const,
    source,mode,
  });
  if (destination==='retirada_fabrica') return {eligibility:'pickup',source:'order_destination',mode:null};
  if (isDispatchMode(orderMode)) return fromMode(orderMode,'order_mode');
  if (destination) return {eligibility:dispatchEligibility(destination),source:'order_destination',mode:null};
  if (accountActive===true && ['todo','preparing'].includes(operationalStatus??'') && isDispatchMode(accountMode))
    return fromMode(accountMode,'account_default');
  return {eligibility:'unknown',source:'unresolved',mode:null};
}

export function financialMonth(date: string|null|undefined): {start:string;end:string}|null {
  if (!date || !/^\d{4}-(0[1-9]|1[0-2])-\d\d(?:$|T)/.test(date)) return null;
  const year = Number(date.slice(0,4)), month = Number(date.slice(5,7));
  if (year < 1 || year >= 9999) return null;
  return {start: date.slice(0,7)+'-01', end: month === 12 ? String(year+1).padStart(4,'0')+'-01-01' : date.slice(0,5)+String(month+1).padStart(2,'0')+'-01'};
}

function cents(amount: Amount) {
  if (amount === null || !/^\d+(?:\.\d{1,2})?$/.test(String(amount))) return null;
  const value = Math.round(Number(amount)*100);
  return Number.isSafeInteger(value) ? value : null;
}

function unique(rows: {id:string}[]) {
  return rows.every(r => Boolean(r.id)) && new Set(rows.map(r=>r.id)).size === rows.length;
}

function sumCents(rows: {id:string;value:Amount}[]) {
  let total=0;
  if (!unique(rows)) return null;
  for (const row of rows) {
    const c=cents(row.value);
    if (c===null || !Number.isSafeInteger(total+c)) return null;
    total+=c;
  }
  return total;
}

export function dispatchPeriodPaid(movements: DispatchMovement[], period: {start:string;end:string}) {
  if (!movements.length || !unique(movements) || movements.some(m=>!m.entry_id || m.movement_date<period.start || m.movement_date>=period.end)) return null;
  const amount=sumCents(movements);
  return amount===null?null:amount/100;
}

// Date is useful for the cash period, never for creating an order link.
export function attributedDispatchPaid(orderId:string, entries:DispatchEntry[], movements:DispatchMovement[], links:DispatchAllocation[], attributions:DispatchAttribution[]) {
  const facts: {entryId:string; cents:number; evidenceIds:string[]; paidDates:string[]}[]=[];
  if (!unique(entries)) return {amount:null,facts,pending:true};
  let pending=false;
  for (const entry of entries) {
    const obligation=cents(entry.value), paid=cents(entry.value_paid);
    const cash=movements.filter(m=>m.entry_id===entry.id);
    const matchingLinks=links.filter(l=>l.financial_entry_id===entry.id);
    const matchingAttributions=attributions.filter(l=>l.financial_entry_id===entry.id);
    const matching=matchingLinks;
    if (!obligation || paid!==obligation || !cash.length || sumCents(cash)!==paid ||
        cash.some(m=>!financialMonth(m.movement_date)) || matchingAttributions.length>0) {
      pending=true; continue;
    }
    const paidDates=[...new Set(cash.map(m=>m.movement_date))].sort();
    if (!matching.length) {
      if (entry.order_id===orderId) facts.push({entryId:entry.id,cents:paid,evidenceIds:cash.map(m=>m.id),paidDates});
      else pending=true;
      continue;
    }
    const amounts=matching.map(l=>cents(l.allocated_value));
    const allocated=amounts.reduce<number>((s,n)=>s+(n??0),0);
    const targets=matching.map(l=>l.order_id);
    if (!unique(matching) || targets.some(id=>!id) || new Set(targets).size!==targets.length ||
        amounts.some(n=>n===null||n<=0) || !Number.isSafeInteger(allocated) || allocated>paid ||
        (entry.order_id!==null && (targets.length!==1 || targets[0]!==entry.order_id || allocated!==paid))) {
      pending=true; continue;
    }
    const index=targets.indexOf(orderId);
    if (index>=0) facts.push({entryId:entry.id,cents:amounts[index]!,evidenceIds:[matching[index].id,...cash.map(m=>m.id)],paidDates});
    else pending=true;
  }
  const total=facts.reduce((s,f)=>s+f.cents,0);
  if (!Number.isSafeInteger(total)) return {amount:null,facts:[],pending:true};
  return {amount:facts.length?total/100:null,facts,pending};
}
