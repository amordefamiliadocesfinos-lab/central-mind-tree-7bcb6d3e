import { scopeBusinessQuery } from '@/lib/financial/businessContext';
import { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ResponsiveDialog } from '@/components/ui/responsive-dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import type { PurchaseOrder } from '@/hooks/usePurchases';
import { parseDecimalInput } from '@/lib/decimal';
import {
  buildPurchaseFinancialInstallments,
  getPurchaseCommercialTotal,
  validatePurchaseFinancialInstallments,
  type PurchaseFinancialConditionPreset,
  type PurchaseFinancialInstallment,
} from '@/lib/purchases/purchaseFinancialCondition';
import { formatCurrency } from '@/lib/utils';
import { importedPurchaseCandidates, possibleImportedPurchaseCandidates, type ImportedCardPurchase } from '@/lib/financial/cardPurchaseLink';

interface PurchaseFinancialConditionDialogProps {
  order: PurchaseOrder | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onValidated: (installments: PurchaseFinancialInstallment[]) => void;
  sourceInstallments?: PurchaseFinancialInstallment[];
  submitting?: boolean;
}

interface DraftInstallment {
  id: string;
  value: string;
  due_date: string;
  linkedEntryId?: string;
}

function toDraft(installments: PurchaseFinancialInstallment[]): DraftInstallment[] {
  return installments.map(installment => ({
    id: crypto.randomUUID(),
    value: String(installment.value).replace('.', ','),
    due_date: installment.due_date,
  }));
}

function parseMoney(value: string) {
  return parseDecimalInput(value, { min: 0, maxDecimals: 2, locale: 'pt-BR' })?.number ?? 0;
}

