/** Keep the first published weeks and any later weeks with selected dates visible. */
export function getVisibleDateWeeks<T extends { date: string }>(
  weeks: Array<[number, T[]]>,
  selectedDates: string[],
  initialVisibleWeeks?: number,
): Array<[number, T[]]> {
  if (initialVisibleWeeks === undefined) return weeks;
  const selected = new Set(selectedDates);
  return weeks.filter(([, dates], index) =>
    index < initialVisibleWeeks || dates.some(({ date }) => selected.has(date)),
  );
}