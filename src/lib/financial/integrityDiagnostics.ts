// FIN E1.4–E1.6: exact decimal diagnostics, never a financial writer.
export interface IntegrityEntry {
  id: string; type: string; description: string | null; order_id: string | null;
  value: string; value_paid: string | null; lifecycle_status: string | null;
  is_conciliated: boolean | null;
  import_source?: string | null;
  purchase_order_id?: string | null;
}
export interface IntegrityMovement { id: string; entry_id: string; account_id: string | null; value: string; movement_date?: string | null; notes?: string | null }
export interface IntegrityAccount { id: string; name: string; initial_balance: string; current_balance: string; balance_opening_date?: string | null }
export interface IntegrityPurchase { id:string; internal_purchase_number:string|null }
export interface IntegrityOrder { id: string; order_number: string | null; total_value: string | null; status?: string | null; deleted_at?: string | null }

// PostgreSQL numeric::text is read as a string. No conversion through JS Number.
type Decimal = { units: bigint; scale: number };
const pow10 = (n: number) => 10n ** BigInt(n);
function decimal(value: string | null): Decimal {
  if (value === null) return { units: 0n, scale: 0 };
  if (typeof value !== 'string' || !/^-?\d+(\.\d+)?$/.test(value)) throw new Error('Valor decimal não verificável.');
  const [whole, frac = ''] = value.replace(/^-/, '').split('.');
  return { units: BigInt(whole + frac) * (value.startsWith('-') ? -1n : 1n), scale: frac.length };
}
const zero = decimal('0');
function add(a: Decimal, b: Decimal): Decimal {
  const scale = Math.max(a.scale, b.scale);
  return { units: a.units * pow10(scale - a.scale) + b.units * pow10(scale - b.scale), scale };
}
function sub(a: Decimal, b: Decimal): Decimal { return add(a, { ...b, units: -b.units }); }
function cents(a: Decimal): bigint {
  if (a.scale <= 2) return a.units * pow10(2 - a.scale);
  const divisor = pow10(a.scale - 2);
  const abs = a.units < 0n ? -a.units : a.units;
  const rounded = (abs + divisor / 2n) / divisor;
  return a.units < 0n ? -rounded : rounded;
}
function fractional(a: Decimal): boolean {
  return a.scale > 2 && a.units % pow10(a.scale - 2) !== 0n;
}
function raw(a: Decimal): string {
  const digits = (a.units < 0n ? -a.units : a.units).toString().padStart(a.scale + 1, '0');
  return (a.units < 0n ? '-' : '') + (a.scale ? digits.slice(0, -a.scale) + '.' + digits.slice(-a.scale) : digits);
}
function money(a: Decimal): string { return raw({ units: cents(a), scale: 2 }); }
export function analyzeFinancialIntegrity(entries: IntegrityEntry[], movements: IntegrityMovement[], accounts: IntegrityAccount[], orders: IntegrityOrder[], purchases: IntegrityPurchase[] = []) {
  const entryMap = new Map(entries.map(e => [e.id, e]));
  const accountMap = new Map(accounts.map(a => [a.id, a]));
  const orderMap = new Map(orders.map(o => [o.id, o]));
  const purchaseMap = new Map(purchases.map(p => [p.id, p]));
  const sums = new Map<string, Decimal>();
  const accountSums = new Map<string, Decimal>();
  const counts = new Map<string, number>();
  const movementRows = new Map<string, IntegrityMovement[]>();
  const fractionalMovements = new Set<string>();
  let unknownMovementLinks = 0;
  const unknownMovements: IntegrityMovement[] = [];
  for (const m of movements) {
    const v = decimal(m.value);
    const e = entryMap.get(m.entry_id);
    sums.set(m.entry_id, add(sums.get(m.entry_id) || zero, v));
    counts.set(m.entry_id, (counts.get(m.entry_id) || 0) + 1);
    const list=movementRows.get(m.entry_id)??[];list.push(m);movementRows.set(m.entry_id,list);
    if (fractional(v)) fractionalMovements.add(m.entry_id);
    if (!e || !m.account_id || !accountMap.has(m.account_id) || !['pagar', 'receber'].includes(e.type)) {
      unknownMovementLinks++;
      unknownMovements.push(m);
      continue;
    }
    const signed = e.type === 'receber' ? v : sub(zero, v);
    // Historical facts remain in obligation totals, but an opening snapshot already includes earlier cash movements.
    const cutoff=accountMap.get(m.account_id)?.balance_opening_date;
    if (!cutoff || !m.movement_date || m.movement_date >= cutoff) {
      accountSums.set(m.account_id, add(accountSums.get(m.account_id) || zero, signed));
    }
  }
  const entryFindings = entries.map(e => {
    const due = decimal(e.value), paid = decimal(e.value_paid), sum = sums.get(e.id) || zero;
    const residual = sub(due, paid);
    const order = e.order_id ? orderMap.get(e.order_id) : undefined;
    const purchase = e.purchase_order_id ? purchaseMap.get(e.purchase_order_id) : undefined;
    // Compare sale principal only; payable logistics may legitimately differ from order total.
    const orderDifference = e.type === 'receber' && order?.total_value != null && cents(due) !== cents(decimal(order.total_value));
    const fractionalValue = fractional(due) || fractional(paid) || fractionalMovements.has(e.id);
    const subcentOpen = e.lifecycle_status === 'active' && paid.units > 0n && residual.units > 0n && add(residual, decimal('-0.01')).units < 0n;
    const paidMismatch = sub(paid, sum).units !== 0n;
    const above = paid.units >= 0n && residual.units < 0n;
    const materialAbove = e.lifecycle_status === 'active' && add(residual,decimal('0.01')).units <= 0n;
    const cancelledOrderWithMovement = !!order && (order.status==='cancelado'||!!order.deleted_at) && (counts.get(e.id)||0)>0;
    const trace=(movementRows.get(e.id)??[]).map(m=>({...m,accountName:m.account_id?accountMap.get(m.account_id)?.name??null:null}));
    const missingAccount=trace.filter(m=>!m.accountName).length;
    const cancelledWithMovement = e.lifecycle_status === 'cancelled' && (counts.get(e.id) || 0) > 0;
    const missingOrigin = (e.type === 'receber' && !!e.order_id && (!order || order.total_value == null)) || (!!e.purchase_order_id && !purchase);
    const economic = !!orderDifference || cents(paid) !== cents(sum) || cents(paid) > cents(due) || cancelledWithMovement || cancelledOrderWithMovement || missingOrigin;
    const flags = [
      fractionalValue && 'Precisão fracionada',
      subcentOpen && 'Saldo residual subcentavo',
      above && 'Pago acima da obrigação',
      paidMismatch && 'Valor pago ≠ soma de movimentos',
      orderDifference && 'Valor do pedido ≠ obrigação',
      cancelledWithMovement && 'Obrigação cancelada com movimento',
      cancelledOrderWithMovement && 'Pedido cancelado/excluído com movimento',
      missingAccount>0 && 'Movimento sem conta identificada',
      missingOrigin && 'Origem não visível',
      e.value_paid===null && 'Valor pago não informado',
      e.is_conciliated && 'Conciliado — revisão protegida',
    ].filter(Boolean) as string[];
    return { id: e.id, description: e.description, orderId:e.order_id, purchaseId:e.purchase_order_id, purchaseNumber:purchase?.internal_purchase_number, lifecycleStatus:e.lifecycle_status, type:e.type, orderNumber: order?.order_number, orderStatus:order?.status, importSource:e.import_source, trace, missingAccount, materialAbove, cancelledOrderWithMovement, due: e.value, paid: e.value_paid ?? null, movementSum: raw(sum), residual: raw(residual), orderTotal: order?.total_value, flags, fractionalValue, subcentOpen, above, paidMismatch, economic, requiresReview: e.is_conciliated || economic || paidMismatch || missingAccount>0 || e.value_paid===null, relevant: fractionalValue || subcentOpen || above || paidMismatch || orderDifference || cancelledWithMovement || cancelledOrderWithMovement || missingOrigin || missingAccount>0 || e.value_paid===null };
  }).filter(e => e.relevant);
  const accountFindings = accounts.map(a => {
    const expected = add(decimal(a.initial_balance), accountSums.get(a.id) || zero);
    const difference = sub(decimal(a.current_balance), expected);
    return { id: a.id, name: a.name, initial: a.initial_balance, stored: a.current_balance, expected: raw(expected), difference: raw(difference), monetaryDifference: money(difference), hasDifference: difference.units !== 0n };
  });
  return { entryFindings, accountFindings, unknownMovementLinks, unknownMovements, counts: { entries: entries.length, movements: movements.length, accounts: accounts.length, orders: orders.length } };
}

