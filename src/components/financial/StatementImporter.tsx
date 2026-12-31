import { FinancialDialogContent as DialogContent } from './FinancialDialogContent';
import { statementOrigin } from '@/lib/financial/bankingWorkspace';
import { scopeBusinessQuery } from '@/lib/financial/businessContext';
import { useState, useMemo, useRef, useEffect } from 'react';
import {proposeEvidenceGroups,buildEvidencePayload,validEvidenceGroup,legacyEvidenceState,type EvidenceGroup,type EvidenceMovement} from '@/lib/financial/statementEvidence';
import {suggestExactMovements,isTransferDescription,needsTransferReview,hasExistingStatementFact,distinctDailyBankFact,distinctDailyBatchRows} from '@/lib/financial/statementExactMatches';
import {parseMercadoPagoText,parseMercadoPagoCells} from '@/lib/financial/mercadoPagoStatement';
import {isMercadoPagoCollection} from '@/lib/financial/mercadoPagoCollection';
import {MercadoPagoCollectionImport} from './MercadoPagoCollectionImport';
import {reconcileMercadoPagoCredits} from '@/lib/financial/mercadoPagoExistingCredit';
import { Dialog, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Checkbox } from '@/components/ui/checkbox';
import { Badge } from '@/components/ui/badge';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Command, CommandEmpty, CommandGroup, CommandItem, CommandList, CommandInput } from '@/components/ui/command';
import { useToast } from '@/hooks/use-toast';
import { FinancialAccount, FinancialCategory } from '@/hooks/useFinancial';
import { supabase } from '@/integrations/supabase/client';
import { CardRegularizationPreview } from './CardRegularizationPreview';
import { CardOwnerReview } from './CardOwnerReview';
import { decodeCardWriterStatus } from '@/lib/financial/cardOwnerStatus';
import { Upload, FileText, Trash2, Loader2, AlertTriangle, CheckCircle2, XCircle, Sparkles, User, Package, X, Info } from 'lucide-react';
import { addDays, format, parse as parseDate, isValid, parseISO } from 'date-fns';
import * as XLSX from 'xlsx';
import { buildUnverifiedStatementPreview,buildLegacyStatementComparison,movementMetadataMissing } from '@/lib/financial/statementPreview';
import {readFinancialPages} from '@/lib/financial/readFinancialPages';
import {moneyCents as exactMoneyCents,remainingCents} from '@/lib/financial/manualMoney';
import {readCardOfxHeader,reviewCardStatement,prepareCardPurchases,groupCardPayments,type CardEntry,type CardPaymentGroup,type CardPaymentMovement,type CardNearbyEntry} from '@/lib/financial/cardStatementReview';

export type RowStatus = 'nova' | 'duplicada' | 'ja_importada' | 'legado' | 'ignorada' | 'erro';

type StatementCandidate={id:string;entryId:string;mode:'entry'|'movement';description:string;date:string;value:string;accountId:string|null;eligible:boolean;reason:string};
const decimalSource=(v:unknown)=>String(v).replace(/(\.\d*?)0+$/,'$1').replace(/\.$/,'');
export interface ParsedRow {
  id: string;
  selected: boolean;
  date: string; // yyyy-MM-dd
  description: string;
  type: 'entrada' | 'saida';
  value: number;
  categoryId?: string;
  contactId?: string;
  contactName?: string;
  orderId?: string;
  orderNumber?: string;
  status: RowStatus;
  statusMessage?: string;
  hash: string;
  externalId?: string;
  reconciliationMode?: 'new' | 'entry' | 'movement';
  candidateCount?: number;
  candidates?: StatementCandidate[];
  chosenCandidate?: string;
}

interface StatementImporterProps {
  initialAccountId?: string;
  initialMode?: 'statement' | 'collection';
  open: boolean;
  onOpenChange: (open: boolean) => void;
  accounts: FinancialAccount[];
  categories: FinancialCategory[];
  onImported?: () => void;
}

const ACCEPTED = '.csv,.xls,.xlsx,.txt,.ofx,.pdf';
const moneyCents=(value:number|null)=>value===null?'Não confirmado':(value/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});

// Keyword → category-name rules for simple auto-categorization
const KEYWORD_RULES: { pattern: RegExp; category: string; type?: 'entrada' | 'saida' }[] = [
  { pattern: /pix\s+recebid/i, category: 'Receita', type: 'entrada' },
  { pattern: /shopee/i, category: 'Marketplace' },
  { pattern: /mercado\s*livre|mercadolivre|mercadopago|mercado\s*pago/i, category: 'Marketplace' },
  { pattern: /uber|99\s*app|cabify/i, category: 'Transporte' },
  { pattern: /posto|combust[íi]vel|shell|ipiranga|petrobras/i, category: 'Combustível' },
  { pattern: /energia|cemig|light|enel|coelba|copel|celesc/i, category: 'Energia' },
  { pattern: /fornecedor/i, category: 'Fornecedor' },
];

function uid() {
  return Math.random().toString(36).slice(2, 10);
}

function normalizeDescription(raw: string): string {
  return (raw || '')
    .toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

async function sha256(str: string): Promise<string> {
  const enc = new TextEncoder().encode(str);
  const buf = await crypto.subtle.digest('SHA-256', enc);
  return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
}

function normalizeNumber(raw: string): number {
  if (!raw) return 0;
  let s = raw.trim().replace(/[R$\s]/g, '');
  const isNeg = /^\(.*\)$/.test(s) || s.startsWith('-');
  s = s.replace(/[()-]/g, '');
  if (s.includes(',') && s.includes('.')) {
    s = s.replace(/\./g, '').replace(',', '.');
  } else if (s.includes(',')) {
    s = s.replace(',', '.');
  }
  const n = parseFloat(s);
  if (isNaN(n)) return 0;
  return isNeg ? -n : n;
}

function tryParseDate(raw: string): string {
  if (!raw) return '';
  const s = raw.trim();
  const patterns = ['dd/MM/yyyy', 'dd-MM-yyyy', 'yyyy-MM-dd', 'dd/MM/yy', 'yyyyMMdd', 'MM/dd/yyyy'];
  for (const p of patterns) {
    const d = parseDate(s, p, new Date());
    if (isValid(d)) return format(d, 'yyyy-MM-dd');
  }
  const d = new Date(s);
  if (isValid(d)) return format(d, 'yyyy-MM-dd');
  return '';
}

function makeRow(date: string, description: string, value: number): Omit<ParsedRow, 'hash' | 'status'> {
  return {
    id: uid(),
    selected: true,
    date,
    description: description.trim(),
    type: value >= 0 ? 'entrada' : 'saida',
    value: Math.abs(value),
  };
}

function parseCSVLike(text: string, delimiter?: string): Omit<ParsedRow, 'hash' | 'status'>[] {
  if(isMercadoPagoCollection(text))throw Error('Relatório de vendas Mercado Pago: utilize a opção Relatório de vendas Mercado Pago deste importador. Não é extrato bancário.');
  const mp=parseMercadoPagoText(text,delimiter);
  if(mp!==null)return mp.map(row=>({...row,id:uid(),selected:true}));
  const lines = text.split(/\r?\n/).filter(l => l.trim());
  if (!lines.length) return [];
  const delim = delimiter || (lines[0].includes(';') ? ';' : lines[0].includes('\t') ? '\t' : ',');
  const rows: Omit<ParsedRow, 'hash' | 'status'>[] = [];
  const first = lines[0].toLowerCase();
  const hasHeader = /data|date|descri|hist|valor|amount/.test(first);
  const start = hasHeader ? 1 : 0;
  let dateIdx = 0, descIdx = 1, valueIdx = 2;
  if (hasHeader) {
    const cols = lines[0].split(delim).map(c => c.toLowerCase().trim());
    cols.forEach((c, i) => {
      if (/data|date/.test(c)) dateIdx = i;
      else if (/descri|hist|memo|lanc/.test(c)) descIdx = i;
      else if (/valor|amount|montante|credito|debito/.test(c)) valueIdx = i;
    });
  }
  for (let i = start; i < lines.length; i++) {
    const cols = lines[i].split(delim);
    if (cols.length < 2) continue;
    const date = tryParseDate(cols[dateIdx] || '');
    const desc = (cols[descIdx] || '').replace(/^"|"$/g, '');
    const value = normalizeNumber(cols[valueIdx] || '0');
    if (!value && !desc) continue;
    rows.push(makeRow(date, desc, value));
  }
  return rows;
}

function parseOFX(text: string): Omit<ParsedRow, 'hash' | 'status'>[] {
  const rows: Omit<ParsedRow, 'hash' | 'status'>[] = [];
  const stmts = text.match(/<STMTTRN>[\s\S]*?<\/STMTTRN>/gi) || [];
  for (const s of stmts) {
    const amt = normalizeNumber((s.match(/<TRNAMT>([^<\r\n]+)/i)?.[1] || '0'));
    const dt = (s.match(/<DTPOSTED>([^<\r\n]+)/i)?.[1] || '').slice(0, 8);
    const memo = (s.match(/<MEMO>([^<\r\n]+)/i)?.[1] || '') || (s.match(/<NAME>([^<\r\n]+)/i)?.[1] || '');
    const externalId = (s.match(/<FITID>([^<\r\n]+)/i)?.[1] || '').trim();
    const date = dt.length === 8 ? `${dt.slice(0, 4)}-${dt.slice(4, 6)}-${dt.slice(6, 8)}` : tryParseDate(dt);
    rows.push({ ...makeRow(date, memo, amt), externalId });
  }
  return rows;
}

async function parseXLSX(file: File): Promise<Omit<ParsedRow, 'hash' | 'status'>[]> {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array', cellDates: true });
  const sheet = wb.Sheets[wb.SheetNames[0]];
  const aoa: any[][] = XLSX.utils.sheet_to_json(sheet, { header: 1, raw: false, dateNF: 'yyyy-mm-dd' });
  const cells=aoa.map(r=>(r||[]).map(c=>c==null?'':String(c)));
  const mp=parseMercadoPagoCells(cells);
  if(mp!==null)return mp.map(row=>({...row,id:uid(),selected:true}));
  const csv = cells.map(r=>r.join(';')).join('\n');
  return parseCSVLike(csv, ';');
}

async function parsePDF(file: File): Promise<Omit<ParsedRow, 'hash' | 'status'>[]> {
  const pdfjs: any = await import('pdfjs-dist/build/pdf.mjs');
  try {
    const workerSrc = (await import('pdfjs-dist/build/pdf.worker.mjs?url')).default;
    pdfjs.GlobalWorkerOptions.workerSrc = workerSrc;
  } catch {
    pdfjs.GlobalWorkerOptions.workerSrc = '';
  }
  const buf = await file.arrayBuffer();
  const pdf = await pdfjs.getDocument({ data: buf }).promise;
  let text = '';
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const content = await page.getTextContent();
    const items = content.items as any[];
    const linesMap = new Map<number, string[]>();
    for (const it of items) {
      const y = Math.round(it.transform[5]);
      if (!linesMap.has(y)) linesMap.set(y, []);
      linesMap.get(y)!.push(it.str);
    }
    const ys = Array.from(linesMap.keys()).sort((a, b) => b - a);
    for (const y of ys) text += linesMap.get(y)!.join(' ') + '\n';
  }
  const rows: Omit<ParsedRow, 'hash' | 'status'>[] = [];
  if(/\b(?:TRANSACTION_TYPE|TRANSACTION_NET_AMOUNT|INITIAL_BALANCE)\b/i.test(text))throw Error('Extrato Mercado Pago: utilize o CSV ou Excel original para conferir colunas e saldos.');
  const re = /(\d{2}\/\d{2}\/\d{2,4})\s+(.+?)\s+(-?\(?R?\$?\s?[\d\.,]+\)?)\s*$/;
  for (const line of text.split(/\n/)) {
    const m = line.trim().match(re);
    if (!m) continue;
    rows.push(makeRow(tryParseDate(m[1]), m[2], normalizeNumber(m[3])));
  }
  return rows;
}

async function parseFile(file: File): Promise<Omit<ParsedRow, 'hash' | 'status'>[]> {
  const name = file.name.toLowerCase();
  if (name.endsWith('.xls') || name.endsWith('.xlsx')) return parseXLSX(file);
  const text = await file.text();
  if (name.endsWith('.ofx')) return parseOFX(text);
  if (name.endsWith('.pdf')) return parsePDF(file);
  return parseCSVLike(text);
}

function fileExtension(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot >= 0 ? name.slice(dot + 1).toLowerCase() : '';
}

function computeHashKey(accountId: string, r: { date: string; value: number; type: 'entrada' | 'saida'; description: string; externalId?: string }): string {
  // O Nubank reutiliza FITID para lançamentos diferentes (ex.: compra e IOF).
  // O identificador bancário continua sendo usado, mas junto aos dados que distinguem a transação.
  if (r.externalId) return [accountId, 'ofx', r.externalId, r.date, r.value.toFixed(2), r.type, normalizeDescription(r.description)].join('|');
  return [accountId, r.date, r.value.toFixed(2), r.type, normalizeDescription(r.description)].join('|');
}

