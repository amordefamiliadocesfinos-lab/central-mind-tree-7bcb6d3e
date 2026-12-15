import { scopeBusinessQuery, businessFinancialRow } from '@/lib/financial/businessContext';
import { useState, useEffect, useMemo, useRef } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Textarea } from '@/components/ui/textarea';
import { Calendar as CalendarComponent } from '@/components/ui/calendar';
import { FinancialAccount, FinancialMovement, FinancialCategory } from '@/hooks/useFinancial';
import {balanceAdjustment,requirePositiveMoney,moneyCents,remainingCents} from '@/lib/financial/manualMoney';
import {postDirectCash} from '@/lib/financial/directCashPosting';
import {MovementReviewDialog} from './MovementReviewDialog';
import {TransferReviewDialog} from './TransferReviewDialog';
import {requestProtectedOperation} from './ProtectedOperationConnection';
import {ProtectedOperationRecovery,protectedReferencePresent} from './ProtectedOperationRecovery';
import {readGr01CutMode,type Gr01CutMode} from '@/lib/financial/protectedOperationView';
import {readFinancialPages} from '@/lib/financial/readFinancialPages';
import { supabase } from '@/integrations/supabase/client';
import { formatCurrency, cn } from '@/lib/utils';
import { format, startOfDay, endOfDay, startOfWeek, endOfWeek, startOfMonth, endOfMonth, subWeeks, subMonths, parseISO } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { 
  Plus, Building2, CreditCard, Wallet, Edit, Search, Calendar,
  Printer, Download, Trash2, ArrowRightLeft, Settings2, 
  MoreVertical, Filter, ChevronDown, X, Eye, EyeOff
} from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { useIsMobile } from '@/hooks/use-mobile';
import { ContactFormDialog } from './ContactFormDialog';
import { useContacts } from '@/hooks/useContacts';
import { SALES_CHANNELS, salesChannelLabel } from '@/lib/salesChannels';

interface AccountsManagerProps {
  accounts: FinancialAccount[];
  onSave: (account: Partial<FinancialAccount> & { name: string; type: string }) => Promise<void>;
  quickTransfer?: boolean;
  onChanged?:()=>void;
  onQuickTransferConsumed?: () => void;
  startDate?: Date;
  endDate?: Date;
  onPeriodChange?: (start: Date | undefined, end: Date | undefined) => void;
}

interface MovementWithDetails {
  id: string;
  entry_id: string;
  account_id: string | null;
  value: number;
  movement_date: string;
  notes: string | null;
  created_at: string;
  entry?: {
    id: string;
    type: string;
    description: string;
    category_id: string | null;
    contact_id: string | null;
    is_conciliated: boolean;
    sales_channel?: string | null;
    marketplace_account?: string | null;
    category?: { id: string; name: string; color: string } | null;
    contact?: { id: string; name: string } | null;
  };
  account?: { id: string; name: string; type: string } | null;
}

// Normalize only insignificant decimal scale, never round historical amounts.
const invoiceDecimal=(v:unknown)=>String(v).replace(/(\.\d*?)0+$/,'$1').replace(/\.$/,'');
const accountTypeIcons: Record<string, React.ReactNode> = {
  caixa: <Wallet className="h-4 w-4" />,
  banco: <Building2 className="h-4 w-4" />,
  cartao: <CreditCard className="h-4 w-4" />,
};

const accountTypeLabels: Record<string, string> = {
  caixa: 'Caixa',
  banco: 'Banco',
  cartao: 'Cartão',
};

