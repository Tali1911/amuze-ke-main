import { expect, test } from 'bun:test';
import { buildCampReceipt, receiptTotals, paymentReceiptProjection } from '../../src/utils/campReceipt';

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

test('full receipt covers KES 1,500 for 10 Dec and KES 3,000 advance without 11 Dec', () => {
  const receipt = buildCampReceipt(booking(), [visit('2026-12-10')], '2026-12-12');
  const result = paymentReceiptProjection(receipt, 0, 4500, 'full');
  expect(result.lines.map(line => [line.date, line.amount])).toEqual([['2026-12-10', 1500]]);
  expect(result.advance).toBe(3000);
  expect(result.total).toBe(4500);
});

test('selected 10 Dec receipt covers KES 1,500 only without changing the original account data', () => {
  const receipt = buildCampReceipt(booking(), [visit('2026-12-10')], '2026-12-12');
  const before = JSON.stringify(receipt);
  const full = paymentReceiptProjection(receipt, 0, 4500, 'full');
  const result = paymentReceiptProjection(receipt, 0, 4500, 'selected', [full.candidates[0].key]);
  expect(result.total).toBe(1500);
  expect(result.advance).toBe(0);
  expect(JSON.stringify(receipt)).toBe(before);
  expect(paymentReceiptProjection(receipt, 0, 4500, 'full')).toEqual(full);
});

test('date selection cannot reuse payment already covering an earlier day', () => {
  const receipt = buildCampReceipt(booking(), [visit('2026-12-10'), visit('2026-12-11')], '2026-12-12');
  const full = paymentReceiptProjection(receipt, 0, 2000, 'full');
  expect(full.lines.map(line => line.amount)).toEqual([1500, 500]);
  const later = paymentReceiptProjection(receipt, 0, 2000, 'selected', [full.candidates[1].key]);
  expect(later.total).toBe(500);
  expect(later.partial).toBe(true);
});

test('child selection uses child-specific keys and never prints other children', () => {
  const receipt = buildCampReceipt(booking({ children: [
    { childName: 'Tilda', selectedDates: ['2026-12-10'], selectedSessions: { '2026-12-10': 'half' } },
    { childName: 'Sibling', selectedDates: ['2026-12-10'], selectedSessions: { '2026-12-10': 'half' } },
  ] }), [visit('2026-12-10'), visit('2026-12-10', 'Sibling')], '2026-12-12');
  const full = paymentReceiptProjection(receipt, 0, 3000, 'full');
  const sibling = full.candidates.find(line => line.childName === 'Sibling')!;
  const selected = paymentReceiptProjection(receipt, 0, 3000, 'selected', [sibling.key, sibling.key, 'invalid']);
  expect(selected.lines.map(line => line.childName)).toEqual(['Sibling']);
  expect(selected.total).toBe(1500);
});

test('advance-only payments are printable in full mode, not as selected-day receipts', () => {
  const receipt = buildCampReceipt(booking(), [], '2026-12-12');
  expect(paymentReceiptProjection(receipt, 0, 4500, 'full')).toMatchObject({ lines: [], advance: 4500, total: 4500 });
  expect(paymentReceiptProjection(receipt, 0, 4500, 'selected').total).toBe(0);
});

test('discount applies once to oldest days and preserves account net total', () => {
  const receipt = buildCampReceipt(booking(), [visit('2026-12-10'), visit('2026-12-11')], '2026-12-12');
  const full = paymentReceiptProjection(receipt, 2000, 2500, 'full');
  expect(full.candidates.map(line => line.charge)).toEqual([0, 2000]);
  expect(full.total).toBe(2500);
  expect(full.advance).toBe(500);
  expect(full.lines.reduce((sum, line) => sum + line.charge, 0)).toBe(receiptTotals(receipt, 2000, 2500).net);
});

test('zero, negative or invalid paid amounts cannot produce payment receipts', () => {
  const receipt = buildCampReceipt(booking(), [visit('2026-12-10')], '2026-12-12');
  for (const paid of [0, -100, NaN, Infinity]) {
    expect(paymentReceiptProjection(receipt, 0, paid, 'full').total).toBe(0);
  }
});

test('unattended and upcoming days are never receipt candidates', () => {
  const receipt = buildCampReceipt(booking(), [visit('2026-12-10')], '2026-12-11');
  expect(paymentReceiptProjection(receipt, 0, 4000, 'full').candidates.map(line => line.date)).toEqual(['2026-12-10']);
});
