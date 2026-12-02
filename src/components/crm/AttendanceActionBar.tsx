import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CalendarClock, CheckCircle2, ChevronDown, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectSeparator, SelectTrigger, SelectValue } from '@/components/ui/select';
import { CRM_CANONICAL_RESULTS } from '@/lib/crm/canonical/results';
import { filterCrmResults } from '@/lib/crm/resultSearch';
import type { CrmResultCode } from '@/lib/crm/canonical/types';
import { getTaskContextResultCodes, getTaskContextQuickResultCodes } from '@/lib/crm/taskResultContext';
import { getCrmResultScheduledFor, type CrmResultSelectionOrigin } from '@/lib/crm/resultRegistrationPresentation';
import { getResultConfirmationContext } from '@/lib/crm/resultConfirmationContext';

interface Props {
  busy?: boolean;
  writeBlocked?: boolean;
  /** CRM-COR-01/04: identidade do atendimento (contato+conversa) dono deste formulário. */
  contextKey: string;
  onOutcome: (resultCode: CrmResultCode, scheduledFor?: string | null, contextKey?: string, selectionOrigin?: CrmResultSelectionOrigin) => Promise<boolean>;
  onSnooze: (when: number | string) => Promise<boolean>;
  /** F4.2: Resultado sugerido pela IA. Apenas pré-seleciona; o operador confirma. */
  presetResultCode?: string | null;
  /** Abre um fluxo já existente a partir de uma decisão contextual externa. */
  openModeRequest?: { mode: 'outcome' | 'snooze'; id: number; contextKey?: string } | null;
  /** F1: obrigação oficial em execução. Só ordena/destaca Resultados; nunca bloqueia opções. */
  taskContextTitle?: string | null;
  /** UX-CRM-02: apresenta o formulário no painel contextual sem encolher mensagens. */
  formPortalTarget?: HTMLElement | null;
  onModeChange?: (mode: 'outcome' | 'snooze' | null) => void;
  reviewRequest?: number;
}