export function PurchaseFinancialConditionDialog({
  order,
  open,
  onOpenChange,
  onValidated,
  sourceInstallments,
  submitting = false,
}: PurchaseFinancialConditionDialogProps) {
  const [preset, setPreset] = useState<PurchaseFinancialConditionPreset>('avista');
  const [paymentMethod, setPaymentMethod] = useState<'other' | 'cartao'>('other');
  const [cardAccountId, setCardAccountId] = useState('');
  const [cardAccounts, setCardAccounts] = useState<Array<{id: string; name: string}>>([]);
  const [rows, setRows] = useState<DraftInstallment[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [linkedReady, setLinkedReady] = useState<string | null>(null);
  const [linkedError, setLinkedError] = useState<string | null>(null);
  const [cardFacts, setCardFacts] = useState<ImportedCardPurchase[]>([]);
  const [checkedKey, setCheckedKey] = useState('');
  const [checking, setChecking] = useState(false);
  const [cardLookupError, setCardLookupError] = useState<string | null>(null);
  const [cardChoices, setCardChoices] = useState<Record<string,string>>({});
  const cardKey = JSON.stringify([order?.id,cardAccountId,rows.map(row=>[row.id,parseMoney(row.value),row.due_date])]);
  const total = useMemo(() => order ? getPurchaseCommercialTotal(order) : 0, [order]);
  const hasLinked = rows.some(row=>!!row.linkedEntryId);
  const lastLinkedIndex = rows.reduce((last,row,index)=>row.linkedEntryId?index:last,-1);
  const linkedTotal = rows.reduce((sum,row)=>sum+(row.linkedEntryId?parseMoney(row.value):0),0);
  const ready = !!order && linkedReady===order.id && !linkedError;

  useEffect(() => {
    let live=true;
    setLinkedReady(null);
    setLinkedError(null);
    setRows([]);
    setError(null);
    if (!open || !order) return;
    const purchaseId=order.id;
    setPreset(sourceInstallments ? 'personalizado' : 'avista');
    setPaymentMethod('other');
    setCardAccountId('');
    void (async()=>{
      try {
        const [cards,linked]=await Promise.all([
          scopeBusinessQuery(supabase.from('financial_accounts').select('id,name')).eq('type','cartao').eq('is_active',true),
          scopeBusinessQuery((supabase as any).from('financial_entries').select('id,type,lifecycle_status,purchase_installment_number,account_id,payment_method,value:value::text,due_date,order_id',{count:'exact'})).eq('purchase_order_id',purchaseId).order('purchase_installment_number'),
        ]);
        if(cards.error||linked.error||linked.count!==(linked.data||[]).length)throw new Error('Não foi possível conferir as obrigações já vinculadas.');
        if(!live)return;
        setCardAccounts(cards.data??[]);
        const entries=linked.data||[];
        const draft=toDraft(sourceInstallments ?? buildPurchaseFinancialInstallments('avista', getPurchaseCommercialTotal(order)));
        if(!entries.length){setRows(draft);setLinkedReady(purchaseId);return;}
        const card=entries[0].account_id;
        const numbers=entries.map((e:any)=>e.purchase_installment_number);
        if(!card||!(cards.data??[]).some(a=>a.id===card)||new Set(numbers).size!==entries.length||
          entries.some((e:any)=>e.type!=='pagar'||e.lifecycle_status!=='active'||e.order_id||e.account_id!==card||
          (e.payment_method!=null&&e.payment_method!=='cartao')||!Number.isInteger(e.purchase_installment_number)||e.purchase_installment_number<1||e.purchase_installment_number>120||!(Number(e.value)>0)||!e.due_date))
          throw new Error('As parcelas vinculadas possuem condições diferentes ou inválidas. Confira no Financeiro antes de complementar.');
        const maxNumber=Math.max(...numbers);
        const remainingCents=Math.round(getPurchaseCommercialTotal(order)*100)-entries.reduce((sum:number,e:any)=>sum+Math.round(Number(e.value)*100),0);
        if(remainingCents<0)throw new Error('As obrigações existentes excedem o total da compra.');
        let next:DraftInstallment[];
        if(sourceInstallments){
          if(maxNumber>draft.length||entries.some((e:any)=>Math.round(parseMoney(draft[e.purchase_installment_number-1].value)*100)!==Math.round(Number(e.value)*100)))
            throw new Error('As parcelas da NF-e não coincidem com as já vinculadas ao cartão. Complete o faturamento manualmente, preservando os registros.');
          next=draft;
        }else{
          next=Array.from({length:maxNumber},()=>({id:crypto.randomUUID(),value:'',due_date:''}));
        }
        for(const e of entries)next[e.purchase_installment_number-1]={id:crypto.randomUUID(),value:String(e.value).replace('.',','),due_date:e.due_date,linkedEntryId:e.id};
        if(!sourceInstallments&&remainingCents>0){
          const gaps=next.filter(row=>!row.linkedEntryId);
          if(gaps.length===1)gaps[0].value=String(remainingCents/100).replace('.',',');
          if(!gaps.length)next.push({id:crypto.randomUUID(),value:String(remainingCents/100).replace('.',','),due_date:''});
        }
        setPreset('personalizado');
        setPaymentMethod('cartao');
        setCardAccountId(card);
        setRows(next);
        setLinkedReady(purchaseId);
      }catch(e){if(live)setLinkedError(e instanceof Error?e.message:'Conferência das obrigações indisponível.');}
    })();
    return()=>{live=false;};
  }, [open, order, sourceInstallments]);

  useEffect(() => {
    let live = true;
    setCheckedKey('');
    setCardFacts([]);
    setCardChoices({});
    setCardLookupError(null);
    if (!open || !ready || paymentMethod !== 'cartao' || !cardAccountId || !rows.length || rows.some(row => parseMoney(row.value) <= 0 || !row.due_date)) {
      setChecking(false);
      return;
    }
    setChecking(true);
    void (async () => {
      try {
        const values = [...new Set(rows.filter(row=>!row.linkedEntryId).map(row => parseMoney(row.value)))];
        const facts: ImportedCardPurchase[] = [];
        for(let i=0;i<values.length;i+=40) {
          const {data,error,count} = await scopeBusinessQuery((supabase as any).from('financial_entries')
            .select('id,description,account_id,value:value::text,due_date,import_transaction_date,import_hash,import_source,purchase_order_id,order_id,value_paid:value_paid::text,payment_date,is_conciliated,type,lifecycle_status',{count:'exact'}))
            .eq('account_id',cardAccountId).eq('type','pagar').eq('lifecycle_status','active')
            .eq('import_source','extrato_cartao').not('import_hash','is',null)
            .is('purchase_order_id',null).is('order_id',null).in('value',values.slice(i,i+40));
          if(error||count!==(data||[]).length) throw new Error('Não foi possível conferir as despesas já importadas do cartão.');
          facts.push(...(data||[]));
        }
        if(live){setCardFacts(facts);setCheckedKey(cardKey);}
      }catch(e){if(live)setCardLookupError(e instanceof Error?e.message:'Conferência do cartão indisponível.');}
      finally{if(live)setChecking(false);}
    })();
    return () => { live=false; };
  },[open,ready,paymentMethod,cardAccountId,cardKey,rows]);

  const candidatesFor = (row: DraftInstallment) => importedPurchaseCandidates(cardFacts,cardAccountId,parseMoney(row.value),row.due_date);
  const possibleFor = (row: DraftInstallment) => possibleImportedPurchaseCandidates(cardFacts,cardAccountId,parseMoney(row.value),row.due_date);

  const applyPreset = (nextPreset: PurchaseFinancialConditionPreset) => {
    setPreset(nextPreset);
    setError(null);
    if (nextPreset !== 'personalizado') {
      setRows(toDraft(buildPurchaseFinancialInstallments(nextPreset, total)));
    }
  };

  const addInstallment = () => {
    setPreset('personalizado');
    setError(null);
    setRows(current => [...current, {
      id: crypto.randomUUID(),
      value: '',
      due_date: '',
    }]);
  };

  const removeInstallment = (id: string) => {
    setPreset('personalizado');
    setError(null);
    setRows(current => current.filter(row => row.id !== id));
  };

  const updateInstallment = (id: string, patch: Partial<Omit<DraftInstallment, 'id'>>) => {
    setPreset('personalizado');
    setError(null);
    setRows(current => current.map(row => row.id === id ? { ...row, ...patch } : row));
  };

  const handleValidate = () => {
    if (submitting || !ready) return;
    const installments = rows.map((row, index) => ({
      installment_number: index + 1,
      value: parseMoney(row.value),
      due_date: row.due_date,
    }));
    const validation = validatePurchaseFinancialInstallments(total, installments);
    if (!validation.valid) {
      setError(validation.message);
      return;
    }
    if (paymentMethod === 'cartao' && !cardAccountId) {
      setError('Selecione o cartão utilizado na compra.');
      return;
    }
    if(paymentMethod==='cartao'){
      if(checking||checkedKey!==cardKey||cardLookupError){setError('Conclua a conferência das despesas importadas antes de faturar.');return;}
      const selected:string[]=[];
      for(const row of rows){
        if(row.linkedEntryId){selected.push(row.linkedEntryId);continue;}
        const candidates=candidatesFor(row);
        const choice=cardChoices[row.id];
        if(possibleFor(row).length && (!choice || choice!=='__distinct__'&&!candidates.some(e=>e.id===choice))){
          setError('Selecione a despesa existente ou confirme uma parcela distinta em cada correspondência.');return;
        }
        if(choice && choice!=='__distinct__')selected.push(choice);
      }
      if(new Set(selected).size!==selected.length){setError('Uma despesa importada não pode representar duas parcelas.');return;}
    }
    setError(null);
    onValidated(validation.installments.map((item,index) => {
      if(paymentMethod!=='cartao')return item;
      const choice=rows[index].linkedEntryId||cardChoices[rows[index].id];
      return { ...item, payment_method: 'cartao', account_id: cardAccountId,
        ...(choice==='__distinct__'?{distinct_card_purchase:true}:choice?{existing_entry_id:choice}:{}) };
    }));
  };

  const enteredTotal = rows.reduce((sum, row) => sum + parseMoney(row.value), 0);
  const totalsMatch = Math.round(enteredTotal * 100) === Math.round(total * 100);

  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={onOpenChange}
      title={`Registrar faturamento · ${order?.internal_purchase_number ?? 'Compra'}`}
      className="sm:max-w-2xl"
      footer={(
        <div className="flex w-full flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="text-sm">
            <p>Total comercial: <strong>{formatCurrency(total)}</strong></p>
            <p className={totalsMatch ? 'text-muted-foreground' : 'text-destructive'}>
              Soma das parcelas: {formatCurrency(enteredTotal)}
            </p>
          </div>
          <Button onClick={handleValidate} disabled={!ready || submitting || (paymentMethod==='cartao' && (checking || checkedKey!==cardKey || !!cardLookupError))}>{submitting?'Registrando…':checking?'Conferindo cartão…':'Registrar faturamento'}</Button>
        </div>
      )}
    >
      <div className="space-y-5">
        {linkedError ? <p role="alert" className="text-sm text-destructive">{linkedError}</p> : !ready ? <p className="text-sm text-muted-foreground">Conferindo parcelas vinculadas à compra…</p> : null}
        {hasLinked && <div className="rounded-md border p-3 text-sm space-y-1">
          <p className="font-medium">Parcelas já vinculadas: {formatCurrency(linkedTotal)}</p>
          <p>Valor a complementar: {formatCurrency(Math.max(0,total-linkedTotal))}</p>
          <p className="text-xs text-muted-foreground">Os registros existentes serão preservados. Informe apenas as condições confirmadas das parcelas restantes.</p>
        </div>}
        <div className="space-y-2">
          <Label>Forma de pagamento</Label>
          <Select disabled={!ready || hasLinked || submitting} value={paymentMethod} onValueChange={value => { setPaymentMethod(value as 'other' | 'cartao'); setError(null); }}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="other">Outras condições (contas a pagar)</SelectItem>
              <SelectItem value="cartao">Cartão de crédito</SelectItem>
            </SelectContent>
          </Select>
          {paymentMethod === 'cartao' && (
            <div className="space-y-2 rounded-md border p-3">
              <Label>Cartão utilizado</Label>
              <Select disabled={!ready || hasLinked || submitting} value={cardAccountId} onValueChange={setCardAccountId}>
                <SelectTrigger><SelectValue placeholder="Selecione um cartão cadastrado no Financeiro" /></SelectTrigger>
                <SelectContent>
                  {cardAccounts.map(account => <SelectItem key={account.id} value={account.id}>{account.name}</SelectItem>)}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">O valor será vinculado ao cartão selecionado; a quitação da fatura permanece no Financeiro.</p>
              {!cardAccounts.length && <p className="text-xs text-amber-700">Nenhum cartão ativo disponível. Cadastre ou ative uma conta do tipo cartão no Financeiro.</p>}
            </div>
          )}
        </div>
        {!sourceInstallments && !hasLinked && <div className="space-y-2">
          <Label>Condição</Label>
          <Select value={preset} onValueChange={value => applyPreset(value as PurchaseFinancialConditionPreset)}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="avista">À vista</SelectItem>
              <SelectItem value="30dias">30 dias</SelectItem>
              <SelectItem value="personalizado">Personalizado</SelectItem>
            </SelectContent>
          </Select>
        </div>}

        <div className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold">Parcelas</h3>
              <p className="text-xs text-muted-foreground">{sourceInstallments ? 'Valores e quantidade de parcelas da NF-e preservados. Para cartão, informe os vencimentos efetivos das faturas.' : 'A soma deve ser igual ao total comercial da compra.'}</p>
            </div>
            <Button type="button" variant="outline" size="sm" onClick={addInstallment} disabled={!ready || !!sourceInstallments || submitting}>
              <Plus className="mr-1 h-4 w-4" />Adicionar parcela
            </Button>
          </div>

          {rows.map((row, index) => (
            <div key={row.id} className="grid gap-3 rounded-md border p-3 sm:grid-cols-[80px_1fr_1fr_auto] sm:items-end">
              <div className="space-y-2">
                <Label>{row.linkedEntryId ? 'Vinculada' : 'Parcela'}</Label>
                <Input value={index + 1} disabled />
              </div>
              <div className="space-y-2">
                <Label>Valor</Label>
                <Input
                  inputMode="decimal"
                  disabled={!ready || !!row.linkedEntryId || !!sourceInstallments || submitting}
                  value={row.value}
                  onChange={event => updateInstallment(row.id, { value: event.target.value })}
                  placeholder="0,00"
                />
              </div>
              <div className="space-y-2">
                <Label>Vencimento</Label>
                <Input
                  type="date"
                  disabled={!ready || !!row.linkedEntryId || submitting || (!!sourceInstallments && paymentMethod!=='cartao')}
                  value={row.due_date}
                  onChange={event => updateInstallment(row.id, { due_date: event.target.value })}
                />
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                disabled={!ready || index<=lastLinkedIndex || !!sourceInstallments || submitting || rows.length === 1}
                onClick={() => removeInstallment(row.id)}
                aria-label={`Remover parcela ${index + 1}`}
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
          ))}
        </div>

        {paymentMethod==='cartao' && cardAccountId && (
          <div className="rounded-md border p-3 space-y-2">
            <h3 className="text-sm font-semibold">Conferir compras já importadas do cartão</h3>
            {checking?<p className="text-xs text-muted-foreground">Consultando despesas existentes...</p>:
              cardLookupError?<p role="alert" className="text-sm text-destructive">{cardLookupError} Altere ou selecione novamente o cartão para consultar.</p>:
              checkedKey===cardKey && (rows.some(row=>!row.linkedEntryId&&possibleFor(row).length>0)?rows.map((row,index)=>{
                if(row.linkedEntryId)return null;
                const candidates=candidatesFor(row);
                const possible=possibleFor(row);
                if(!possible.length)return null;
                return <div key={row.id} className="space-y-1 border-t pt-2">
                  <Label>Parcela {index+1} · {formatCurrency(parseMoney(row.value))} · {row.due_date}</Label>
                  <Select value={cardChoices[row.id]||''} onValueChange={value=>{setCardChoices(prev=>({...prev,[row.id]:value}));setError(null);}}>
                    <SelectTrigger><SelectValue placeholder="Selecione a despesa existente ou confirme nova"/></SelectTrigger>
                    <SelectContent>
                      {candidates.map(e=><SelectItem key={e.id} value={e.id}>{e.description} · origem {e.import_transaction_date??'não informada'} · vence {e.due_date} · {Number(e.value_paid)>0?'com baixa':'em aberto'}</SelectItem>)}
                      <SelectItem value="__distinct__">Confirmar nova parcela distinta</SelectItem>
                    </SelectContent>
                  </Select>
                  {possible.filter(e=>!candidates.some(c=>c.id===e.id)).map(e=><p key={e.id} className="text-xs text-amber-700">{e.description} · vence {e.due_date} · pagamento já registrado. Se for esta compra, use o vencimento original para preservar a baixa.</p>)}
                  <p className="text-xs text-muted-foreground">Compare descrição, data e comprovante. Vincular preserva a despesa original e seus pagamentos; não cria outra.</p>
                </div>;
              }):<p className="text-xs text-muted-foreground">Nenhuma despesa importada candidata encontrada para estas parcelas.</p>)}
          </div>
        )}
        {error && <p className="text-sm font-medium text-destructive">{error}</p>}
        <p className="text-xs text-muted-foreground">
          Esta etapa registra o faturamento e cria ou vincula a obrigação financeira existente. Não registra pagamento e não altera estoque.
        </p>
      </div>
    </ResponsiveDialog>
  );
}
