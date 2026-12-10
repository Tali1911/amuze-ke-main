import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import type { InventoryDetail } from './inventoryStatDetails';
import { STOCK_STATUS_LABELS, type InventoryItem, type InventoryLocation, type InventoryStockRow } from './inventory';
import { inventoryLocationReports, inventoryReportRows, inventoryReportSummary, type InventoryReportRow } from './inventoryReport';

export interface InventoryReportInput {
  items: InventoryItem[];
  stock: InventoryStockRow[];
  locations: InventoryLocation[];
  locationId: string | null;
  filters: string;
}

const number = (value: number) => value.toLocaleString('en-KE', { maximumFractionDigits: 2 });
const date = (value: string) => new Date(value).toLocaleDateString('en-GB', { timeZone: 'Africa/Nairobi', day: 'numeric', month: 'short', year: 'numeric' });

// PDF colours follow the active app theme rather than defining a separate palette.
function tokenColour(token: string): [number, number, number] {
  const canvas = document.createElement('canvas');
  canvas.width = 1; canvas.height = 1;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Cannot prepare the report colours.');
  context.fillStyle = `hsl(${getComputedStyle(document.documentElement).getPropertyValue(token).trim()})`;
  context.fillRect(0, 0, 1, 1);
  const pixel = context.getImageData(0, 0, 1, 1).data;
  return [pixel[0], pixel[1], pixel[2]];
}

