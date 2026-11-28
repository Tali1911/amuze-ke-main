import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { BudgetUsage, allBudgetsUsageCsv, budgetUsageCsv } from './budgetUsage';

const COMPANY = {
  name: 'Amuse Kenya',
  email: 'accounts@amusekenya.co.ke',
  address: 'Sigiria Karura Forest Gate F entrance (Sigiria coffee house), Nairobi',
};
const GREEN: [number, number, number] = [34, 87, 50];
const kes = (n: number) => n.toLocaleString('en-KE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const day = (value?: string) => {
  const [y, m, d] = (value || '').slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return value || '-';
  return new Date(y, m - 1, d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
};
const fileSafe = (name: string) => name.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase() || 'budget';
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

function header(doc: jsPDF, title: string) {
  const w = doc.internal.pageSize.getWidth();
  doc.setFont('helvetica', 'bold'); doc.setFontSize(18); doc.setTextColor(...GREEN);
  doc.text(COMPANY.name, 14, 18);
  doc.setTextColor(0, 0, 0); doc.setFontSize(14);
  doc.text(title, w - 14, 18, { align: 'right' });
  doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(90, 90, 90);
  doc.text(COMPANY.address, 14, 24);
  doc.text(COMPANY.email, 14, 29);
  doc.text(`Generated: ${day(today())}`, w - 14, 24, { align: 'right' });
  doc.text('Expenses included: Approved only', w - 14, 29, { align: 'right' });
  doc.setTextColor(0, 0, 0);
  doc.setDrawColor(...GREEN); doc.line(14, 33, w - 14, 33);
}

function footer(doc: jsPDF) {
  const pages = doc.getNumberOfPages();
  const w = doc.internal.pageSize.getWidth();
  const h = doc.internal.pageSize.getHeight();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i); doc.setFontSize(8); doc.setTextColor(120, 120, 120);
    doc.text(`Page ${i} of ${pages}`, w - 14, h - 8, { align: 'right' });
  }
  doc.setTextColor(0, 0, 0);
}

