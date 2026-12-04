import React, { useId, useState } from 'react';
import { format } from 'date-fns';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Calendar, ChevronDown, ChevronUp } from 'lucide-react';
import { parseLocalDate } from '@/utils/dateUtils';
import { getVisibleDateWeeks } from '@/utils/dateSelectorWeeks';

interface DateOption {
  date: string; // YYYY-MM-DD
  displayLabel: string; // e.g., "Mon, Nov 13"
  weekLabel?: string; // e.g., "Week 1"
}

interface DateSelectorProps {
  availableDates: string[]; // Array of YYYY-MM-DD strings
  selectedDates: string[];
  sessionTypes?: Record<string, 'half' | 'full'>; // { '2025-11-13': 'full' }
  onDatesChange: (dates: string[]) => void;
  onSessionTypeChange?: (date: string, type: 'half' | 'full') => void;
  halfDayRate?: number;
  fullDayRate?: number;
  currency: string;
  disabled?: boolean;
  flatRate?: number; // When set, hides half/full day toggle and uses this flat rate per day
  label?: string;
  initialVisibleWeeks?: number;
  /** Hide per-day rates and the child total when the caller prices each day itself. */
  hidePricing?: boolean;
}

export const DateSelector: React.FC<DateSelectorProps> = ({
  availableDates,
  selectedDates,
  sessionTypes = {},
  onDatesChange,
  onSessionTypeChange,
  halfDayRate = 0,
  fullDayRate = 0,
  currency,
  disabled = false,
  flatRate,
  label = 'Select Camp Dates',
  initialVisibleWeeks,
  hidePricing = false,
}) => {
  const id = useId();
  const [showAllWeeks, setShowAllWeeks] = useState(false);
  const hasFlatRate = flatRate !== undefined;
  // Group dates by week for better UX
  const groupDatesByWeek = (dates: string[]): Map<number, DateOption[]> => {
    const weeks = new Map<number, DateOption[]>();
    
    const sortedDates = [...new Set(dates)].sort();
    sortedDates.forEach(dateStr => {
      try {
        // Parse as local date to avoid timezone shifts
        const date = parseLocalDate(dateStr);
        const firstDate = parseLocalDate(sortedDates[0]);
        const weekNumber = Math.floor((date.getTime() - firstDate.getTime()) / (7 * 24 * 60 * 60 * 1000)) + 1;
        
        const option: DateOption = {
          date: dateStr,
          displayLabel: format(date, 'EEE, MMM d'),
          weekLabel: `Week ${weekNumber}`
        };
        
        if (!weeks.has(weekNumber)) {
          weeks.set(weekNumber, []);
        }
        weeks.get(weekNumber)?.push(option);
      } catch (error) {
        console.error('Error parsing date:', dateStr, error);
      }
    });
    
    return weeks;
  };

  const weekGroups = groupDatesByWeek(availableDates);
  const allWeekGroups = Array.from(weekGroups.entries());
  const collapsedWeekGroups = getVisibleDateWeeks(allWeekGroups, selectedDates, initialVisibleWeeks);
  const visibleWeekGroups = showAllWeeks ? allWeekGroups : collapsedWeekGroups;
  const hiddenWeekCount = allWeekGroups.length - collapsedWeekGroups.length;

  const handleDateToggle = (date: string) => {
    if (disabled) return;
    
    const newSelectedDates = selectedDates.includes(date)
      ? selectedDates.filter(d => d !== date)
      : [...selectedDates, date].sort();
    
    onDatesChange(newSelectedDates);
  };

  const handleSelectAllWeek = (weekDates: DateOption[]) => {
    if (disabled) return;
    
    const weekDateStrings = weekDates.map(d => d.date);
    const allSelected = weekDateStrings.every(d => selectedDates.includes(d));
    
    if (allSelected) {
      // Deselect all from this week
      onDatesChange(selectedDates.filter(d => !weekDateStrings.includes(d)));
    } else {
      // Select all from this week
      const newSelectedDates = [...new Set([...selectedDates, ...weekDateStrings])].sort();
      onDatesChange(newSelectedDates);
    }
  };

  const calculateTotalPrice = () => {
    if (hasFlatRate) {
      return selectedDates.length * (flatRate ?? 0);
    }
    return selectedDates.reduce((sum, date) => {
      const sessionType = sessionTypes[date] || 'full';
      return sum + (sessionType === 'half' ? halfDayRate : fullDayRate);
    }, 0);
  };

  if (!availableDates || availableDates.length === 0) {
    return (
      <Card className="p-4 bg-muted/50">
        <div className="flex items-center gap-2 text-muted-foreground">
          <Calendar className="w-4 h-4" />
          <p className="text-sm">No upcoming dates available for this camp. Please check back later or contact support.</p>
        </div>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <Label className="text-sm font-medium">{label}</Label>
        <Badge variant="secondary" className="text-xs">
          {selectedDates.length} day{selectedDates.length !== 1 ? 's' : ''} selected
        </Badge>
      </div>

      <div
        id={`${id}-weeks`}
        className="space-y-4"
        role={initialVisibleWeeks !== undefined ? 'region' : undefined}
        aria-label={initialVisibleWeeks !== undefined ? `${label} options` : undefined}
      >
        {visibleWeekGroups.map(([weekNum, dates]) => {
          const allWeekSelected = dates.every(d => selectedDates.includes(d.date));
          
          return (
            <Card key={weekNum} className="p-4">
              <div className="flex items-center justify-between mb-3">
                <h4 className="text-sm font-medium text-primary">{dates[0].weekLabel}</h4>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => handleSelectAllWeek(dates)}
                  disabled={disabled}
                >
                  {allWeekSelected ? 'Deselect All' : 'Select All'}
                </Button>
              </div>
              
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {dates.map(dateOption => {
                  const isSelected = selectedDates.includes(dateOption.date);
                  const sessionType = sessionTypes[dateOption.date] || 'full';
                  const parsed = parseLocalDate(dateOption.date);
                  const weekdayName = format(parsed, 'EEEE');
                  const fullDate = format(parsed, 'MMM d');

                  return (
                    <div key={dateOption.date} className="space-y-1.5">
                      <Button
                        variant="outline"
                        type="button"
                        role="checkbox"
                        aria-checked={isSelected}
                        aria-label={`${weekdayName}, ${fullDate}`}
                        id={`${id}-date-${dateOption.date}`}
                        onClick={() => handleDateToggle(dateOption.date)}
                        disabled={disabled}
                        className={`block h-auto w-full whitespace-normal text-left font-normal rounded-md border p-2.5 transition-colors ${
                          isSelected
                            ? 'bg-primary/10 border-primary'
                            : 'bg-background hover:bg-muted/50 border-border'
                        } ${disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}
                      >
                        <div className={initialVisibleWeeks !== undefined ? 'font-bold text-xs sm:text-sm text-foreground leading-tight break-words' : 'font-bold text-sm text-foreground leading-tight'}>{weekdayName}</div>
                        <div className="text-xs text-muted-foreground mt-0.5">{fullDate}</div>
                        {isSelected && !hasFlatRate && (
                          <Badge variant="outline" className="text-xs mt-1.5">
                            {sessionType === 'half' ? 'Half Day' : 'Full Day'}
                          </Badge>
                        )}
                        {isSelected && hasFlatRate && !hidePricing && (
                          <Badge variant="outline" className="text-xs mt-1.5">
                            {(flatRate ?? 0).toLocaleString()} {currency}/day
                          </Badge>
                        )}
                      </Button>

                      {isSelected && !hasFlatRate && (
                        <div className="flex flex-col gap-1">
                          <Button
                            type="button"
                            variant={sessionType === 'half' ? 'default' : 'outline'}
                            size="sm"
                            className="w-full text-[11px] h-8 px-2"
                            onClick={() => onSessionTypeChange?.(dateOption.date, 'half')}
                            disabled={disabled}
                          >
                            Half ({halfDayRate.toLocaleString()} {currency})
                          </Button>
                          <Button
                            type="button"
                            variant={sessionType === 'full' ? 'default' : 'outline'}
                            size="sm"
                            className="w-full text-[11px] h-8 px-2"
                            onClick={() => onSessionTypeChange?.(dateOption.date, 'full')}
                            disabled={disabled}
                          >
                            Full ({fullDayRate.toLocaleString()} {currency})
                          </Button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </Card>
          );
        })}
      </div>

      {hiddenWeekCount > 0 && (
        <Button
          type="button"
          variant="outline"
          className="w-full h-auto min-h-10 whitespace-normal"
          onClick={() => setShowAllWeeks((previous) => !previous)}
          disabled={disabled}
          aria-expanded={showAllWeeks}
          aria-controls={`${id}-weeks`}
        >
          {showAllWeeks ? <ChevronUp aria-hidden="true" /> : <ChevronDown aria-hidden="true" />}
          {showAllWeeks ? 'Show fewer dates' : `Show more dates (${hiddenWeekCount} more week${hiddenWeekCount !== 1 ? 's' : ''})`}
        </Button>
      )}

      {selectedDates.length > 0 && !hidePricing && (
        <Card className="p-4 bg-primary/5 border-primary/20">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium">Total for this child:</span>
            <span className="text-lg font-bold text-primary">
              {calculateTotalPrice().toLocaleString()} {currency}
            </span>
          </div>
        </Card>
      )}
    </div>
  );
};