export function AccountsManager({ accounts, onSave, startDate, endDate, onPeriodChange, quickTransfer, onQuickTransferConsumed, onChanged }: AccountsManagerProps) {
  const [dialogOpen, setDialogOpen] = useState(false);
  const [transferDialogOpen, setTransferDialogOpen] = useState(false);
  const transferBusy=useRef(false);
  const invoiceBusy=useRef(false);
  const [transferSubmitting,setTransferSubmitting]=useState(false);
  const [transferReview,setTransferReview]=useState(false);
  const [transferReference,setTransferReference]=useState('');
  const [transferAuditOpen,setTransferAuditOpen]=useState(false);
  const [transferAuditFilter,setTransferAuditFilter]=useState('');
  const [invoiceReview,setInvoiceReview]=useState(false);
  const [protectedRevision,setProtectedRevision]=useState(0);
  const [cutMode,setCutMode]=useState<Gr01CutMode>('unknown');
  const protectedCut=cutMode==='active';
  const cutBlocked=cutMode==='paused'||cutMode==='unknown';
  const consultCut=async()=>{
    try{const {data,error}=await (supabase.rpc as any)('fin_gr01_cut_status_v1');
      const mode=readGr01CutMode(data,error,import.meta.env.VITE_FIN_PROTECTED_OPERATIONS==='true');setCutMode(mode);return mode;
    }catch{setCutMode('unknown');return 'unknown' as const;}
  };
  const refreshProtected=()=>{setProtectedRevision(n=>n+1);refreshAfterChange();};
  useEffect(() => {
    if (quickTransfer) {
      setTransferDialogOpen(true);
      onQuickTransferConsumed?.();
    }
  }, [quickTransfer]);
  const [payInvoiceDialogOpen, setPayInvoiceDialogOpen] = useState(false);
  useEffect(()=>{if(transferDialogOpen||payInvoiceDialogOpen)void consultCut();},[transferDialogOpen,payInvoiceDialogOpen,protectedRevision]);
  const [payInvoiceCardId, setPayInvoiceCardId] = useState<string>('');
  const [payInvoiceBankId, setPayInvoiceBankId] = useState<string>('');
  const [payInvoiceDate, setPayInvoiceDate] = useState<string>(format(new Date(), 'yyyy-MM-dd'));
  const [payInvoiceStart, setPayInvoiceStart] = useState<string>(format(startOfMonth(new Date()), 'yyyy-MM-dd'));
  const [payInvoiceEnd, setPayInvoiceEnd] = useState<string>(format(endOfMonth(new Date()), 'yyyy-MM-dd'));
  const [payInvoiceEntries, setPayInvoiceEntries] = useState<Array<{ id: string; description: string; due_date: string; value: string; value_paid: string; remaining: number|null; selected: boolean }>>([]);
  const invoiceLoad=useRef<AbortController|null>(null);
  const [invoiceLoaded,setInvoiceLoaded]=useState<{card:string;start:string;end:string}|null>(null);
  const [invoiceLoadError,setInvoiceLoadError]=useState('');
  const invoiceCurrent=invoiceLoaded?.card===payInvoiceCardId&&invoiceLoaded?.start===payInvoiceStart&&invoiceLoaded?.end===payInvoiceEnd;
  const invoiceSelected=payInvoiceEntries.filter(x=>x.selected);
  const invoiceTotal=invoiceSelected.reduce((n,x)=>n+(x.remaining??0),0);
  const invoiceSelectionValid=invoiceSelected.length>0&&invoiceSelected.every(x=>x.remaining!==null&&x.remaining>0)&&Number.isSafeInteger(invoiceTotal);
  useEffect(()=>()=>invoiceLoad.current?.abort(),[]);
  const [payInvoiceLoading, setPayInvoiceLoading] = useState(false);
  const [payInvoiceSubmitting, setPayInvoiceSubmitting] = useState(false);
  const [adjustDialogOpen, setAdjustDialogOpen] = useState(false);
  const directBusy=useRef(false);
  const [directSubmitting,setDirectSubmitting]=useState(false);
  const [directReview,setDirectReview]=useState(false);
  const [entryDialogOpen, setEntryDialogOpen] = useState(false);
  const [contactDialogOpen, setContactDialogOpen] = useState(false);
  const [editing, setEditing] = useState<FinancialAccount | null>(null);
  const [movements, setMovements] = useState<MovementWithDetails[]>([]);
  const [loading, setLoading] = useState(false);
  const [movementError,setMovementError]=useState('');
  const movementRequest=useRef<AbortController|null>(null);
  const [selectedAccount, setSelectedAccount] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [activeTab, setActiveTab] = useState('movimentacoes');
  const [showFilters, setShowFilters] = useState(false);
  const [showInfo, setShowInfo] = useState(true);
  const [selectedMovements, setSelectedMovements] = useState<string[]>([]);
  const [reviewMovementId,setReviewMovementId]=useState<string|null>(null);
  const [deleteAccountDialogOpen, setDeleteAccountDialogOpen] = useState(false);
  const [accountToDelete, setAccountToDelete] = useState<FinancialAccount | null>(null);
  const { toast } = useToast();
  const isMobile = useIsMobile();
  const { contacts, createContact } = useContacts();

  // Filters
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [situationFilter, setSituationFilter] = useState('all');
  const [conciliationFilter, setConciliationFilter] = useState('all');
  const [channelFilter, setChannelFilter] = useState('all');
  const [categories, setCategories] = useState<{ id: string; name: string; type: string }[]>([]);

  // Period picker (controls the global period via onPeriodChange)
  const [periodPickerOpen, setPeriodPickerOpen] = useState(false);
  const [tempPeriodStart, setTempPeriodStart] = useState<Date | undefined>(startDate ?? startOfMonth(new Date()));
  const [tempPeriodEnd, setTempPeriodEnd] = useState<Date | undefined>(endDate ?? endOfMonth(new Date()));

  const applyPeriodPreset = (preset: 'today' | 'thisWeek' | 'lastWeek' | 'thisMonth' | 'lastMonth') => {
    const today = new Date();
    let start: Date;
    let end: Date;

    switch (preset) {
      case 'today':
        start = startOfDay(today);
        end = endOfDay(today);
        break;
      case 'thisWeek':
        start = startOfWeek(today, { weekStartsOn: 1 });
        end = endOfWeek(today, { weekStartsOn: 1 });
        break;
      case 'lastWeek':
        start = startOfWeek(subWeeks(today, 1), { weekStartsOn: 1 });
        end = endOfWeek(subWeeks(today, 1), { weekStartsOn: 1 });
        break;
      case 'thisMonth':
        start = startOfMonth(today);
        end = endOfMonth(today);
        break;
      case 'lastMonth':
        start = startOfMonth(subMonths(today, 1));
        end = endOfMonth(subMonths(today, 1));
        break;
    }

    setTempPeriodStart(start);
    setTempPeriodEnd(end);
  };

  const handleApplyPeriod = () => {
    onPeriodChange?.(tempPeriodStart, tempPeriodEnd);
    setPeriodPickerOpen(false);
  };

  const handleCancelPeriod = () => {
    setTempPeriodStart(startDate ?? startOfMonth(new Date()));
    setTempPeriodEnd(endDate ?? endOfMonth(new Date()));
    setPeriodPickerOpen(false);
  };

  const [form, setForm] = useState({
    name: '',
    type: 'caixa',
    initial_balance: '0',
    bank_name: '',
    agency: '',
    account_number: '',
  });

  const [transferForm, setTransferForm] = useState({
    from_account: '',
    to_account: '',
    value: '',
    notes: '',
  });

  const [adjustForm, setAdjustForm] = useState({
    account_id: '',
    new_balance: '',
    notes: '',
  });

  const [entryForm, setEntryForm] = useState({
    type: 'pagar' as 'pagar' | 'receber',
    description: '',
    value: '',
    date: format(new Date(), 'yyyy-MM-dd'),
    competence_date: format(new Date(), 'yyyy-MM-dd'),
    category_id: '',
    account_id: '',
    contact_id: '',
    contact_name: '',
    notes: '',
    sales_channel: '',
    marketplace_account: '',
  });
  
  const [showFiltersSidebar, setShowFiltersSidebar] = useState(true);

  // Fetch movements
  const fetchMovements = async () => {
    movementRequest.current?.abort();
    const controller=new AbortController();movementRequest.current=controller;
    setLoading(true);setMovementError('');setMovements([]);setSelectedMovements([]);
    try{
    const rows=await readFinancialPages<MovementWithDetails>(async(from,to)=>{
    
    let query = scopeBusinessQuery(supabase
      .from('financial_movements')
      .select(`
        *,
        entry:financial_entries!financial_movements_entry_id_fkey(
          id, type, description, category_id, contact_id, is_conciliated, sales_channel, marketplace_account,
          category:financial_categories!financial_entries_category_id_fkey(id, name, color),
          contact:contacts(id, name)
        ),
        account:financial_accounts!financial_movements_account_id_fkey(id, name, type)
      `,{count:'exact'}))
      .order('movement_date', { ascending: false })
      .order('created_at', { ascending: false }).order('id');
    
    // Apply date filters if provided
    if (startDate) {
      query = query.gte('movement_date', format(startDate, 'yyyy-MM-dd'));
    }
    if (endDate) {
      query = query.lte('movement_date', format(endDate, 'yyyy-MM-dd'));
    }
    
    const response=await query.range(from,to).abortSignal(controller.signal);
    return {...response,data:response.data as unknown as MovementWithDetails[]|null};
    },controller.signal);
    if(rows.some(row=>!row.entry||!['pagar','receber'].includes(row.entry.type)))throw Error('Há movimento sem obrigação visível; o extrato não pode ser consolidado.');
    if(!controller.signal.aborted)setMovements(rows);
    }catch(e){if(!controller.signal.aborted)setMovementError(e instanceof Error?e.message:'Extrato indisponível.');}
    finally{if(!controller.signal.aborted)setLoading(false);}
  };
  const refreshAfterChange=()=>{fetchMovements();onChanged?.();};

  // Fetch categories for filter
  const fetchCategories = async () => {
    const { data } = await scopeBusinessQuery(supabase
      .from('financial_categories')
      .select('id, name, type'))
      .eq('is_active', true);
    if (data) setCategories(data);
  };

  useEffect(() => {
    fetchMovements();
    fetchCategories();
    return()=>movementRequest.current?.abort();
  }, [startDate, endDate]);

  // Keep temp period in sync with the global period (when picker is closed)
  useEffect(() => {
    if (periodPickerOpen) return;
    setTempPeriodStart(startDate ?? startOfMonth(new Date()));
    setTempPeriodEnd(endDate ?? endOfMonth(new Date()));
  }, [startDate, endDate, periodPickerOpen]);

  // Filtered movements
  const filteredMovements = useMemo(() => {
    let filtered = [...movements];

    // Filter by account
    if (selectedAccount !== 'all') {
      filtered = filtered.filter(m => m.account_id === selectedAccount);
    }

    // Filter by tab (entradas/saidas)
    if (activeTab === 'entradas') {
      filtered = filtered.filter(m => m.entry?.type === 'receber');
    } else if (activeTab === 'saidas') {
      filtered = filtered.filter(m => m.entry?.type === 'pagar');
    }

    // Filter by search
    if (searchQuery) {
      const query = searchQuery.toLowerCase();
      filtered = filtered.filter(m => 
        m.entry?.description?.toLowerCase().includes(query) ||
        m.entry?.contact?.name?.toLowerCase().includes(query) ||
        m.notes?.toLowerCase().includes(query)
      );
    }

    // Filter by category
    if (categoryFilter !== 'all') {
      filtered = filtered.filter(m => m.entry?.category_id === categoryFilter);
    }
    if (channelFilter !== 'all') filtered = filtered.filter(m => m.entry?.sales_channel === channelFilter);

    // Filter by conciliation
    if (conciliationFilter === 'conciliado') {
      filtered = filtered.filter(m => m.entry?.is_conciliated);
    } else if (conciliationFilter === 'nao_conciliado') {
      filtered = filtered.filter(m => !m.entry?.is_conciliated);
    }

    return filtered;
  }, [movements, selectedAccount, activeTab, searchQuery, categoryFilter, channelFilter, conciliationFilter]);

  // Toggle movement selection
  const toggleMovementSelect = (id: string) => {
    setSelectedMovements(prev => 
      prev.includes(id) ? prev.filter(i => i !== id) : [...prev, id]
    );
  };

  const toggleSelectAllMovements = () => {
    if (selectedMovements.length === filteredMovements.length) {
      setSelectedMovements([]);
    } else {
      setSelectedMovements(filteredMovements.map(m => m.id));
    }
  };

  // Calculate summaries
  const summary = useMemo(() => {
    const accountMovements = selectedAccount === 'all' 
      ? movements 
      : movements.filter(m => m.account_id === selectedAccount);

    const entradas = accountMovements
      .filter(m => m.entry?.type === 'receber')
      .reduce((sum, m) => sum + m.value, 0);

    const saidas = accountMovements
      .filter(m => m.entry?.type === 'pagar')
      .reduce((sum, m) => sum + m.value, 0);

    const selectedAccountData = accounts.find(a => a.id === selectedAccount);
    const currentBalance = selectedAccount === 'all'
      ? accounts.reduce((sum, a) => sum + a.current_balance, 0)
      : selectedAccountData?.current_balance || 0;

    // Calculate selected summary
    const selectedItems = filteredMovements.filter(m => selectedMovements.includes(m.id));
    const selectedValue = selectedItems.reduce((sum, m) => sum + m.value, 0);

    return {
      count: filteredMovements.length,
      currentBalance,
      entradas,
      saidas,
      saldo: entradas - saidas,
      selectedCount: selectedMovements.length,
      selectedValue,
    };
  }, [movements, filteredMovements, accounts, selectedAccount, selectedMovements]);

  const handleEdit = (account: FinancialAccount) => {
    setEditing(account);
    setForm({
      name: account.name,
      type: account.type,
      initial_balance: account.initial_balance.toString(),
      bank_name: account.bank_name || '',
      agency: account.agency || '',
      account_number: account.account_number || '',
    });
    setDialogOpen(true);
  };

  const handleNew = () => {
    setEditing(null);
    setForm({
      name: '',
      type: 'caixa',
      initial_balance: '0',
      bank_name: '',
      agency: '',
      account_number: '',
    });
    setDialogOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await onSave({
      id: editing?.id,
      name: form.name,
      type: form.type as 'caixa' | 'banco' | 'cartao',
      initial_balance: parseFloat(form.initial_balance) || 0,
      bank_name: form.bank_name || undefined,
      agency: form.agency || undefined,
      account_number: form.account_number || undefined,
    });
    setDialogOpen(false);
  };

  const handleTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    if(transferBusy.current||transferReview||protectedReferencePresent('transfer'))return;
    let value:number;
    try{value=requirePositiveMoney(transferForm.value)/100;}catch(e){toast({variant:'destructive',title:e instanceof Error?e.message:'Valor inválido.'});return;}
    const from=accounts.find(a=>a.id===transferForm.from_account&&a.is_active&&a.type!=='cartao');
    const to=accounts.find(a=>a.id===transferForm.to_account&&a.is_active&&a.type!=='cartao');
    if(!from||!to||from.id===to.id||!Number.isFinite(value)||value<=0||Math.abs(value*100-Math.round(value*100))>0.000001){
      toast({variant:'destructive',title:'Selecione contas distintas e ativas e um valor positivo em centavos. Para cartões, utilize o pagamento de fatura.'});return;
    }
    transferBusy.current=true;setTransferSubmitting(true);
    let useProtected=false;
    try {
      const mode=await consultCut();
      if(mode==='paused'||mode==='unknown'){toast({variant:'destructive',title:'Operação indisponível',description:'Corte pausado ou não confirmado. Nenhuma gravação realizada.'});return;}
      useProtected=mode==='active';
      const date=format(new Date(),'yyyy-MM-dd');
      const token=crypto.randomUUID();
      if(useProtected){
        await requestProtectedOperation(token,{kind:'transfer',payload:{source_id:from.id,target_id:to.id,value:value.toFixed(2),movement_date:date,note:transferForm.notes}});
        toast({title:'Solicitação registrada',description:'Aguarde autorização específica e confira a situação. Nenhum lançamento foi confirmado.'});return;
      }
      setTransferReference(token);
      const notes='FIN-E3:transfer:'+token+' · '+transferForm.notes;
      const {data,error}=await supabase.from('financial_entries').insert([
        {type:'pagar',description:'Transferência para '+to.name,value,due_date:date,account_id:from.id,notes},
        {type:'receber',description:'Transferência de '+from.name,value,due_date:date,account_id:to.id,notes},
      ].map(businessFinancialRow)).select('id,type,account_id');
      if(error)throw error;
      const debit=data?.find(x=>x.type==='pagar'&&x.account_id===from.id);
      const credit=data?.find(x=>x.type==='receber'&&x.account_id===to.id);
      if(!debit||!credit||data?.length!==2)throw new Error('Par de lançamentos não confirmado.');
      const {error:movementError}=await supabase.from('financial_movements').insert([
        {entry_id:debit.id,account_id:from.id,value,movement_date:date,notes},
        {entry_id:credit.id,account_id:to.id,value,movement_date:date,notes},
      ].map(businessFinancialRow));
      if(movementError)throw movementError;
      toast({title:'Transferência realizada!'});
      setTransferDialogOpen(false);
      setTransferForm({from_account:'',to_account:'',value:'',notes:''});
    }catch(err){
      if(useProtected){toast({variant:'destructive',title:'Solicitação não confirmada',description:'Consulte a referência preservada. Não envie outra.'});return;}
      setTransferReview(true);
      toast({variant:'destructive',title:'Transferência não confirmada',description:'Confira as duas contas e os lançamentos antes de repetir. Parte da operação pode ter sido gravada.'});
    }finally{transferBusy.current=false;setTransferSubmitting(false);refreshProtected();}
  };

  const openPayInvoiceDialog = () => {
    invoiceLoad.current?.abort();setInvoiceLoaded(null);setInvoiceLoadError('');setPayInvoiceLoading(false);
    setInvoiceReview(false);
    setPayInvoiceCardId('');
    setPayInvoiceBankId('');
    setPayInvoiceDate(format(new Date(), 'yyyy-MM-dd'));
    setPayInvoiceStart(format(startOfMonth(new Date()), 'yyyy-MM-dd'));
    setPayInvoiceEnd(format(endOfMonth(new Date()), 'yyyy-MM-dd'));
    setPayInvoiceEntries([]);
    setPayInvoiceDialogOpen(true);
  };

  const loadInvoiceEntries = async (cardId: string) => {
    if(invoiceBusy.current)return;
    invoiceLoad.current?.abort();
    const controller=new AbortController();invoiceLoad.current=controller;
    const start=payInvoiceStart,end=payInvoiceEnd;
    setPayInvoiceCardId(cardId);setPayInvoiceEntries([]);setInvoiceLoaded(null);setInvoiceLoadError('');
    if(!cardId||!start||!end||start>end){setPayInvoiceLoading(false);setInvoiceLoadError('Selecione um cartão e um período válido.');return;}
    setPayInvoiceLoading(true);
    try{
      type Row={id:string;description:string;due_date:string;value:string;value_paid:string};
      const data=await readFinancialPages<Row>(async(from,to)=>{
        const q=await scopeBusinessQuery(supabase.from('financial_entries')
          .select('id,description,due_date,value:value::text,value_paid:value_paid::text',{count:'exact'}))
          .eq('account_id',cardId).eq('type','pagar').eq('lifecycle_status','active').eq('is_conciliated',false).eq('value_supplier_credit',0)
          .gte('due_date',start).lte('due_date',end).order('due_date').order('id').range(from,to).abortSignal(controller.signal);
        return {...q,data:q.data as unknown as Row[]|null};
      },controller.signal);
      if(controller.signal.aborted)return;
      const rows=data.map(e=>{
        const remaining=remainingCents(invoiceDecimal(e.value),invoiceDecimal(e.value_paid));
        return {...e,remaining,selected:remaining!==null&&remaining>0};
      }).filter(e=>e.remaining!==0);
      setPayInvoiceEntries(rows);setInvoiceLoaded({card:cardId,start,end});
    }catch(err){if(!controller.signal.aborted)setInvoiceLoadError('Não foi possível conferir integralmente as compras. Atualize o período.');}
    finally{if(!controller.signal.aborted)setPayInvoiceLoading(false);}
  };

  const handlePayInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    if(invoiceBusy.current||invoiceReview||payInvoiceLoading||!invoiceCurrent||invoiceLoadError||!invoiceSelectionValid||protectedReferencePresent('invoice'))return;
    if (!payInvoiceDate || !accounts.some(a=>a.id===payInvoiceCardId&&a.is_active&&a.type==='cartao') || !accounts.some(a=>a.id===payInvoiceBankId&&a.is_active&&['caixa','banco'].includes(a.type))) {
      toast({variant:'destructive',title:'Selecione o cartão e a conta de pagamento'});return;
    }
    const selected=invoiceSelected;
    if(selected.length>500){toast({variant:'destructive',title:'Selecione até 500 compras por pagamento.'});return;}
    invoiceBusy.current=true;setPayInvoiceSubmitting(true);
    let submitted=false;let useProtected=false;
    try {
      const mode=await consultCut();
      if(mode==='paused'||mode==='unknown'){toast({variant:'destructive',title:'Operação indisponível',description:'Corte pausado ou não confirmado. Nenhuma gravação realizada.'});return;}
      useProtected=mode==='active';
      const ids=selected.map(s=>s.id);
      type InvoiceFact={id:string;value:string;value_paid:string;due_date:string;payment_date?:string|null};
      type InvoiceMovement={id:string;entry_id:string;account_id:string|null;value:string;movement_date:string;notes:string|null};
      const facts=async()=>{
        const data:InvoiceFact[]=[];
        for(let i=0;i<ids.length;i+=50){
          data.push(...await readFinancialPages<InvoiceFact>(async(from,to)=>{
            const q=await scopeBusinessQuery(supabase.from('financial_entries').select('id,value:value::text,value_paid:value_paid::text,due_date,payment_date',{count:'exact'})).in('id',ids.slice(i,i+50)).eq('account_id',payInvoiceCardId).eq('type','pagar').eq('lifecycle_status','active').eq('is_conciliated',false).eq('value_supplier_credit',0).order('id').range(from,to);
            return {...q,data:q.data as unknown as InvoiceFact[]|null};
          }));
        }
        return data;
      };
      const movementsFor=async()=>{
        const data:InvoiceMovement[]=[];
        for(let i=0;i<ids.length;i+=50){
          data.push(...await readFinancialPages<InvoiceMovement>(async(from,to)=>{
            const q=await scopeBusinessQuery(supabase.from('financial_movements').select('id,entry_id,account_id,value:value::text,movement_date,notes',{count:'exact'})).in('entry_id',ids.slice(i,i+50)).order('id').range(from,to);
            return {...q,data:q.data as unknown as InvoiceMovement[]|null};
          }));
        }
        return data;
      };
      const sums=(rows:InvoiceMovement[],id:string)=>{
        let total=0;
        for(const row of rows.filter(m=>m.entry_id===id)){
          const v=moneyCents(invoiceDecimal(row.value));if(v===null||v===0||!Number.isSafeInteger(total+v))return null;total+=v;
        }
        return total;
      };
      const [current,before]=await Promise.all([facts(),movementsFor()]);
      if(current.length!==selected.length||selected.some(s=>{
        const row=current.find(r=>r.id===s.id);
        return !row||invoiceDecimal(row.value)!==invoiceDecimal(s.value)||invoiceDecimal(row.value_paid)!==invoiceDecimal(s.value_paid)||row.due_date!==s.due_date||sums(before,s.id)!==moneyCents(invoiceDecimal(s.value_paid));
      }))throw Error('A fatura mudou ou há divergência entre baixas e movimentos. Confira antes de pagar.');
      // Reuse the existing writer, preserving a traceable reference and exact cents.
      // This is still a two-call legacy path, not the atomic replacement.
      const cardName=accounts.find(a=>a.id===payInvoiceCardId)?.name||'cartão';
      const token=crypto.randomUUID();
      if(useProtected){
        await requestProtectedOperation(token,{kind:'invoice',payload:{card_id:payInvoiceCardId,source_id:payInvoiceBankId,movement_date:payInvoiceDate,period_start:payInvoiceStart,period_end:payInvoiceEnd,items:selected.map(s=>({id:s.id,value:invoiceDecimal(s.value),paid:invoiceDecimal(s.value_paid),due_date:s.due_date}))}});
        toast({title:'Solicitação registrada',description:'Aguarde autorização específica. Nenhum pagamento foi confirmado.'});return;
      }
      const marker='FIN-E3:invoice-review:'+token+' · Pagamento fatura '+cardName+' · vencimentos '+payInvoiceStart+' a '+payInvoiceEnd;
      const movements=selected.map(s=>({entry_id:s.id,account_id:payInvoiceBankId,value:s.remaining!/100,movement_date:payInvoiceDate,notes:marker}));
      submitted=true;
      const {data:created,error:movErr}=await supabase.from('financial_movements').insert(movements.map(businessFinancialRow)).select('id,entry_id');
      if(movErr||!created||created.length!==selected.length||new Set(created.map(m=>m.id)).size!==selected.length||selected.some(s=>created.filter(m=>m.entry_id===s.id).length!==1))throw Error('Movimentos do pagamento não confirmados.');
      const [paid,after]=await Promise.all([facts(),movementsFor()]);
      if(paid.length!==selected.length||after.length!==before.length+selected.length||selected.some(s=>{
        const row=paid.find(r=>r.id===s.id),principal=moneyCents(invoiceDecimal(s.value));
        const added=after.filter(m=>m.entry_id===s.id&&m.notes===marker);
        return !row||principal===null||invoiceDecimal(row.value)!==invoiceDecimal(s.value)||moneyCents(invoiceDecimal(row.value_paid))!==principal||sums(after,s.id)!==principal||added.length!==1||added[0].account_id!==payInvoiceBankId||added[0].movement_date!==payInvoiceDate||moneyCents(invoiceDecimal(added[0].value))!==s.remaining||!created.some(m=>m.id===added[0].id&&m.entry_id===s.id);
      }))throw Error('Baixa integral ou movimento correspondente não confirmado.');
      for(let i=0;i<ids.length;i+=50){
        const batch=ids.slice(i,i+50);
        const {data,error}=await scopeBusinessQuery(supabase.from('financial_entries').update({payment_date:payInvoiceDate})).in('id',batch).eq('account_id',payInvoiceCardId).eq('lifecycle_status','active').select('id,payment_date');
        if(error||data?.length!==batch.length||data.some(row=>row.payment_date!==payInvoiceDate||!batch.includes(row.id)))throw Error('Data de pagamento não confirmada.');
      }
      toast({title:'Fatura paga: '+selected.length+' compra(s) quitada(s)'});
      setPayInvoiceDialogOpen(false);
    }catch(err:any){
      if(useProtected){toast({variant:'destructive',title:'Solicitação não confirmada',description:'Confira a referência preservada e os dados da fatura. Não envie outra.'});return;}
      setInvoiceReview(true);
      toast({variant:'destructive',title:submitted?'Pagamento da fatura não confirmado':'Pagamento bloqueado',description:(err?.message||String(err))+' Confira os movimentos antes de repetir.'});
    }finally{invoiceBusy.current=false;setPayInvoiceSubmitting(false);refreshProtected();}
  };

  const readCashAccount=async(id:string)=>{
    const {data,error}=await scopeBusinessQuery(supabase.from('financial_accounts').select('id,name,type,is_active,current_balance')).eq('id',id).maybeSingle();
    if(error||!data||!data.is_active||!['caixa','banco'].includes(data.type))throw Error('Selecione uma conta ativa de caixa ou banco.');
    return data;
  };
  const runDirectPosting=async(action:()=>Promise<void>)=>{
    if(directBusy.current||directReview)return;
    directBusy.current=true;setDirectSubmitting(true);
    try{await action();}
    catch(e){setDirectReview(true);toast({variant:'destructive',title:'Operação não confirmada',description:(e instanceof Error?e.message:'Falha na gravação.')+' Confira as obrigações e movimentos antes de repetir.'});}
    finally{directBusy.current=false;setDirectSubmitting(false);refreshAfterChange();}
  };
  const handleAdjustBalance = async (e: React.FormEvent) => {
    e.preventDefault();
    if(directBusy.current||directReview)return;
    const shown=accounts.find(a=>a.id===adjustForm.account_id);
    if(!shown||!adjustForm.notes.trim()){toast({variant:'destructive',title:'Selecione a conta e informe o motivo do ajuste.'});return;}
    let adjustment:ReturnType<typeof balanceAdjustment>;
    try{adjustment=balanceAdjustment(shown.current_balance,adjustForm.new_balance);}
    catch(e){toast({variant:'destructive',title:e instanceof Error?e.message:'Saldo inválido.'});return;}
    if(!adjustment.value){toast({title:'Saldo já está correto'});return;}
    await runDirectPosting(async()=>{
      const account=await readCashAccount(shown.id);
      if(Number(account.current_balance)!==Number(shown.current_balance))throw Error('O saldo registrado mudou. Atualize e confira novamente.');
      const date=format(new Date(),'yyyy-MM-dd');
      await postDirectCash({type:adjustment.type,description:'Ajuste de saldo - '+account.name,value:adjustment.value,due_date:date,original_due_date:date,issue_date:date,competence_date:date,account_id:account.id,notes:adjustForm.notes.trim()},date);
      const current=await readCashAccount(account.id);
      if(Number(current.current_balance)!==adjustment.target)throw Error('Movimento registrado, mas o saldo esperado não foi confirmado. Confira as movimentações.');
      toast({title:'Saldo ajustado!'});setAdjustDialogOpen(false);setAdjustForm({account_id:'',new_balance:'',notes:''});
    });
  };

  const exportCSV = () => {
    if(loading||movementError)return;
    const headers = ['Data', 'Categoria', 'Histórico', 'Cliente/Fornecedor', 'Conta', 'Valor', 'Conciliado'];
    const rows = filteredMovements.map(m => [
      format(parseISO(m.movement_date), 'dd/MM/yyyy'),
      m.entry?.category?.name || '',
      m.entry?.description || '',
      m.entry?.contact?.name || '',
      m.account?.name || '',
      (m.entry?.type === 'pagar' ? '-' : '') + m.value.toFixed(2),
      m.entry?.is_conciliated ? 'Sim' : 'Não',
    ]);

    const csv = [headers.join(';'), ...rows.map(r => r.join(';'))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `extrato_${format(new Date(), 'yyyy-MM-dd')}.csv`;
    link.click();
  };

  const clearFilters = () => {
    setCategoryFilter('all');
    setChannelFilter('all');
    setSituationFilter('all');
    setConciliationFilter('all');
    setSearchQuery('');
  };

  const handleOpenEntryDialog = () => {
    if(directBusy.current)return;
    setDirectReview(false);
    setEntryForm({
      type: 'pagar',
      description: '',
      value: '',
      date: format(new Date(), 'yyyy-MM-dd'),
      competence_date: format(new Date(), 'yyyy-MM-dd'),
      category_id: '',
      account_id: accounts.find(a=>a.is_active&&a.type!=='cartao')?.id || '',
      contact_id: '',
      contact_name: '',
      notes: '',
      sales_channel: '',
      marketplace_account: '',
    });
    setEntryDialogOpen(true);
  };

  const handleCreateEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    if(directBusy.current||directReview)return;
    let value:number;
    try{value=requirePositiveMoney(entryForm.value)/100;}
    catch(e){toast({variant:'destructive',title:e instanceof Error?e.message:'Valor inválido.'});return;}
    if(!entryForm.description.trim()||!entryForm.account_id||!entryForm.date||!entryForm.competence_date){toast({variant:'destructive',title:'Preencha descrição, conta, valor e datas.'});return;}
    await runDirectPosting(async()=>{
      await readCashAccount(entryForm.account_id);
      await postDirectCash({
        type:entryForm.type,description:entryForm.description.trim(),value,due_date:entryForm.date,original_due_date:entryForm.date,issue_date:entryForm.date,competence_date:entryForm.competence_date,
        account_id:entryForm.account_id,category_id:entryForm.category_id||null,contact_id:entryForm.contact_id||null,notes:entryForm.notes||null,sales_channel:entryForm.sales_channel||null,marketplace_account:entryForm.marketplace_account||null,
      },entryForm.date);
      toast({title:'Lançamento criado!'});setEntryDialogOpen(false);
    });
  };

  const totalBalance = accounts.reduce((sum, a) => sum + a.current_balance, 0);

  // Filter categories by entry type
  const filteredCategories = categories.filter(c => 
    c.type === entryForm.type || c.type === 'ambos'
  );

  // Delete account
  const handleDeleteAccount = async () => {
    if (!accountToDelete) return;

    // Check if account has movements
    const { data: accountMovements } = await scopeBusinessQuery(supabase
      .from('financial_movements')
      .select('id'))
      .eq('account_id', accountToDelete.id)
      .limit(1);

    if (accountMovements && accountMovements.length > 0) {
      toast({ 
        variant: 'destructive', 
        title: 'Não é possível excluir', 
        description: 'Esta conta possui movimentações vinculadas.' 
      });
      setDeleteAccountDialogOpen(false);
      setAccountToDelete(null);
      return;
    }

    const { error } = await scopeBusinessQuery(supabase
      .from('financial_accounts')
      .delete())
      .eq('id', accountToDelete.id);

    if (error) {
      toast({ variant: 'destructive', title: 'Erro ao excluir conta' });
      return;
    }

    toast({ title: 'Conta excluída!' });
    setDeleteAccountDialogOpen(false);
    setAccountToDelete(null);
    onChanged?.();
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2"><Button size="sm" variant="outline" onClick={()=>{setTransferAuditFilter('');setTransferAuditOpen(true);}}>Conferir transferências</Button>{transferReference&&<Button size="sm" variant="outline" onClick={()=>{setTransferAuditFilter(transferReference);setTransferAuditOpen(true);}}>Conferir última transferência</Button>}</div>
      {transferAuditOpen&&<TransferReviewDialog initialReference={transferAuditFilter} onClose={()=>setTransferAuditOpen(false)}/>}
      {movementError&&<div role="alert" className="rounded border p-3 text-sm text-destructive">{movementError} <Button variant="outline" size="sm" onClick={fetchMovements}>Consultar novamente</Button></div>}
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2 className="text-lg font-semibold">Caixas e Bancos</h2>
          <Select value={selectedAccount} onValueChange={setSelectedAccount}>
            <SelectTrigger className="w-[180px]">
              <SelectValue placeholder="Todas contas" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todas contas</SelectItem>
              {accounts.map((acc) => (
                <SelectItem key={acc.id} value={acc.id}>
                  {acc.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <Button onClick={handleOpenEntryDialog} className="bg-emerald-600 hover:bg-emerald-700">
          <Plus className="h-4 w-4 mr-1" />
          Incluir lançamento
        </Button>
      </div>

      <div className={cn("grid gap-4", isMobile ? "grid-cols-1" : "grid-cols-[200px_1fr_260px]")}>
        {/* Left Sidebar - Filters */}
        {showFiltersSidebar && !isMobile && (
          <Card className="p-4 space-y-4 h-fit">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium flex items-center gap-1">
                <Filter className="h-4 w-4" /> Filtrar
              </span>
              <Button variant="ghost" size="icon" className="h-6 w-6" onClick={() => setShowFiltersSidebar(false)}>
                <X className="h-4 w-4" />
              </Button>
            </div>

            <div className="space-y-3">
              <div className="space-y-1">
                <Label className="text-xs flex items-center gap-1">
                  Categoria <Settings2 className="h-3 w-3" />
                </Label>
                <Select value={categoryFilter} onValueChange={setCategoryFilter}>
                  <SelectTrigger className="h-9">
                    <SelectValue placeholder="Todas categorias" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Todas categorias</SelectItem>
                    {categories.map((cat) => (
                      <SelectItem key={cat.id} value={cat.id}>{cat.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1">
                <Label className="text-xs">Canal de venda</Label>
                <Select value={channelFilter} onValueChange={setChannelFilter}>
                  <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value="all">Todos os canais</SelectItem>{SALES_CHANNELS.map(item => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}</SelectContent>
                </Select>
              </div>

              <div className="space-y-1">
                <Label className="text-xs">Situação</Label>
                <Select value={situationFilter} onValueChange={setSituationFilter}>
                  <SelectTrigger className="h-9">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Todos</SelectItem>
                    <SelectItem value="registrados">Registrados</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1">
                <Label className="text-xs">Situação da conciliação</Label>
                <Select value={conciliationFilter} onValueChange={setConciliationFilter}>
                  <SelectTrigger className="h-9">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Todas</SelectItem>
                    <SelectItem value="conciliado">Conciliado</SelectItem>
                    <SelectItem value="nao_conciliado">Não conciliado</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1">
                <Label className="text-xs">Valor</Label>
                <Input placeholder="" className="h-9" />
              </div>

              <Button variant="outline" size="sm" className="w-full" onClick={clearFilters}>
                Filtrar
              </Button>
            </div>
          </Card>
        )}

        {/* Main content */}
        <div className="space-y-4">
          {/* Search and actions bar */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Pesquisar por nome ou histórico"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-9"
              />
            </div>
            <Popover
              open={periodPickerOpen}
              onOpenChange={(open) => {
                setPeriodPickerOpen(open);
                if (open) {
                  setTempPeriodStart(startDate ?? startOfMonth(new Date()));
                  setTempPeriodEnd(endDate ?? endOfMonth(new Date()));
                }
              }}
            >
              <PopoverTrigger asChild>
                <Button variant="outline" size="sm">
                  <Calendar className="h-4 w-4 mr-1" />
                  {startDate && endDate ? (
                    `${format(startDate, 'dd/MM/yyyy')} até ${format(endDate, 'dd/MM/yyyy')}`
                  ) : (
                    'Selecionar período'
                  )}
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-auto p-0" align="start">
                <div className="flex">
                  {/* Calendars */}
                  <div className="p-4 border-r">
                    <div className="space-y-4">
                      <div className="grid grid-cols-2 gap-4">
                        <div className="space-y-2">
                          <Label className="text-sm font-medium">Início do período</Label>
                          <Input
                            type="text"
                            value={tempPeriodStart ? format(tempPeriodStart, 'dd/MM/yyyy') : ''}
                            readOnly
                            className="h-9"
                          />
                        </div>
                        <div className="space-y-2">
                          <Label className="text-sm font-medium">Fim do período</Label>
                          <Input
                            type="text"
                            value={tempPeriodEnd ? format(tempPeriodEnd, 'dd/MM/yyyy') : ''}
                            readOnly
                            className="h-9"
                          />
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-4">
                        <CalendarComponent
                          mode="single"
                          selected={tempPeriodStart}
                          onSelect={setTempPeriodStart}
                          locale={ptBR}
                          className="pointer-events-auto"
                        />
                        <CalendarComponent
                          mode="single"
                          selected={tempPeriodEnd}
                          onSelect={setTempPeriodEnd}
                          locale={ptBR}
                          className="pointer-events-auto"
                        />
                      </div>
                      <div className="flex justify-end gap-2 pt-2 border-t">
                        <Button variant="outline" size="sm" onClick={handleCancelPeriod}>
                          Cancelar
                        </Button>
                        <Button size="sm" className="bg-emerald-600 hover:bg-emerald-700" onClick={handleApplyPeriod}>
                          Filtrar
                        </Button>
                      </div>
                    </div>
                  </div>
                  {/* Presets */}
                  <div className="p-4 space-y-1 min-w-[160px]">
                    <Button
                      variant="ghost"
                      size="sm"
                      className="w-full justify-start"
                      onClick={() => applyPeriodPreset('today')}
                    >
                      Hoje
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="w-full justify-start"
                      onClick={() => applyPeriodPreset('thisWeek')}
                    >
                      Esta semana
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="w-full justify-start"
                      onClick={() => applyPeriodPreset('lastWeek')}
                    >
                      Semana passada
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="w-full justify-start"
                      onClick={() => applyPeriodPreset('thisMonth')}
                    >
                      Este mês
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="w-full justify-start"
                      onClick={() => applyPeriodPreset('lastMonth')}
                    >
                      Mês passado
                    </Button>
                    <Button
                      variant="default"
                      size="sm"
                      className="w-full justify-start bg-emerald-600 hover:bg-emerald-700 mt-2"
                    >
                      Período customizado
                    </Button>
                  </div>
                </div>
              </PopoverContent>
            </Popover>
            <Button variant="outline" size="sm">
              <Printer className="h-4 w-4 mr-1" />
              {!isMobile && "Imprimir saldos"}
            </Button>
            <Button variant="outline" size="sm" onClick={exportCSV} disabled={loading||!!movementError}>
              <Download className="h-4 w-4 mr-1" />
              {!isMobile && "Exportar extrato"}
            </Button>
            <Button variant="outline" size="icon">
              <Printer className="h-4 w-4" />
            </Button>
            <Button variant="outline" size="icon">
              <Trash2 className="h-4 w-4" />
            </Button>
            {!showFiltersSidebar && !isMobile && (
              <Button variant="outline" size="icon" onClick={() => setShowFiltersSidebar(true)}>
                <Filter className="h-4 w-4" />
              </Button>
            )}
          </div>

          {/* Active filters */}
          {(situationFilter !== 'all' || conciliationFilter !== 'all' || categoryFilter !== 'all' || selectedMovements.length > 0) && (
            <div className="flex flex-wrap items-center gap-2 text-sm">
              {situationFilter !== 'all' && (
                <Badge variant="secondary" className="gap-1">
                  Situação: {situationFilter === 'registrados' ? 'Registrados' : 'Todos'}
                  <X className="h-3 w-3 cursor-pointer" onClick={() => setSituationFilter('all')} />
                </Badge>
              )}
              {conciliationFilter !== 'all' && (
                <Badge variant="secondary" className="gap-1">
                  Situação da conciliação: {conciliationFilter === 'conciliado' ? 'Conciliados' : 'Não conciliados'}
                  <X className="h-3 w-3 cursor-pointer" onClick={() => setConciliationFilter('all')} />
                </Badge>
              )}
              {categoryFilter !== 'all' && (
                <Badge variant="secondary" className="gap-1">
                  Categoria: {categories.find(c => c.id === categoryFilter)?.name}
                  <X className="h-3 w-3 cursor-pointer" onClick={() => setCategoryFilter('all')} />
                </Badge>
              )}
              {selectedMovements.length > 0 && (
                <Badge variant="secondary" className="gap-1">
                  Selecionados: {selectedMovements.length} cadastros
                  <X className="h-3 w-3 cursor-pointer" onClick={() => setSelectedMovements([])} />
                </Badge>
              )}
              <Button variant="link" size="sm" className="h-auto p-0" onClick={clearFilters}>
                Limpar
              </Button>
            </div>
          )}

          {/* Tabs */}
          <Tabs value={activeTab} onValueChange={setActiveTab}>
            <TabsList>
              <TabsTrigger value="movimentacoes">Movimentações</TabsTrigger>
              <TabsTrigger value="entradas">Entradas</TabsTrigger>
              <TabsTrigger value="saidas">Saídas</TabsTrigger>
            </TabsList>

            <TabsContent value={activeTab} className="mt-4 pb-20">
              <div className="rounded-lg border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-10">
                        <Checkbox 
                          checked={selectedMovements.length === filteredMovements.length && filteredMovements.length > 0}
                          onCheckedChange={toggleSelectAllMovements}
                        />
                      </TableHead>
                      <TableHead>Data</TableHead>
                      <TableHead>Categoria</TableHead>
                      <TableHead>Histórico</TableHead>
                      <TableHead>Cliente/Fornecedor</TableHead>
                      <TableHead>Canal / loja</TableHead>
                      <TableHead>Conta</TableHead>
                      <TableHead className="text-right">Valor</TableHead>
                      <TableHead className="w-10"></TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {loading || movementError ? (
                      <TableRow>
                        <TableCell colSpan={8} className="text-center py-8 text-muted-foreground">
                          {loading?'Carregando…':'Extrato indisponível. Consulte novamente.'}
                        </TableCell>
                      </TableRow>
                    ) : filteredMovements.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={8} className="text-center py-8 text-muted-foreground">
                          Nenhuma movimentação encontrada
                        </TableCell>
                      </TableRow>
                    ) : (
                      filteredMovements.map((mov) => (
                        <TableRow 
                          key={mov.id}
                          className={cn(selectedMovements.includes(mov.id) && "bg-emerald-50 dark:bg-emerald-950")}
                        >
                          <TableCell>
                            <Checkbox 
                              checked={selectedMovements.includes(mov.id)}
                              onCheckedChange={() => toggleMovementSelect(mov.id)}
                            />
                          </TableCell>
                          <TableCell className="text-sm">
                            {format(parseISO(mov.movement_date), 'dd/MM/yyyy')}
                          </TableCell>
                          <TableCell>
                            <span className="text-sm">{mov.entry?.category?.name || '-'}</span>
                          </TableCell>
                          <TableCell>
                            <span className="text-sm">{mov.entry?.description || '-'}</span>
                          </TableCell>
                          <TableCell>
                            <span className="text-sm">{mov.entry?.contact?.name || '-'}</span>
                          </TableCell>
                          <TableCell><div className="text-sm">{salesChannelLabel(mov.entry?.sales_channel)}</div><div className="text-xs text-muted-foreground">{mov.entry?.marketplace_account || ''}</div></TableCell>
                          <TableCell>
                            <Badge variant="outline" className="text-xs">
                              {mov.account?.name || '-'}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-right">
                            <div className="flex items-center justify-end gap-1">
                              <span className={cn(
                                "font-medium",
                                mov.entry?.type === 'pagar' ? 'text-red-500' : 'text-emerald-600'
                              )}>
                                {mov.entry?.type === 'pagar' ? '- ' : ''}
                                {formatCurrency(mov.value)}
                              </span>
                              {mov.entry?.is_conciliated && (
                                <Badge variant="secondary" className="h-5 w-5 p-0 flex items-center justify-center text-[10px]">
                                  R
                                </Badge>
                              )}
                            </div>
                          </TableCell>
                          <TableCell>
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <Button variant="ghost" size="icon" className="h-7 w-7">
                                  <MoreVertical className="h-4 w-4" />
                                </Button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end">
                                <DropdownMenuItem onClick={()=>setReviewMovementId(mov.id)}>
                                  <Eye className="h-4 w-4 mr-2" /> Revisar / retificar movimento
                                </DropdownMenuItem>
                              </DropdownMenuContent>
                            </DropdownMenu>
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </div>
            </TabsContent>
          </Tabs>
        </div>

        {/* Sidebar */}
        {!isMobile && (
          <div className="space-y-4">
            {/* Actions */}
            <Card className="p-4 space-y-3">
              <Button 
                variant="outline" 
                className="w-full justify-start gap-2"
                onClick={() => setTransferDialogOpen(true)}
              >
                <ArrowRightLeft className="h-4 w-4" />
                Transferência entre contas
              </Button>
              <Button 
                variant="outline" 
                className="w-full justify-start gap-2"
                onClick={() => {if(!directBusy.current){setDirectReview(false);setAdjustDialogOpen(true);}}}
              >
                <Settings2 className="h-4 w-4" />
                Ajustar saldos
              </Button>
              <Button
                variant="outline"
                className="w-full justify-start gap-2"
                onClick={openPayInvoiceDialog}
                disabled={!accounts.some(a => a.type === 'cartao' && a.is_active)}
              >
                <CreditCard className="h-4 w-4" />
                Pagar Fatura de Cartão
              </Button>
            </Card>

            {/* Summary */}
            <Card className="p-4 space-y-3">
              <div className="flex items-center justify-between text-sm">
                <span className="text-muted-foreground">Quantidade de registros</span>
                <span className="font-medium text-blue-600">{loading||movementError?'—':summary.count}</span>
              </div>
              {summary.selectedCount > 0 && (
                <>
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-muted-foreground">Valor</span>
                    <span className="font-bold text-lg text-emerald-600">
                      {formatCurrency(summary.selectedValue)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-muted-foreground">Selecionados</span>
                    <span className="font-medium text-blue-600">{summary.selectedCount}</span>
                  </div>
                </>
              )}
              <div className="flex items-center justify-between text-sm">
                <span className="text-muted-foreground">Saldo atual da conta</span>
                <span className={cn(
                  "font-bold",
                  summary.currentBalance >= 0 ? 'text-emerald-600' : 'text-red-500'
                )}>
                  {formatCurrency(summary.currentBalance)}
                </span>
              </div>
            </Card>

            {/* Info panel */}
            <Card className="p-4">
              <div className="flex items-center justify-between mb-3">
                <span className="font-medium text-sm">Informações</span>
                <Button 
                  variant="link" 
                  size="sm" 
                  className="h-auto p-0 text-xs"
                  onClick={() => setShowInfo(!showInfo)}
                >
                  {showInfo ? 'ocultar' : 'mostrar'}
                </Button>
              </div>
              {showInfo && (
                <div className="space-y-2 text-sm">
                  <div className="flex items-center justify-between">
                    <span className="text-muted-foreground">Entradas</span>
                    <span className="font-medium text-emerald-600">{loading||movementError?'—':formatCurrency(summary.entradas)}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-muted-foreground">Saídas</span>
                    <span className="font-medium text-red-500">{loading||movementError?'—':formatCurrency(summary.saidas)}</span>
                  </div>
                  <div className="border-t pt-2 flex items-center justify-between">
                    <span className="text-muted-foreground">Saldo do período</span>
                    <span className={cn(
                      "font-bold",
                      summary.saldo >= 0 ? 'text-emerald-600' : 'text-red-500'
                    )}>
                      {loading||movementError?'—':formatCurrency(summary.saldo)}
                    </span>
                  </div>
                </div>
              )}
            </Card>

            {/* Accounts list */}
            <Card className="p-4">
              <div className="flex items-center justify-between mb-3">
                <span className="font-medium text-sm">Contas</span>
                <Button variant="ghost" size="icon" className="h-6 w-6" onClick={handleNew}>
                  <Plus className="h-4 w-4" />
                </Button>
              </div>
              <div className="space-y-2">
                {accounts.map((acc) => (
                  <div 
                    key={acc.id}
                    className="flex items-center justify-between p-2 rounded-md hover:bg-muted/50 group"
                  >
                    <div 
                      className="flex items-center gap-2 flex-1 cursor-pointer"
                      onClick={() => setSelectedAccount(acc.id === selectedAccount ? 'all' : acc.id)}
                    >
                      {accountTypeIcons[acc.type]}
                      <span className="text-sm">{acc.name}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className={cn(
                        "text-sm font-medium",
                        acc.current_balance >= 0 ? 'text-emerald-600' : 'text-red-500'
                      )}>
                        {formatCurrency(acc.current_balance)}
                      </span>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button 
                            variant="ghost" 
                            size="icon" 
                            className="h-6 w-6 opacity-0 group-hover:opacity-100 transition-opacity"
                          >
                            <MoreVertical className="h-4 w-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onClick={() => handleEdit(acc)}>
                            <Edit className="h-4 w-4 mr-2" />
                            Editar
                          </DropdownMenuItem>
                          <DropdownMenuItem 
                            className="text-red-500"
                            onClick={() => {
                              setAccountToDelete(acc);
                              setDeleteAccountDialogOpen(true);
                            }}
                          >
                            <Trash2 className="h-4 w-4 mr-2" />
                            Excluir
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </div>
                ))}
                <div className="border-t pt-2 flex items-center justify-between">
                  <span className="text-sm font-medium">Total</span>
                  <span className={cn(
                    "font-bold",
                    totalBalance >= 0 ? 'text-emerald-600' : 'text-red-500'
                  )}>
                    {formatCurrency(totalBalance)}
                  </span>
                </div>
              </div>
            </Card>
          </div>
        )}
      </div>

      {/* Account Dialog */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{editing ? 'Editar Conta' : 'Nova Conta'}</DialogTitle>
          </DialogHeader>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-2">
              <Label>Nome *</Label>
              <Input
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="Ex: Caixa Principal"
                required
              />
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Tipo *</Label>
                <Select value={form.type} onValueChange={(v) => setForm({ ...form, type: v })}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="caixa">Caixa</SelectItem>
                    <SelectItem value="banco">Banco</SelectItem>
                    <SelectItem value="cartao">Cartão</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Saldo Inicial</Label>
                <Input
                  type="number"
                  step="0.01"
                  value={form.initial_balance}
                  onChange={(e) => setForm({ ...form, initial_balance: e.target.value })}
                  disabled={!!editing}
                />
              </div>
            </div>

            {form.type === 'banco' && (
              <>
                <div className="space-y-2">
                  <Label>Banco</Label>
                  <Input
                    value={form.bank_name}
                    onChange={(e) => setForm({ ...form, bank_name: e.target.value })}
                    placeholder="Ex: Banco do Brasil"
                  />
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label>Agência</Label>
                    <Input
                      value={form.agency}
                      onChange={(e) => setForm({ ...form, agency: e.target.value })}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label>Conta</Label>
                    <Input
                      value={form.account_number}
                      onChange={(e) => setForm({ ...form, account_number: e.target.value })}
                    />
                  </div>
                </div>
              </>
            )}

            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit">Salvar</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Pay Invoice Dialog */}
      <Dialog open={payInvoiceDialogOpen} onOpenChange={v=>{if(!invoiceBusy.current)setPayInvoiceDialogOpen(v);}}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <CreditCard className="h-5 w-5" /> Pagar Fatura de Cartão
            </DialogTitle>
            <DialogDescription>
              Registra o pagamento das compras selecionadas pela conta de caixa ou banco. Selecione pelo vencimento das obrigações da fatura. O pagamento não altera a data de origem nem cria nova despesa.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handlePayInvoice} className="space-y-4">
            {(protectedCut||protectedReferencePresent('invoice'))&&<ProtectedOperationRecovery kind="invoice" revision={protectedRevision} onChanged={refreshProtected} allowExecution={protectedCut}/>}
            {cutBlocked&&<p role="status" className="text-xs text-muted-foreground">{cutMode==='paused'?'Corte pausado; consulte referências anteriores.':'Consultando modo de operação. Nenhuma gravação enquanto indisponível.'} <Button type="button" variant="outline" size="sm" onClick={()=>void consultCut()}>Consultar modo</Button></p>}
            {protectedCut&&<p className="text-xs text-muted-foreground">Modo protegido: solicitação, autorização e execução são etapas distintas. Nenhuma alternativa de gravação legada.</p>}
            {invoiceReview&&<p role="alert" className="text-sm text-destructive">Confira os movimentos e reabra a fatura antes de repetir.</p>}
            <div className="grid grid-cols-2 gap-4 rounded-lg border p-3">
              <div className="space-y-2"><Label>Vencimentos de</Label><Input type="date" disabled={payInvoiceSubmitting} value={payInvoiceStart} onChange={event => {setPayInvoiceStart(event.target.value);setInvoiceLoaded(null);}} /></div>
              <div className="space-y-2"><Label>Vencimentos até</Label><Input type="date" disabled={payInvoiceSubmitting} value={payInvoiceEnd} onChange={event => {setPayInvoiceEnd(event.target.value);setInvoiceLoaded(null);}} /></div>
              <Button type="button" variant="outline" className="col-span-2" disabled={!payInvoiceCardId||payInvoiceSubmitting||payInvoiceLoading} onClick={() => loadInvoiceEntries(payInvoiceCardId)}>Atualizar período da fatura</Button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Cartão de crédito *</Label>
                <Select value={payInvoiceCardId} disabled={payInvoiceSubmitting} onValueChange={loadInvoiceEntries}>
                  <SelectTrigger><SelectValue placeholder="Selecionar cartão" /></SelectTrigger>
                  <SelectContent>
                    {accounts.filter(a => a.is_active && a.type === 'cartao').map(a => (
                      <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Conta de pagamento (Caixa/Banco) *</Label>
                <Select value={payInvoiceBankId} disabled={payInvoiceSubmitting} onValueChange={setPayInvoiceBankId}>
                  <SelectTrigger><SelectValue placeholder="Selecionar conta" /></SelectTrigger>
                  <SelectContent>
                    {accounts.filter(a => a.is_active && a.type !== 'cartao').map(a => (
                      <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-2">
              <Label>Data do pagamento *</Label>
              <Input type="date" disabled={payInvoiceSubmitting} value={payInvoiceDate} onChange={(e) => setPayInvoiceDate(e.target.value)} required />
            </div>

            <div className="space-y-2">
              <Label>Compras pendentes {payInvoiceLoading && '(carregando...)'}</Label>
              {invoiceLoadError&&<p role="alert" className="text-sm text-destructive">{invoiceLoadError}</p>}
              {payInvoiceCardId&&!payInvoiceLoading&&!invoiceCurrent&&!invoiceLoadError&&<p role="status" className="text-sm text-muted-foreground">Atualize o período para conferir as compras antes de pagar.</p>}
              {invoiceCurrent&&!payInvoiceLoading&&payInvoiceEntries.length===0&&(
                <p className="text-sm text-muted-foreground">Nenhuma compra pendente neste cartão.</p>
              )}
              {invoiceCurrent&&payInvoiceEntries.length > 0 && (
                <div className="border rounded-md max-h-[300px] overflow-y-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="w-10">
                          <Checkbox
                            disabled={payInvoiceSubmitting||!payInvoiceEntries.some(x=>x.remaining!==null&&x.remaining>0)}
                            checked={payInvoiceEntries.some(x=>x.remaining!==null&&x.remaining>0)&&payInvoiceEntries.filter(x=>x.remaining!==null&&x.remaining>0).every(x=>x.selected)}
                            onCheckedChange={(v) => setPayInvoiceEntries(prev => prev.map(x => ({ ...x, selected: v===true&&x.remaining!==null&&x.remaining>0 })))}
                          />
                        </TableHead>
                        <TableHead>Vencimento</TableHead>
                        <TableHead>Descrição</TableHead>
                        <TableHead className="text-right">A pagar</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {payInvoiceEntries.map(x => (
                        <TableRow key={x.id}>
                          <TableCell>
                            <Checkbox
                              disabled={payInvoiceSubmitting||x.remaining===null||x.remaining<=0}
                              checked={x.selected}
                              onCheckedChange={(v) => setPayInvoiceEntries(prev => prev.map(p => p.id === x.id ? { ...p, selected: v===true&&p.remaining!==null&&p.remaining>0 } : p))}
                            />
                          </TableCell>
                          <TableCell>{format(parseISO(x.due_date), 'dd/MM/yyyy')}</TableCell>
                          <TableCell className="truncate max-w-[280px]" title={x.description}>{x.description}</TableCell>
                          <TableCell className="text-right font-medium">{x.remaining===null?'Revisar integridade':formatCurrency(x.remaining/100)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
              {invoiceCurrent&&invoiceSelected.length>0&&(
                <p className="text-sm text-right">
                  Total selecionado: <b>{invoiceSelectionValid?formatCurrency(invoiceTotal/100):'Não confirmado'}</b>
                </p>
              )}
            </div>

            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" disabled={payInvoiceSubmitting} onClick={() => setPayInvoiceDialogOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={cutBlocked||payInvoiceSubmitting||invoiceReview||payInvoiceLoading||!invoiceCurrent||!!invoiceLoadError||!invoiceSelectionValid||protectedReferencePresent('invoice')}>
                {payInvoiceSubmitting ? 'Processando...' : protectedCut?'Solicitar pagamento':'Pagar Fatura'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Transfer Dialog */}
      <Dialog open={transferDialogOpen} onOpenChange={v=>{if(!transferBusy.current)setTransferDialogOpen(v);}}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Transferência entre contas</DialogTitle>
          </DialogHeader>

          <form onSubmit={handleTransfer} className="space-y-4">
            {(protectedCut||protectedReferencePresent('transfer'))&&<ProtectedOperationRecovery kind="transfer" revision={protectedRevision} onChanged={refreshProtected} allowExecution={protectedCut}/>}
            {cutBlocked&&<p role="status" className="text-xs text-muted-foreground">{cutMode==='paused'?'Corte pausado; consulte referências anteriores.':'Consultando modo de operação. Nenhuma gravação enquanto indisponível.'} <Button type="button" variant="outline" size="sm" onClick={()=>void consultCut()}>Consultar modo</Button></p>}
            {protectedCut&&<p className="text-xs text-muted-foreground">Modo protegido: solicitação, autorização e execução são etapas distintas. Nenhuma alternativa de gravação legada.</p>}
            {transferReview&&<div role="alert" className="text-sm text-destructive space-y-2"><p>Confira a operação nas contas antes de reabrir o Financeiro. Não repita sem conferir.</p>{transferReference&&<p className="break-all">Referência: {transferReference}</p>}<Button type="button" variant="outline" onClick={()=>{setTransferDialogOpen(false);setTransferAuditFilter(transferReference);setTransferAuditOpen(true);}}>Conferir registros da operação</Button></div>}
            <div className="space-y-2">
              <Label>Conta de origem *</Label>
              <Select 
                value={transferForm.from_account} 
                onValueChange={(v) => setTransferForm({ ...transferForm, from_account: v })}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Selecionar conta" />
                </SelectTrigger>
                <SelectContent>
                  {accounts.filter(a=>a.is_active&&a.type!=='cartao'&&a.id!==transferForm.to_account).map((acc) => (
                    <SelectItem key={acc.id} value={acc.id}>{acc.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label>Conta de destino *</Label>
              <Select 
                value={transferForm.to_account} 
                onValueChange={(v) => setTransferForm({ ...transferForm, to_account: v })}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Selecionar conta" />
                </SelectTrigger>
                <SelectContent>
                  {accounts.filter(a => a.is_active&&a.type!=='cartao'&&a.id !== transferForm.from_account).map((acc) => (
                    <SelectItem key={acc.id} value={acc.id}>{acc.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label>Valor *</Label>
              <Input
                type="number"
                step="0.01"
                min="0.01"
                value={transferForm.value}
                onChange={(e) => setTransferForm({ ...transferForm, value: e.target.value })}
                placeholder="0,00"
                required
              />
            </div>

            <div className="space-y-2">
              <Label>Observações</Label>
              <Input
                value={transferForm.notes}
                onChange={(e) => setTransferForm({ ...transferForm, notes: e.target.value })}
                placeholder="Descrição da transferência"
              />
            </div>

            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" disabled={transferSubmitting} onClick={() => setTransferDialogOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={cutBlocked||transferSubmitting||transferReview||protectedReferencePresent('transfer')}>{transferSubmitting?"Processando...":protectedCut?'Solicitar transferência':'Transferir'}</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Adjust Balance Dialog */}
      <Dialog open={adjustDialogOpen} onOpenChange={v=>{if(!directBusy.current)setAdjustDialogOpen(v);}}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Ajustar saldo</DialogTitle>
          </DialogHeader>

          <form onSubmit={handleAdjustBalance} className="space-y-4">
            {directReview&&<p role="alert" className="text-sm text-destructive">Confira os registros antes de abrir uma nova operação. O legado ainda não grava todos os passos em uma transação.</p>}
            <div className="space-y-2">
              <Label>Conta *</Label>
              <Select 
                value={adjustForm.account_id} 
                onValueChange={(v) => {
                  const acc = accounts.find(a => a.id === v);
                  setAdjustForm({ 
                    ...adjustForm, 
                    account_id: v,
                    new_balance: acc?.current_balance.toString() || '',
                  });
                }}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Selecionar conta" />
                </SelectTrigger>
                <SelectContent>
                  {accounts.filter(a=>a.is_active&&a.type!=='cartao').map((acc) => (
                    <SelectItem key={acc.id} value={acc.id}>
                      {acc.name} - Saldo atual: {formatCurrency(acc.current_balance)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label>Novo saldo *</Label>
              <Input
                type="number"
                step="0.01"
                value={adjustForm.new_balance}
                onChange={(e) => setAdjustForm({ ...adjustForm, new_balance: e.target.value })}
                placeholder="0,00"
                required
              />
            </div>

            <div className="space-y-2">
              <Label>Motivo do ajuste</Label>
              <Input
                value={adjustForm.notes}
                onChange={(e) => setAdjustForm({ ...adjustForm, notes: e.target.value })}
                placeholder="Ex: Conferência de caixa"
              />
            </div>

            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" disabled={directSubmitting} onClick={() => setAdjustDialogOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={directSubmitting||directReview}>Ajustar</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Entry Dialog - Lançamento caixa */}
      <Dialog open={entryDialogOpen} onOpenChange={v=>{if(!directBusy.current)setEntryDialogOpen(v);}}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Lançamento caixa</DialogTitle>
            <p className="text-sm text-muted-foreground">(*) Campos obrigatórios</p>
          </DialogHeader>

          <form onSubmit={handleCreateEntry} className="space-y-4">
            {directReview&&<p role="alert" className="text-sm text-destructive">Confira os registros antes de abrir uma nova operação. O legado ainda não grava todos os passos em uma transação.</p>}
            {/* Categoria */}
            <div className="space-y-2">
              <Label>Categoria</Label>
              <Select 
                value={entryForm.category_id || 'none'} 
                onValueChange={(v) => setEntryForm({ ...entryForm, category_id: v === 'none' ? '' : v })}
              >
                <SelectTrigger className="bg-emerald-50 border-emerald-200">
                  <SelectValue placeholder="Sem categoria" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Sem categoria</SelectItem>
                  {filteredCategories.map((cat) => (
                    <SelectItem key={cat.id} value={cat.id}>{cat.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Data, Valor, Tipo */}
            <div className="grid grid-cols-3 gap-4">
              <div className="space-y-2">
                <Label>Data *</Label>
                <div className="relative">
                  <Input
                    type="date"
                    value={entryForm.date}
                    onChange={(e) => setEntryForm({ ...entryForm, date: e.target.value })}
                    required
                    className="pr-8"
                  />
                  <Calendar className="absolute right-2 top-1/2 -translate-y-1/2 h-4 w-4 text-emerald-600 pointer-events-none" />
                </div>
              </div>
              <div className="space-y-2">
                <Label>Valor (R$) *</Label>
                <Input
                  type="number"
                  step="0.01"
                  min="0.01"
                  value={entryForm.value}
                  onChange={(e) => setEntryForm({ ...entryForm, value: e.target.value })}
                  placeholder="0,00"
                  required
                />
              </div>
              <div className="space-y-2">
                <Label>Tipo</Label>
                <Select 
                  value={entryForm.type} 
                  onValueChange={(v) => setEntryForm({ ...entryForm, type: v as 'pagar' | 'receber', category_id: '' })}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="pagar">Saída</SelectItem>
                    <SelectItem value="receber">Entrada</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            {/* Competência e Conta */}
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Competência *</Label>
                <div className="relative">
                  <Input
                    type="date"
                    value={entryForm.competence_date}
                    onChange={(e) => setEntryForm({ ...entryForm, competence_date: e.target.value })}
                    required
                    className="pr-8"
                  />
                  <Calendar className="absolute right-2 top-1/2 -translate-y-1/2 h-4 w-4 text-emerald-600 pointer-events-none" />
                </div>
              </div>
              <div className="space-y-2">
                <Label>Conta financeira</Label>
                <Select 
                  value={entryForm.account_id} 
                  onValueChange={(v) => setEntryForm({ ...entryForm, account_id: v })}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Selecionar conta" />
                  </SelectTrigger>
                  <SelectContent>
                    {accounts.filter(a=>a.is_active&&a.type!=='cartao').map((acc) => (
                      <SelectItem key={acc.id} value={acc.id}>{acc.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2"><Label>Canal de venda</Label><Select value={entryForm.sales_channel || 'none'} onValueChange={v => setEntryForm({ ...entryForm, sales_channel: v === 'none' ? '' : v })}><SelectTrigger><SelectValue placeholder="Não informado" /></SelectTrigger><SelectContent><SelectItem value="none">Não se aplica</SelectItem>{SALES_CHANNELS.map(item => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}</SelectContent></Select></div>
              <div className="space-y-2"><Label>Conta do canal</Label><Input value={entryForm.marketplace_account} onChange={e => setEntryForm({ ...entryForm, marketplace_account: e.target.value })} placeholder="Ex.: Shopee Viviane" /></div>
            </div>

            {/* Histórico */}
            <div className="space-y-2">
              <Label>Histórico *</Label>
              <Textarea
                value={entryForm.description}
                onChange={(e) => setEntryForm({ ...entryForm, description: e.target.value })}
                placeholder="Descrição do lançamento"
                required
                rows={3}
              />
            </div>

            {/* Cliente/Fornecedor */}
            <div className="space-y-2">
              <Label className="flex items-center gap-1">
                Cliente ou fornecedor 
                <span className="text-blue-500 cursor-help">ℹ</span>
              </Label>
              <div className="flex gap-2">
                <Select value={entryForm.contact_id || 'none'} onValueChange={(value) => {
                  const selected = contacts.find(contact => contact.id === value);
                  setEntryForm({ ...entryForm, contact_id: value === 'none' ? '' : value, contact_name: selected?.name || '' });
                }}>
                  <SelectTrigger className="flex-1"><SelectValue placeholder="Selecionar cliente/fornecedor" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Sem vínculo</SelectItem>
                    {contacts.filter(contact => contact.is_active).map(contact => <SelectItem key={contact.id} value={contact.id}>{contact.name}</SelectItem>)}
                  </SelectContent>
                </Select>
                <Button 
                  type="button" 
                  variant="outline" 
                  size="icon"
                  onClick={() => setContactDialogOpen(true)}
                >
                  <Plus className="h-4 w-4" />
                </Button>
              </div>
            </div>

            {/* Separator */}
            <div className="border-t border-dashed pt-4" />

            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" disabled={directSubmitting} onClick={() => setEntryDialogOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={directSubmitting||directReview} className="bg-emerald-600 hover:bg-emerald-700">
                Salvar
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Contact Form Dialog */}
      <ContactFormDialog
        open={contactDialogOpen}
        onOpenChange={setContactDialogOpen}
        onSave={async (data) => {
          const created = await createContact(data);
          setContactDialogOpen(false);
          if (data.name) {
            setEntryForm({ ...entryForm, contact_id: created.id, contact_name: data.name });
          }
        }}
      />

      {reviewMovementId&&<MovementReviewDialog key={reviewMovementId} movementId={reviewMovementId} onClose={()=>setReviewMovementId(null)}/>}

      {/* Delete Account Dialog */}
      <AlertDialog open={deleteAccountDialogOpen} onOpenChange={setDeleteAccountDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Confirmar exclusão</AlertDialogTitle>
            <AlertDialogDescription>
              Tem certeza que deseja excluir esta conta? Esta ação não pode ser desfeita.
              {accountToDelete?.name && (
                <span className="block mt-2 font-medium">
                  "{accountToDelete.name}"
                </span>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setAccountToDelete(null)}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              className="bg-red-500 hover:bg-red-600"
              onClick={handleDeleteAccount}
            >
              Excluir
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
