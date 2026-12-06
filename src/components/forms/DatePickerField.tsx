import React from 'react';
import { format } from 'date-fns';
import { CalendarIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Calendar } from '@/components/ui/calendar';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';

interface DatePickerFieldProps {
  label: string;
  placeholder?: string;
  value?: Date;
  onChange: (date: Date | undefined) => void;
  error?: string;
  required?: boolean;
  disabled?: boolean;
  className?: string;
  /** Days that cannot be picked; shown struck through and marked unavailable. */
  disabledDates?: Date[];
  /** Earliest day that can be picked. */
  minDate?: Date;
  /** Explains the struck-through days under the calendar. */
  unavailableNote?: string;
}

const DatePickerField: React.FC<DatePickerFieldProps> = ({
  label,
  placeholder = "Pick a date",
  value,
  onChange,
  error,
  required = false,
  disabled = false,
  className,
  disabledDates,
  minDate,
  unavailableNote = "Struck-through dates are unavailable.",
}) => {
  const blocked = disabledDates || [];
  const disabledMatchers = [...blocked, ...(minDate ? [{ before: minDate }] : [])];
  return (
    <div className={className}>
      <Label className="text-base font-medium">
        {label} {required && '*'}
      </Label>
      <Popover>
        <PopoverTrigger asChild>
          <Button
            variant="outline"
            className={cn(
              "w-full justify-start text-left font-normal mt-2",
              !value && "text-muted-foreground"
            )}
            disabled={disabled}
          >
            <CalendarIcon className="mr-2 h-4 w-4" />
            {value ? format(value, "PPP") : <span>{placeholder}</span>}
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-auto p-0" align="start">
          <Calendar
            mode="single"
            selected={value}
            onSelect={onChange}
            initialFocus
            {...(disabledMatchers.length > 0 ? { disabled: disabledMatchers } : {})}
            {...(minDate ? { defaultMonth: value || minDate } : {})}
            modifiers={{ unavailable: blocked }}
            modifiersClassNames={{ unavailable: "line-through text-destructive opacity-70" }}
            labels={{
              labelDay: (day, modifiers) =>
                `${format(day, "PPPP")}${modifiers.unavailable ? ", unavailable" : ""}`,
            }}
            className={cn("p-3 pointer-events-auto")}
          />
          {blocked.length > 0 && (
            <p className="px-3 pb-3 text-xs text-muted-foreground">
              <span className="line-through text-destructive">12</span> {unavailableNote}
            </p>
          )}
        </PopoverContent>
      </Popover>
      {error && (
        <p className="text-destructive text-sm mt-1">{error}</p>
      )}
    </div>
  );
};

export default DatePickerField;
