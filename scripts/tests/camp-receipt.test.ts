import { expect, test } from 'bun:test';
import { buildCampReceipt, receiptTotals } from '../../src/utils/campReceipt';

const booking = (extra: Record<string, unknown> = {}) => ({
  id: 'r1', camp_type: 'end-year', total_amount: 4000,
  children: [{ childName: 'Tilda', ageRange: '4-6', selectedDates: ['2026-12-10', '2026-12-11'],
    selectedSessions: { '2026-12-10': 'half', '2026-12-11': 'full' }, price: 4000 }],
  ...extra,
});
const visit = (date: string, child = 'Tilda') => ({ child_name: child, attendance_date: date, check_in_time: `${date}T06:00:00Z` });

test('booked 10 Dec half and 11 Dec full, attended only the 10th: charged KES 1,500, KES 3,000 credit from KES 4,500', () => {
  const receipt = buildCampReceipt(booking(), [visit('2026-12-10')], '2026-12-12');
  expect(receipt.bookedTotal).toBe(4000);
  expect(receipt.charged).toBe(1500);
  expect(receipt.children[0].days.map(d => [d.date, d.status, d.amount])).toEqual([
    ['2026-12-10', 'attended', 1500], ['2026-12-11', 'missed', 0],
  ]);
  const totals = receiptTotals(receipt, 0, 4500);
  expect(totals.credit).toBe(3000);
  expect(totals.balance).toBe(0);
  expect(totals.status).toBe('overpaid');
});

test('a booked day still to come is not charged until attended', () => {
  const receipt = buildCampReceipt(booking(), [visit('2026-12-10')], '2026-12-11');
  expect(receipt.charged).toBe(1500);
  expect(receipt.children[0].days[1].status).toBe('upcoming');
  expect(receiptTotals(receipt, 0, 4000).status).toBe('paid in advance');
});

test('two check-ins for the same child and day are charged once', () => {
  const receipt = buildCampReceipt(booking(), [visit('2026-12-10'), visit('2026-12-10', ' tilda ')], '2026-12-12');
  expect(receipt.charged).toBe(1500);
});

test('a check-in on a day that was not booked is charged', () => {
  const receipt = buildCampReceipt(booking(), [visit('2026-12-10'), visit('2026-12-09')], '2026-12-12');
  expect(receipt.charged).toBe(1500 + 2000);
  expect(receipt.children[0].days[0]).toMatchObject({ date: '2026-12-09', booked: false, status: 'attended' });
});

test('both days attended charges the full booking and an unpaid balance is due', () => {
  const receipt = buildCampReceipt(booking(), [visit('2026-12-10'), visit('2026-12-11')], '2026-12-12');
  expect(receipt.charged).toBe(4000);
  expect(receiptTotals(receipt, 0, 1500)).toMatchObject({ balance: 2500, credit: 0, status: 'partial' });
});

test('a discount never takes the charge below zero', () => {
  const receipt = buildCampReceipt(booking(), [visit('2026-12-10')], '2026-12-12');
  expect(receiptTotals(receipt, 2000, 0)).toMatchObject({ net: 0, balance: 0, status: 'no charge' });
});
