import type { CalendarProps } from '@/components/ui/calendar';
import { Calendar } from '@/components/ui/calendar';
import { isValid } from 'date-fns';

/** Calendário compartilhado dos formulários financeiros, sem alterar a seleção ou os validadores. */
export function FinancialDateCalendar(props: CalendarProps) {
  const selected = props.mode === 'single' && props.selected instanceof Date && isValid(props.selected)
    ? props.selected
    : undefined;
  const initialMonth = props.defaultMonth ?? selected ?? new Date();
  return (
    <Calendar
      {...props}
      defaultMonth={initialMonth}
      captionLayout="dropdown-buttons"
      fromYear={2015}
      toYear={new Date().getFullYear() + 5}
      className={['pointer-events-auto', props.className].filter(Boolean).join(' ')}
    />
  );
}
