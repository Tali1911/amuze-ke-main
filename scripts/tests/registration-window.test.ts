import { afterEach, expect, mock, test } from 'bun:test';
import {
  clearRegistrationListCache, getCachedList, hasFreshList, peekCachedList, resetRegistrationListCache,
} from '../../src/services/registrationCache';
import { RECENT_BOOKING_MONTHS, bookedSince, localDay, recentBookingsStart } from '../../src/utils/registrationWindow';

afterEach(resetRegistrationListCache);

test('recent bookings are the last six months, counted back from the day being marked', () => {
  expect(RECENT_BOOKING_MONTHS).toBe(6);
  expect(recentBookingsStart('2026-12-17')).toBe('2026-06-17');
  expect(recentBookingsStart('2026-03-10')).toBe('2025-09-10');
});

test('month ends are clamped instead of spilling into the next month', () => {
  expect(recentBookingsStart('2026-08-31')).toBe('2026-02-28');
  expect(recentBookingsStart('2024-08-31')).toBe('2024-02-29');
  expect(recentBookingsStart('2026-12-31')).toBe('2026-06-30');
});

test('a booking made on the first day of the window is kept and the day before is not', () => {
  const rows = [
    { id: 'old', created_at: '2026-06-16T23:59:59Z' },
    { id: 'edge', created_at: '2026-06-17T00:00:00Z' },
    { id: 'new', created_at: '2026-12-01T08:00:00Z' },
    { id: 'undated', created_at: null },
  ];
  expect(bookedSince(rows, '2026-06-17').map(row => row.id)).toEqual(['edge', 'new']);
});

test('after a booking change the previous rows stay readable while the list downloads again', async () => {
  const load = mock(async () => [{ id: 'reg-1' }]);
  await getCachedList('list', load);
  clearRegistrationListCache();
  expect(hasFreshList('list')).toBe(false);
  expect(peekCachedList<{ id: string }[]>('list')).toEqual([{ id: 'reg-1' }]);

  let release: (rows: { id: string }[]) => void = () => undefined;
  const refresh = getCachedList('list', () => new Promise<{ id: string }[]>(resolve => { release = resolve; }));
  expect(peekCachedList<{ id: string }[]>('list')).toEqual([{ id: 'reg-1' }]);
  release([{ id: 'reg-1' }, { id: 'reg-2' }]);
  await refresh;
  expect(peekCachedList<{ id: string }[]>('list')).toHaveLength(2);
  expect(load).toHaveBeenCalledTimes(1);
});

test('empty and failed loads are never kept for display', async () => {
  await getCachedList('empty', async () => []);
  expect(peekCachedList('empty')).toBeUndefined();
  expect(hasFreshList('empty')).toBe(false);

  await getCachedList('failing', async () => [{ id: 'reg-1' }]);
  clearRegistrationListCache();
  await expect(getCachedList('failing', async () => { throw new Error('offline'); })).rejects.toThrow('offline');
  expect(hasFreshList('failing')).toBe(false);
  // The earlier complete list is still there; the screen reports the failed refresh.
  expect(peekCachedList<unknown[]>('failing')).toHaveLength(1);

  await getCachedList('emptied', async () => [{ id: 'reg-1' }]);
  await getCachedList('emptied', async () => [], true);
  expect(peekCachedList('emptied')).toBeUndefined();
});

test('signing out forgets the rows kept for display', async () => {
  await getCachedList('list', async () => [{ id: 'reg-1' }]);
  resetRegistrationListCache();
  expect(peekCachedList('list')).toBeUndefined();
});

test('the recent-bookings reference day follows Kenya midnight, not the staff device timezone', () => {
  expect(localDay(new Date('2026-12-17T21:30:00Z'))).toBe('2026-12-18');
});


test('an earlier attendance read cannot undo a check-in saved while it was loading', async () => {
  const { mergeAttendanceRead } = await import('../../src/utils/attendanceReadMerge');
  const current = { child: { id: 'saved' }, other: { id: 'old-other' } };
  const read = new Map([['child', 0]]);
  const writes = new Map([['child', 2]]);
  expect(mergeAttendanceRead({ other: { id: 'new-other' } }, current, read, writes))
    .toEqual({ child: { id: 'saved' }, other: { id: 'new-other' } });
  // A later fresh read must still accept changes made on another device.
  expect(mergeAttendanceRead({ child: { id: 'other-device' } }, current, writes, writes))
    .toEqual({ child: { id: 'other-device' } });
});
