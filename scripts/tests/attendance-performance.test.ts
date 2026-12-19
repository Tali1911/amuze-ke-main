import { afterEach, expect, mock, test } from 'bun:test';
import { clearRegistrationListCache, getCachedList } from '../../src/services/registrationCache';

const calls: Array<{ table: string; operation: string }> = [];
let failAttendance = false;
let releasePromotion: (() => void) | undefined;
const saved = { id: 'attendance-1', registration_id: 'reg-1', child_name: 'Hanad', attendance_date: '2026-12-10' };
mock.module('@/integrations/supabase/client', () => ({ supabase: {
  from(table: string) {
    let operation = 'select';
    const query = {
      insert() { operation = 'insert'; return query; },
      update() { operation = 'update'; return query; },
      select() { return query; }, eq() { return query; },
      single() {
        calls.push({ table, operation });
        return Promise.resolve({ data: { ...saved, ...(operation === 'update' ? { check_out_time: 'saved-time' } : {}) },
          error: failAttendance ? new Error('Save refused') : null });
      },
      maybeSingle() {
        calls.push({ table, operation });
        if (table === 'camp_registrations') return new Promise(resolve => {
          releasePromotion = () => resolve({ data: { payment_status: 'paid' }, error: null });
        });
        return Promise.resolve({ data: { id: 'collection-1', amount_due: 1500, amount_paid: 0 }, error: null });
      },
    };
    return query;
  },
} }));
const { attendanceService } = await import('../../src/services/attendanceService');
const { accountsActionService } = await import('../../src/services/accountsActionService');
const { campRegistrationService } = await import('../../src/services/campRegistrationService');

afterEach(() => { releasePromotion?.(); releasePromotion = undefined; failAttendance = false; calls.length = 0; clearRegistrationListCache(); });

test('check-in returns the saved row before the quotation fallback finishes and preserves the list cache', async () => {
  const load = mock(async () => [{ id: 'reg-1' }]);
  await getCachedList('performance', load);
  const result = await attendanceService.checkIn('reg-1', 'Hanad', 'staff-1');
  expect(result.id).toBe('attendance-1');
  expect(releasePromotion).toBeDefined();
  expect(calls.filter(call => call.table === 'camp_attendance')).toEqual([{ table: 'camp_attendance', operation: 'insert' }]);
  await getCachedList('performance', load);
  expect(load).toHaveBeenCalledTimes(1);
});

test('past-date check-in also returns without waiting for billing', async () => {
  expect((await attendanceService.checkInForDate('reg-1', 'Hanad', 'staff-1', '2026-12-10')).attendance_date).toBe('2026-12-10');
  expect(releasePromotion).toBeDefined();
});

test('check-out returns the saved row in one attendance request and preserves the list cache', async () => {
  const load = mock(async () => [{ id: 'reg-1' }]);
  await getCachedList('performance', load);
  expect((await attendanceService.checkOut('attendance-1')).check_out_time).toBe('saved-time');
  expect(calls).toEqual([{ table: 'camp_attendance', operation: 'update' }]);
  await getCachedList('performance', load);
  expect(load).toHaveBeenCalledTimes(1);
});

test('unpaid collection fallback preserves the list even when it updates a pending item', async () => {
  const load = mock(async () => [{ id: 'reg-1' }]);
  await getCachedList('performance', load);
  await accountsActionService.createUnpaidCheckInItem('reg-1', 'Hanad', 'Grace', 'grace@example.com', '0712345678', 3000, 0, 'end-year');
  expect(calls).toContainEqual({ table: 'accounts_action_items', operation: 'update' });
  await getCachedList('performance', load);
  expect(load).toHaveBeenCalledTimes(1);
});

test('failed attendance save rejects instead of returning a successful row', async () => {
  failAttendance = true;
  await expect(attendanceService.checkIn('reg-1', 'Hanad', 'staff-1')).rejects.toThrow('Save refused');
  expect(calls).toEqual([{ table: 'camp_attendance', operation: 'insert' }]);
});

test('actual registration writes still invalidate the cached registration list', async () => {
  const load = mock(async () => [{ id: 'reg-1' }]);
  await getCachedList('performance', load);
  await campRegistrationService.updateRegistration('reg-1', { parent_name: 'Updated Parent' });
  await getCachedList('performance', load);
  expect(load).toHaveBeenCalledTimes(2);
});

test('a fresh complete list answers a recent-bookings request without another download', async () => {
  const everything = [
    { id: 'old', created_at: '2026-01-05T09:00:00Z' },
    { id: 'recent', created_at: '2026-11-20T09:00:00Z' },
  ];
  const original = campRegistrationService._fetchAllRegistrations;
  const fetch = mock(async () => everything as never);
  campRegistrationService._fetchAllRegistrations = fetch as never;
  try {
    await campRegistrationService.getAllRegistrations({});
    const recent = await campRegistrationService.getAllRegistrations({ startDate: '2026-06-17' });
    expect(recent.map(reg => reg.id)).toEqual(['recent']);
    expect(campRegistrationService.getLoadedRegistrations({ startDate: '2026-06-17' })?.map(reg => reg.id)).toEqual(['recent']);
    expect(fetch).toHaveBeenCalledTimes(1);
    // Without a complete list, the recent request downloads only its own window.
    clearRegistrationListCache();
    await campRegistrationService.getAllRegistrations({ startDate: '2026-06-17' });
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch.mock.calls[1][0]).toEqual({ startDate: '2026-06-17' });
  } finally {
    campRegistrationService._fetchAllRegistrations = original;
  }
});