const lastY = (doc: jsPDF) => (doc as jsPDF & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 40;

function ledger(doc: jsPDF, usage: BudgetUsage, startY: number) {
  autoTable(doc, {
    startY,
    margin: { left: 14, right: 14, bottom: 16 },
    head: [['Date', 'Description', 'Vendor', 'Category', 'Status', 'Amount (KES)']],
    body: usage.expenses.length
      ? usage.expenses.map(e => [day(e.expense_date), e.description || '-', e.vendor || '-', e.category || '-', e.status.toUpperCase(), kes(Number(e.amount) || 0)])
      : [[{ content: 'No approved expenses recorded against this budget.', colSpan: 6, styles: { halign: 'center', textColor: [110, 110, 110] } }]],
    foot: [[{ content: `Total (${usage.expenses.length} approved)`, colSpan: 5, styles: { halign: 'right' } }, kes(usage.spent)]],
    showFoot: 'lastPage',
    headStyles: { fillColor: GREEN },
    footStyles: { fillColor: [235, 240, 235], textColor: [0, 0, 0], fontStyle: 'bold' },
    styles: { fontSize: 8.5, cellPadding: 2, overflow: 'linebreak' },
    columnStyles: { 0: { cellWidth: 24 }, 1: { cellWidth: 'auto' }, 2: { cellWidth: 32 }, 3: { cellWidth: 26 }, 4: { cellWidth: 24 }, 5: { cellWidth: 28, halign: 'right' } },
    didParseCell: data => { if (data.section !== 'body' && data.column.index === 5) data.cell.styles.halign = 'right'; },
  });
}

function summary(doc: jsPDF, usage: BudgetUsage, startY: number) {
  const b = usage.budget;
  autoTable(doc, {
    startY,
    margin: { left: 14, right: 14 },
    theme: 'grid',
    styles: { fontSize: 9, cellPadding: 2 },
    columnStyles: { 0: { fontStyle: 'bold', fillColor: [245, 247, 245], cellWidth: 38 }, 2: { fontStyle: 'bold', fillColor: [245, 247, 245], cellWidth: 38 }, 3: { halign: 'right' } },
    body: [
      ['Budget', b.name, 'Allocated (KES)', kes(usage.allocated)],
      ['Category', b.category || '-', 'Spent (KES)', kes(usage.spent)],
      ['Department', b.department || '-', usage.remaining < 0 ? 'Overspent (KES)' : 'Remaining (KES)', kes(Math.abs(usage.remaining))],
      ['Period', `${day(b.period_start)} - ${day(b.period_end)}`, 'Utilization', `${usage.utilization.toFixed(1)}%`],
    ],
  });
}

export function buildBudgetUsagePdf(usage: BudgetUsage): jsPDF {
  const doc = new jsPDF();
  header(doc, 'BUDGET USAGE REPORT');
  summary(doc, usage, 39);
  ledger(doc, usage, lastY(doc) + 8);
  footer(doc);
  return doc;
}

export function buildAllBudgetsPdf(usages: BudgetUsage[]): jsPDF {
  const doc = new jsPDF();
  header(doc, 'ALL BUDGETS USAGE REPORT');
  const total = (pick: (u: BudgetUsage) => number) => usages.reduce((s, u) => s + pick(u), 0);
  autoTable(doc, {
    startY: 39,
    margin: { left: 14, right: 14, bottom: 16 },
    head: [['Budget', 'Category', 'Department', 'Allocated', 'Spent', 'Remaining', 'Used']],
    body: usages.map(u => [u.budget.name, u.budget.category || '-', u.budget.department || '-', kes(u.allocated), kes(u.spent), kes(u.remaining), `${u.utilization.toFixed(1)}%`]),
    foot: [['Total', '', '', kes(total(u => u.allocated)), kes(total(u => u.spent)), kes(total(u => u.remaining)), '']],
    showFoot: 'lastPage',
    headStyles: { fillColor: GREEN },
    footStyles: { fillColor: [235, 240, 235], textColor: [0, 0, 0], fontStyle: 'bold' },
    styles: { fontSize: 8.5, cellPadding: 2, overflow: 'linebreak' },
    columnStyles: { 3: { halign: 'right', cellWidth: 27 }, 4: { halign: 'right', cellWidth: 27 }, 5: { halign: 'right', cellWidth: 27 }, 6: { halign: 'right', cellWidth: 16 } },
    didParseCell: data => { if (data.section !== 'body' && data.column.index >= 3) data.cell.styles.halign = 'right'; },
  });
  const pageH = doc.internal.pageSize.getHeight();
  usages.forEach(u => {
    let y = lastY(doc) + 12;
    if (y > pageH - 60) { doc.addPage(); y = 20; }
    doc.setFont('helvetica', 'bold'); doc.setFontSize(11);
    doc.text(doc.splitTextToSize(u.budget.name, 120)[0], 14, y);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9);
    doc.text(`Spent KES ${kes(u.spent)} of ${kes(u.allocated)}`, doc.internal.pageSize.getWidth() - 14, y, { align: 'right' });
    ledger(doc, u, y + 3);
  });
  footer(doc);
  return doc;
}

const save = (blob: Blob, filename: string) => {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
};
const csvBlob = (csv: string) => new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' });

export const downloadBudgetUsagePdf = (usage: BudgetUsage) =>
  save(buildBudgetUsagePdf(usage).output('blob'), `budget-usage-${fileSafe(usage.budget.name)}-${today()}.pdf`);
export const downloadBudgetUsageCsv = (usage: BudgetUsage) =>
  save(csvBlob(budgetUsageCsv(usage)), `budget-usage-${fileSafe(usage.budget.name)}-${today()}.csv`);
export const downloadAllBudgetsPdf = (usages: BudgetUsage[]) =>
  save(buildAllBudgetsPdf(usages).output('blob'), `all-budgets-usage-${today()}.pdf`);
export const downloadAllBudgetsCsv = (usages: BudgetUsage[]) =>
  save(csvBlob(allBudgetsUsageCsv(usages)), `all-budgets-usage-${today()}.csv`);
