import { expect, test } from 'bun:test';
import { homeschoolingRates, homeschoolingSessions, homeschoolingDayRate, HOMESCHOOLING_HALF_DAY_SLOTS } from '../../src/utils/homeschoolingSessions';
import { buildClientStatements, StatementSource } from '../../src/utils/clientStatement';
import { getKenyaToday } from '../../src/utils/publishedProgramDates';

test('Homeschooling full day costs KES 3,000 and half day costs KES 1,500', () => {
  expect(homeschoolingRates()).toEqual({ half: 1500, full: 3000 });
  expect(homeschoolingSessions().map(session => session.price)).toEqual([3000, 1500]);
});

test('Homeschooling has morning and afternoon half-day slots', () => {
  expect(HOMESCHOOLING_HALF_DAY_SLOTS.map(slot => slot.value)).toEqual(['morning', 'afternoon']);
});

test('CMS prices override defaults while missing or invalid prices retain safe defaults', () => {
  expect(homeschoolingRates([{ sessionType: 'full', pricePerSession: 3200 }, { sessionType: 'half', pricePerSession: 1700 }])).toEqual({ half: 1700, full: 3200 });
  expect(homeschoolingRates([{ sessionType: 'full', pricePerSession: 0 }])).toEqual({ half: 1500, full: 3000 });
  expect(homeschoolingDayRate('full', 3200)).toBe(3200);
});

const source = (camp_type = 'homeschooling', savedRates?: Record<string, number>): StatementSource => ({
  registrations: [{ id: 'hs', camp_type, phone: '0700111222', parent_name: 'Test Parent', total_amount: 7500,
    children: [{ childName: 'Test Child', selectedDates: ['2026-11-25', '2026-11-27', '2026-12-02'],
      selectedSessions: { '2026-11-25': 'full', '2026-11-27': 'half', '2026-12-02': 'full' }, selectedSessionRates: savedRates, price: 7500 }] }],
  attendance: [
    { id: 'v1', registration_id: 'hs', child_name: 'Test Child', check_in_time: '2026-11-25T09:00:00+03:00' },
    { id: 'v2', registration_id: 'hs', child_name: 'Test Child', check_in_time: '2026-11-27T09:00:00+03:00' },
  ], actionItems: [], invoices: [], payments: [],
});

test('statements charge only attended Homeschooling days at KES 3,000 and KES 1,500', () => {
  const [statement] = buildClientStatements(source());
  expect(statement.lines.map(line => line.charges)).toEqual([3000, 1500]);
  expect(statement.totalCharged).toBe(4500);
  expect(statement.balanceDue).toBe(4500);
});

test('statements retain saved Homeschooling rates instead of later CMS prices', () => {
  expect(buildClientStatements(source('homeschooling', { '2026-11-25': 3200, '2026-11-27': 1700 }))[0].totalCharged).toBe(4900);
});

test('standard camp attendance remains KES 2,500 full and KES 1,500 half', () => {
  expect(buildClientStatements(source('summer'))[0].totalCharged).toBe(4000);
});

test('Homeschooling advances reduce only on attendance, leaving unused credit available', () => {
  const data = source();
  data.payments = [{ id: 'advance', registration_id: 'hs', amount: 15000, status: 'completed', created_at: '2026-11-24T09:00:00+03:00' }];
  const [statement] = buildClientStatements(data);
  expect(statement.totalPaid).toBe(15000);
  expect(statement.balanceDue).toBe(-10500);
});

test('walk-ins use the Kenya date, including the hours before UTC midnight', () => {
  expect(getKenyaToday(new Date('2026-11-28T22:30:00Z'))).toBe('2026-11-29');
});