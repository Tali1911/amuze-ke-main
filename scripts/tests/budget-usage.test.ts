import { expect, test } from 'bun:test';
import { allBudgetsUsageCsv, budgetUsage, budgetUsageCsv } from '../../src/utils/budgetUsage';

const budget = { id: 'b1', name: 'Q4 Camp Supplies', category: 'Camps', department: 'Operations', allocated_amount: 10000, period_start: '2026-10-01', period_end: '2026-12-31' };
const expense = (id: string, status: string, amount: number, date: string, budget_id = 'b1', extra = {}) =>
  ({ id, status, amount, expense_date: date, budget_id, description: `Item ${id}`, vendor: 'Shop', category: 'Camps', ...extra });

test('only approved claims count towards a budget', () => {
  const usage = budgetUsage(budget, [
    expense('a', 'approved', 3000, '2026-11-02'),
    expense('b', 'paid', 1500, '2026-10-20'),
    expense('c', 'pending', 9000, '2026-11-03'),
    expense('d', 'rejected', 700, '2026-11-04'),
    expense('e', 'approved', 400, '2026-11-05', 'other-budget'),
  ]);
  expect(usage.expenses.map(e => e.id)).toEqual(['b', 'a']); // oldest first
  expect(usage.spent).toBe(4500);
  expect(usage.remaining).toBe(5500);
  expect(usage.utilization).toBe(45);
});

test('overspend shows as a negative remaining balance and over 100% used', () => {
  const usage = budgetUsage(budget, [expense('a', 'approved', 12500, '2026-11-02')]);
  expect(usage.remaining).toBe(-2500);
  expect(usage.utilization).toBe(125);
});

test('csv totals match the listed expenses and unsafe text is neutralised', () => {
  const usage = budgetUsage(budget, [
    expense('a', 'approved', 3000, '2026-11-02', 'b1', { vendor: '=HYPERLINK("x")', description: 'Ropes, "strong"' }),
    expense('c', 'pending', 9000, '2026-11-03'),
  ]);
  const csv = budgetUsageCsv(usage);
  expect(csv).toContain('Spent (KES),3000');
  expect(csv).toContain(`"'=HYPERLINK(""x"")"`);
  expect(csv).toContain('"Ropes, ""strong"""');
  expect(csv).not.toContain('9000');
  expect(csv.trim().split('\r\n').pop()).toBe('Total,,,,,,,3000');
  expect(allBudgetsUsageCsv([usage])).toContain('Q4 Camp Supplies,Camps,Operations,2026-10-01,2026-12-31,10000,3000,7000,30,1');
});
