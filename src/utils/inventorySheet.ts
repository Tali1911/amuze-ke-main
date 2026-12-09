/**
 * Reads and writes the stock workbook staff already keep: one sheet per location with
 * ITEM(S) | QUANTITY | CONDITION (GOOD / NEUTRAL / BAD) | PRICE PER UNIT | TOTAL AMOUNT | DESCRIPTION | DATE UPDATED.
 */
import * as XLSX from 'xlsx';
import {
  conditionAt, conditionSplit, parseQuantityCell,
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
  const good = hasSub ? col(/^GOOD$/, sub) : condition;
  const neutral = hasSub ? col(/^NEUTRAL$/, sub) : condition < 0 ? -1 : condition + 1;
  const bad = hasSub ? col(/^BAD$/, sub) : condition < 0 ? -1 : condition + 2;
  const price = col(/^PRICE/), description = col(/^DESCRIPTION/);
  const at = (r: unknown[], i: number) => (i < 0 ? undefined : r[i]);

  const rows: CountRow[] = [];
  for (const r of cells.slice(headerAt + (hasSub ? 2 : 1))) {
    const name = text(at(r || [], item)).replace(/\s+/g, ' ');
    if (!name) continue;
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
      unit: q.unit, price: numberOrNull(at(r, price)), description: text(at(r, description)) || undefined,
    });
  }
  return { rows };
};

/** Reads every sheet of an uploaded workbook. */
export const parseInventoryWorkbook = (data: ArrayBuffer | Uint8Array): ParsedInventorySheet[] => {
  const wb = XLSX.read(data, { type: 'array' });
  return wb.SheetNames.map(name => {
    const cells = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[name], { header: 1, blankrows: false, defval: null });
    return { name: name.trim(), ...parseInventoryRows(cells) };
  });
};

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