// E1.1 review only: no persistence, no effective D1 projection in the official Core.
export function previewMovementRectification(source:{
 value:string;type:string;lifecycle_status:string;is_conciliated:boolean;account_id:string|null;account_active:boolean;
},corrected:string){
 if(source.lifecycle_status!=='active'||source.is_conciliated||!source.account_id||!source.account_active||!['receber','pagar'].includes(source.type))throw Error('Movimento fora do primeiro recorte D1: obrigação ativa não conciliada e conta ativa identificada.');
 const before=decimal(source.value);
 if(before.units<=0n)throw Error('Valor original inválido.');
 const input=corrected.trim().replace(',','.');
 if(!/^\d{1,18}(\.\d{1,2})?$/.test(input))throw Error('Informe o valor correto positivo em centavos exatos.');
 const after=decimal(input);
 if(after.units<=0n)throw Error('Informe o valor correto positivo.');
 const delta=sub(after,before);
 if(delta.units===0n)throw Error('Não há diferença a retificar.');
 return {previous:raw(before),corrected:raw(after),movementDelta:raw(delta),accountDelta:raw(source.type==='receber'?delta:sub(zero,delta))};
}

export function isManualDeletionCandidate(entry:{
 lifecycle_status:string|null;value_paid:number|string|null;payment_date:string|null;is_conciliated:boolean|null;
 order_id:string|null;purchase_order_id:string|null;parent_entry_id:string|null;recurrence_series_id:string|null;
}){
 return entry.lifecycle_status==='active'&&entry.value_paid!==null&&/^(0+)(\.0+)?$/.test(String(entry.value_paid))&&entry.payment_date===null&&entry.is_conciliated===false&&entry.order_id===null&&entry.purchase_order_id===null&&entry.parent_entry_id===null&&entry.recurrence_series_id===null;
}

