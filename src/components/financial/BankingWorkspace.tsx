import { useEffect, useState } from 'react';
import { ArrowRightLeft, CreditCard, Landmark, ListFilter, Upload, Wallet } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import type { FinancialAccount, FinancialCategory } from '@/hooks/useFinancial';
import { bankingDestination, bankingView, cashPosition, type BankingView } from '@/lib/financial/bankingWorkspace';
import { formatCurrency } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { BankAccountsManagement } from './BankAccountsManagement';
import { CreditCardsManagement } from './CreditCardsManagement';
import { AccountsManager } from './AccountsManager';
import { FinancialPeriodPicker } from './FinancialPeriodPicker';
import { StatementImporter } from './StatementImporter';
import { FinancialIntegrityDialog } from './FinancialIntegrityDialog';

interface Props {
  accounts: FinancialAccount[];
  categories: FinancialCategory[];
  startDate?: Date;
  endDate?: Date;
  onPeriodChange: (start?: Date, end?: Date) => void;
  onSave: (account: Partial<FinancialAccount> & { name: string; type: string }) => Promise<void>;
  onChanged?: () => void;
  quickTransfer?: boolean;
  onQuickTransferConsumed: () => void;
  importRevision?: number;
}

const panels = [
  ['saldos', 'Saldos', Landmark],
  ['extrato', 'Extrato', ListFilter],
  ['cartoes', 'Cartões e faturas', CreditCard],
] as const;
const money = (value: number | null) => value == null ? '—' : formatCurrency(value);

export function BankingWorkspace({accounts, categories, startDate, endDate, onPeriodChange,
  onSave, onChanged, quickTransfer, onQuickTransferConsumed, importRevision = 0}: Props) {
  const [params, setParams] = useSearchParams();
  const view = bankingView(params);
  const [account, setAccount] = useState('all');
  const [invoice, setInvoice] = useState('');
  const [transfer, setTransfer] = useState(false);
  const [importAccount, setImportAccount] = useState<string | null>(null);
  const [integrity, setIntegrity] = useState(false);
  const [revision, setRevision] = useState(0);
  const [visited, setVisited] = useState(false);
  const position = cashPosition(accounts);
  const selection = accounts.find(a => a.is_active && a.id === account);
  const needsManager = view === 'extrato' || !!quickTransfer || transfer || !!invoice;
  // Keep the same operation guards and pending review in memory across panels.
  useEffect(() => { if (needsManager) setVisited(true); }, [needsManager]);
  const refresh = () => { setRevision(r => r + 1); onChanged?.(); };
  const open = (panel: BankingView) => {
    setParams(bankingDestination(params, panel));
    window.scrollTo(0, 0);
  };
  const statement = (id: string) => {
    setAccount(id);
    open('extrato');
  };
  const startTransfer = (id: string) => {
    setAccount(id);
    setTransfer(true);
  };
  const version = revision + importRevision;

  return <section aria-label="Caixas, bancos e cartões" className="min-w-0 space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <nav aria-label="Visões de contas" className="flex w-full min-w-0 rounded-xl border bg-card p-1 sm:w-auto">
        {panels.map(([id, label, Icon]) =>
          <button key={id} type="button" aria-pressed={view === id} onClick={() => open(id)}
            className="flex min-h-11 flex-auto items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-semibold text-muted-foreground hover:bg-muted aria-pressed:bg-blue-700 aria-pressed:text-white sm:px-4 sm:text-sm">
            <Icon className="hidden size-4 xs:block"/>{label}
          </button>)}
      </nav>
      <div className="flex flex-wrap items-center gap-2">
        <FinancialPeriodPicker startDate={startDate} endDate={endDate} onChange={onPeriodChange}/>
        {view !== 'cartoes' && <>
          {(view !== 'extrato' || selection?.type !== 'cartao') &&
            <Button variant="outline" onClick={() => startTransfer(view === 'extrato' ? account : 'all')}><ArrowRightLeft/>Transferir</Button>}
          <Button variant="outline" onClick={() => setImportAccount(view === 'extrato' ? account : '')}>
            <Upload/>{view === 'extrato' && selection?.type === 'cartao' ? 'Importar fatura' : 'Importar extrato'}
          </Button>
        </>}
      </div>
    </div>
    {view === 'saldos' && <>
      <div className="overflow-hidden rounded-2xl border bg-card">
        <div className="grid grid-cols-2 divide-x sm:grid-cols-3">
          {([['Caixas e bancos',position.total],['Bancos',position.banks],['Caixas',position.cash]] as const).map(([label, value],i)=>
            <div key={label} className={'min-w-0 p-4 '+(!i?'col-span-2 bg-blue-50 text-blue-950 dark:bg-blue-950 dark:text-white sm:col-span-1':'')}>
              <p className="text-xs font-medium">{label}</p>
              <strong className="mt-1 block break-words text-lg tabular-nums sm:text-2xl">{money(value)}</strong>
            </div>)}
        </div>
        <div className="border-t px-4 py-2 text-xs text-muted-foreground">Saldos registrados agora. O período filtra as movimentações. Limites de crédito ficam fora do caixa.</div>
      </div>
      {position.liquid.some(a => a.type === 'caixa') && <div className="divide-y rounded-xl border bg-card px-4">
        {position.liquid.filter(a => a.type === 'caixa').map(a =>
          <div key={a.id} className="flex flex-wrap items-center gap-2 py-2">
            <Wallet className="size-4 text-blue-600"/><span className="min-w-0 flex-1 break-words text-sm font-semibold">{a.name}</span>
            <strong className="text-sm tabular-nums">{money(a.current_balance)}</strong>
            <Button variant="outline" size="sm" onClick={() => statement(a.id)}>Ver extrato</Button>
          </div>)}
      </div>}
      <BankAccountsManagement inline startDate={startDate} endDate={endDate} refreshRevision={version}
        onMovements={statement} onTransfer={startTransfer} onIntegrity={() => setIntegrity(true)}/>
    </>}
    {view === 'cartoes' && <CreditCardsManagement accounts={accounts} refreshRevision={version}
      onPay={setInvoice} onImport={setImportAccount}/>}
    {(needsManager || visited) && <div id="finux14-existing-operations" hidden={view !== 'extrato'}>
      <AccountsManager accounts={accounts} onSave={onSave} onChanged={refresh} visible={view === 'extrato'}
        activeAccount={account} onAccountChange={setAccount} refreshRevision={version}
        invoiceRequest={invoice} onInvoiceConsumed={() => setInvoice('')}
        startDate={startDate} endDate={endDate} quickTransfer={quickTransfer || transfer}
        onQuickTransferConsumed={() => {setTransfer(false); onQuickTransferConsumed();}}/>
    </div>}
    {importAccount !== null && <StatementImporter open initialAccountId={importAccount}
      accounts={accounts} categories={categories} onImported={refresh}
      onOpenChange={v => {if (!v) setImportAccount(null);}}/>}
    {integrity && <FinancialIntegrityDialog open onOpenChange={setIntegrity} onChanged={refresh}/>}
  </section>;
}