function ContactCell({
  value,
  onChange,
}: {
  value?: { id: string; name: string };
  onChange: (v?: { id: string; name: string }) => void;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [results, setResults] = useState<{ id: string; name: string; type: string }[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    const t = setTimeout(async () => {
      setLoading(true);
      let q = supabase
        .from('contacts')
        .select('id, name, type')
        .eq('is_active', true)
        .order('name')
        .limit(20);
      if (search.trim().length >= 2) {
        q = q.or(`name.ilike.%${search}%,fantasy_name.ilike.%${search}%,document.ilike.%${search}%`);
      }
      const { data } = await q;
      setResults((data as any) || []);
      setLoading(false);
    }, 200);
    return () => clearTimeout(t);
  }, [search, open]);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" className="w-full justify-start h-9 font-normal">
          {value ? (
            <span className="flex items-center gap-1 min-w-0">
              <User className="h-3 w-3 shrink-0" />
              <span className="truncate">{value.name}</span>
            </span>
          ) : (
            <span className="text-muted-foreground flex items-center gap-1">
              <User className="h-3 w-3" /> Cliente/Fornecedor
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="p-0 w-72" align="start">
        <Command shouldFilter={false}>
          <CommandInput placeholder="Buscar contato..." value={search} onValueChange={setSearch} />
          <CommandList>
            {loading ? (
              <div className="p-3 text-sm text-muted-foreground text-center">Buscando...</div>
            ) : (
              <>
                {value && (
                  <CommandGroup>
                    <CommandItem
                      value="__clear__"
                      onSelect={() => {
                        onChange(undefined);
                        setOpen(false);
                      }}
                    >
                      <X className="h-3 w-3 mr-2" /> Remover vínculo
                    </CommandItem>
                  </CommandGroup>
                )}
                <CommandGroup>
                  {results.length === 0 ? (
                    <CommandEmpty>Nenhum contato</CommandEmpty>
                  ) : (
                    results.map((c) => (
                      <CommandItem
                        key={c.id}
                        value={c.id}
                        onSelect={() => {
                          onChange({ id: c.id, name: c.name });
                          setOpen(false);
                        }}
                      >
                        <User className="h-3 w-3 mr-2" />
                        <span className="truncate">{c.name}</span>
                        <span className="ml-auto text-[10px] text-muted-foreground">{c.type}</span>
                      </CommandItem>
                    ))
                  )}
                </CommandGroup>
              </>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

function OrderCell({
  value,
  contactId,
  onChange,
}: {
  value?: { id: string; number: string };
  contactId?: string;
  onChange: (v?: { id: string; number: string }) => void;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [results, setResults] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    const t = setTimeout(async () => {
      setLoading(true);
      let q = supabase
        .from('orders')
        .select('id, order_number, total_amount, order_date, contact:contacts(name)')
        .order('order_date', { ascending: false })
        .limit(20);
      if (contactId) q = q.eq('contact_id', contactId);
      if (search.trim().length >= 1) q = q.ilike('order_number', `%${search}%`);
      const { data } = await q;
      setResults((data as any) || []);
      setLoading(false);
    }, 200);
    return () => clearTimeout(t);
  }, [search, open, contactId]);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" className="w-full justify-start h-9 font-normal">
          {value ? (
            <span className="flex items-center gap-1 min-w-0">
              <Package className="h-3 w-3 shrink-0" />
              <span className="truncate">#{value.number}</span>
            </span>
          ) : (
            <span className="text-muted-foreground flex items-center gap-1">
              <Package className="h-3 w-3" /> Pedido
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="p-0 w-80" align="start">
        <Command shouldFilter={false}>
          <CommandInput placeholder="Buscar por nº do pedido..." value={search} onValueChange={setSearch} />
          <CommandList>
            {loading ? (
              <div className="p-3 text-sm text-muted-foreground text-center">Buscando...</div>
            ) : (
              <>
                {value && (
                  <CommandGroup>
                    <CommandItem
                      value="__clear__"
                      onSelect={() => {
                        onChange(undefined);
                        setOpen(false);
                      }}
                    >
                      <X className="h-3 w-3 mr-2" /> Remover vínculo
                    </CommandItem>
                  </CommandGroup>
                )}
                <CommandGroup>
                  {results.length === 0 ? (
                    <CommandEmpty>Nenhum pedido</CommandEmpty>
                  ) : (
                    results.map((o: any) => (
                      <CommandItem
                        key={o.id}
                        value={o.id}
                        onSelect={() => {
                          onChange({ id: o.id, number: o.order_number || o.id.slice(0, 6) });
                          setOpen(false);
                        }}
                      >
                        <Package className="h-3 w-3 mr-2" />
                        <div className="flex flex-col min-w-0">
                          <span className="truncate">#{o.order_number} — {o.contact?.name || 'sem contato'}</span>
                          <span className="text-[10px] text-muted-foreground">
                            {o.order_date} · R$ {Number(o.total_amount || 0).toFixed(2)}
                          </span>
                        </div>
                      </CommandItem>
                    ))
                  )}
                </CommandGroup>
              </>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

export function StatementImporter({ open, onOpenChange, accounts, categories, onImported, initialMode, initialAccountId }: StatementImporterProps) {
  const { toast } = useToast();
  const [collectionMode,setCollectionMode]=useState(initialMode==='collection');
  const initial = statementOrigin(accounts, initialAccountId);
  const [originType, setOriginType] = useState<'banco' | 'cartao'>(initial.origin);
  const [accountId, setAccountId] = useState<string>(initial.accountId);
  const [file, setFile] = useState<File | null>(null);
  const [rows, setRows] = useState<ParsedRow[]>([]);
  const [evidenceMovements,setEvidenceMovements]=useState<EvidenceMovement[]>([]);
  const [evidenceReady,setEvidenceReady]=useState(false);
  const [evidenceSelected,setEvidenceSelected]=useState<string[]>([]);
  const [manualEvidence,setManualEvidence]=useState<Record<string,string[]>>({});
  const [reading, setReading] = useState(false);
  const readingRef=useRef(false);
  const [blockedPreview,setBlockedPreview]=useState<ReturnType<typeof buildUnverifiedStatementPreview>|null>(null);
  const [importing, setImporting] = useState(false);
  const [cardReview,setCardReview]=useState<ReturnType<typeof reviewCardStatement>|null>(null);
  const [cardDraft,setCardDraft]=useState<ReturnType<typeof prepareCardPurchases>|null>(null);
  const [cardChoices,setCardChoices]=useState<Record<string,{selected:boolean;categoryId:string}>>({});
  const [cardReady,setCardReady]=useState(false);
  const [legacyReviewReady,setLegacyReviewReady]=useState(false);
  const [ownerReviewReady,setOwnerReviewReady]=useState(false);
  const [residualId,setResidualId]=useState('');
  type ResidualRow={hash:string;mode:'new'|'link'|'date';source_date:string;due_date:string|null;description:string;amount:string|number;category_id:string;entry_id?:string};
  type ResidualPreview={contract:string;id:string;account_id:string;file_name:string;file_digest:string;rows:ResidualRow[];expires_at:string;receipt:unknown};
  const [residualPreview,setResidualPreview]=useState<ResidualPreview|null>(null);
  const [residualConfirmed,setResidualConfirmed]=useState(false);
  const [residualSchemaReady,setResidualSchemaReady]=useState(false);
  useEffect(()=>{setResidualId('');setResidualPreview(null);setResidualConfirmed(false);},[open,accountId,file,cardReview]);
  const [cardStatusRefresh,setCardStatusRefresh]=useState(0);
  const [authorizationRequest,setAuthorizationRequest]=useState<{accountId:string;requestId:string;expiresAt:string}|null>(null);
  const [requestingAuthorization,setRequestingAuthorization]=useState(false);
  const requestingAuthorizationRef=useRef(false);
  useEffect(()=>{setAuthorizationRequest(null);},[open,accountId]);
  useEffect(()=>{
    let active=true;setCardReady(false);setLegacyReviewReady(false);setOwnerReviewReady(false);
    if(open&&originType==='cartao'&&accountId)void Promise.resolve((supabase.rpc as any)('fin_e3_card_writer_status_v1',{p_account:accountId})).then(({data,error})=>{if(active){const status=decodeCardWriterStatus(data,accountId,error);setCardReady(status.ordinary);setLegacyReviewReady(status.legacyReview);setOwnerReviewReady(status.ownerReview);}},()=>{if(active){setCardReady(false);setLegacyReviewReady(false);setOwnerReviewReady(false);}});
    return()=>{active=false;};
  },[open,originType,accountId,cardStatusRefresh]);
  const [writerReady,setWriterReady]=useState(false);
  const [writerRefresh,setWriterRefresh]=useState(0);
  useEffect(()=>{
    let active=true;setWriterReady(false);
    if(open&&originType==='banco'&&accountId&&accounts.some(a=>a.id===accountId&&a.type==='banco'&&a.is_active)) void Promise.resolve((supabase.rpc as any)('fin_e3_statement_writer_status_v1')).then(({data,error})=>{if(active)setWriterReady(!error&&data?.contract==='fin-e3-statement-v1'&&data?.ready===true);},()=>{if(active)setWriterReady(false);});
    return ()=>{active=false;};
  },[open,writerRefresh,originType,accountId,accounts]);
  const submitting=useRef(false);
  const [reviewRequired,setReviewRequired]=useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const isCreditCard = originType === 'cartao';
  const filteredAccounts = useMemo(
    () => accounts.filter(a => a.is_active && (isCreditCard ? a.type === 'cartao' : a.type !== 'cartao')),
    [accounts, isCreditCard]
  );

  const activeCategories = useMemo(() => categories.filter(c => c.is_active), [categories]);

  const findCategoryByKeyword = (description: string, type: 'entrada' | 'saida'): string | undefined => {
    for (const rule of KEYWORD_RULES) {
      if (rule.pattern.test(description)) {
        const wanted = rule.category.toLowerCase();
        const wantedType = type === 'entrada' ? 'receber' : 'pagar';
        const match = activeCategories.find(c =>
          c.name.toLowerCase() === wanted &&
          (c.type === 'ambos' || c.type === wantedType)
        );
        if (match) return match.id;
      }
    }
    return undefined;
  };

  const reset = () => {
    setCollectionMode(false);
    setOriginType('banco');
    setAccountId('');
    setFile(null);
    setRows([]);setEvidenceMovements([]);setEvidenceReady(false);setEvidenceSelected([]);setManualEvidence({});setReviewRequired(false);setBlockedPreview(null);setCardReview(null);setCardDraft(null);setCardChoices({});
  };

  const handleClose = () => {
    if(submitting.current||readingRef.current)return;
    reset();
    onOpenChange(false);
  };

  const classifyRows = async (raw: Omit<ParsedRow, 'hash' | 'status'>[]): Promise<ParsedRow[]> => {
    const dates = raw.map(r => r.date).filter(d=>d && isValid(parseISO(d)));
    const minDate = dates.length ? dates.reduce((a, b) => (a < b ? a : b)) : null;
    const maxDate = dates.length ? dates.reduce((a, b) => (a > b ? a : b)) : null;

    if(raw.length>300) throw new Error('Leia o extrato em lotes de até 300 linhas para conferir todas as correspondências.');
    const hashes: string[] = [];
    const rowsWithHash = await Promise.all(raw.map(async r => {
      const h = await sha256(computeHashKey(accountId, r));
      hashes.push(h);
      return { ...r, hash: h };
    }));

    const rangeStart = minDate ? format(addDays(parseISO(minDate), -7), 'yyyy-MM-dd') : null;
    const rangeEnd = maxDate ? format(addDays(parseISO(maxDate), 7), 'yyyy-MM-dd') : null;
    const paged=async(q:any)=>({data:await readFinancialPages<any>((from,to)=>q.order('id').range(from,to)),error:null});
    const hashLookup=async(table:'financial_entries'|'financial_movements')=>{
      const unique=[...new Set(hashes)],data:any[]=[];
      for(let i=0;i<unique.length;i+=50){
        const result=await paged(scopeBusinessQuery((supabase as any).from(table).select('id,import_hash',{count:'exact'})).in('import_hash',unique.slice(i,i+50)));
        data.push(...result.data);
      }
      return {data,error:null};
    };
    const [existingByRange, existingByHash, movementByRange, movementByHash, historyRes] = await (Promise.all([
      minDate && maxDate
        ? paged(scopeBusinessQuery(supabase
            .from('financial_entries')
            .select('id,type,value:value::text,value_paid:value_paid::text,due_date,payment_date,description,import_hash,import_source,lifecycle_status,account_id,is_conciliated,order_id,purchase_order_id,external_freight_purchase_order_id,value_supplier_credit', {count:'exact'}))
            .eq('lifecycle_status','active')
            .or(`account_id.eq.${accountId},account_id.is.null`)
            .gte('due_date', rangeStart!)
            .lte('due_date', rangeEnd!))
        : Promise.resolve({ data: [] as any[], error: null }),
      hashLookup('financial_entries'),
      minDate && maxDate && !isCreditCard
        ? paged(scopeBusinessQuery((supabase as any)
            .from('financial_movements')
            .select('id,entry_id,account_id,value:value::text,movement_date,notes,import_hash,import_source,import_external_id,import_file_type,imported_at,entry:financial_entries!financial_movements_entry_id_fkey!inner(id,type,description,lifecycle_status,account_id,is_conciliated,value:value::text,value_paid:value_paid::text,import_hash,import_transaction_date,import_source)', {count:'exact'}))
            .or(`account_id.eq.${accountId},account_id.is.null`)
            .gte('movement_date', rangeStart!)
            .lte('movement_date', rangeEnd!))
        : Promise.resolve({ data: [] as any[], error: null }),
      hashLookup('financial_movements'),
      scopeBusinessQuery(supabase
        .from('financial_entries')
        .select('description, type, category_id, contact_id, contact:contacts(id, name)'))
        .not('description', 'is', null)
        .order('updated_at', { ascending: false })
        .limit(2000),
    ]) as Promise<any[]>);

    if([existingByRange,existingByHash,movementByRange,movementByHash].some(r=>r.error || (r.count!=null && r.count!==(r.data||[]).length))) throw new Error('Não foi possível verificar todas as duplicidades. Nenhuma importação liberada.');
    const externalFrequency=new Map<string,number>();
    for(const r of rowsWithHash)if(r.externalId?.trim())externalFrequency.set(r.externalId,(externalFrequency.get(r.externalId)||0)+1);
    const existingExternal=new Map<string,Set<string>>();
    if(!isCreditCard){
      const ids=[...externalFrequency.keys()];
      for(let i=0;i<ids.length;i+=50){
        const observed=await paged(scopeBusinessQuery((supabase as any).from('financial_movements').select('id,import_external_id,import_hash',{count:'exact'})).eq('account_id',accountId).in('import_external_id',ids.slice(i,i+50)));
        for(const m of observed.data){if(!existingExternal.has(m.import_external_id))existingExternal.set(m.import_external_id,new Set());existingExternal.get(m.import_external_id)!.add(m.import_hash??'');}
      }
    }
    const frequency=new Map<string,number>();
    for(const h of hashes)frequency.set(h,(frequency.get(h)||0)+1);
    // Build suggestion maps from history
    const catFreq = new Map<string, Map<string, number>>();
    const contactFreq = new Map<string, Map<string, { count: number; name: string }>>();
    const tokenFreq = new Map<string, { cat: Map<string, number>; contact: Map<string, { count: number; name: string }> }>();

    for (const h of ((historyRes as any).data || []) as any[]) {
      const desc = normalizeDescription(h.description || '');
      if (!desc) continue;
      const typeKey = `${desc}|${h.type}`;
      if (h.category_id) {
        if (!catFreq.has(typeKey)) catFreq.set(typeKey, new Map());
        const m = catFreq.get(typeKey)!;
        m.set(h.category_id, (m.get(h.category_id) || 0) + 1);
      }
      if (h.contact_id) {
        if (!contactFreq.has(typeKey)) contactFreq.set(typeKey, new Map());
        const m = contactFreq.get(typeKey)!;
        const prev = m.get(h.contact_id);
        m.set(h.contact_id, { count: (prev?.count || 0) + 1, name: prev?.name || h.contact?.name || '' });
      }
      const tokens = desc.split(' ').filter(t => t.length >= 4);
      for (const t of tokens) {
        const key = `${t}|${h.type}`;
        if (!tokenFreq.has(key)) tokenFreq.set(key, { cat: new Map(), contact: new Map() });
        const entry = tokenFreq.get(key)!;
        if (h.category_id) entry.cat.set(h.category_id, (entry.cat.get(h.category_id) || 0) + 1);
        if (h.contact_id) {
          const prev = entry.contact.get(h.contact_id);
          entry.contact.set(h.contact_id, { count: (prev?.count || 0) + 1, name: prev?.name || h.contact?.name || '' });
        }
      }
    }

    const pickTopNum = (m: Map<string, number> | undefined): string | null => {
      if (!m || m.size === 0) return null;
      let bestK: string | null = null; let bestV = -1;
      for (const [k, v] of m) if (v > bestV) { bestK = k; bestV = v; }
      return bestK;
    };
    const pickTopContact = (m: Map<string, { count: number; name: string }> | undefined) => {
      if (!m || m.size === 0) return null;
      let best: [string, { count: number; name: string }] | null = null;
      for (const [k, v] of m) if (!best || v.count > best[1].count) best = [k, v];
      return best;
    };

    const suggestFor = (description: string, type: 'entrada' | 'saida') => {
      const desc = normalizeDescription(description);
      if (!desc) return {} as { categoryId?: string; contactId?: string; contactName?: string };
      const typeKey = `${desc}|${type === 'entrada' ? 'receber' : 'pagar'}`;
      const out: { categoryId?: string; contactId?: string; contactName?: string } = {};
      const exactCat = pickTopNum(catFreq.get(typeKey));
      if (exactCat) out.categoryId = exactCat;
      const exactContact = pickTopContact(contactFreq.get(typeKey));
      if (exactContact) { out.contactId = exactContact[0]; out.contactName = exactContact[1].name; }

      if (!out.categoryId || !out.contactId) {
        const catAgg = new Map<string, number>();
        const contactAgg = new Map<string, { count: number; name: string }>();
        const tokens = desc.split(' ').filter(t => t.length >= 4);
        for (const t of tokens) {
          const entry = tokenFreq.get(`${t}|${type === 'entrada' ? 'receber' : 'pagar'}`);
          if (!entry) continue;
          for (const [k, v] of entry.cat) catAgg.set(k, (catAgg.get(k) || 0) + v);
          for (const [k, v] of entry.contact) {
            const prev = contactAgg.get(k);
            contactAgg.set(k, { count: (prev?.count || 0) + v.count, name: prev?.name || v.name });
          }
        }
        if (!out.categoryId) {
          const t = pickTopNum(catAgg);
          if (t) out.categoryId = t;
        }
        if (!out.contactId) {
          const t = pickTopContact(contactAgg);
          if (t) { out.contactId = t[0]; out.contactName = t[1].name; }
        }
      }
      return out;
    };

    let evidenceHashes:string[]=[],evidenceIds:string[]=[],advanced=false;
    if(!isCreditCard&&minDate&&maxDate){
      const {data,error}=await (supabase.rpc as any)('fin_e3_statement_evidence_state_v1',{p_account:accountId,p_hashes:[...new Set(hashes)],p_start:rangeStart,p_end:rangeEnd});
      if(error&&!['PGRST202','42883'].includes(error.code))throw Error(error.message||'Não foi possível conferir as associações documentais.');
      if(!error){if(data?.contract!=='fin-e3-evidence-v1'||!Array.isArray(data.hashes)||!Array.isArray(data.movement_ids))throw Error('Retorno da conferência documental inválido.');advanced=true;evidenceHashes=data.hashes;evidenceIds=data.movement_ids;}
    }
    setEvidenceReady(advanced);setEvidenceSelected([]);setManualEvidence({});
    const importedHashSet = new Set([
      ...evidenceHashes,
      ...(existingByHash.data || []).map((e: any) => e.import_hash),
      ...(movementByHash.data || []).map((e: any) => e.import_hash),
    ].filter(Boolean));
    const existingList = (existingByRange.data || []) as any[];
    const movementList = (movementByRange.data || []) as any[];
    const linkedIds=new Set(evidenceIds);
    // Fetch every movement of candidate entries, not only the date window.
    const completeMovements:any[]=[];
    if(!isCreditCard){
      const ids=[...new Set(existingList.filter(e=>e.import_source==='extrato_arquivo'&&e.is_conciliated).map(e=>e.id))];
      for(let i=0;i<ids.length;i+=50){const observed=await paged(scopeBusinessQuery((supabase as any).from('financial_movements').select('id,entry_id,account_id,value:value::text,movement_date,import_hash,import_source,import_external_id,import_file_type,imported_at',{count:'exact'})).in('entry_id',ids.slice(i,i+50)));completeMovements.push(...observed.data);}
    }
    const rawPool:EvidenceMovement[]=movementList.flatMap(m=>{
      const e=Array.isArray(m.entry)?m.entry[0]:m.entry;
      return e&&['receber','pagar'].includes(e.type)?[{id:m.id,entryId:m.entry_id,date:m.movement_date,description:e.description||'Movimento existente',type:e.type==='receber'?'entrada' as const:'saida' as const,value:String(m.value),accountId:m.account_id,eligible:!m.import_hash&&!linkedIds.has(m.id)&&m.account_id===accountId&&e.lifecycle_status==='active',legacyHash:e.import_hash,legacyDate:e.import_transaction_date,legacyValue:String(e.value),legacySource:e.import_source,notes:m.notes}]:[];
    });
    const legacy=advanced?legacyEvidenceState(rowsWithHash,rawPool,accountId):{reserved:new Set<string>(),reviewRows:new Set<string>()};
    const pool=rawPool.map(m=>legacy.reserved.has(m.id)?{...m,eligible:false}:m);
    setEvidenceMovements(advanced?pool:[]);
    const classified:ParsedRow[]=rowsWithHash.map(r => {
      let status: RowStatus = 'nova';
      let statusMessage: string | undefined;
      let candidateCount = 0;
      let candidates:StatementCandidate[]=[];

      if (!r.date || !isValid(parseISO(r.date)) || !Number.isFinite(r.value) || r.value <= 0 || Math.abs(r.value*100-Math.round(r.value*100))>0.000001) {
        status = 'erro';
        statusMessage = !r.date||!isValid(parseISO(r.date)) ? 'Data inválida' : 'Valor inválido ou fora de centavos';
      } else if ((frequency.get(r.hash)||0)>1||(!isCreditCard&&r.externalId&&(externalFrequency.get(r.externalId)||0)>1)) {
        status='erro';statusMessage='Linhas idênticas no arquivo: confira a origem e separe transações legítimas antes de importar.';
      } else if (!isCreditCard&&r.externalId&&[...(existingExternal.get(r.externalId)??[])].some(h=>h!==r.hash)) {
        status='erro';statusMessage='Identificador bancário existente com dados diferentes. Confira o documento original.';
      } else if (legacy.reviewRows.has(r.id)) {
        status='legado';statusMessage='Realocação legada documentada no movimento, com FITID correspondente. Preservar o vínculo anterior; não criar nova associação.';
      } else if (importedHashSet.has(r.hash)) {
        status = 'ja_importada';
        statusMessage = 'Já importada anteriormente';
      } else {
        const dbType = r.type === 'entrada' ? 'receber' : 'pagar';
        const distinctEntries=new Set(isCreditCard?[]:existingList.filter(e=>distinctDailyBankFact(r,e,completeMovements,accountId,fileExtension(file?.name||''),linkedIds)).map(e=>e.id));
        const entryCandidates = existingList.filter(e =>
          !distinctEntries.has(e.id) &&
          e.type === dbType &&
          (Number(e.value)===r.value || Number(e.value)-Number(e.value_paid||0)+0.005>=r.value) &&
          e.due_date>=format(addDays(parseISO(r.date),-7),'yyyy-MM-dd') &&
          e.due_date<=format(addDays(parseISO(r.date),7),'yyyy-MM-dd')
        );
        const movementCandidates = movementList.filter(m => {
          const entry = Array.isArray(m.entry) ? m.entry[0] : m.entry;
          return !distinctEntries.has(m.entry_id) && entry?.type === dbType &&
            Math.abs(Number(m.value)-r.value)<0.005 &&
            m.movement_date>=format(addDays(parseISO(r.date),-7),'yyyy-MM-dd') &&
            m.movement_date<=format(addDays(parseISO(r.date),7),'yyyy-MM-dd');
        });
        const amount=exactMoneyCents(r.value);
        candidates=entryCandidates.map(e=>{
          const remaining=remainingCents(decimalSource(e.value),decimalSource(e.value_paid));
          const protectedOrigin=!!(e.order_id||e.purchase_order_id||e.external_freight_purchase_order_id)||Number(e.value_supplier_credit||0)!==0;
          const eligible=!isCreditCard&&!protectedOrigin&&!e.is_conciliated&&remaining!==null&&amount!==null&&amount<=remaining&&movementCandidates.length===0;
          return {id:e.id,entryId:e.id,mode:'entry' as const,description:e.description||'Obrigação existente',date:e.due_date,value:String(e.value),accountId:e.account_id,eligible,reason:eligible?'Baixa em obrigação existente; saldo em aberto '+moneyCents(remaining):protectedOrigin?'Obrigação vinculada a uma origem protegida; utilize a ferramenta da origem.':movementCandidates.length?'Há possível movimento prévio: não gerar outra baixa.':'Obrigação já conciliada ou saldo incompatível.'};
        });
        for(const m of movementCandidates){
          const e=Array.isArray(m.entry)?m.entry[0]:m.entry;
          const remaining=remainingCents(decimalSource(e?.value),decimalSource(e?.value_paid));
          const eligible=!isCreditCard&&!m.import_hash&&!linkedIds.has(m.id)&&!legacy.reserved.has(m.id)&&m.account_id===accountId&&m.movement_date===r.date&&amount!==null&&exactMoneyCents(decimalSource(m.value))===amount&&e?.lifecycle_status==='active'&&(!e?.account_id||e.account_id===accountId)&&remaining!==null;
          candidates.push({id:m.id,entryId:m.entry_id,mode:'movement',description:e?.description||'Movimento existente',date:m.movement_date,value:String(m.value),accountId:m.account_id,eligible,reason:eligible?'Associar evidência ao movimento, sem criar nova movimentação.':m.import_hash?'Movimento já possui identificador de importação.':'Data, conta, valor ou estado incompatível com associação.'});
        }
        candidateCount=candidates.length;
        if(isCreditCard?candidateCount>0:hasExistingStatementFact(r.value,entryCandidates,movementCandidates.length)){
          status='duplicada';
          statusMessage=candidateCount>1?'Múltiplas correspondências: selecione apenas após conferir.':'Possível registro correspondente';
        }
      }

      const classificationAllowed=status==='nova'&&!needsTransferReview(r.description);
      const historical = classificationAllowed?suggestFor(r.description, r.type):{};
      const categoryId = classificationAllowed?(activeCategories.some(c=>c.id===historical.categoryId && (c.type==='ambos'||c.type===(r.type==='entrada'?'receber':'pagar'))) ? historical.categoryId : findCategoryByKeyword(r.description, r.type)):undefined;

      return {
        ...r,
        status,
        statusMessage,
        candidateCount,candidates,
        categoryId,
        contactId: historical.contactId,
        contactName: historical.contactName,
        selected: status === 'nova'&&!advanced,
        reconciliationMode: 'new',
        ...(status === 'ja_importada' || status === 'erro' ? { selected: false } : {}),
      };
    });
    if(!advanced)return classified;
    const proposed=new Set(proposeEvidenceGroups(classified,pool,accountId).flatMap(g=>g.rows.map(r=>r.id)));
    return classified.map(r=>proposed.has(r.id)&&r.status==='nova'?{...r,status:'duplicada',statusMessage:'Possível composição de movimentos existentes — confira a associação documental.',selected:false}:r);
  };

  const handleRead = async () => {
    if(readingRef.current||submitting.current)return;
    if (!accountId) {
      toast({ title: 'Selecione uma conta', variant: 'destructive' });
      return;
    }
    if (!file) {
      toast({ title: 'Selecione um arquivo', variant: 'destructive' });
      return;
    }
    readingRef.current=true;setReading(true);setRows([]);setBlockedPreview(null);setCardReview(null);setCardDraft(null);setCardChoices({});
    let parsed:Awaited<ReturnType<typeof parseFile>>=[];
    try {
      parsed = await parseFile(file);
      if (!parsed.length) {
        toast({ title: 'Nenhum lançamento encontrado', description: 'Verifique o formato do arquivo.', variant: 'destructive' });
        setReading(false);
        return;
      }
      if(fileExtension(file.name)==='ofx'){
        const header=readCardOfxHeader(await file.text());
        if(header.isCard&&!isCreditCard)throw Error('OFX de cartão: volte e selecione a conta de cartão correta.');
        if(isCreditCard){
          if(!header.isCard||header.currency!=='BRL')throw Error('Origem ou moeda da fatura não confirmada.');
          if(parsed.length>300)throw Error('Limite de 300 linhas para conferência integral.');
          const hashed=await Promise.all(parsed.map(async r=>({...r,hash:await sha256(computeHashKey(accountId,r))})));
          // Keep the existing read path available while the additive native migration
          // is not yet visible through PostgREST. No residual review until schema exists.
          const hashes=[...new Set(hashed.map(r=>r.hash))];
          const baseFields='id,import_hash,account_id,type,value:value::text,value_paid:value_paid::text,due_date,payment_date,lifecycle_status,import_source,is_conciliated';
          let sourceDateAvailable=true;
          let entryResult=await scopeBusinessQuery((supabase as any).from('financial_entries').select(baseFields+',import_transaction_date',{count:'exact'})).in('import_hash',hashes);
          if(entryResult.error?.code==='42703'&&String(entryResult.error.message).includes('import_transaction_date')){
            sourceDateAvailable=false;
            entryResult=await scopeBusinessQuery((supabase as any).from('financial_entries').select(baseFields,{count:'exact'})).in('import_hash',hashes);
          }
          const {data:entries,error,count}=entryResult;
          if(error||count!==(entries||[]).length)throw Error('Conferência dos identificadores indisponível.');
          // Payment of a previous invoice is a separate cash event. Look only
          // at exact-date, invoice-labelled movements of the selected card.
          const paymentDates=[...new Set(parsed.filter(r=>r.type==='entrada'&&/pagamento (recebido|de fatura|da fatura)|pagamento fatura/i.test(r.description)).map(r=>r.date))];
          let groups:CardPaymentGroup[]=[];
          if(paymentDates.length){
            const {data:movements,error:movementError,count:movementCount}=await scopeBusinessQuery(supabase.from('financial_movements')
              .select('id,account_id,value:value::text,movement_date,notes,entry:financial_entries!financial_movements_entry_id_fkey!inner(account_id,type,lifecycle_status)',{count:'exact'}))
              .eq('entry.account_id',accountId).eq('entry.type','pagar').eq('entry.lifecycle_status','active')
              .in('movement_date',paymentDates).ilike('notes','%fatura%');
            if(movementError||movementCount!==(movements||[]).length)throw Error('Conferência integral do pagamento da fatura indisponível.');
            const historicalMovements=(movements||[]) as unknown as CardPaymentMovement[];
            const paymentAccountIds=[...new Set(historicalMovements.map(m=>m.account_id).filter((id):id is string=>!!id))];
            // Only read accounts referenced by the historical payment. Do not
            // expand the active-account list used by posting/authorization.
            if(paymentAccountIds.length){
              const {data:historicalAccounts,error:historicalError,count:historicalCount}=await scopeBusinessQuery(supabase.from('financial_accounts')
                .select('id,name,type,is_active',{count:'exact'})).in('id',paymentAccountIds);
              if(historicalError||historicalCount!==(historicalAccounts||[]).length||historicalCount!==paymentAccountIds.length)
                throw Error('Conferência das contas históricas de pagamento indisponível.');
              groups=groupCardPayments(historicalMovements,historicalAccounts||[]);
            }else{
              groups=groupCardPayments(historicalMovements,[]);
            }
          }
          const review=reviewCardStatement(hashed,(entries||[]) as unknown as CardEntry[],accountId,header,groups);
          setResidualSchemaReady(sourceDateAvailable);
          setCardReview(review);
          const missing=review.rows.filter(r=>r.status==='not_found'&&isValid(parseISO(r.date)));
          if(missing.length){
            const dates=missing.map(r=>r.date).sort();
            const low=format(addDays(parseISO(dates[0]),-7),'yyyy-MM-dd'),high=format(addDays(parseISO(dates[dates.length-1]),7),'yyyy-MM-dd');
            const nearQuery=scopeBusinessQuery((supabase as any).from('financial_entries')
              .select('import_hash,due_date,value:value::text'+(sourceDateAvailable?',import_transaction_date':''),{count:'exact'})).eq('account_id',accountId).eq('type','pagar').eq('lifecycle_status','active');
            const {data:nearby,error:nearError,count:nearCount}=await (sourceDateAvailable
              ?nearQuery.or(`and(import_transaction_date.gte.${low},import_transaction_date.lte.${high}),and(import_transaction_date.is.null,due_date.gte.${low},due_date.lte.${high})`)
              :nearQuery.gte('due_date',low).lte('due_date',high));
            if(!nearError&&nearCount===(nearby||[]).length){
              const purchaseCandidates:CardNearbyEntry[]=[];
              const amounts=[...new Set(missing.filter(row=>row.amount!==null).map(row=>(row.amount!/100).toFixed(2)))];
              for(let i=0;i<amounts.length;i+=40){
                const {data:existing,error:purchaseError,count:purchaseCount}=await scopeBusinessQuery((supabase as any).from('financial_entries')
                  .select('purchase_order_id,import_hash,due_date,value:value::text',{count:'exact'}))
                  .eq('type','pagar').eq('lifecycle_status','active').not('purchase_order_id','is',null)
                  .is('import_hash',null).is('import_source',null).eq('value_paid',0).is('payment_date',null)
                  .or('account_id.eq.'+accountId+',account_id.is.null').in('value',amounts.slice(i,i+40));
                if(purchaseError||purchaseCount!==(existing||[]).length)throw Error('Conferência das parcelas de compras existentes indisponível.');
                purchaseCandidates.push(...(existing||[]) as CardNearbyEntry[]);
              }
              const draft=prepareCardPurchases(review,[...(nearby||[]) as CardNearbyEntry[],...purchaseCandidates]);
              setCardDraft(draft);
              setCardChoices(Object.fromEntries(draft.candidates.map(r=>[r.hash,{selected:false,categoryId:findCategoryByKeyword(r.description,'saida')||''}])));
            }
          }
          return;
        }
      }
      // When the Core has not installed movement import metadata, offer a
      // separate, non-submittable comparison instead of treating missing hashes as absent.
      if(!isCreditCard){
        const probe=await scopeBusinessQuery((supabase as any).from('financial_movements').select('import_hash,import_source,import_external_id,imported_at')).limit(1);
        if(probe.error){
          if(!movementMetadataMissing(probe.error))throw Error('Não foi possível consultar os metadados dos movimentos.');
          if(parsed.length>300)throw Error('Limite de 300 linhas para conferência integral.');
          const hashed=await Promise.all(parsed.map(async r=>({...r,hash:await sha256(computeHashKey(accountId,r))})));
          const hashes=[...new Set(hashed.map(r=>r.hash))];
          const entries:{id:string;import_hash:string|null}[]=[];
          for(let i=0;i<hashes.length;i+=50){
            entries.push(...await readFinancialPages<{id:string;import_hash:string|null}>(async(from,to)=>
              scopeBusinessQuery(supabase.from('financial_entries').select('id,import_hash',{count:'exact'})).in('import_hash',hashes.slice(i,i+50)).order('id').range(from,to)));
          }
          const dates=[...new Set(hashed.filter(r=>r.date&&isValid(parseISO(r.date))).map(r=>r.date))];
          type Observed={id:string;account_id:string|null;movement_date:string;value:string;entry:{type:string;lifecycle_status:string}|null};
          const movements:Observed[]=[];
          for(let i=0;i<dates.length;i+=50){
            movements.push(...await readFinancialPages<Observed>(async(from,to)=>{
              const q=await scopeBusinessQuery(supabase.from('financial_movements')
                .select('id,account_id,movement_date,value:value::text,entry:financial_entries!financial_movements_entry_id_fkey!inner(type,lifecycle_status)',{count:'exact'}))
                .eq('account_id',accountId).in('movement_date',dates.slice(i,i+50)).order('id').range(from,to);
              return {...q,data:q.data as unknown as Observed[]|null};
            }));
          }
          const comparison=buildLegacyStatementComparison(hashed,entries,movements,accountId);
          setBlockedPreview(buildUnverifiedStatementPreview(parsed,'Metadados de conciliação ainda não implantados. Conferência de registros existentes, sem autorização de gravação.',300,comparison));
          return;
        }
      }
      const classified = await classifyRows(parsed);
      // Ja importadas ficam desmarcadas por padrão; duplicadas com aviso mas selecionadas para decisão do usuário
      classified.forEach(r => {
        if (r.status === 'duplicada') r.selected = false;
        if (isCreditCard && r.type === 'entrada') {
          r.selected = false;
          r.status = 'ignorada';
          r.statusMessage = /estorno/i.test(r.description) ? 'Estorno/crédito: não é uma nova despesa' : 'Pagamento da fatura: não é uma nova despesa';
        } else if (isCreditCard) r.type = 'saida';
      });
      setRows(classified);
    } catch (e: any) {
      console.error(e);
      if(parsed.length){
        setBlockedPreview(buildUnverifiedStatementPreview(parsed,e?.message||String(e)));
        toast({title:'Prévia disponível — importação bloqueada',description:'Não foi possível confirmar duplicidades. Nenhum lançamento foi criado.',variant:'destructive'});
      }else toast({ title: 'Erro ao ler arquivo', description: e?.message || String(e), variant: 'destructive' });
    } finally {
      readingRef.current=false;setReading(false);
    }
  };

  const updateRow = (id: string, patch: Partial<ParsedRow>) => {
    setRows(prev => prev.map(r => (r.id === id ? { ...r, ...patch } : r)));
  };

  const removeRow = (id: string) => setRows(prev => prev.filter(r => r.id !== id));

  const exactSuggestions=useMemo(()=>isCreditCard?new Map():suggestExactMovements(rows,accountId),[rows,accountId,isCreditCard]);
  const selectExactBatch=()=>{
    if(importing||reviewRequired||!writerReady||isCreditCard)return;
    setRows(prev=>{
      const suggested=suggestExactMovements(prev,accountId);
      return prev.map(r=>{
        const c=suggested.get(r.id);
        return c?{...r,chosenCandidate:c.id,reconciliationMode:'movement',selected:true,categoryId:undefined,contactId:undefined,contactName:undefined,orderId:undefined,orderNumber:undefined}:{...r,selected:false};
      });
    });
  };
  const evidenceGroups=useMemo(()=>{
    if(!evidenceReady||isCreditCard)return [];
    const manual:EvidenceGroup[]=[];
    const reserved=new Set<string>();
    for(const [id,ids] of Object.entries(manualEvidence)){
      const row=rows.find(r=>r.id===id);
      const ms=evidenceMovements.filter(m=>ids.includes(m.id));
      if(row&&ids.length===ms.length&&validEvidenceGroup([row],ms,accountId)&&!ms.some(m=>reserved.has(m.id))){
        manual.push({id:'manual:'+row.hash,rows:[row],movements:ms,kind:ms.length===1?'single':'composite'});
        ms.forEach(m=>reserved.add(m.id));
      }
    }
    const excluded=new Set(manual.flatMap(g=>g.rows.map(r=>r.id)));
    return [...manual,...proposeEvidenceGroups(rows.filter(r=>!excluded.has(r.id)),evidenceMovements.filter(m=>!reserved.has(m.id)),accountId)];
  },[rows,evidenceMovements,evidenceReady,isCreditCard,accountId,manualEvidence]);
  const selectedEvidenceGroups=evidenceGroups.filter(g=>evidenceSelected.includes(g.id));
  const applyEvidence=async()=>{
    if(!evidenceReady||!writerReady||!file||submitting.current||readingRef.current||reviewRequired||!selectedEvidenceGroups.length)return;
    submitting.current=true;setImporting(true);let submitted=false;
    try{
      const payload=buildEvidencePayload(selectedEvidenceGroups,accountId);
      submitted=true;
      const {data,error}=await (supabase.rpc as any)('fin_e3_associate_statement_evidence_v1',{p_account:accountId,p_file_name:file.name,p_file_type:fileExtension(file.name),p_groups:payload});
      if(error)throw error;
      if(data?.contract!=='fin-e3-evidence-v1'||data.count!==payload.length||!Array.isArray(data.groups)||data.groups.length!==payload.length||payload.some(g=>!data.groups.some((x:any)=>typeof x.group_id==='string'&&typeof x.replayed==='boolean'&&Array.isArray(x.hashes)&&Array.isArray(x.movement_ids)&&x.hashes.length===g.bank_rows.length&&x.movement_ids.length===g.movement_ids.length&&g.bank_rows.every(r=>x.hashes.includes(r.hash))&&g.movement_ids.every(id=>x.movement_ids.includes(id)))))throw Error('Retorno da associação não confirmado.');
      const linkedRows=new Set(selectedEvidenceGroups.flatMap(g=>g.rows.map(r=>r.id)));
      const linkedMovements=new Set(selectedEvidenceGroups.flatMap(g=>g.movements.map(m=>m.id)));
      setRows(prev=>prev.map(r=>linkedRows.has(r.id)?{...r,status:'ja_importada',selected:false,statusMessage:'Evidência bancária associada',candidates:[]}:({...r,selected:false,chosenCandidate:undefined,reconciliationMode:'new',candidates:r.candidates?.map(c=>linkedMovements.has(c.id)?{...c,eligible:false,reason:'Evidência já associada'}:c)})));
      setEvidenceMovements(prev=>prev.map(m=>linkedMovements.has(m.id)?{...m,eligible:false}:m));
      setEvidenceSelected([]);setManualEvidence({});
      toast({title:'Associações documentais confirmadas',description:linkedRows.size+' linha(s) bancária(s), '+linkedMovements.size+' movimento(s) existentes. Sem nova movimentação.'});
      onImported?.();
    }catch(e:any){if(submitted){setReviewRequired(true);onImported?.();}toast({title:'Associação não confirmada',description:(e?.message||String(e))+' Releia o extrato antes de repetir.',variant:'destructive'});}
    finally{submitting.current=false;setImporting(false);}
  };
  const selectableRows = rows.filter(r => r.status === 'nova');
  const allSelected = selectableRows.length > 0 && selectableRows.every(r => r.selected);
  const toggleAll = (checked: boolean) =>
    setRows(prev => prev.map(r => r.status === 'nova' ? {...r,selected:checked}:r));

  const selectedSummary=useMemo(()=>rows.filter(r=>r.selected).reduce((a,r)=>{
    a.count++;const v=exactMoneyCents(r.value);
    if(v===null){a.valid=false;return a;}
    if(r.reconciliationMode==='movement')a.existing+=v;
    else if(r.type==='entrada')a.incoming+=v;
    else a.outgoing+=v;
    return a;
  },{count:0,incoming:0,outgoing:0,existing:0,valid:true}),[rows]);
  const counters = useMemo(() => {
    return rows.reduce(
      (acc, r) => {
        acc[r.status]++;
        return acc;
      },
      { nova: 0, duplicada: 0, ja_importada: 0, legado: 0, ignorada: 0, erro: 0 } as Record<RowStatus, number>
    );
  }, [rows]);

  const requestCardAuthorization=async()=>{
    if(!open||originType!=='cartao'||!accountId||cardReady||requestingAuthorizationRef.current)return;
    requestingAuthorizationRef.current=true;setRequestingAuthorization(true);
    try{
      const {data,error}=await (supabase.rpc as any)('fin_e3_request_card_authorization_v1',{p_account:accountId});
      if(error)throw error;
      if(data?.contract!=='fin-e3-card-request-v1'||data?.state!=='pending'||data?.account_id!==accountId||typeof data?.request_id!=='string'||typeof data?.expires_at!=='string')throw Error('Solicitação não confirmada.');
      setAuthorizationRequest({accountId,requestId:data.request_id,expiresAt:data.expires_at});
      toast({title:'Solicitação registrada',description:'Aguardando aprovação protegida. Nenhuma compra foi gravada.'});
    }catch(e:any){toast({title:'Solicitação indisponível',description:e?.message||'Não foi possível solicitar autorização.',variant:'destructive'});}
    finally{requestingAuthorizationRef.current=false;setRequestingAuthorization(false);}
  };

  const selectedCardPurchases=(cardDraft?.candidates||[]).filter(r=>cardChoices[r.hash]?.selected);
  const canImportCard=cardReady&&!reviewRequired&&!importing&&selectedCardPurchases.length>0&&selectedCardPurchases.every(r=>activeCategories.some(c=>c.id===cardChoices[r.hash]?.categoryId&&['pagar','ambos'].includes(c.type)));
  const handleCardImport=async()=>{
    if(!canImportCard||submitting.current||readingRef.current||!file)return;
    submitting.current=true;setImporting(true);
    let submitted=false;
    try{
      const {data:status,error:statusError}=await (supabase.rpc as any)('fin_e3_card_writer_status_v1',{p_account:accountId});
      if(!decodeCardWriterStatus(status,accountId,statusError).ordinary){setCardReady(false);setOwnerReviewReady(false);setLegacyReviewReady(false);throw Error('Escritor de cartão indisponível.');}
      const payload=selectedCardPurchases.map(r=>({mode:'new',type:'pagar',hash:r.hash,description:r.description,external_id:r.externalId,movement_date:r.date,value:(r.cents/100).toFixed(2),category_id:cardChoices[r.hash].categoryId}));
      submitted=true;
      const {data,error}=await (supabase.rpc as any)('fin_e3_import_card_purchases_v1',{p_account:accountId,p_file_name:file.name,p_rows:payload});
      if(error)throw error;
      if(data?.contract!=='fin-e3-card-v1'||data?.count!==payload.length||!Number.isInteger(data.new_count)||data.new_count<0||data.new_count>payload.length||
         !Array.isArray(data.rows)||data.rows.length!==payload.length||new Set(data.rows.map((x:any)=>x.hash)).size!==payload.length||
         payload.some(r=>!data.rows.some((x:any)=>x.hash===r.hash&&typeof x.entry_id==='string'&&x.movement_id===null&&typeof x.replayed==='boolean'))||
         data.rows.filter((x:any)=>x.replayed===false).length!==data.new_count)throw Error('Retorno do lote não confirmado.');
      toast({title:'Compras registradas',description:'Obrigações em aberto, sem movimentação de caixa. '+data.new_count+' nova(s).'});
      onImported?.();submitting.current=false;handleClose();
    }catch(e:any){
      if(submitted){setReviewRequired(true);onImported?.();}
      toast({title:submitted?'Resultado não confirmado':'Importação bloqueada',description:(submitted?'Releia a fatura antes de repetir. ':'Nenhuma gravação iniciada. ')+(e?.message||String(e)),variant:'destructive'});
    }finally{submitting.current=false;setImporting(false);}
  };

  const readReviewedResidual=async()=>{
    if(!file||!cardReview||!legacyReviewReady||submitting.current||readingRef.current||!residualId.trim())return;
    submitting.current=true;setImporting(true);setResidualPreview(null);setResidualConfirmed(false);
    try{
      const id=residualId.trim();
      const {data,error}=await (supabase.rpc as any)('fin_op02_reviewed_residual_preview_v1',{p_id:id});
      if(error)throw error;
      const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await file.arrayBuffer()))).map(x=>x.toString(16).padStart(2,'0')).join('');
      if(data?.contract!=='fin-op02-reviewed-v1'||data.id!==id||data.account_id!==accountId||data.file_name!==file.name||data.file_digest!==digest||!Array.isArray(data.rows)||!data.rows.length||data.receipt
      ||data.rows.some((r:ResidualRow)=>!['new','link','date'].includes(r.mode)||!cardReview.rows.some(l=>l.type==='saida'&&l.hash===r.hash&&l.date===r.source_date&&l.amount===Math.round(Number(r.amount)*100))))
        throw Error('A revisão não corresponde ao arquivo, cartão e linhas atuais, ou já foi aplicada.');
      setResidualPreview(data as ResidualPreview);
    }catch(e:any){toast({title:'Revisão protegida indisponível',description:e?.message||String(e),variant:'destructive'});}
    finally{submitting.current=false;setImporting(false);}
  };
  const applyReviewedResidual=async()=>{
    if(!residualPreview||!residualConfirmed||!legacyReviewReady||reviewRequired||submitting.current||readingRef.current)return;
    submitting.current=true;setImporting(true);let submitted=false;
    try{
      submitted=true;
      const {data,error}=await (supabase.rpc as any)('fin_op02_apply_reviewed_residual_v1',{p_id:residualPreview.id});
      if(error)throw error;
      if(data?.contract!=='fin-op02-reviewed-v1'||data.id!==residualPreview.id||!Array.isArray(data.rows)||data.rows.length!==residualPreview.rows.length||
        residualPreview.rows.some(r=>!data.rows.some((x:any)=>x.hash===r.hash&&x.mode===r.mode&&typeof x.entry_id==='string'&&(!r.entry_id||x.entry_id===r.entry_id))))
        throw Error('Retorno da revisão não confirmado.');
      toast({title:'Revisão registrada',description:'Obrigações e datas revisadas, sem nova movimentação de caixa.'});
      onImported?.();submitting.current=false;handleClose();
    }catch(e:any){if(submitted){setReviewRequired(true);onImported?.();}toast({title:'Resultado não confirmado',description:(e?.message||String(e))+' Confira o Financeiro e releia o arquivo.',variant:'destructive'});}
    finally{submitting.current=false;setImporting(false);}
  };

  const handleImport = async () => {
    if(isCreditCard||!accounts.some(a=>a.id===accountId&&a.type==='banco'&&a.is_active)||submitting.current||readingRef.current||reviewRequired||blockedPreview||!writerReady)return;
    const selected=rows.filter(r=>r.selected);
    if(evidenceReady&&selected.some(r=>r.reconciliationMode==='movement')){toast({title:'Use a conciliação documental para movimentos existentes.',variant:'destructive'});return;}
    const linked=selected.filter(r=>r.reconciliationMode==='entry'||r.reconciliationMode==='movement');
    const targets=linked.map(r=>r.candidates?.find(c=>c.eligible&&c.id===r.chosenCandidate&&c.mode===r.reconciliationMode)?.entryId);
    if(targets.some(t=>!t)||new Set(targets).size!==targets.length){toast({title:'Confira os vínculos: uma obrigação por lote, sem repetir o mesmo destino.',variant:'destructive'});return;}
    if(!selected.length||selected.length>300){toast({title:'Selecione de 1 a 300 linhas',variant:'destructive'});return;}
    if(selected.some(r=>['erro','ja_importada','legado','ignorada'].includes(r.status)||(r.status==='duplicada'&&(!r.reconciliationMode||r.reconciliationMode==='new')))){
      toast({title:'Revise as correspondências antes de importar',variant:'destructive'});return;
    }
    if(!isCreditCard&&selected.some((a,i)=>selected.slice(i+1).some(b=>(a.reconciliationMode!=='movement'||b.reconciliationMode!=='movement')&&a.type===b.type&&exactMoneyCents(a.value)===exactMoneyCents(b.value)&&b.date>=format(addDays(parseISO(a.date),-7),'yyyy-MM-dd')&&b.date<=format(addDays(parseISO(a.date),7),'yyyy-MM-dd')&&!distinctDailyBatchRows(a,b,fileExtension(file?.name||''))))){
      toast({title:'Linhas de mesmo valor e direção em datas próximas. Confira e processe separadamente.',variant:'destructive'});return;
    }
    // A linked order is a separate business contract; do not discard the
    // selection silently or create a second receivable.
    if(selected.some(r=>!!r.orderId)){toast({title:'Vínculo direto com pedido ainda não autorizado neste escritor. Revise a obrigação existente.',variant:'destructive'});return;}
    submitting.current=true;setImporting(true);
    let submitted=false;
    try {
      const {data:status,error:statusError}=await (supabase.rpc as any)('fin_e3_statement_writer_status_v1');
      if(statusError||status?.contract!=='fin-e3-statement-v1'||status?.ready!==true){setWriterReady(false);throw Error('Escritor transacional ainda indisponível.');}
      const payload=await Promise.all(selected.map(async r=>{
        const mode=r.reconciliationMode||'new';
        if(!Number.isFinite(r.value)||r.value<=0||!Number.isSafeInteger(Math.round(r.value*100))||Math.abs(r.value*100-Math.round(r.value*100))>0.000001)throw Error('Valor fora de centavos verificáveis.');
        const candidate=r.candidates?.find(c=>c.id===r.chosenCandidate&&c.mode===mode&&c.eligible);
        if(mode!=='new'&&!candidate)throw Error('Correspondência indisponível. Releia o arquivo.');
        if(isCreditCard&&(mode!=='new'||r.type!=='saida'))throw Error('Cartão: somente nova obrigação de compra.');
        return {mode,type:r.type==='entrada'?'receber':'pagar',value:r.value.toFixed(2),movement_date:r.date,hash:await sha256(computeHashKey(accountId,r)),
          description:r.description||'Importado do extrato',category_id:mode==='new'?r.categoryId||null:null,contact_id:mode==='new'?r.contactId||null:null,external_id:r.externalId||null,
          entry_id:mode==='entry'?candidate!.id:null,movement_id:mode==='movement'?candidate!.id:null,order_id:null};
      }));
      if(new Set(payload.map(r=>r.hash)).size!==payload.length)throw Error('Linhas repetidas na seleção.');
      submitted=true;
      const {data,error}=await (supabase.rpc as any)('fin_e3_import_statement_batch_v1',{p_account:accountId,p_file_name:file?.name||'',p_file_type:fileExtension(file?.name||''),p_rows:payload});
      if(error)throw error;
      if(data?.contract!=='fin-e3-statement-v1'||data?.count!==payload.length||!Array.isArray(data.rows)||data.rows.length!==payload.length||
         new Set(data.rows.map((x:any)=>x.hash)).size!==payload.length||
         payload.some(row=>!data.rows.some((x:any)=>x.hash===row.hash&&typeof x.entry_id==='string'&&(x.replayed===true||x.replayed===false)&&
            (isCreditCard?x.movement_id===null:typeof x.movement_id==='string')&&(row.mode!=='entry'||x.entry_id===row.entry_id)&&(row.mode!=='movement'||x.movement_id===row.movement_id))))throw Error('Retorno do lote não confirmado.');
      // Mercado Pago: the bank import has already committed. Only existing exact
      // credits may be reassigned; a reconciliation failure never undoes the import.
      if(accounts.some(a=>a.id===accountId&&a.name.toUpperCase().includes('MERCADO PAGO'))){
        try{const credit=await reconcileMercadoPagoCredits({p_bank:accountId,p_shop:null});
          if(credit.applied>0)toast({title:'Mercado Livre conciliado',description:credit.applied+' crédito(s) registrado(s) vinculado(s) ao pedido, sem novo movimento de caixa.'});
        }catch{toast({title:'Extrato registrado',description:'Conciliação Mercado Livre não concluída. Confira créditos registrados no importador Mercado Pago.'});}
      }
      toast({title:'Lote confirmado',description:`${payload.length} linha(s) processada(s), incluindo eventuais reprocessamentos idempotentes.`});
      onImported?.();submitting.current=false;handleClose();
    }catch(e:any){
      if(submitted){setReviewRequired(true);onImported?.();}
      toast({title:submitted?'Resultado do lote não confirmado':'Importação bloqueada',description:(submitted?'Confira o Financeiro antes de reler o arquivo. ':'Nenhuma chamada de gravação iniciada. ')+(e?.message||String(e)),variant:'destructive'});
    }finally{submitting.current=false;setImporting(false);}
  };

  const statusBadge = (r: ParsedRow) => {
    switch (r.status) {
      case 'nova':
        return <Badge variant="secondary" className="gap-1"><CheckCircle2 className="h-3 w-3" /> Nova</Badge>;
      case 'duplicada':
        return <Badge variant="outline" className="gap-1 border-amber-500 text-amber-600" title={r.statusMessage}><AlertTriangle className="h-3 w-3" /> Possível duplicada</Badge>;
      case 'ja_importada':
        return <Badge variant="outline" className="gap-1 text-muted-foreground" title={r.statusMessage}><CheckCircle2 className="h-3 w-3" /> Já importada</Badge>;
      case 'legado':
        return <Badge variant="outline" className="gap-1 text-blue-600" title={r.statusMessage}><Info className="h-3 w-3" /> Realocação legada — conferir</Badge>;
      case 'ignorada':
        return <Badge variant="outline" className="gap-1 text-blue-600" title={r.statusMessage}><Info className="h-3 w-3" /> Crédito/pagamento</Badge>;
      case 'erro':
        return <Badge variant="destructive" className="gap-1" title={r.statusMessage}><XCircle className="h-3 w-3" /> Erro</Badge>;
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => (v ? onOpenChange(v) : handleClose())}>
      <DialogContent className="w-[95vw] max-w-[95vw] xl:max-w-[1400px]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Upload className="h-5 w-5" /> {collectionMode?'Mercado Pago · vendas e créditos':'Importar extrato ou fatura'}
          </DialogTitle>
          <DialogDescription>
            {collectionMode ? 'Escolha a loja para conferir créditos já registrados ou importar o relatório de vendas.' : 'Aceita CSV, XLS, XLSX, TXT, OFX e PDF com texto pesquisável. Duplicidades são detectadas por conta, data, valor, tipo e descrição.'}
          </DialogDescription>
        </DialogHeader>

        {!collectionMode && <div role="status" className="rounded-lg border bg-muted/40 p-3 text-sm [overflow-wrap:anywhere]">
          <strong>{reviewRequired ? 'Confira o resultado antes de repetir' : blockedPreview ? 'Importação bloqueada' : reading ? 'Lendo arquivo…' : importing ? 'Processando…' : cardReview || rows.length ? 'Confira os itens antes de confirmar' : 'Escolha a origem e o arquivo'}</strong>
          {accountId && <p>Origem · {accounts.find(a => a.id === accountId)?.name ?? 'Verifique a conta selecionada'}</p>}
          {!cardReview && rows.length > 0 && <p>{rows.length} linhas · {rows.filter(r => r.status === 'duplicada').length} duplicadas · {selectedSummary.count} selecionadas</p>}
        </div>}
        {rows.length===0&&!blockedPreview&&!cardReview&&<div className="flex flex-wrap gap-2"><Button variant={!collectionMode?'default':'outline'} disabled={reading||importing} onClick={()=>setCollectionMode(false)}>Extrato bancário / cartão</Button><Button variant={collectionMode?'default':'outline'} disabled={reading||importing} onClick={()=>setCollectionMode(true)}>Relatório de vendas Mercado Pago</Button></div>}
        {collectionMode&&open?<MercadoPagoCollectionImport onBusyChange={busy=>{submitting.current=busy;setImporting(busy);}} onImported={()=>onImported?.()}/>:<>
        {rows.length === 0 && !blockedPreview && !cardReview && (
          <div className="space-y-4">
            <div className="space-y-2">
              <Label>Tipo de origem</Label>
              <Select
                value={originType}
                disabled={reading}
                onValueChange={(v: 'banco' | 'cartao') => {
                  if (!v || v === originType) return;
                  setOriginType(v);
                  setAccountId('');
                }}
              >
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="banco">Conta Bancária / Caixa</SelectItem>
                  <SelectItem value="cartao">Cartão de Crédito</SelectItem>
                </SelectContent>
              </Select>
              {isCreditCard && (
                <p className="text-xs text-muted-foreground">
                  As compras serão registradas nas datas originais como <b>Saída</b> vinculadas ao cartão,
                  ficando <b>pendentes</b> até o pagamento da fatura. Nenhum movimento é gerado agora.
                </p>
              )}
            </div>

            <div className="space-y-2">
              <Label>{isCreditCard ? 'Cartão de Crédito' : 'Conta Financeira'}</Label>
              <Select value={accountId} onValueChange={id=>{if(id)setAccountId(id);}} disabled={reading}>
                <SelectTrigger>
                  <SelectValue placeholder={isCreditCard ? 'Selecione o cartão' : 'Selecione a conta'} />
                </SelectTrigger>
                <SelectContent>
                  {filteredAccounts.map(a => (
                    <SelectItem key={a.id} value={a.id}>{a.name}{!isCreditCard&&a.type==='caixa'?' — Caixa':!isCreditCard&&a.type==='banco'?' — Banco':''}</SelectItem>
                  ))}
                  {filteredAccounts.length === 0 && (
                    <div className="p-3 text-sm text-muted-foreground">
                      Nenhum {isCreditCard ? 'cartão de crédito cadastrado. Cadastre um em Caixas/Bancos com o tipo Cartão.' : 'conta disponível.'}
                    </div>
                  )}
                </SelectContent>
              </Select>
              {!isCreditCard&&!filteredAccounts.some(a=>a.type==='banco')&&<p role="status" className="text-xs text-muted-foreground">Nenhuma conta bancária ativa cadastrada. Para extratos de banco, cadastre a conta real em Caixas/Bancos; não utilize Caixa Principal como substituta sem confirmar a origem.</p>}
            </div>

            <div className="space-y-2">
              <Label>Arquivo</Label>
              <Input
                ref={fileRef}
                type="file"
                accept={ACCEPTED}
                disabled={reading}
                onChange={(e) => setFile(e.target.files?.[0] || null)}
              />
              {file && (
                <p className="text-sm text-muted-foreground flex items-center gap-2">
                  <FileText className="h-4 w-4" /> {file.name}
                </p>
              )}
            </div>

            <div className="flex flex-wrap justify-end gap-2 pt-2">
              <Button variant="outline" disabled={reading} onClick={handleClose}>Cancelar</Button>
              <Button onClick={handleRead} disabled={reading}>
                {reading ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : null}
                Ler Arquivo
              </Button>
            </div>
          </div>
        )}

        {blockedPreview && (
          <section className="space-y-3">
            <div role="alert" className="rounded border border-amber-500 p-3 space-y-1">
              <strong>Prévia do arquivo — importação bloqueada</strong>
              <p className="text-sm">{blockedPreview.reason}</p>
              <p className="text-xs text-muted-foreground">{blockedPreview.comparison?'Comparação somente de registros observados na conta selecionada. Não confirma origem do arquivo, ausência de duplicidade ou conciliação. Nenhuma gravação foi iniciada.':'Linhas extraídas, sem confirmação de duplicidade, conta de origem ou conciliação. Nenhuma gravação foi iniciada. Confira com o arquivo original; a extração não certifica todas as transações.'}</p>
            </div>
            <p className="text-sm break-words">{file?.name} · Conta selecionada: {filteredAccounts.find(a=>a.id===accountId)?.name||'Não identificada'} · {blockedPreview.count} linhas extraídas</p>
            {blockedPreview.count>blockedPreview.lines.length&&<p className="text-xs">Exibindo somente as primeiras {blockedPreview.lines.length} linhas.</p>}
            <div className="border rounded overflow-x-auto"><Table><TableHeader><TableRow><TableHead>Data extraída</TableHead><TableHead>Descrição</TableHead><TableHead>Tipo extraído</TableHead><TableHead>Valor extraído</TableHead>{blockedPreview.comparison&&<TableHead>Registros observados</TableHead>}</TableRow></TableHeader><TableBody>
            {blockedPreview.lines.map((line,i)=><TableRow key={line.id+':'+i}><TableCell>{line.date||'Não identificada'}</TableCell><TableCell className="min-w-40 break-words">{line.description||'Sem descrição'}</TableCell><TableCell>{line.type==='entrada'?'Entrada':'Saída'}</TableCell><TableCell>{Number.isFinite(line.value)?line.value.toLocaleString('pt-BR',{style:'currency',currency:'BRL',minimumFractionDigits:2,maximumFractionDigits:12}):'Inválido'}</TableCell>{blockedPreview.comparison&&<TableCell className="min-w-48 text-xs">{blockedPreview.comparison[i]?.evidence||'Não confirmado'}</TableCell>}</TableRow>)}
            </TableBody></Table></div>
            <div className="flex flex-wrap justify-end gap-2"><Button variant="outline" onClick={handleClose}>Fechar</Button><Button onClick={()=>setBlockedPreview(null)}>Voltar à seleção do arquivo</Button></div>
          </section>
        )}

        {cardReview&&(
          <section className="space-y-3">
            <div className="rounded border p-3 space-y-1">
              <strong>{cardReady?'Conferência e seleção de compras OFX':'Conferência de fatura OFX — somente leitura'}</strong>
              {ownerReviewReady&&<p className="text-sm">Sessão com autoridade financeira do proprietário. Não exige solicitação temporária para registrar compras ou confirmar uma revisão.</p>}
              <p className="text-sm">{accounts.find(a=>a.id===accountId)?.name} · {cardReview.header.start||'Início não informado'} a {cardReview.header.end||'Fim não informado'}</p>
              <p className="text-xs text-muted-foreground">Correspondência histórica por identificador e conta selecionada; não confirma a quitação bancária. A conferência não altera o Financeiro.</p>
            </div>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
              <div className="rounded border p-2 text-sm">Despesas extraídas <strong className="block">{cardReview.debitCount}</strong>{moneyCents(cardReview.debitCents)}</div>
              <div className="rounded border p-2 text-sm">Correspondências exatas <strong className="block">{cardReview.found}/{cardReview.debitCount}</strong>{moneyCents(cardReview.foundCents)}</div>
              <div className="rounded border p-2 text-sm">Baixa integral registrada <strong className="block">{cardReview.paidCount}</strong>Conciliadas: {cardReview.conciliatedCount}</div>
              <div className="rounded border p-2 text-sm">Saldo informado no OFX <strong className="block">{moneyCents(cardReview.header.balanceCents)}</strong>{cardReview.balanceDifference!==null&&<>Diferença bruta vs. despesas: {moneyCents(cardReview.balanceDifference)}</>}</div>
            </div>
            <p className="text-xs text-muted-foreground">O saldo da fatura pode incluir ajustes ou saldo anterior. Diferença bruta não comprova erro; não arredondar nem compensar automaticamente.</p>
            <div className="overflow-x-auto border rounded"><Table><TableHeader><TableRow><TableHead>Data</TableHead><TableHead>Descrição</TableHead><TableHead>Valor</TableHead><TableHead>Conferência</TableHead></TableRow></TableHeader><TableBody>
              {cardReview.rows.map((line,i)=><TableRow key={line.id+':'+i}><TableCell>{line.date}</TableCell><TableCell>{line.description}</TableCell><TableCell>{moneyCents(line.amount)}</TableCell><TableCell>
                {line.status==='found'?<>Já registrada · vencimento {line.dueDate||'não identificado'} · baixa {moneyCents(line.paid)}{line.paymentDate&&<> em {line.paymentDate}</>}</>:line.status==='payment'?<>Pagamento de fatura — não é receita. {line.groups.length===0?'Sem grupo correspondente na data.':line.groups.map(g=><p key={g.date+g.accountName}>{g.accountName}: {g.count} movimentos · {moneyCents(g.cents)}</p>)}{line.delta!==null&&<p>Diferença do grupo: {moneyCents(line.delta)}. Conferir comprovante.</p>}</>:line.status==='credit'?'Crédito/estorno — revisar origem':line.status==='not_found'?'Não localizado pelo identificador — revisar antes de importar':line.status==='invalid'?'Linha inválida':'Correspondência inconsistente — revisar'}
              </TableCell></TableRow>)}
            </TableBody></Table></div>
            {!!cardReview.rows.filter(r=>r.status==='not_found').length&&(
              <div className="rounded border p-3 space-y-3">
                <strong>Novas compras — revisar antes de registrar</strong>
                <p className="text-sm text-muted-foreground">Apenas despesas de cartão com identificador OFX, sem correspondência histórica. Serão contas a pagar em aberto; nenhum movimento de caixa ou baixa. A data de origem segue o registro histórico de compras.</p>
                {!cardDraft&&<p role="status">Verificação de possíveis duplicidades indisponível. Seleção bloqueada.</p>}
                {!!cardDraft?.needsReview.length&&<p role="status">{cardDraft.needsReview.length} compra(s) exigem revisão de identidade ou vínculo com parcela existente. Use a regularização abaixo e informe o vencimento da fatura; não registre outra despesa automaticamente.</p>}
                {cardDraft?.candidates.map(r=><div key={r.hash} className="flex flex-wrap items-center gap-3 border-t pt-2">
                  <Checkbox aria-label={'Selecionar '+r.description} checked={!!cardChoices[r.hash]?.selected} disabled={importing||reviewRequired} onCheckedChange={v=>setCardChoices(prev=>({...prev,[r.hash]:{...prev[r.hash],selected:!!v}}))}/>
                  <div className="flex-1 min-w-48"><p className="text-sm font-medium">{r.description}</p><p className="text-xs text-muted-foreground">{r.date} · {moneyCents(r.cents)}</p></div>
                  <Select disabled={importing||reviewRequired} value={cardChoices[r.hash]?.categoryId||''} onValueChange={v=>setCardChoices(prev=>({...prev,[r.hash]:{...prev[r.hash],categoryId:v}}))}>
                    <SelectTrigger className="w-48"><SelectValue placeholder="Escolha a categoria"/></SelectTrigger><SelectContent>{activeCategories.filter(c=>['pagar','ambos'].includes(c.type)).map(c=><SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectContent>
                  </Select>
                </div>)}
                {!cardReady&&<div className="rounded border p-3 space-y-2">
                  <p role="status" className="text-sm font-medium">Autorização temporária necessária</p>
                  <p className="text-xs text-muted-foreground">A solicitação é vinculada à sua sessão e a este cartão. Ela não libera acesso nem grava compras. A aprovação é realizada pelo canal protegido do proprietário.</p>
                  {authorizationRequest?.accountId===accountId&&<div className="text-sm space-y-1"><p>Solicitação pendente</p><p className="font-mono text-xs break-all select-all">{authorizationRequest.requestId}</p><p className="text-xs text-muted-foreground">Válida até {new Date(authorizationRequest.expiresAt).toLocaleString('pt-BR')}. Envie somente o código ao responsável pela aprovação.</p></div>}
                  <div className="flex flex-wrap gap-2"><Button variant="outline" disabled={requestingAuthorization||importing} onClick={requestCardAuthorization}>{requestingAuthorization?'Solicitando…':'Solicitar autorização'}</Button><Button variant="outline" disabled={requestingAuthorization||importing} onClick={()=>setCardStatusRefresh(n=>n+1)}>Verificar liberação</Button></div>
                </div>}
                {reviewRequired&&<p role="alert">Resultado não confirmado. Confira o Financeiro e releia o arquivo.</p>}
                <div className="flex flex-wrap justify-between items-center gap-2"><span>{selectedCardPurchases.length} selecionada(s) · {moneyCents(selectedCardPurchases.reduce((n,r)=>n+r.cents,0))}</span><Button disabled={!canImportCard} onClick={handleCardImport}>{importing?'Processando…':'Registrar compras selecionadas'}</Button></div>
              </div>
            )}
            {ownerReviewReady&&residualSchemaReady&&file?<CardOwnerReview accountId={accountId} file={file} lines={cardReview.rows} categories={activeCategories} disabled={importing||reviewRequired}
              onBusyChange={busy=>{submitting.current=busy;setImporting(busy);}}
              onImported={()=>{submitting.current=false;onImported?.();handleClose();}}
              onUncertain={()=>{setReviewRequired(true);onImported?.();}}/>:<CardRegularizationPreview accountId={accountId} lines={cardReview.rows}/>}
            {legacyReviewReady&&!ownerReviewReady&&residualSchemaReady&&<section className="rounded border p-3 space-y-2">
              <strong>Revisão protegida de pendências da fatura</strong>
              <p className="text-xs text-muted-foreground">Use o código da revisão aprovada para este arquivo e sessão. Não libera duplicidades automaticamente.</p>
              <div className="flex gap-2"><Input aria-label="Código da revisão" value={residualId} disabled={importing||reviewRequired} onChange={e=>{setResidualId(e.target.value);setResidualPreview(null);setResidualConfirmed(false);}} placeholder="Código da revisão aprovada"/><Button variant="outline" disabled={importing||reviewRequired||!residualId.trim()} onClick={readReviewedResidual}>Conferir revisão</Button></div>
              {residualPreview&&<div className="space-y-2">
                {residualPreview.rows.map(r=><div key={r.hash} className="border-t py-2 text-sm">
                  <p className="font-medium">{r.description} · {Number(r.amount).toLocaleString('pt-BR',{style:'currency',currency:'BRL'})}</p>
                  <p>{r.mode==='new'?'Registrar compra revisada':r.mode==='link'?'Vincular obrigação existente':'Corrigir vencimento sem novo lançamento'} · Origem {r.source_date} · Vencimento {r.due_date||'preservado'}</p>
                  <p className="text-xs text-muted-foreground">Categoria: {activeCategories.find(c=>c.id===r.category_id)?.name||r.category_id}{r.entry_id&&<> · Vínculo {r.entry_id}</>}</p>
                </div>)}
                <div className="flex items-center gap-2"><Checkbox aria-label="Confirmar revisão exata" checked={residualConfirmed} disabled={importing||reviewRequired} onCheckedChange={v=>setResidualConfirmed(v===true)}/><span className="text-sm">Confirmo estas ações e os vencimentos apresentados; nenhuma baixa bancária.</span></div>
                <Button disabled={importing||reviewRequired||!residualConfirmed} onClick={applyReviewedResidual}>Aplicar revisão protegida</Button>
              </div>}
            </section>}
            <div className="flex flex-wrap justify-end gap-2"><Button variant="outline" disabled={importing} onClick={handleClose}>Fechar</Button><Button disabled={importing} onClick={()=>{setCardReview(null);setCardDraft(null);setCardChoices({});}}>Conferir outro arquivo</Button></div>
          </section>
        )}
        {rows.length > 0 && !blockedPreview && !cardReview && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="text-muted-foreground">{rows.length} lançamento(s):</span>
              <Badge variant="secondary" className="gap-1"><CheckCircle2 className="h-3 w-3" /> {counters.nova} novas</Badge>
              <Badge variant="outline" className="gap-1 border-amber-500 text-amber-600"><AlertTriangle className="h-3 w-3" /> {counters.duplicada} possíveis duplicadas</Badge>
              <Badge variant="outline" className="gap-1 text-muted-foreground"><CheckCircle2 className="h-3 w-3" /> {counters.ja_importada} já importadas</Badge>
              {counters.legado>0&&<Badge variant="outline" className="text-blue-600">{counters.legado} realocação(ões) legada(s) a conferir</Badge>}
              {counters.ignorada > 0 && <Badge variant="outline" className="gap-1 text-blue-600">{counters.ignorada} créditos/pagamentos ignorados</Badge>}
              {counters.erro > 0 && (
                <Badge variant="destructive" className="gap-1"><XCircle className="h-3 w-3" /> {counters.erro} com erro</Badge>
              )}
              <span className="ml-auto text-xs text-muted-foreground flex items-center gap-1">
                <Sparkles className="h-3 w-3" /> Categorias sugeridas por palavras-chave
              </span>
            </div>
            {!isCreditCard&&!evidenceReady&&exactSuggestions.size>0&&<div className="rounded-md border p-3 space-y-2">
              <p className="text-sm font-medium">{exactSuggestions.size} correspondência(s) exata(s) de movimentos existentes</p>
              <p className="text-xs text-muted-foreground">Mesma conta, data, valor e direção, sem destino repetido. A seleção não grava nada; confira o lote antes de confirmar.</p>
              <Button className="whitespace-normal h-auto min-h-9" variant="outline" disabled={importing||reviewRequired||!writerReady} onClick={selectExactBatch}>Selecionar somente as {exactSuggestions.size} correspondências exatas</Button>
            </div>}
            {evidenceReady&&!isCreditCard&&<section className="rounded-md border p-3 space-y-3">
              <p className="font-medium">Conciliação documental de movimentos existentes</p>
              <p className="text-xs text-muted-foreground">Confira as sugestões por conta, data, direção e valores. Grupos repetidos são associados como conjunto, sem inventar a ordem individual. Composições usam o valor líquido. Nenhum lançamento, origem, classificação ou saldo é alterado.</p>
              {!!evidenceGroups.length&&<div className="flex flex-wrap gap-2"><Button variant="outline" disabled={importing||reviewRequired||!writerReady} onClick={()=>{setEvidenceSelected(evidenceGroups.map(g=>g.id));setRows(prev=>prev.map(r=>({...r,selected:false})));}}>Selecionar todas as sugestões ({evidenceGroups.reduce((n,g)=>n+g.rows.length,0)} linhas)</Button><Button variant="ghost" disabled={importing} onClick={()=>setEvidenceSelected([])}>Limpar seleção</Button></div>}
              {evidenceGroups.map(g=><div key={g.id} className="rounded border p-2 space-y-1 text-sm">
                <div className="flex items-start gap-2"><Checkbox checked={evidenceSelected.includes(g.id)} disabled={importing||reviewRequired||!writerReady} onCheckedChange={v=>{setEvidenceSelected(prev=>v?[...new Set([...prev,g.id])]:prev.filter(id=>id!==g.id));setRows(prev=>prev.map(r=>({...r,selected:false})));}}/><div className="min-w-0 flex-1"><strong>{g.kind==='repeated'?'Grupo de transações repetidas':g.kind==='composite'?'Composição líquida — confira':'Correspondência individual'}</strong><p>{g.rows[0].date} · {g.rows.length} linha(s) → {g.movements.length} movimento(s) · {moneyCents(g.rows.reduce((n,r)=>n+(r.type==='entrada'?1:-1)*Math.round(r.value*100),0))}</p><p className="break-words">{g.rows[0].description}</p></div></div>
                {g.id.startsWith('manual:')&&<Button size="sm" variant="ghost" disabled={importing||reviewRequired} onClick={()=>{setEvidenceSelected([]);setManualEvidence(prev=>{const next={...prev};delete next[g.rows[0].id];return next;});}}>Revisar seleção manual</Button>}
                <details open={g.kind==='composite'}><summary className="cursor-pointer text-xs">Conferir registros e identificadores</summary>
                  {g.rows.map(r=><p className="text-xs break-all" key={r.id}>Extrato: {r.description} · {r.type} · {r.value.toFixed(2)} · {r.externalId||r.hash}</p>)}
                  {g.movements.map(m=><p className="text-xs break-all border-t py-1" key={m.id}>Core: {m.description} · {m.type} · {m.value} · {m.id}</p>)}
                </details>
              </div>)}
              {rows.filter(r=>['nova','duplicada'].includes(r.status)&&!evidenceGroups.some(g=>g.rows.some(x=>x.id===r.id))).map(r=><details open key={r.id} className="border rounded p-2 text-sm">
                <summary className="cursor-pointer font-medium">Compor manualmente: {r.date} · {r.description} · {r.value.toFixed(2)}</summary>
                <p className="text-xs">Selecione somente os movimentos comprovados da mesma data; o valor líquido deve coincidir. Movimentos já identificados no extrato legado ou associados não são oferecidos.</p><p className="text-sm font-medium">Selecionados: {(manualEvidence[r.id]||[]).length} · líquido {moneyCents(evidenceMovements.filter(m=>(manualEvidence[r.id]||[]).includes(m.id)).reduce((n,m)=>n+(m.type==='entrada'?1:-1)*Math.round(Number(m.value)*100),0))}</p>
                {evidenceMovements.filter(m=>m.eligible&&m.date===r.date&&m.accountId===accountId).map(m=><label key={m.id} className="flex gap-2 py-1 border-t"><Checkbox checked={(manualEvidence[r.id]||[]).includes(m.id)} disabled={importing||reviewRequired} onCheckedChange={v=>{setEvidenceSelected([]);setManualEvidence(prev=>({...prev,[r.id]:v?[...new Set([...(prev[r.id]||[]),m.id])]:(prev[r.id]||[]).filter(id=>id!==m.id)}));}}/><span>{m.description} · {m.type} · {m.value}</span></label>)}
              </details>)}
              <p className="text-xs">{selectedEvidenceGroups.reduce((n,g)=>n+g.rows.length,0)} linha(s) selecionada(s) para associação · Impacto de caixa: R$ 0,00.</p>
              <Button disabled={importing||reviewRequired||!writerReady||!selectedEvidenceGroups.length} onClick={applyEvidence}>{importing?'Processando…':'Confirmar associações selecionadas'}</Button>
            </section>}
            {selectableRows.length>0&&<div className="flex items-center gap-2 text-sm"><Checkbox aria-label="Selecionar todos os novos" disabled={importing||reviewRequired} checked={allSelected} onCheckedChange={v=>toggleAll(!!v)}/><span>Selecionar novos lançamentos ({selectableRows.length})</span></div>}
            <div className="space-y-2">
              {rows.map(r=>{
                const suggested=exactSuggestions.get(r.id);
                const chosen=r.candidates?.find(c=>c.eligible&&c.id===r.chosenCandidate);
                const eligible=(r.candidates||[]).filter(c=>c.eligible&&(!evidenceReady||c.mode!=='movement')).sort((a,b)=>Number(b.mode==='movement')-Number(a.mode==='movement')||Number(b.id===suggested?.id)-Number(a.id===suggested?.id));
                const locked=importing||reviewRequired;
                return <section key={r.id} className={'min-w-0 rounded-md border p-3 space-y-2 '+(r.status==='erro'?'bg-destructive/5':r.status==='duplicada'?'bg-amber-50 dark:bg-amber-950/20':r.status==='ja_importada'?'opacity-80':'')}>
                  <div className="flex items-start gap-3">
                    <Checkbox className="mt-1 shrink-0" aria-label={'Selecionar '+r.description+' '+r.value} checked={r.selected} disabled={locked||['erro','ja_importada','legado','ignorada'].includes(r.status)||(r.status==='duplicada'&&!chosen)} onCheckedChange={v=>updateRow(r.id,{selected:!!v})}/>
                    <div className="flex-1 min-w-0">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <p className="font-medium break-words min-w-0 flex-1">{r.description}</p>
                        <strong className="text-sm shrink-0">{r.type==='entrada'?'+':'−'} {moneyCents(exactMoneyCents(r.value))}</strong>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                        <span>{r.date?r.date.split('-').reverse().join('/'):'Data inválida'}</span><span>{r.type==='entrada'?'Entrada':'Saída'}</span>{statusBadge(r)}
                      </div>
                    </div>
                    <Button aria-label="Remover linha da prévia" variant="ghost" size="icon" className="shrink-0" disabled={locked} onClick={()=>removeRow(r.id)}><Trash2 className="h-4 w-4"/></Button>
                  </div>
                  {r.status==='duplicada'?<div className="pl-0 sm:pl-8 space-y-2 min-w-0">
                    {suggested&&!evidenceReady&&<div className="rounded border bg-background p-2 text-sm break-words">
                      <p className="font-medium">{isTransferDescription(suggested.description)?'Transferência registrada — sugestão exata':'Movimento existente — sugestão exata'}</p>
                      <p>{suggested.description} · {moneyCents(exactMoneyCents(decimalSource(suggested.value)))}</p>
                      <p className="text-xs text-muted-foreground">Associar o extrato, sem nova movimentação ou alteração de classificação.</p>
                      <Button size="sm" variant="outline" className="mt-2" disabled={locked||!writerReady} onClick={()=>updateRow(r.id,{chosenCandidate:suggested.id,reconciliationMode:'movement',selected:true,categoryId:undefined,contactId:undefined,contactName:undefined,orderId:undefined,orderNumber:undefined})}>Usar sugestão e selecionar</Button>
                    </div>}
                    {chosen&&<p className="text-sm font-medium break-words">Selecionado: {chosen.description} · {chosen.mode==='movement'?'movimento existente':'baixa de obrigação'}</p>}
                    <Select disabled={locked||!eligible.length} value={r.chosenCandidate||'none'} onValueChange={id=>{
                      const c=eligible.find(x=>x.id===id);
                      updateRow(r.id,{chosenCandidate:c?.id,reconciliationMode:c?.mode||'new',selected:false,categoryId:undefined,contactId:undefined,contactName:undefined,orderId:undefined,orderNumber:undefined});
                    }}>
                      <SelectTrigger className="w-full min-w-0"><SelectValue placeholder="Escolher após conferir"/></SelectTrigger>
                      <SelectContent className="max-w-[85vw]"><SelectItem value="none">Não conciliar ainda</SelectItem>
                        {eligible.map(c=><SelectItem key={c.id} value={c.id}>{c.mode==='movement'?'Movimento':'Obrigação'} · {c.description} · {c.date} · R$ {c.value}</SelectItem>)}
                      </SelectContent>
                    </Select>
                    <details className="text-xs"><summary className="cursor-pointer">{eligible.length} opção(ões) utilizável(is) · Ver demais registros e motivos de bloqueio ({r.candidateCount||0})</summary>
                      {[...(r.candidates||[])].sort((a,b)=>Number(b.eligible)-Number(a.eligible)||Number(b.mode==='movement')-Number(a.mode==='movement')).map(c=><div key={c.id} className="border-t py-2 break-words"><p>{c.mode==='entry'?'Obrigação':'Movimento'} · {c.description}</p><p>{c.date} · R$ {c.value} · {accounts.find(a=>a.id===c.accountId)?.name||'Conta não identificada'}</p><p>{c.reason}</p><p className="break-all text-muted-foreground">Ref. {c.id}</p></div>)}
                    </details>
                    {!eligible.length&&<p className="text-xs">{evidenceReady?'Para movimentos existentes, use a conciliação documental acima.':'Nenhuma correspondência disponível para gravação neste escritor. Confira os registros existentes.'}</p>}
                  </div>:r.status==='nova'?<div className="space-y-2 pl-0 sm:pl-8">
                    {needsTransferReview(r.description)&&<p className="text-xs text-muted-foreground">Pix ou transferência: confira a contraparte e a classificação; não foi sugerido fornecedor. Se for entre contas próprias, utilize a ferramenta Transferir e depois concilie o movimento.</p>}
                    <p className="text-xs text-muted-foreground">{r.reconciliationMode==='entry'?'Baixa parcial em obrigação existente · confira o vínculo.':'Novo lançamento · confira a classificação.'}</p>
                     {!isCreditCard&&!!r.candidates?.some(c=>c.mode==='entry')&&<div className="space-y-1">
                       <p className="text-xs text-muted-foreground">Obrigações com saldo maior não são duplicidades. Só vincule uma baixa parcial quando a origem estiver comprovada.</p>
                       {!!eligible.some(c=>c.mode==='entry')&&<Select disabled={locked} value={r.reconciliationMode==='entry'?r.chosenCandidate||'new':'new'} onValueChange={id=>{const c=eligible.find(x=>x.id===id&&x.mode==='entry');updateRow(r.id,{chosenCandidate:c?.id,reconciliationMode:c?'entry':'new',selected:false,orderId:undefined,orderNumber:undefined,...(c?{categoryId:undefined,contactId:undefined,contactName:undefined}:{})});}}>
                         <SelectTrigger><SelectValue placeholder="Registrar novo lançamento"/></SelectTrigger>
                         <SelectContent><SelectItem value="new">Registrar novo lançamento</SelectItem>{eligible.filter(c=>c.mode==='entry').map(c=><SelectItem key={c.id} value={c.id}>Baixa parcial · {c.description} · R$ {c.value}</SelectItem>)}</SelectContent>
                       </Select>}
                     </div>}
                    {r.reconciliationMode!=='entry'&&<div className="grid grid-cols-1 md:grid-cols-3 gap-2 min-w-0">
                      <Select disabled={locked} value={r.categoryId||''} onValueChange={v=>updateRow(r.id,{categoryId:v})}>
                        <SelectTrigger className="w-full min-w-0"><SelectValue placeholder="Categoria não definida"/></SelectTrigger>
                        <SelectContent>{activeCategories.filter(c=>c.type==='ambos'||(r.type==='entrada'?c.type==='receber':c.type==='pagar')).map(c=><SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectContent>
                      </Select>
                      <div className="min-w-0"><ContactCell value={r.contactId?{id:r.contactId,name:r.contactName||''}:undefined} onChange={c=>{if(!locked)updateRow(r.id,{contactId:c?.id,contactName:c?.name,...(c?{}:{orderId:undefined,orderNumber:undefined})})}}/></div>
                      <div className="min-w-0"><OrderCell value={r.orderId?{id:r.orderId,number:r.orderNumber||''}:undefined} contactId={r.contactId} onChange={o=>{if(!locked)updateRow(r.id,{orderId:o?.id,orderNumber:o?.number})}}/></div>
                    </div>}
                  </div>:<p className="text-xs text-muted-foreground pl-0 sm:pl-8">{r.statusMessage||'Não disponível'}</p>}
                </section>;
              })}
            </div>

            {!writerReady&&<div role="status" className="text-sm text-muted-foreground">Gravação bancária disponível ao proprietário em conta bancária ativa. Cartões utilizam a ferramenta OFX específica; caixa físico permanece em conferência. <Button size="sm" variant="outline" disabled={importing} onClick={()=>setWriterRefresh(n=>n+1)}>Verificar liberação</Button></div>}
            <div className="rounded border p-2 text-sm space-y-1"><strong>{selectedSummary.count} linha(s) selecionada(s)</strong>{selectedSummary.valid&&<p>{isCreditCard?'Compras em aberto':'Entradas a registrar'}: {moneyCents(isCreditCard?selectedSummary.outgoing:selectedSummary.incoming)}{!isCreditCard&&<> · Saídas a registrar: {moneyCents(selectedSummary.outgoing)} · Movimentos existentes (sem nova movimentação): {moneyCents(selectedSummary.existing)}</>}</p>}<p className="text-xs text-muted-foreground">Prévia da seleção, não é saldo bancário nem confirmação de gravação.</p></div>
            <p className="text-xs text-muted-foreground">Seleção de até 300 linhas por lote. Conciliação não reclassifica categoria/contato da obrigação existente. Vínculo direto a pedido permanece em revisão.</p>
            {reviewRequired && <p role="alert" className="text-sm text-destructive">Resultado não confirmado. Confira o Financeiro antes de fechar e reler o arquivo.</p>}
            <div className="sticky bottom-0 bg-background border-t pt-2 pb-1 flex flex-wrap justify-end gap-2">
              <Button variant="outline" disabled={importing} onClick={handleClose}>Cancelar</Button>
              <Button onClick={handleImport} disabled={importing || reviewRequired || !writerReady || !selectedSummary.count || !selectedSummary.valid}>
                {importing ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : null}
                Importar Selecionadas
              </Button>
            </div>
          </div>
        )}
        </>}
      </DialogContent>
    </Dialog>
  );
}
