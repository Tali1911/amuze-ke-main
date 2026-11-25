import { useEffect, useState } from 'react';
import { getCalendarDatesForCampType } from '@/services/calendarService';
import { millisecondsUntilKenyaMidnight, resolveProgramDates, upcomingDates } from '@/utils/publishedProgramDates';

/**
 * Returns calendar dates scoped to a given (campType, location) pair.
 * - When `location` is empty/undefined, returns dates across all locations
 *   for the camp type (legacy behaviour).
 * - When `location` matches at least one calendar event, returns only that
 *   location's dates.
 * - When no events for the camp type have a location set at all, the service
 *   falls back to all dates (so legacy data still works).
 */
export const useCampDatesForLocation = (
  campType: string | undefined,
  location: string | undefined,
  fallbackDates?: string[],
  options?: { calendarOnly?: boolean }
) => {
  const calendarOnly = options?.calendarOnly === true;
  const scope = JSON.stringify([campType, location, fallbackDates, calendarOnly]);
  const [state, setState] = useState(() => ({
    scope,
    dates: resolveProgramDates([], fallbackDates, calendarOnly),
    isLoading: Boolean(campType),
  }));

  useEffect(() => {
    let cancelled = false;
    let request = 0;
    let midnightTimer: ReturnType<typeof setTimeout>;
    if (!campType) return;

    const refresh = async () => {
      const currentRequest = ++request;
      setState((previous) => ({
        scope,
        dates: previous.scope === scope ? upcomingDates(previous.dates) : [],
        isLoading: true,
      }));
      let result: string[] = [];
      try {
        result = await getCalendarDatesForCampType(campType, location);
      } catch {
        // Calendar-only programs never restore saved CMS dates after an error.
      }
      if (!cancelled && currentRequest === request) {
        setState({ scope, dates: resolveProgramDates(result, fallbackDates, calendarOnly), isLoading: false });
      }
    };

    const expireAndRefresh = () => {
      setState((previous) => ({ ...previous, dates: upcomingDates(previous.dates) }));
      void refresh();
    };
    const scheduleMidnight = () => {
      midnightTimer = setTimeout(() => {
        expireAndRefresh();
        scheduleMidnight();
      }, millisecondsUntilKenyaMidnight());
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') expireAndRefresh();
    };

    void refresh();
    scheduleMidnight();
    window.addEventListener('focus', expireAndRefresh);
    window.addEventListener('cms-content-updated', expireAndRefresh);
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      cancelled = true;
      clearTimeout(midnightTimer);
      window.removeEventListener('focus', expireAndRefresh);
      window.removeEventListener('cms-content-updated', expireAndRefresh);
      document.removeEventListener('visibilitychange', onVisible);
    };
    // The serialized scope includes every query input without unstable array identities.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope]);

  return state.scope === scope ? { dates: state.dates, isLoading: state.isLoading }
    : { dates: [], isLoading: Boolean(campType) };
};
