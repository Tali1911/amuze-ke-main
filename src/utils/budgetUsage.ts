// How each budget was used, built from the expenses linked to it.
// Only approved claims count ("paid" is an approved claim that has been settled);
// pending and rejected claims never appear in a usage report.
export interface BudgetLike {
  id: string;
  name: string;
  category?: string;
  department?: string | null;
  allocated_amount: number | string;
  period_start?: string;
  period_end?: string;
  status?: string;
}

export interface ExpenseLike {
  id: string;
  description?: string;
  amount: number | string;
  category?: string;
  department?: string | null;
  expense_date: string;
  vendor?: string | null;
  status: string;
  budget_id?: string | null;
  receipt_url?: string | null;
  notes?: string | null;
}

export interface BudgetUsage<B extends BudgetLike = BudgetLike, E extends ExpenseLike = ExpenseLike> {
  budget: B;
  expenses: E[];
  allocated: number;
  spent: number;
  remaining: number;
  utilization: number; // percent, not capped, so overspend is visible
}

export const isApprovedExpense = (expense: { status: string }): boolean =>
  expense.status === 'approved' || expense.status === 'paid';

const money = (value: unknown): number => {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
};

export function budgetUsage<B extends BudgetLike, E extends ExpenseLike>(budget: B, expenses: E[]): BudgetUsage<B, E> {
  const rows = expenses
    .filter(e => e.budget_id === budget.id && isApprovedExpense(e))
    .sort((a, b) => (a.expense_date || '').localeCompare(b.expense_date || '') || a.id.localeCompare(b.id));
  const allocated = money(budget.allocated_amount);
  const spent = Math.round(rows.reduce((sum, e) => sum + money(e.amount), 0) * 100) / 100;
  return {
    budget,
    expenses: rows,
    allocated,
    spent,
    remaining: Math.round((allocated - spent) * 100) / 100,
    utilization: allocated > 0 ? (spent / allocated) * 100 : 0,
  };
}

export const allBudgetUsage = <B extends BudgetLike, E extends ExpenseLike>(budgets: B[], expenses: E[]) =>
  budgets.map(b => budgetUsage(b, expenses));

// ---------- CSV ----------
const csvCell = (value: unknown): string => {
  let text = value === null || value === undefined ? '' : String(value);
  // Stop spreadsheet apps from running typed text (vendor, description) as a formula.
  if (typeof value !== 'number' && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};
const csvRow = (cells: unknown[]) => cells.map(csvCell).join(',');
const receiptCount = (value?: string | null) => (value || '').split(/\r?\n/).filter(s => s.trim()).length;

const LEDGER_HEAD = ['Date', 'Description', 'Vendor', 'Category', 'Department', 'Status', 'Receipts', 'Amount (KES)'];
const ledgerRow = (e: ExpenseLike) => [
  e.expense_date, e.description || '', e.vendor || '', e.category || '', e.department || '',
  e.status, receiptCount(e.receipt_url), money(e.amount),
];

export function budgetUsageCsv(usage: BudgetUsage): string {
  const b = usage.budget;
  return [
    csvRow(['Budget Usage Report']),
    csvRow(['Budget', b.name]),
    csvRow(['Category', b.category || '']),
    csvRow(['Department', b.department || '']),
    csvRow(['Period', `${b.period_start || ''} to ${b.period_end || ''}`]),
    csvRow(['Expenses included', 'Approved only']),
    csvRow(['Allocated (KES)', usage.allocated]),
    csvRow(['Spent (KES)', usage.spent]),
    csvRow(['Remaining (KES)', usage.remaining]),
    csvRow(['Utilization (%)', Number(usage.utilization.toFixed(1))]),
    '',
    csvRow(LEDGER_HEAD),
    ...usage.expenses.map(e => csvRow(ledgerRow(e))),
    csvRow(['Total', '', '', '', '', '', '', usage.spent]),
  ].join('\r\n');
}

export function allBudgetsUsageCsv(usages: BudgetUsage[]): string {
  const lines = [
    csvRow(['All Budgets Usage Report']),
    csvRow(['Expenses included', 'Approved only']),
    '',
    csvRow(['Budget', 'Category', 'Department', 'Period Start', 'Period End', 'Allocated (KES)', 'Spent (KES)', 'Remaining (KES)', 'Utilization (%)', 'Approved Expenses']),
    ...usages.map(u => csvRow([
      u.budget.name, u.budget.category || '', u.budget.department || '', u.budget.period_start || '', u.budget.period_end || '',
      u.allocated, u.spent, u.remaining, Number(u.utilization.toFixed(1)), u.expenses.length,
    ])),
    csvRow(['Total', '', '', '', '',
      usages.reduce((s, u) => s + u.allocated, 0), usages.reduce((s, u) => s + u.spent, 0),
      usages.reduce((s, u) => s + u.remaining, 0), '', usages.reduce((s, u) => s + u.expenses.length, 0)]),
    '',
    csvRow(['Budget', ...LEDGER_HEAD]),
  ];
  usages.forEach(u => u.expenses.forEach(e => lines.push(csvRow([u.budget.name, ...ledgerRow(e)]))));
  return lines.join('\r\n');
}
