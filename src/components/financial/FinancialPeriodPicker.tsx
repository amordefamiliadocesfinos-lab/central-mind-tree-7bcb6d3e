import { useState } from 'react';
import { CalendarDays, ChevronDown } from 'lucide-react';
import { addDays, endOfMonth, endOfWeek, format, isValid, parseISO, startOfMonth, startOfWeek, subMonths } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import type { DateRange } from 'react-day-picker';
import { Calendar } from '@/components/ui/calendar';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Input } from '@/components/ui/input';
import { toast } from 'sonner';

interface FinancialPeriodPickerProps {
  startDate?: Date;
  endDate?: Date;
  onChange: (start: Date, end: Date) => void;
  className?: string;
}

const toInput = (date?: Date) => date && isValid(date) ? format(date, 'yyyy-MM-dd') : '';
const fromInput = (value: string) => value && isValid(parseISO(value)) ? parseISO(value) : undefined;
const day = (date: Date) => format(date, 'dd/MM/yyyy', { locale: ptBR });

export function FinancialPeriodPicker({ startDate, endDate, onChange, className }: FinancialPeriodPickerProps) {
  const [open, setOpen] = useState(false);
  const [draftStart, setDraftStart] = useState<Date | undefined>(startDate);
  const [draftEnd, setDraftEnd] = useState<Date | undefined>(endDate);
  const [viewMonth, setViewMonth] = useState<Date>(startDate ?? startOfMonth(new Date()));
  const today = new Date();

  const openChanged = (value: boolean) => {
    if (value) {
      setDraftStart(startDate);
      setDraftEnd(endDate);
      setViewMonth(startDate ?? startOfMonth(new Date()));
    }
    setOpen(value);
  };
  const apply = (start?: Date, end?: Date) => {
    if (!start || !end || !isValid(start) || !isValid(end) || start > end) {
      toast.error('Selecione um período válido: a data inicial deve ser anterior ou igual à final.');
      return;
    }
    onChange(start, end);
    setOpen(false);
  };
  const preset = (type: 'today'|'week'|'month'|'previousMonth'|'last30') => {
    const values = {
      today: [today, today],
      week: [startOfWeek(today, { weekStartsOn: 1 }), endOfWeek(today, { weekStartsOn: 1 })],
      month: [startOfMonth(today), endOfMonth(today)],
      previousMonth: [startOfMonth(subMonths(today, 1)), endOfMonth(subMonths(today, 1))],
      last30: [addDays(today, -29), today],
    } satisfies Record<string, [Date, Date]>;
    const [start, end] = values[type];
    setDraftStart(start);
    setDraftEnd(end);
    apply(start, end);
  };

  return (
    <Popover open={open} onOpenChange={openChanged}>
      <PopoverTrigger asChild>
        <Button type="button" variant="outline" className={className ?? 'justify-start gap-2 rounded-full border-[#d5dce7] bg-white text-[#174ea6]' } aria-label="Selecionar período financeiro">
          <CalendarDays className="h-4 w-4 shrink-0" />
          {startDate && endDate ? `${day(startDate)} até ${day(endDate)}` : 'Selecionar período'}
          <ChevronDown className="ml-1 h-3.5 w-3.5 shrink-0 opacity-60"/>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" sideOffset={8} className="w-[min(94vw,690px)] max-h-[85vh] overflow-y-auto rounded-2xl border-[#dbe6f5] bg-white p-4 shadow-xl">
        <div className="space-y-3">
          <div>
            <h3 className="font-semibold text-sm text-[#1d3556]">Selecionar período</h3>
            <p className="text-xs text-muted-foreground">Escolha um atalho ou selecione as datas. A alteração só é aplicada ao confirmar.</p>
          </div>
          <div className="flex flex-wrap gap-2" aria-label="Períodos rápidos">
            <Button type="button" size="sm" variant="outline" onClick={() => preset('today')}>Hoje</Button>
            <Button type="button" size="sm" variant="outline" onClick={() => preset('week')}>Esta semana</Button>
            <Button type="button" size="sm" variant="outline" onClick={() => preset('month')}>Este mês</Button>
            <Button type="button" size="sm" variant="outline" onClick={() => preset('previousMonth')}>Mês passado</Button>
            <Button type="button" size="sm" variant="outline" onClick={() => preset('last30')}>Últimos 30 dias</Button>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1 text-xs font-medium text-[#365176]">Início
              <Input aria-label="Data inicial" type="date" value={toInput(draftStart)} onChange={(e) => { const date = fromInput(e.target.value); setDraftStart(date); if (date) setViewMonth(startOfMonth(date)); }} className="h-10 bg-white"/>
            </label>
            <label className="space-y-1 text-xs font-medium text-[#365176]">Fim
              <Input aria-label="Data final" type="date" value={toInput(draftEnd)} onChange={(e) => setDraftEnd(fromInput(e.target.value))} className="h-10 bg-white"/>
            </label>
          </div>
          <div className="rounded-xl border border-[#e1e6ee] bg-[#f7faff] p-2">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white px-3 py-2">
              <span className="text-xs font-medium text-[#365176]">Ir diretamente ao mês e ano</span>
              <Input
                type="month"
                aria-label="Mês e ano exibidos nos calendários"
                value={format(viewMonth, 'yyyy-MM')}
                min="2015-01"
                max={String(today.getFullYear() + 5) + '-12'}
                onChange={(event) => {
                  const month = fromInput(event.target.value + '-01');
                  if (month) setViewMonth(startOfMonth(month));
                }}
                className="h-9 w-[164px] border-[#d5e2f4] bg-white text-xs"
              />
            </div>
            <div className="overflow-x-auto">
              <Calendar
                mode="range"
                selected={{ from: draftStart, to: draftEnd } as DateRange}
                onSelect={(range) => { setDraftStart(range?.from); setDraftEnd(range?.to); }}
                month={viewMonth}
                onMonthChange={setViewMonth}
                numberOfMonths={2}
                captionLayout="buttons"
                locale={ptBR}
                className="pointer-events-auto"
                classNames={{ months: 'flex flex-col sm:flex-row justify-center gap-3 space-y-0', month: 'space-y-3' }}
              />
            </div>
          </div>
          <div className="flex items-center justify-between gap-2 border-t border-[#e5edf8] pt-3">
            <p className="text-xs text-muted-foreground">{draftStart && draftEnd ? `${day(draftStart)} – ${day(draftEnd)}` : 'Escolha início e fim'}</p>
            <div className="flex gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setOpen(false)}>Cancelar</Button>
              <Button type="button" size="sm" className="bg-[#1a73e8] text-white hover:bg-[#185abc]" onClick={() => apply(draftStart, draftEnd)}>Aplicar período</Button>
            </div>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}