export function buildInventoryReportPdf(input: InventoryReportInput): jsPDF {
  const doc = new jsPDF({ orientation: 'landscape', format: 'a4' });
  const primary = tokenColour('--primary'), onPrimary = tokenColour('--primary-foreground');
  const foreground = tokenColour('--foreground'), muted = tokenColour('--muted'), onMuted = tokenColour('--muted-foreground');
  const generated = new Date().toLocaleString('en-GB', { timeZone: 'Africa/Nairobi', dateStyle: 'medium', timeStyle: 'short' });
  const width = doc.internal.pageSize.getWidth();
  const rows = inventoryReportRows(input.items, input.stock, input.locationId);
  const summary = inventoryReportSummary(rows);
  const scope = input.locationId ? input.locations.find(location => location.id === input.locationId)?.name ?? 'Selected location' : 'All locations';

  const header = (section: string) => {
    doc.setFont('helvetica', 'bold'); doc.setTextColor(...primary); doc.setFontSize(16);
    doc.text('Amuse Kenya | Inventory report', 12, 15);
    doc.setFont('helvetica', 'normal'); doc.setTextColor(...foreground); doc.setFontSize(9);
    doc.text(doc.splitTextToSize(section, width - 24), 12, 22);
    doc.setTextColor(...onMuted); doc.setFontSize(8);
    doc.text(`Generated ${generated} EAT`, width - 12, 15, { align: 'right' });
  };
  header(scope);
  const filterLines = doc.splitTextToSize(input.filters, width - 24);
  doc.text(filterLines, 12, 29);
  const summaryY = 31 + filterLines.length * 4;
  doc.setTextColor(...foreground); doc.setFontSize(10);
  doc.text(`Items: ${summary.items}    Stock value: KES ${number(summary.value)}    Low / out: ${summary.lowOrOut}    Items with bad stock: ${summary.needsAttention}`, 12, summaryY);
  doc.setFontSize(8); doc.setTextColor(...onMuted);
  const valuationLines = doc.splitTextToSize(`Value uses recorded average unit costs and includes all conditions. ${summary.unpriced} stocked item(s) have no recorded price.`, width - 24);
  doc.text(valuationLines, 12, summaryY + 6);
  autoTable(doc, {
    startY: summaryY + 8 + valuationLines.length * 4, margin: { left: 12, right: 12, top: 30, bottom: 14 },
    head: [['Unit', 'Quantity', 'Good', 'Neutral', 'Bad']],
    body: summary.units.map(unit => [unit.unit, number(unit.quantity), number(unit.good), number(unit.neutral), number(unit.bad)]),
    headStyles: { fillColor: primary, textColor: onPrimary }, styles: { fontSize: 8, textColor: foreground },
    alternateRowStyles: { fillColor: muted },
  });
  const endY = () => (doc as jsPDF & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 65;
  const table = (reportRows: InventoryReportRow[], section: string, startY: number) => autoTable(doc, {
    startY, margin: { left: 12, right: 12, top: 30, bottom: 14 },
    head: [['Item / category', 'Quantity', 'Good', 'Neutral', 'Bad', 'Unit price\n(KES)', 'Total\n(KES)', 'Description', 'Date updated', 'Status']],
    body: reportRows.map(row => [
      `${row.item.name}\n${row.item.category}`, `${number(row.quantity)} ${row.item.unit}`, number(row.good), number(row.neutral), number(row.bad),
      Number(row.item.avg_cost) ? number(Number(row.item.avg_cost)) : '-', Number(row.item.avg_cost) ? number(row.value) : '-',
      row.item.description || '-', row.lastCounted ? date(row.lastCounted) : '-', STOCK_STATUS_LABELS[row.status],
    ]),
    foot: [['Stock value', '', '', '', '', '', number(inventoryReportSummary(reportRows).value), '', '', '']],
    showFoot: 'lastPage', headStyles: { fillColor: primary, textColor: onPrimary },
    footStyles: { fillColor: muted, textColor: foreground }, alternateRowStyles: { fillColor: muted },
    styles: { fontSize: 8, cellPadding: 2, overflow: 'linebreak', textColor: foreground },
    columnStyles: { 0: { cellWidth: 48 }, 1: { cellWidth: 23 }, 2: { halign: 'right' }, 3: { halign: 'right' }, 4: { halign: 'right' }, 5: { halign: 'right' }, 6: { halign: 'right' }, 7: { cellWidth: 48 }, 8: { cellWidth: 25 }, 9: { cellWidth: 25 } },
    willDrawPage: () => header(section),
  });
  table(rows, scope, endY() + 7);
  if (!input.locationId) {
    for (const section of inventoryLocationReports(input.items, input.stock, input.locations)) {
      doc.addPage();
      table(section.rows, `${section.location.name}${section.location.is_active ? '' : ' (retired)'}`, 30);
    }
  }
  for (let page = 1; page <= doc.getNumberOfPages(); page++) {
    doc.setPage(page); doc.setFontSize(8); doc.setTextColor(...onMuted);
    doc.text(`Page ${page} of ${doc.getNumberOfPages()}`, width - 12, doc.internal.pageSize.getHeight() - 6, { align: 'right' });
  }
  return doc;
}

/** Hands a finished file to the device: the share sheet on phones, a normal download elsewhere. */
export async function saveInventoryFile(blob: Blob, filename: string, title: string) {
  const file = new File([blob], filename, { type: blob.type });
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title }); return; }
    catch (error) { if (error instanceof DOMException && error.name === 'AbortError') return; }
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a'); link.href = url; link.download = filename;
  document.body.appendChild(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

export const inventoryFileDate = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Nairobi', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

export async function downloadInventoryReport(input: InventoryReportInput) {
  const blob = buildInventoryReportPdf(input).output('blob');
  await saveInventoryFile(blob, `amuse-inventory-report-${inventoryFileDate()}.pdf`, 'Inventory report');
}

const slug = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** The same rows and totals as the panel, as a PDF. */
export function buildInventoryDetailPdf(detail: InventoryDetail): jsPDF {
  const doc = new jsPDF({ orientation: 'landscape', format: 'a4' });
  const primary = tokenColour('--primary'), onPrimary = tokenColour('--primary-foreground');
  const foreground = tokenColour('--foreground'), muted = tokenColour('--muted'), onMuted = tokenColour('--muted-foreground');
  const width = doc.internal.pageSize.getWidth();
  const generated = new Date().toLocaleString('en-GB', { timeZone: 'Africa/Nairobi', dateStyle: 'medium', timeStyle: 'short' });
  const cell = (v: string | number) => (typeof v === 'number' ? number(v) : v || '-');
  doc.setFont('helvetica', 'bold'); doc.setTextColor(...primary); doc.setFontSize(16);
  doc.text(`Amuse Kenya | ${detail.title}`, 12, 15);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(...onMuted);
  doc.text(`Generated ${generated} EAT`, width - 12, 15, { align: 'right' });
  const lines = doc.splitTextToSize(detail.description, width - 24);
  doc.setFontSize(9); doc.setTextColor(...foreground); doc.text(lines, 12, 22);
  doc.setFontSize(11); doc.setFont('helvetica', 'bold');
  doc.text(`${detail.title}: ${detail.money ? 'KES ' : ''}${number(Math.round(detail.value))}`, 12, 24 + lines.length * 4.5);
  let y = 30 + lines.length * 4.5;
  for (const section of detail.sections) {
    doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.setTextColor(...foreground);
    doc.text(section.title, 12, y + 4);
    autoTable(doc, {
      startY: y + 7, margin: { left: 12, right: 12, top: 14, bottom: 14 },
      head: [section.columns],
      body: section.rows.length ? section.rows.map(r => r.map(cell)) : [[{ content: section.empty, colSpan: section.columns.length }]],
      foot: section.totalRow && section.rows.length ? [section.totalRow.map(v => (v === '' ? '' : cell(v)))] : undefined,
      showFoot: 'lastPage', headStyles: { fillColor: primary, textColor: onPrimary },
      footStyles: { fillColor: muted, textColor: foreground }, alternateRowStyles: { fillColor: muted },
      styles: { fontSize: 8, cellPadding: 2, overflow: 'linebreak', textColor: foreground },
    });
    y = ((doc as jsPDF & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? y) + 8;
    if (y > doc.internal.pageSize.getHeight() - 30) { doc.addPage(); y = 14; }
  }
  for (let page = 1; page <= doc.getNumberOfPages(); page++) {
    doc.setPage(page); doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(...onMuted);
    doc.text(`Page ${page} of ${doc.getNumberOfPages()}`, width - 12, doc.internal.pageSize.getHeight() - 6, { align: 'right' });
  }
  return doc;
}

/** The same rows and totals as the panel, as an Excel workbook with one sheet per list. */
export function buildInventoryDetailWorkbook(detail: InventoryDetail): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();
  detail.sections.forEach(section => {
    const ws = XLSX.utils.aoa_to_sheet([
      [`AMUSE KENYA | ${detail.title.toUpperCase()}`], [detail.description], [],
      section.columns, ...section.rows, ...(section.totalRow && section.rows.length ? [section.totalRow] : []),
    ]);
    ws['!cols'] = section.columns.map((c, i) => ({ wch: Math.min(Math.max(c.length + 2, ...section.rows.map(r => String(r[i] ?? '').length + 2), 10), 45) }));
    XLSX.utils.book_append_sheet(wb, ws, section.title.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31));
  });
  return wb;
}

export async function downloadInventoryDetail(detail: InventoryDetail, format: 'xlsx' | 'pdf') {
  const name = `amuse-inventory-${slug(detail.title)}-${inventoryFileDate()}.${format}`;
  const blob = format === 'pdf'
    ? buildInventoryDetailPdf(detail).output('blob')
    : new Blob([XLSX.write(buildInventoryDetailWorkbook(detail), { type: 'array', bookType: 'xlsx' })], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  await saveInventoryFile(blob, name, detail.title);
}
