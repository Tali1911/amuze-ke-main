/**
 * Reads and writes the stock workbooks staff keep.
 * - Master Inventory Register (current): one "Master Inventory" sheet with
 *   No. | Category | Item Description | Quantity Recorded | Unit | Damaged Qty | Unit Price (KSh) | Remarks,
 *   an optional Location column, and Summary / Priced Items report sheets worked out from it.
 * - Earlier layout, still readable: one sheet per location with
 *   ITEM(S) | QUANTITY | CONDITION (GOOD / NEUTRAL / BAD) | PRICE PER UNIT | TOTAL AMOUNT | DESCRIPTION | DATE UPDATED.
 */
import * as XLSX from 'xlsx';
import {
  INVENTORY_CATEGORIES, conditionAt, conditionSplit, parseQuantityCell, parseUnitCell,
  type CountRow, type InventoryItem, type InventoryLocation, type InventoryStockRow,
} from './inventory';

export interface ParsedInventorySheet { name: string; rows: CountRow[]; problem?: string }

const text = (v: unknown) => String(v ?? '').trim();
const numberOrNull = (v: unknown): number | null => {
  if (text(v) === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

/** Turns one sheet's cells (as rows of raw values) into count rows. */
export const parseInventoryRows = (cells: unknown[][]): { rows: CountRow[]; problem?: string } => {
  const headerAt = cells.findIndex(r => (r || []).some(c => /^item/i.test(text(c))));
  if (headerAt < 0) return { rows: [], problem: 'No ITEM(S) column was found on this sheet.' };
  const header = (cells[headerAt] || []).map(c => text(c).toUpperCase());
  const sub = (cells[headerAt + 1] || []).map(c => text(c).toUpperCase());
  const col = (re: RegExp, row = header) => row.findIndex(c => re.test(c));
  const item = col(/^ITEM/), quantity = col(/^(QUANTITY|QTY)/);
  if (quantity < 0) return { rows: [], problem: 'No QUANTITY column was found on this sheet.' };
  const hasSub = sub.some(c => /^(GOOD|NEUTRAL|BAD)$/.test(c));
  const condition = col(/^CONDITION/);
  let good = hasSub ? col(/^GOOD$/, sub) : condition;
  let neutral = hasSub ? col(/^NEUTRAL$/, sub) : condition < 0 ? -1 : condition + 1;
  let bad = hasSub ? col(/^BAD$/, sub) : condition < 0 ? -1 : condition + 2;
  // Register layout: one "Damaged Qty" column instead of the Good / Neutral / Bad block.
  const damaged = col(/^DAMAGED/);
  if (damaged >= 0) { good = -1; neutral = col(/^NEUTRAL/); bad = damaged; }
  const price = col(/^(UNIT )?PRICE/), description = col(/^(DESCRIPTION|REMARKS)/);
  const category = col(/^CATEGORY/), unit = col(/^UNITS?$/), location = col(/^LOCATION/);
  const at = (r: unknown[], i: number) => (i < 0 ? undefined : r[i]);

  const rows: CountRow[] = [];
  for (const r of cells.slice(headerAt + (hasSub ? 2 : 1))) {
    const name = text(at(r || [], item)).replace(/\s+/g, ' ');
    if (!name || /^(grand )?total$/i.test(name)) continue;
    const raw = at(r, quantity);
    const q = parseQuantityCell(raw);
    const statedGood = numberOrNull(at(r, good));
    const n = numberOrNull(at(r, neutral)) ?? 0, b = numberOrNull(at(r, bad)) ?? 0;
    const split = q.quantity === null ? null : conditionSplit(q.quantity, statedGood, n, b);
    rows.push({
      name, quantity: q.quantity, neutral: n, bad: b,
      // Kept only when the numbers do not add up, so the row is held until staff correct it.
      statedGood: q.quantity !== null && !split ? statedGood : null,
      quantityText: q.quantity === null ? text(raw) : undefined,
      unit: parseUnitCell(at(r, unit)) ?? q.unit, category: text(at(r, category)) || undefined,
      location: text(at(r, location)).replace(/\s+/g, ' ') || undefined,
      price: numberOrNull(at(r, price)), description: text(at(r, description)) || undefined,
    });
  }
  return { rows };
};

/** Reads every sheet of an uploaded workbook. */
export const parseInventoryWorkbook = (data: ArrayBuffer | Uint8Array): ParsedInventorySheet[] => {
  const wb = XLSX.read(data, { type: 'array' });
  return wb.SheetNames.filter(name => !isReportSheet(name)).flatMap(name => {
    const cells = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[name], { header: 1, blankrows: false, defval: null });
    const parsed = parseInventoryRows(cells);
    if (!parsed.rows.some(r => r.location)) return [{ name: name.trim(), ...parsed }];
    // A Location column sends each line to its own store; lines without one stay under the sheet's name.
    const groups = new Map<string, { name: string; rows: CountRow[] }>();
    for (const row of parsed.rows) {
      const label = row.location || name.trim();
      const key = label.toLowerCase();
      if (!groups.has(key)) groups.set(key, { name: label, rows: [] });
      groups.get(key)!.rows.push(row);
    }
    return [...groups.values()];
  });
};

/** Summary, Priced Items and Notes are reports made from the records, never stock to import. */
export const isReportSheet = (name: string): boolean => /^(summary|priced items?|notes?)$/i.test(name.trim());

export const SHEET_HEADER = ['ITEM(S)', 'QUANTITY', 'CONDITION', '', '', 'PRICE PER UNIT', 'TOTAL AMOUNT', 'DESCRIPTION', 'DATE UPDATED'];
export const SHEET_SUBHEADER = ['', '', 'GOOD', 'NEUTRAL', 'BAD', '', '', '', ''];

const day = (iso: string | null) => (iso ? iso.slice(0, 10) : '');

/** The rows of one location's sheet, in the same column order staff use today. */
export const inventorySheetRows = (items: InventoryItem[], stock: InventoryStockRow[], locationId: string): (string | number)[][] => {
  const body = items
    .filter(i => i.is_active && stock.some(s => s.item_id === i.id && s.location_id === locationId))
    .map(i => {
      const c = conditionAt(stock, i.id, locationId);
      const cost = Number(i.avg_cost) || 0;
      return [i.name, c.quantity, c.good, c.neutral, c.bad, cost || '', cost ? c.quantity * cost : '', i.description || '', day(c.lastCounted)];
    });
  return [SHEET_HEADER, SHEET_SUBHEADER, ...body];
};

const sheetName = (name: string, used: Set<string>) => {
  const base = name.replace(/[\\/?*[\]:]/g, ' ').trim().slice(0, 31) || 'Location';
  let candidate = base;
  for (let n = 2; used.has(candidate.toLowerCase()); n++) candidate = `${base.slice(0, 28)} ${n}`;
  used.add(candidate.toLowerCase());
  return candidate;
};

/** Builds the workbook: one sheet per active location, ready to edit and upload again. */
export const buildInventoryWorkbook = (locations: InventoryLocation[], items: InventoryItem[], stock: InventoryStockRow[]): XLSX.WorkBook => {
  const wb = XLSX.utils.book_new();
  const used = new Set<string>();
  locations.filter(l => l.is_active).forEach(l => {
    const ws = XLSX.utils.aoa_to_sheet(inventorySheetRows(items, stock, l.id));
    ws['!merges'] = [{ s: { r: 0, c: 2 }, e: { r: 0, c: 4 } }];
    ws['!cols'] = [{ wch: 30 }, { wch: 10 }, { wch: 8 }, { wch: 9 }, { wch: 8 }, { wch: 15 }, { wch: 14 }, { wch: 30 }, { wch: 14 }];
    XLSX.utils.book_append_sheet(wb, ws, sheetName(l.name, used));
  });
  return wb;
};


// ---- Master Inventory Register: the data sheet plus the two report sheets made from it ----

export interface RegisterLine {
  location: string; category: string; name: string; quantity: number; unit: string;
  neutral: number; damaged: number; price: number; remarks: string;
}

const categoryOrder = (c: string) => { const i = (INVENTORY_CATEGORIES as readonly string[]).indexOf(c); return i < 0 ? INVENTORY_CATEGORIES.length : i; };

/** One line per item and location that holds a stock record, grouped by category as in the register. */
export const registerLines = (
  locations: InventoryLocation[], items: InventoryItem[], stock: InventoryStockRow[], locationId: string | null,
): RegisterLine[] => {
  const lines: RegisterLine[] = [];
  for (const l of locations.filter(x => (locationId ? x.id === locationId : x.is_active))) {
    for (const i of items.filter(x => x.is_active)) {
      const s = stock.find(r => r.item_id === i.id && r.location_id === l.id);
      if (!s) continue;
      lines.push({
        location: l.name, category: i.category, name: i.name, quantity: Number(s.quantity) || 0, unit: i.unit,
        neutral: Number(s.qty_neutral) || 0, damaged: Number(s.qty_bad) || 0, price: Number(i.avg_cost) || 0, remarks: i.description || '',
      });
    }
  }
  return lines.sort((a, b) => categoryOrder(a.category) - categoryOrder(b.category) || a.category.localeCompare(b.category)
    || a.name.localeCompare(b.name) || a.location.localeCompare(b.location));
};

/** The figures of the Summary sheet, always worked out from the register lines. */
export const registerSummary = (lines: RegisterLine[]) => {
  const categories = new Map<string, number>();
  lines.forEach(l => categories.set(l.category, (categories.get(l.category) || 0) + 1));
  return {
    lines: lines.length,
    damagedLines: lines.filter(l => l.damaged > 0).length,
    damagedUnits: lines.reduce((n, l) => n + l.damaged, 0),
    pricedSubtotal: lines.reduce((n, l) => n + l.quantity * l.price, 0),
    byCategory: [...categories].map(([category, count]) => ({ category, count })),
  };
};

/** Builds the register workbook: Master Inventory (re-importable), Summary and Priced Items. */
export const buildMasterRegisterWorkbook = (lines: RegisterLine[], opts: { scope: string; withLocation: boolean; date: string }): XLSX.WorkBook => {
  const withNeutral = lines.some(l => l.neutral > 0);
  const cols = <T,>(no: T, location: T, middle: T[], neutral: T, tail: T[]): T[] =>
    [no, ...(opts.withLocation ? [location] : []), ...middle, ...(withNeutral ? [neutral] : []), ...tail];
  const header = cols<string>('No.', 'Location', ['Category', 'Item Description', 'Quantity Recorded', 'Unit'], 'Neutral Qty', ['Damaged Qty', 'Unit Price (KSh)', 'Remarks']);
  const body = lines.map((l, i) => cols<string | number>(i + 1, l.location, [l.category, l.name, l.quantity, l.unit], l.neutral || '', [l.damaged || '', l.price || '', l.remarks]));
  const master = XLSX.utils.aoa_to_sheet([
    ['AMUSE KENYA | MASTER EQUIPMENT & MATERIALS INVENTORY'],
    [`PROCUREMENT & INVENTORY | ${opts.scope} | Stock records as at ${opts.date}`],
    [], header, ...body,
  ]);
  master['!merges'] = [0, 1].map(r => ({ s: { r, c: 0 }, e: { r, c: header.length - 1 } }));
  master['!cols'] = header.map(h => ({ wch: h === 'Item Description' || h === 'Category' ? 32 : h === 'Remarks' ? 40 : h === 'Location' ? 20 : h === 'No.' ? 6 : 16 }));

  const s = registerSummary(lines);
  const summary = XLSX.utils.aoa_to_sheet([
    ['AMUSE KENYA | INVENTORY SUMMARY'], [],
    ['Inventory lines', s.lines], ['Lines with damaged quantity', s.damagedLines],
    ['Total damaged units recorded', s.damagedUnits], ['Priced items subtotal (KSh)', s.pricedSubtotal],
    [], [], ['Category', 'Number of lines'], ...s.byCategory.map(c => [c.category, c.count]),
  ]);
  summary['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: 2 } }];
  summary['!cols'] = [{ wch: 36 }, { wch: 18 }, { wch: 10 }];

  const pricedHead = opts.withLocation ? ['Item', 'Location', 'Quantity', 'Unit Price (KSh)', 'Total (KSh)', 'Remarks'] : ['Item', 'Quantity', 'Unit Price (KSh)', 'Total (KSh)', 'Remarks'];
  const pricedLines = lines.filter(l => l.price > 0);
  const priced = XLSX.utils.aoa_to_sheet([
    ['AMUSE KENYA | PRICED ITEMS'], [], pricedHead,
    ...pricedLines.map(l => [l.name, ...(opts.withLocation ? [l.location] : []), l.quantity, l.price, l.quantity * l.price, l.remarks]),
    ['TOTAL', ...(opts.withLocation ? [''] : []), '', '', s.pricedSubtotal, ''],
  ]);
  priced['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: pricedHead.length - 1 } }];
  priced['!cols'] = pricedHead.map(h => ({ wch: h === 'Item' ? 32 : h === 'Remarks' ? 40 : 18 }));

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, master, 'Master Inventory');
  XLSX.utils.book_append_sheet(wb, summary, 'Summary');
  XLSX.utils.book_append_sheet(wb, priced, 'Priced Items');
  return wb;
};
