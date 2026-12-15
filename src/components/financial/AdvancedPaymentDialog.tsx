import {settledPrincipal,remainingPrincipal} from '@/lib/financial/supplierCredit';
import { useState, useMemo, useRef } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Card } from '@/components/ui/card';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { FinancialEntry, FinancialAccount, FinancialCategory } from '@/hooks/useFinancial';
import { formatCurrency } from '@/lib/utils';
import { Loader2, ChevronUp, Info, Calendar as CalendarIcon } from 'lucide-react';
import { format, parseISO } from 'date-fns';
import { moneyCents, remainingCents, validateManualPayment } from '@/lib/financial/manualMoney';
import { previewLegacySettlement } from '@/lib/financial/adjustedSettlementCandidate';

interface AdvancedPaymentDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  entries: FinancialEntry[];
  accounts: FinancialAccount[];
  categories: FinancialCategory[];
  isPartial: boolean;
  onConfirm: (id: string, value: number, accountId?: string, notes?: string, paymentDate?: string) => Promise<void>;
  onUpdateEntry?: (id: string, updates: Partial<FinancialEntry>) => Promise<void>;
}

interface EntryPaymentData {
  id: string;
  accountId: string;
  categoryId: string;
  interest: string;
  discount: string;
  penalty: string;
  fee: string;
  marketplaceFee: string;
  principal: string;
}

