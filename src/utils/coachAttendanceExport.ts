import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { coachBreakdown, coachMatrix, coachReportRows, coachSummary, reportColumns, type CoachDay } from './coachAttendance';
export function attendanceWorkbook(rows: CoachDay[], scope: string) {
  const book = XLSX.utils.book_new();
  const summary = coachSummary(rows);
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['Amuse Kenya | Coach Attendance'], [scope], ['Present coach-days', summary.present], ['Absent coach-days', summary.absent], ['Unmarked coach-days', summary.unmarked], ['Assignments', summary.assignments], ['Venue totals are non-additive; one coach can work at several venues.']]), 'Summary');
  const detail = XLSX.utils.aoa_to_sheet([reportColumns, ...coachReportRows(rows)]);
  detail['!cols'] = [14, 26, 14, 30, 26, 40, 24, 25].map(wch => ({ wch }));
  XLSX.utils.book_append_sheet(book, detail, 'Daily records');
  const matrix = coachMatrix(rows);
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([matrix.columns, ...matrix.rows]), 'Coach by day');
  for (const kind of ['date', 'venue', 'activity'] as const) XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([[kind, 'Present coach-days', 'Assignments'], ...coachBreakdown(rows, kind).map(g => [g.label, g.present, g.assignments])]), `${kind} totals`);
  return book;
}
function themeColour(token: string): [number, number, number] {
  const canvas = document.createElement('canvas'); canvas.width = 1; canvas.height = 1;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Cannot prepare report colours.');
  context.fillStyle = `hsl(${getComputedStyle(document.documentElement).getPropertyValue(token).trim()})`; context.fillRect(0,0,1,1);
  const p = context.getImageData(0,0,1,1).data; return [p[0],p[1],p[2]];
}
export function downloadCoachAttendance(rows: CoachDay[], scope: string, format: 'xlsx' | 'pdf') {
  const filename = `Amuse-Coach-Attendance-${rows[0]?.date || 'register'}`;
  if (format === 'xlsx') { XLSX.writeFile(attendanceWorkbook(rows, scope), `${filename}.xlsx`); return; }
  const doc = new jsPDF({ orientation: 'landscape' });
  const primary = themeColour('--primary'), foreground = themeColour('--foreground'), onPrimary = themeColour('--primary-foreground');
  const summary = coachSummary(rows);
  doc.setTextColor(...primary); doc.setFontSize(16); doc.text('Amuse Kenya | Coach Attendance', 12, 15);
  doc.setTextColor(...foreground); doc.setFontSize(9);
  const lines = doc.splitTextToSize(scope, 270); doc.text(lines, 12, 23);
  const y = 28 + lines.length * 4;
  doc.text(`Present coach-days: ${summary.present}  |  Absent: ${summary.absent}  |  Unmarked: ${summary.unmarked}  |  Assignments: ${summary.assignments}`,12,y);
  autoTable(doc, { startY: y + 6, head: [reportColumns], body: coachReportRows(rows), margin: { bottom: 16 }, styles: { fontSize: 8, textColor: foreground, overflow: 'linebreak' }, headStyles: { fillColor: primary, textColor: onPrimary }, columnStyles: { 1: { cellWidth: 32 }, 5: { cellWidth: 48 } } });
  for (const kind of ['date', 'venue', 'activity'] as const) {
    doc.addPage(); doc.setFontSize(14); doc.text(`${kind[0].toUpperCase() + kind.slice(1)} summary`,12,15);
    autoTable(doc, { startY: 22, head: [[kind, 'Present coach-days', 'Assignments']], body: coachBreakdown(rows,kind).map(g => [g.label,g.present,g.assignments]), headStyles: { fillColor: primary, textColor: onPrimary } });
  }
  doc.addPage(); doc.text('Coach by day',12,15);
  const matrix = coachMatrix(rows);
  // Split wide month grids into readable weekly blocks.
  for (let from = 1; from < matrix.columns.length; from += 7) {
    if (from > 1) doc.addPage();
    autoTable(doc, { startY: 24, head: [[matrix.columns[0], ...matrix.columns.slice(from, from + 7)]], body: matrix.rows.map(r => [r[0], ...r.slice(from, from + 7)]), styles: { fontSize: 7 }, headStyles: { fillColor: primary, textColor: onPrimary } });
  }
  for (let i=1; i<=doc.getNumberOfPages(); i++) { doc.setPage(i); doc.setFontSize(8); doc.text(`Venue totals are non-additive. | ${i} / ${doc.getNumberOfPages()}`,12,202); }
  doc.save(`${filename}.pdf`);
}
