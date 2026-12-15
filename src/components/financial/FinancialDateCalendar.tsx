import { useEffect, useState } from 'react';
import type { CalendarProps } from '@/components/ui/calendar';
import { Calendar } from '@/components/ui/calendar';
import { format, isValid, parseISO, startOfMonth } from 'date-fns';

/**
 * Calendário único dos formulários financeiros.
 * Navegação de mês/ano independente dos dropdowns internos do DayPicker,
 * que exibiam rótulos visuais duplicados no Financeiro.
 */
export function FinancialDateCalendar(props: CalendarProps) {
  const selected = props.mode === 'single' && props.selected instanceof Date && isValid(props.selected)
    ? props.selected
    : undefined;
  const [viewMonth, setViewMonth] = useState<Date>(
    startOfMonth(props.defaultMonth ?? selected ?? new Date())
  );

  useEffect(() => {
    if (selected) setViewMonth(startOfMonth(selected));
  }, [selected?.getTime()]);

  return (
    <div className="max-w-[340px] p-2">
      <label className="mb-2 flex items-center justify-between gap-2 text-xs font-medium text-[#365176]">
        Mês e ano
        <input
          type="month"
          aria-label="Selecionar mês e ano do calendário"
          min="2015-01"
          max={String(new Date().getFullYear() + 5) + '-12'}
          value={format(viewMonth, 'yyyy-MM')}
          onChange={(event) => {
            const date = parseISO(event.target.value + '-01');
            if (isValid(date)) setViewMonth(startOfMonth(date));
          }}
          className="h-9 w-[164px] rounded-md border border-[#d5e2f4] bg-white px-2 text-xs text-[#174ea6]"
        />
      </label>
      <Calendar
        {...props}
        month={viewMonth}
        onMonthChange={(date) => {
          setViewMonth(date);
          props.onMonthChange?.(date);
        }}
        captionLayout="buttons"
        className={['pointer-events-auto', props.className].filter(Boolean).join(' ')}
      />
    </div>
  );
}