export function AdvancedPaymentDialog({ 
  open, 
  onOpenChange, 
  entries,
  accounts, 
  categories,
  isPartial,
  onConfirm,
  onUpdateEntry,
}: AdvancedPaymentDialogProps) {
  const [loading, setLoading] = useState(false);
  const busy=useRef(false);
  const [review,setReview]=useState(false);
  const [error,setError]=useState('');
  const [useGroupedPosting, setUseGroupedPosting] = useState(false);
  const [useSingleCategory, setUseSingleCategory] = useState(false);
  const [useDueDateAsPayment, setUseDueDateAsPayment] = useState(false);
  const [globalAccountId, setGlobalAccountId] = useState('');
  const [globalCategoryId, setGlobalCategoryId] = useState('');
  const [paymentDate, setPaymentDate] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [showDetails, setShowDetails] = useState(true);
  
  // Payment data for each entry
  const [entriesData, setEntriesData] = useState<EntryPaymentData[]>(() => 
    entries.map(entry => ({
      id: entry.id,
      accountId: entry.account_id || '',
      categoryId: entry.category_id || '',
      interest: '',
      discount: '',
      penalty: '',
      fee: '',
      marketplaceFee: '',
      principal: isPartial ? '' : String((remainingCents(entry.value,settledPrincipal(entry))??0)/100),
    }))
  );

  const previews=useMemo(()=>entriesData.map(data=>{
    const entry=entries.find(e=>e.id===data.id);
    try{
      if(!entry)throw Error('Obrigação indisponível.');
      const remaining=remainingCents(entry.value,settledPrincipal(entry));
      if(remaining===null)throw Error('Saldo legado fracionado ou inconsistente. Confira a integridade financeira.');
      const parts=[data.principal,data.interest,data.penalty,data.discount,data.fee,data.marketplaceFee].map(v=>moneyCents(v||'0'));
      if(parts.some(v=>v===null))throw Error('Informe valores não negativos em centavos exatos.');
      if(parts.every(v=>v===0))return {id:data.id,result:null,error:''};
      const result=previewLegacySettlement({direction:entry.type,remainingPrincipal:(BigInt(remaining)/100n).toString()+'.'+(BigInt(remaining)%100n).toString().padStart(2,'0'),principal:data.principal||'0',interest:data.interest||'0',penalty:data.penalty||'0',discount:data.discount||'0',fee:data.fee||'0',marketplaceFee:data.marketplaceFee||'0'});
      if(result.cash>BigInt(Number.MAX_SAFE_INTEGER)||moneyCents(Number(result.cash)/100)!==Number(result.cash))throw Error('Valor previsto fora da precisão monetária da interface.');
      return {id:data.id,result,error:''};
    }catch(e){return {id:data.id,result:null,error:e instanceof Error?e.message:'Cálculo indisponível.'};}
  }),[entries,entriesData]);
  const previewError=previews.find(p=>p.error)?.error;
  const hasAdjusted=previews.some(p=>p.result&&!p.result.canPostLegacy);
  const totalCents=previews.reduce((sum,p)=>sum+(p.result?.cash??0n),0n);
  const totalValue=totalCents<=BigInt(Number.MAX_SAFE_INTEGER)?Number(totalCents)/100:null;
  const canSubmit=!previewError&&!hasAdjusted&&totalValue!==null&&totalValue>0;
  const updateEntryData=(entryId:string,field:keyof EntryPaymentData,value:string)=>{
    setEntriesData(prev=>prev.map(data=>data.id===entryId?{...data,[field]:value}:data));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    
    if(busy.current||review)return;
    setError('');
    try{
      if(previewError)throw Error(previewError);
      if(hasAdjusted)throw Error('Ajustes exigem a liquidação estruturada D1. Nenhum lançamento foi gravado.');
      if(!canSubmit)throw Error('Informe ao menos uma baixa positiva válida.');
      for(const data of entriesData){
        const item=entries.find(e=>e.id===data.id);
        const preview=previews.find(p=>p.id===data.id)?.result;
        if(!item)throw Error('Obrigação indisponível.');
        if(!preview)continue;
        validateManualPayment(Number(preview.cash)/100,item.value,settledPrincipal(item));
        if(!accounts.some(a=>a.id===(useGroupedPosting?globalAccountId:data.accountId)&&a.is_active))throw new Error('Selecione contas financeiras ativas para todas as baixas.');
      }
    }catch(e){setError(e instanceof Error?e.message:'Dados inválidos.');return;}
    busy.current=true;setLoading(true);
    try {
      for (const data of entriesData) {
        const preview=previews.find(p=>p.id===data.id)?.result;
        if (preview&&preview.canPostLegacy) {
          const currentEntry = entries.find(item => item.id === data.id)!;
          const accountId = useGroupedPosting ? globalAccountId : data.accountId;
          const categoryId = useSingleCategory ? globalCategoryId : data.categoryId;
          if (!accountId) throw new Error(useGroupedPosting
            ? 'Selecione a conta financeira que será aplicada em todos os lançamentos.'
            : 'Selecione a conta financeira de cada lançamento.');
          if (categoryId && categoryId !== currentEntry.category_id && onUpdateEntry) {
            await onUpdateEntry(data.id, { category_id: categoryId });
          }
          const effectiveDate = useDueDateAsPayment ? currentEntry.due_date : paymentDate;
          await onConfirm(data.id, Number(preview.cash)/100, accountId, 'Baixa avançada sem ajustes', effectiveDate);
        }
      }
      onOpenChange(false);
    } catch(e){
      setReview(true);setError((e instanceof Error?e.message:'Baixa não confirmada.')+' Confira os registros antes de repetir; parte do lote pode ter sido gravada.');
    } finally {
      busy.current=false;setLoading(false);
    }
  };

  const entry = entries[0];
  if (!entry) return null;

  const isReceivable = entry.type === 'receber';
  const remaining = remainingPrincipal(entry);

  return (
    <Dialog open={open} onOpenChange={next=>{if(!busy.current)onOpenChange(next);}}>
      <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Baixa de lançamentos</DialogTitle>
          <p className="text-sm text-muted-foreground">
            Inclua as informações necessárias para a baixa dos lançamentos.
          </p>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-6">
          {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
          <p className="text-xs text-muted-foreground">Baixas sem ajustes continuam disponíveis. Para simular ajustes, o saldo legado é apenas uma referência hipotética de principal, não uma classificação do histórico. A gravação com juros, descontos, multas ou tarifas exige o D1 ativo.</p>
          {/* Toggle options */}
          <div className="flex flex-wrap gap-6">
            <div className="flex items-center gap-2">
              <Switch 
                checked={useGroupedPosting} 
                onCheckedChange={setUseGroupedPosting}
              />
              <Label className="text-sm">Aplicar a mesma conta em todos</Label>
            </div>
            <div className="flex items-center gap-2">
              <Switch 
                checked={useSingleCategory} 
                onCheckedChange={setUseSingleCategory}
              />
              <Label className="text-sm">Categoria única para todos registros</Label>
            </div>
            <div className="flex items-center gap-2">
              <Switch 
                checked={useDueDateAsPayment} 
                onCheckedChange={setUseDueDateAsPayment}
              />
              <Label className="text-sm">Utilizar data de vencimento</Label>
            </div>
          </div>

          {/* Global fields */}
          <div className="grid grid-cols-4 gap-4">
            <div className="space-y-2">
              <Label>Destino</Label>
              <Select value={globalAccountId} onValueChange={setGlobalAccountId} disabled={!useGroupedPosting}>
                <SelectTrigger>
                  <SelectValue placeholder="-" />
                </SelectTrigger>
                <SelectContent>
                  {accounts.map((acc) => (
                    <SelectItem key={acc.id} value={acc.id}>
                      {acc.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Categoria</Label>
              <Select value={globalCategoryId} onValueChange={setGlobalCategoryId}>
                <SelectTrigger>
                  <SelectValue placeholder="Selecione..." />
                </SelectTrigger>
                <SelectContent>
                  {categories.filter(c => c.type === entry.type || c.type === 'ambos').map((cat) => (
                    <SelectItem key={cat.id} value={cat.id}>
                      {cat.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Data do {isReceivable ? 'recebimento' : 'pagamento'}</Label>
              <div className="relative">
                <Input
                  type="date"
                  value={paymentDate}
                  onChange={(e) => setPaymentDate(e.target.value)}
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label>Total de movimentos (prévia)</Label>
              <Input
                value={previewError||totalValue===null?'Indisponível':formatCurrency(totalValue)}
                readOnly
                className="bg-muted font-medium"
              />
            </div>
          </div>

          {/* Entry description */}
          <div className="space-y-2">
            <Label>Histórico</Label>
            <Textarea
              value={entry.description || ''}
              readOnly
              className="bg-muted"
              rows={2}
            />
          </div>

          {/* Entries details */}
          <Collapsible open={showDetails} onOpenChange={setShowDetails}>
            <CollapsibleTrigger asChild>
              <Button variant="ghost" className="w-full justify-between p-0 h-auto hover:bg-transparent">
                <span className="font-medium">Lançamentos selecionados</span>
                <ChevronUp className={`h-4 w-4 transition-transform ${showDetails ? '' : 'rotate-180'}`} />
              </Button>
            </CollapsibleTrigger>
            <CollapsibleContent className="mt-4 space-y-4">
              {/* Info banner */}
              <div className="flex items-center gap-2 p-3 bg-blue-50 dark:bg-blue-950 rounded-lg text-blue-700 dark:text-blue-300">
                <Info className="h-4 w-4 flex-shrink-0" />
                <span className="text-sm">
                  Informe o principal pretendido e os ajustes. Tarifa aumenta desembolso e reduz recebimento; a prévia não grava ajustes.
                </span>
              </div>

              {entries.map((entry, index) => {
                const data = entriesData.find(d => d.id === entry.id);
                if (!data) return null;
                
                const entryRemaining = remainingCents(entry.value,settledPrincipal(entry));
                const preview=previews.find(p=>p.id===entry.id);
                
                return (
                  <Card key={entry.id} className="p-4 space-y-4">
                    {/* Entry header info */}
                    <div className="grid grid-cols-4 gap-4 text-sm">
                      <div>
                        <span className="text-muted-foreground">Cliente: </span>
                        <span className="font-medium">{entry.contact?.name || entry.description?.split(' ').slice(0, 3).join(' ')}</span>
                      </div>
                      <div>
                        <span className="text-muted-foreground">N° do documento: </span>
                        <span className="font-medium">{entry.document_number || '-'}</span>
                      </div>
                      <div>
                        <span className="text-muted-foreground">Vencimento: </span>
                        <span className="font-medium">{format(parseISO(entry.due_date), 'dd/MM/yyyy')}</span>
                      </div>
                      <div>
                        <span className="text-muted-foreground">Valor original: </span>
                        <span className="font-medium">{formatCurrency(entry.value)}</span>
                      </div>
                    </div>

                    {/* Entry fields */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
                      <div className="space-y-1">
                        <Label className="text-xs">Conta financeira</Label>
                        <Select 
                          value={data.accountId} 
                          onValueChange={(v) => updateEntryData(entry.id, 'accountId', v)}
                        >
                          <SelectTrigger className="h-9">
                            <SelectValue placeholder="Selecione" />
                          </SelectTrigger>
                          <SelectContent>
                            {accounts.map((acc) => (
                              <SelectItem key={acc.id} value={acc.id}>
                                {acc.name}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs">Categoria</Label>
                        <Select 
                          value={data.categoryId} 
                          onValueChange={(v) => updateEntryData(entry.id, 'categoryId', v)}
                        >
                          <SelectTrigger className="h-9">
                            <SelectValue placeholder="Selecione" />
                          </SelectTrigger>
                          <SelectContent>
                            {categories.filter(c => c.type === entry.type || c.type === 'ambos').map((cat) => (
                              <SelectItem key={cat.id} value={cat.id}>
                                {cat.name}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs">Juros</Label>
                        <Input
                          type="number"
                          step="0.01"
                          min="0"
                          className="h-9"
                          value={data.interest}
                          onChange={(e) => updateEntryData(entry.id, 'interest', e.target.value)}
                          placeholder="0,00"
                        />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs">Desconto</Label>
                        <Input
                          type="number"
                          step="0.01"
                          min="0"
                          className="h-9"
                          value={data.discount}
                          onChange={(e) => updateEntryData(entry.id, 'discount', e.target.value)}
                          placeholder="0,00"
                        />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs">Multa</Label>
                        <Input
                          type="number"
                          step="0.01"
                          min="0"
                          className="h-9"
                          value={data.penalty}
                          onChange={(e) => updateEntryData(entry.id, 'penalty', e.target.value)}
                          placeholder="0,00"
                        />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs">Tarifa</Label>
                        <Input
                          type="number"
                          step="0.01"
                          min="0"
                          className="h-9"
                          value={data.fee}
                          onChange={(e) => updateEntryData(entry.id, 'fee', e.target.value)}
                          placeholder="0,00"
                        />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs">Principal pretendido</Label>
                        <Input
                          type="number"
                          step="0.01"
                          min="0"
                          max={entryRemaining===null?undefined:entryRemaining/100}
                          className="h-9 font-medium"
                          value={data.principal}
                          onChange={(e) => updateEntryData(entry.id, 'principal', e.target.value)}
                          placeholder="0,00"
                        />
                      </div>
                      {entry.type==='receber'&&<div className="space-y-1"><Label className="text-xs">Taxa marketplace</Label><Input type="number" min="0" step="0.01" className="h-9" value={data.marketplaceFee} onChange={e=>updateEntryData(entry.id,'marketplaceFee',e.target.value)} placeholder="0,00"/></div>}
                    </div>
                    <p className="text-xs text-muted-foreground">Saldo legado de referência: {entryRemaining===null?'Indisponível':formatCurrency(entryRemaining/100)}.</p>
                    {preview?.error&&<p role="alert" className="text-sm text-destructive">{preview.error}</p>}
                    {preview?.result&&<div className="rounded border p-2 text-sm space-y-1">
                      <p>Principal pretendido: {formatCurrency(Number(preview.result.principal)/100)} · {entry.type==='pagar'?'Desembolso':'Recebimento'} previsto: <strong>{formatCurrency(Number(preview.result.cash)/100)}</strong></p>
                      <p>Saldo de principal hipotético após operação: {formatCurrency(Number(preview.result.remainingPrincipal)/100)}</p>
                      {!preview.result.canPostLegacy&&<p className="text-destructive">Simulação somente. Ajustes não podem ser gravados pelo escritor legado.</p>}
                    </div>}
                  </Card>
                );
              })}

              {/* Additional categorization link */}
              <button type="button" className="text-sm text-blue-600 hover:underline flex items-center gap-1">
                <span>↗</span> Categorização dos valores adicionais
              </button>
            </CollapsibleContent>
          </Collapsible>

          {/* Actions */}
          <div className="flex justify-end gap-2 pt-4 border-t">
            <Button type="button" variant="outline" disabled={loading} onClick={() => onOpenChange(false)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={loading || review || !canSubmit} className="bg-emerald-600 hover:bg-emerald-700">
              {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Baixar pagamento
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