/** Evidence handoff for a whole obligation, not a correction decision or verified receipt. */
export function prepareIntegrityEvidence(finding:ReturnType<typeof analyzeFinancialIntegrity>['entryFindings'][number],checkedAt:string){
 const steps:string[]=[];
 if(finding.materialAbove||finding.above)steps.push('Conferir todos os comprovantes de baixa, valor da obrigação e eventual acréscimo ou duplicidade; não presumir estorno.');
 if(finding.subcentOpen||finding.fractionalValue)steps.push('Conferir o valor documental e a precisão de cada movimento; não arredondar o histórico.');
 if(finding.paidMismatch)steps.push('Conciliar o acumulado registrado com todos os movimentos e identificar a origem da diferença.');
 if(finding.missingAccount>0)steps.push('Confirmar a conta e o fato de caixa de cada movimento sem vínculo identificado.');
 if(finding.orderId||finding.purchaseId)steps.push('Conferir a origem comercial ou de compra, seus documentos, cancelamentos e vínculos.');
 if(finding.flags.includes('Conciliado — revisão protegida'))steps.push('Encaminhar à revisão competente de conciliação antes de alterar.');
 steps.push('Identificar a natureza da ocorrência e a evidência documental antes de propor qualquer alteração.');
 const lines=['P05 — CONFERÊNCIA DE EVIDÊNCIAS (NÃO EXECUTADA)','Consulta: '+checkedAt,'Obrigação: '+finding.id,'Origem: '+(finding.purchaseNumber??finding.orderNumber??'Não identificada pelo número'),'Compra ID: '+(finding.purchaseId??'—'),'Pedido ID: '+(finding.orderId??'—'),'Tipo: '+finding.type+' | Estado: '+(finding.lifecycleStatus??'Não informado'),'Valor registrado: '+finding.due,'Pago registrado: '+(finding.paid??'Não informado'),'Soma dos movimentos: '+finding.movementSum,'Diferença exata: '+finding.residual,'Ocorrências: '+finding.flags.join('; '),'Movimentos visíveis:',...finding.trace.map(m=>[m.id,m.movement_date??'Data não informada',m.accountName??'Conta não identificada',m.account_id??'Sem ID de conta',m.value].join(' | ')),'Conferências necessárias:',...steps.map((s,i)=>(i+1)+'. '+s),'Leitura da sessão, sem comprovação documental, autorização ou mudança financeira.'];
 return {steps,text:lines.join('\n')};
}