export function AttendanceActionBar({ busy = false, writeBlocked = false, contextKey, onOutcome, onSnooze, presetResultCode, openModeRequest, taskContextTitle, formPortalTarget, onModeChange, reviewRequest }: Props) {
  const [mode, setMode] = useState<'outcome' | 'snooze' | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const [resultCode, setResultCode] = useState<CrmResultCode | ''>('');
  const [resultSearch, setResultSearch] = useState('');
  const [selectionOrigin, setSelectionOrigin] = useState<CrmResultSelectionOrigin>('manual');
  const [submittingResult, setSubmittingResult] = useState(false);
  const resultWriteInFlight = useRef(false);
  const currentContextKeyRef = useRef(contextKey);
  currentContextKeyRef.current = contextKey;
  const selectedResult = CRM_CANONICAL_RESULTS.find(result => result.code === resultCode);
  const confirmationContext = resultCode ? getResultConfirmationContext(resultCode, taskContextTitle) : null;
  const needsReturnDate = resultCode === 'CRM-RES-022';
  const contextualCodes = getTaskContextResultCodes(taskContextTitle);
  const contextualCodeSet = new Set(contextualCodes);
  const contextualResults = contextualCodes
    .map(code => CRM_CANONICAL_RESULTS.find(result => result.code === code))
    .filter((result): result is (typeof CRM_CANONICAL_RESULTS)[number] => Boolean(result));
  // Até quatro atalhos para reduzir cliques sem inferir o fato comercial.
  // Contexto prioriza apresentação, nunca pré-seleciona nem persiste.
  const quickResults = getTaskContextQuickResultCodes(taskContextTitle)
    .map(code => CRM_CANONICAL_RESULTS.find(result => result.code === code))
    .filter((result): result is (typeof CRM_CANONICAL_RESULTS)[number] => Boolean(result));
  const chooseResult = (code: CrmResultCode) => {
    setResultSearch('');
    setResultCode(code);
    setSelectionOrigin('manual');
    setDate('');
    setTime('');
  };
  const otherResults = contextualResults.length
    ? CRM_CANONICAL_RESULTS.filter(result => !contextualCodeSet.has(result.code))
    : CRM_CANONICAL_RESULTS;
  const shownContextualResults = filterCrmResults(contextualResults, resultSearch);
  const shownOtherResults = filterCrmResults(otherResults, resultSearch);
  const anyResultMatches = shownContextualResults.length + shownOtherResults.length > 0;

  // CRM-COR-01: trocar de contato/conversa limpa todo estado temporário do formulário.
  useEffect(() => {
    setMode(null);
    setResultCode('');
    setResultSearch('');
    setSelectionOrigin('manual');
    setDate('');
    setTime('');
  }, [contextKey]);

  // Pré-seleção vinda da sugestão de IA: abre o fluxo canônico já preenchido,
  // sem gravar nada. A confirmação continua sendo do operador.
  useEffect(() => {
    if (!presetResultCode) return;
    if (!CRM_CANONICAL_RESULTS.some(result => result.code === presetResultCode)) return;
    setResultCode(presetResultCode as CrmResultCode);
    setSelectionOrigin('assistant_prefill_confirmed');
    setMode('outcome');
  }, [presetResultCode]);

  // F5.2.3: os atalhos do limite de follow-up apenas abrem os fluxos canônicos.
  // Nenhum resultado ou retorno é gravado antes da confirmação do operador.
  useEffect(() => {
    if (!openModeRequest || (openModeRequest.contextKey && openModeRequest.contextKey !== contextKey)) return;
    setMode(openModeRequest.mode);
    setResultCode('');
    setResultSearch('');
    setSelectionOrigin('manual');
    setDate('');
    setTime('');
  }, [openModeRequest]);

  useEffect(() => {
    onModeChange?.(mode);
  }, [mode, onModeChange]);

  // R05: reveal/focus the existing form, not openModeRequest (which resets it).
  useEffect(() => {
    if (!mode) return;
    const frame = requestAnimationFrame(() => {
      const heading = headingRef.current;
      if (heading?.getClientRects().length) heading.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [mode, reviewRequest, formPortalTarget, contextKey]);

  const submitResult = async () => {
    if (!resultCode || (needsReturnDate && !date) || busy || writeBlocked || resultWriteInFlight.current) return;
    resultWriteInFlight.current = true;
    setSubmittingResult(true);
    const submittedContextKey = contextKey;
    try {
      // O fluxo canônico devolve sucesso real. Falha de persistência mantém
      // formulário, Resultado e data para permitir corrigir/tentar de novo.
      const confirmed = await onOutcome(resultCode, getCrmResultScheduledFor(resultCode, date, time), submittedContextKey, selectionOrigin);
      if (!confirmed || currentContextKeyRef.current !== submittedContextKey) return;
      setMode(null);
      setResultCode('');
      setSelectionOrigin('manual');
      setDate(''); setTime('');
    } finally {
      resultWriteInFlight.current = false;
      setSubmittingResult(false);
    }
  };

  const submitSnooze = async (when: number | string) => {
    if (busy || writeBlocked || resultWriteInFlight.current) return;
    resultWriteInFlight.current = true;
    setSubmittingResult(true);
    const submittedContextKey = contextKey;
    try {
      if (await onSnooze(when) && currentContextKeyRef.current === submittedContextKey) {
        setMode(null); setDate(''); setTime('');
      }
    } finally { resultWriteInFlight.current = false; setSubmittingResult(false); }
  };

  const activeForm = (
    <div className="space-y-2" aria-label={mode === 'outcome' ? 'Registrar resultado' : 'Adiar atendimento'}>
      <h3 ref={headingRef} tabIndex={-1} className="text-sm font-semibold">{mode === 'outcome' ? 'Registrar resultado' : 'Adiar atendimento'}</h3>
      {mode === 'outcome' && (
        <div className="space-y-2 rounded-md border bg-background p-2">
          {quickResults.length > 0 && (
            <div className="space-y-1.5" aria-label="Resultados relacionados à Próxima Ação">
              <p className="text-[11px] font-medium">Resultados relacionados à tarefa — escolha somente o que aconteceu:</p>
              <div className="flex flex-wrap gap-1.5">
                {quickResults.map(result => (
                  <Button key={result.code} type="button" size="sm"
                    variant={resultCode === result.code ? 'default' : 'outline'}
                    className="h-auto min-h-8 whitespace-normal px-2 py-1 text-left text-[11px]"
                    disabled={busy || submittingResult}
                    aria-pressed={resultCode === result.code}
                    title={result.description}
                    onClick={() => chooseResult(result.code)}>
                    {result.label}
                  </Button>
                ))}
              </div>
              <p className="text-[10px] text-muted-foreground">Outras opções permanecem no seletor completo abaixo. Nenhuma opção é registrada automaticamente.</p>
            </div>
          )}
          <Input
            aria-label="Buscar nos 33 Resultados"
            placeholder="Buscar Resultado por número ou descrição..."
            value={resultSearch}
            onChange={event => setResultSearch(event.target.value)}
            className="h-8 text-xs"
          />
          {!anyResultMatches && <p role="status" className="text-xs text-muted-foreground">Nenhum Resultado encontrado. Limpe a busca para ver todas as 33 opções.</p>}
          <Select value={resultCode} onValueChange={value => chooseResult(value as CrmResultCode)}>
            <SelectTrigger className="h-9 text-xs"><SelectValue placeholder="Selecione o resultado do atendimento" /></SelectTrigger>
            <SelectContent className="max-h-72">
              {shownContextualResults.length > 0 && (
                <>
                  <SelectGroup>
                    <SelectLabel className="pl-2 text-[10px] uppercase tracking-wide text-muted-foreground">
                      Mais relacionados a: {taskContextTitle}
                    </SelectLabel>
                    {shownContextualResults.map(result => (
                      <SelectItem key={result.code} value={result.code} className="text-xs">
                        {result.code.replace('CRM-RES-', '')} · {result.label}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                  <SelectSeparator />
                  <SelectGroup>
                    <SelectLabel className="pl-2 text-[10px] uppercase tracking-wide text-muted-foreground">Outros resultados</SelectLabel>
                    {shownOtherResults.map(result => (
                      <SelectItem key={result.code} value={result.code} className="text-xs">
                        {result.code.replace('CRM-RES-', '')} · {result.label}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </>
              )}
              {shownContextualResults.length === 0 && shownOtherResults.map(result => (
                <SelectItem key={result.code} value={result.code} className="text-xs">
                  {result.code.replace('CRM-RES-', '')} · {result.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {taskContextTitle && contextualResults.length > 0 && (
            <p className="text-[11px] text-muted-foreground">
              Contexto da tarefa: <strong className="font-medium text-foreground">{taskContextTitle}</strong>. Os resultados relacionados aparecem primeiro; os demais continuam disponíveis.
            </p>
          )}
          {selectedResult && (
            <div className="rounded-md border px-2 py-1.5 text-[11px]">
              <strong>Você está confirmando: {selectedResult.label}.</strong> {selectedResult.description}
              {confirmationContext && (
                <div className="mt-2 space-y-1.5" aria-label="Contexto antes de confirmar Resultado">
                  <p><strong>Fato a conferir:</strong> {confirmationContext.evidence}</p>
                  <p><strong>Consequência:</strong> {confirmationContext.consequence}</p>
                  <p className="text-amber-700 dark:text-amber-300"><strong>Atenção:</strong> {confirmationContext.warning}</p>
                </div>
              )}
            </div>
          )}
          {(needsReturnDate || date) && (
            <div className="grid grid-cols-2 gap-2">
              <Input type="date" className="h-8 text-xs" value={date} min={new Date().toISOString().slice(0, 10)} onChange={event => setDate(event.target.value)} />
              <Input type="time" className="h-8 text-xs" value={time} onChange={event => setTime(event.target.value)} aria-label="Horário do retorno (opcional)" />
            </div>
          )}
          {needsReturnDate && <p className="text-[11px] text-amber-700 dark:text-amber-400">Use somente quando o cliente combinou o retorno. Para planejar uma retomada interna sem acordo, use Adiar. Sem horário definido, o retorno fica acionável ao longo do dia.</p>}
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="ghost" className="h-8 text-xs" disabled={busy || submittingResult} onClick={() => { setMode(null); setResultCode(''); setDate(''); setTime(''); }}>Cancelar</Button>
            <Button size="sm" className="h-8 text-xs" disabled={!resultCode || (needsReturnDate && !date) || busy || writeBlocked || submittingResult} onClick={() => void submitResult()}>{submittingResult ? 'Registrando...' : 'Confirmar resultado'}</Button>
          </div>
        </div>
      )}
      {mode === 'snooze' && (
        <div className="space-y-2">
          <div className="grid grid-cols-3 gap-1.5">
            <Button size="sm" variant="ghost" className="h-8 text-[11px]" disabled={busy || writeBlocked || submittingResult} onClick={() => void submitSnooze(1)}>Amanhã</Button>
            <Button size="sm" variant="ghost" className="h-8 text-[11px]" disabled={busy || writeBlocked || submittingResult} onClick={() => void submitSnooze(3)}>3 dias</Button>
            <Button size="sm" variant="ghost" className="h-8 text-[11px]" disabled={busy || writeBlocked || submittingResult} onClick={() => void submitSnooze(7)}>7 dias</Button>
          </div>
          <div className="flex gap-2">
            <Input type="date" className="h-8 text-xs" value={date} min={new Date().toISOString().slice(0, 10)} onChange={event => setDate(event.target.value)} />
            <Button size="sm" className="h-8 text-xs" disabled={!date || busy || writeBlocked || submittingResult} onClick={() => void submitSnooze(date)}>Confirmar</Button>
          </div>
          <Button type="button" size="sm" variant="ghost" className="h-8 text-xs" disabled={busy || submittingResult} onClick={() => { setMode(null); setDate(''); setTime(''); }}>Cancelar adiamento</Button>
        </div>
      )}
    </div>
  );

  return (
    <div className="rounded-lg border bg-muted/20 p-1.5 space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="outline" className="h-9 w-auto shrink-0 gap-1.5 px-3 text-sm" disabled={busy || writeBlocked || mode !== null} onClick={() => setMode('outcome')}>
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
          Registrar resultado <ChevronDown className="h-3 w-3" />
        </Button>
        <Button size="sm" variant="outline" className="h-9 w-auto shrink-0 gap-1.5 px-3 text-sm" disabled={busy || writeBlocked || mode !== null} onClick={() => setMode('snooze')}>
          <CalendarClock className="h-3.5 w-3.5" /> Adiar
        </Button>
      </div>
      {mode && (formPortalTarget ? createPortal(activeForm, formPortalTarget) : activeForm)}
    </div>
  );
}
