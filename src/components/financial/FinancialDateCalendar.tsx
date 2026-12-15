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
      classNames={{ ...props.classNames, caption_label: 'sr-only', caption_dropdowns: 'flex items-center justify-center gap-2', dropdown: 'rounded-md border border-[#d5e2f4] bg-white px-2 py-1 text-xs text-[#174ea6] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1a73e8]', vhidden: 'sr-only' }}
      className={['pointer-events-auto', props.className].filter(Boolean).join(' ')}
    />
  );
}
