/** Inventory rules shared by the screen and its tests. Pure: no database or React imports. */

/** The categories of the Master Inventory Register, in its order. */
export const INVENTORY_CATEGORIES = [
  'Safety & Protective Equipment', 'Arts, Crafts & Painting', 'Stationery & General Supplies',
  'Orienteering & Navigation', 'Sports & Outdoor Equipment', 'Games & Recreational Equipment',
  'General Equipment & Materials', 'Other',
] as const;
export const INVENTORY_UNITS = ['pcs', 'sets', 'pkt', 'kits', 'packs', 'boxes', 'kg', 'L', 'rolls'] as const;
export const INVENTORY_OUT_REASONS = [
  'Camp / programme use', 'Party or event', 'Team building', 'Lost', 'Damaged / worn out', 'Other',
] as const;
export const INVENTORY_LOSS_REASONS: readonly string[] = ['Lost', 'Damaged / worn out'];
export const DAMAGED_REASON = 'Damaged / worn out';
export const OTHER_REASON = 'Other';
/** The reason saved for a check-out: "Other" always carries what staff typed. */
export const checkoutReason = (reason: string, custom?: string): string =>
  reason === OTHER_REASON ? `${OTHER_REASON}: ${(custom || '').trim()}` : reason;

export type InventoryKind = 'in' | 'out' | 'adjust' | 'transfer_in' | 'transfer_out' | 'return' | 'close';
export type InventoryMoveKind = 'in' | 'out' | 'adjust';

export interface InventoryLocation { id: string; name: string; is_active: boolean }
export interface InventoryItem {
  id: string; name: string; category: string; unit: string;
  reorder_level: number; avg_cost: number; supplier: string | null; is_active: boolean;
  description?: string | null;
}
export interface InventoryStockRow {
  item_id: string; location_id: string; quantity: number;
  /** Good is not stored: it is the quantity minus Neutral and Bad. */
  qty_neutral?: number; qty_bad?: number; last_counted_at?: string | null;
}
export interface InventoryTransaction {
  id: string; item_id: string; location_id: string; kind: InventoryKind; reason: string | null;
  quantity: number; balance_after: number; unit_cost: number | null; supplier: string | null;
  reference: string | null; note: string | null; transfer_id: string | null;
  logged_by_name: string | null; created_at: string;
  neutral_after?: number | null; bad_after?: number | null; batch_id?: string | null;
  /** Who was given the items on a check-out; copied onto its returns. */
  assigned_to?: string | null; expects_return?: boolean | null;
  /** On a return or close: the check-out it belongs to and how much of it is accounted for. */
  checkout_id?: string | null; settled_qty?: number | null; returned_bad?: number | null;
}

export const INVENTORY_KIND_LABELS: Record<InventoryKind, string> = {
  in: 'New stock', out: 'Check out', adjust: 'Stock take', transfer_in: 'Transfer in', transfer_out: 'Transfer out',
  return: 'Check in (return)', close: 'Closed check-out',
};

export type StockStatus = 'in' | 'low' | 'out';
export const STOCK_STATUS_LABELS: Record<StockStatus, string> = { in: 'In stock', low: 'Low stock', out: 'Out of stock' };

/** Status of one quantity against the item's "warn me when below" level. */
export const stockStatus = (quantity: number, reorderLevel: number): StockStatus => {
  const q = Number(quantity) || 0;
  if (q <= 0) return 'out';
  return q <= (Number(reorderLevel) || 0) ? 'low' : 'in';
};

export const quantityAt = (stock: InventoryStockRow[], itemId: string, locationId: string): number =>
  Number(stock.find(s => s.item_id === itemId && s.location_id === locationId)?.quantity) || 0;

export const itemTotal = (stock: InventoryStockRow[], itemId: string): number =>
  stock.filter(s => s.item_id === itemId).reduce((sum, s) => sum + (Number(s.quantity) || 0), 0);

/**
 * Status of an item for one location, or across all of them (locationId null).
 * Across locations the worst status wins, counting only stores that have held the item,
 * so a store that never stocked it does not raise a warning.
 */
export const itemStatus = (item: InventoryItem, stock: InventoryStockRow[], locationId: string | null): StockStatus => {
  if (locationId) return stockStatus(quantityAt(stock, item.id, locationId), item.reorder_level);
  const rows = stock.filter(s => s.item_id === item.id);
  if (!rows.length) return 'out';
  const statuses = rows.map(r => stockStatus(r.quantity, item.reorder_level));
  return statuses.includes('out') ? 'out' : statuses.includes('low') ? 'low' : 'in';
};

/** Value of stock at average cost, for one location or all. */
export const stockValue = (items: InventoryItem[], stock: InventoryStockRow[], locationId: string | null): number =>
  items.reduce((sum, i) => {
    const q = locationId ? quantityAt(stock, i.id, locationId) : itemTotal(stock, i.id);
    return sum + q * (Number(i.avg_cost) || 0);
  }, 0);

/** Weighted average cost after checking in `quantity` at `unitCost` on top of `totalBefore`. */
export const nextAverageCost = (totalBefore: number, avgBefore: number, quantity: number, unitCost: number): number => {
  const total = totalBefore + quantity;
  if (total <= 0) return avgBefore;
  return Math.round(((totalBefore * avgBefore + quantity * unitCost) / total) * 100) / 100;
};

/** Difference a stock take records: counted minus what the system held. */
export const stockTakeDifference = (current: number, counted: number): number => counted - current;

export interface MoveInput {
  kind: InventoryMoveKind; itemId: string; locationId: string; quantity: number;
  reason?: string; note?: string; available: number;
  /** Check-outs only: who is given the items, and what staff typed when the reason is "Other". */
  assignedTo?: string; customReason?: string;
}
/** Returns a plain-worded problem, or null when the movement is allowed. */
export const validateMove = (m: MoveInput): string | null => {
  if (!m.itemId) return 'Choose an item.';
  if (!m.locationId) return 'Choose a location.';
  if (!Number.isFinite(m.quantity) || m.quantity < 0) return 'Enter a valid quantity.';
  if (m.kind !== 'adjust' && m.quantity <= 0) return 'Enter a quantity above zero.';
  if (m.kind === 'out' && !m.reason?.trim()) return 'Choose a reason for checking out.';
  if (m.kind === 'out' && m.reason === OTHER_REASON && !m.customReason?.trim()) return 'Type the reason for "Other".';
  if (m.kind === 'out' && !m.assignedTo?.trim()) return 'Say who the items are assigned to.';
  if (m.kind === 'out' && m.reason === DAMAGED_REASON && !m.note?.trim()) return 'Add a note describing the damage.';
  if (m.kind === 'out' && m.quantity > m.available) return `Only ${m.available} available at this location.`;
  if (m.kind === 'adjust' && !m.note?.trim()) return 'Add a note explaining the count.';
  return null;
};

/** `available` is what the sending location holds in the condition being moved. */
export interface TransferInput { itemId: string; fromId: string; toId: string; quantity: number; available: number }
export const validateTransfer = (t: TransferInput): string | null => {
  if (!t.itemId) return 'Choose an item.';
  if (!t.fromId || !t.toId) return 'Choose both locations.';
  if (t.fromId === t.toId) return 'Choose two different locations.';
  if (!Number.isFinite(t.quantity) || t.quantity <= 0) return 'Enter a quantity above zero.';
  if (t.quantity > t.available) return `Only ${t.available} available at the sending location.`;
  return null;
};

export const isLoss = (t: Pick<InventoryTransaction, 'kind' | 'reason'>): boolean =>
  t.kind === 'out' && INVENTORY_LOSS_REASONS.includes(t.reason || '');

/** Units a movement lost or damaged: a written-off check-out, or the Bad part of a return. */
export const lossQuantity = (t: Pick<InventoryTransaction, 'kind' | 'reason' | 'quantity' | 'returned_bad'>): number =>
  isLoss(t) ? Math.abs(Number(t.quantity)) : t.kind === 'return' ? Number(t.returned_bad) || 0 : 0;

// ---- Check-outs and returns: what leaves a location is expected back at that location ----

export interface OpenCheckout {
  checkout: InventoryTransaction;
  quantity: number; returnedGood: number; returnedBad: number; usedUp: number;
  /** Still expected back. */
  outstanding: number;
}

/** Every check-out that expects a return, with what has come back so far. */
export const checkoutLedger = (checkouts: InventoryTransaction[], settlements: InventoryTransaction[]): OpenCheckout[] =>
  checkouts.filter(c => c.kind === 'out' && c.expects_return).map(checkout => {
    const linked = settlements.filter(s => s.checkout_id === checkout.id);
    const returns = linked.filter(s => s.kind === 'return');
    const returnedBad = returns.reduce((n, s) => n + (Number(s.returned_bad) || 0), 0);
    const returned = returns.reduce((n, s) => n + (Number(s.settled_qty) || 0), 0);
    const usedUp = linked.filter(s => s.kind === 'close').reduce((n, s) => n + (Number(s.settled_qty) || 0), 0);
    const quantity = Math.abs(Number(checkout.quantity));
    return { checkout, quantity, returnedGood: returned - returnedBad, returnedBad, usedUp, outstanding: Math.max(quantity - returned - usedUp, 0) };
  });

/** Check-outs with something still expected back, optionally for one location. */
export const outstandingCheckouts = (ledger: OpenCheckout[], locationId: string | null): OpenCheckout[] =>
  ledger.filter(l => l.outstanding > 0 && (!locationId || l.checkout.location_id === locationId));

export interface ReturnInput { checkoutId: string; outstanding: number; good: number; bad: number; reason?: string }
/** Returns a plain-worded problem, or null when the return is allowed. */
export const validateReturn = (r: ReturnInput): string | null => {
  if (!r.checkoutId) return 'Choose the check-out these items are coming back from.';
  if (![r.good, r.bad].every(n => Number.isFinite(n) && n >= 0)) return 'Enter numbers of zero or more.';
  if (r.good + r.bad <= 0) return 'Enter how many came back.';
  if (r.good + r.bad > r.outstanding) return `Only ${r.outstanding} still expected back from this check-out.`;
  if (r.bad > 0 && !r.reason?.trim()) return 'Give the reason for the damage or wear.';
  return null;
};

/** Turns a database refusal into words staff can act on. */
export const inventoryErrorMessage = (raw: string | undefined): string => {
  const text = raw || '';
  const detail = text.includes(': ') ? text.slice(text.indexOf(': ') + 2) : '';
  if (/assigned_to|expects_return|checkout_id|settled_qty|returned_bad|inventory_return|inventory_close_checkout|p_assigned_to/.test(text) && /does not exist|schema cache|PGRST20|Could not find/i.test(text)) {
    return 'Check-out and return tracking is not set up in the database yet.';
  }
  if (/qty_neutral|qty_bad|last_counted_at|inventory_bulk_count|inventory_set_condition|description/.test(text) && /does not exist|schema cache|PGRST20|Could not find/i.test(text)) {
    return 'The condition and bulk-update part of Inventory is not set up in the database yet.';
  }
  if (text.includes('INVENTORY_INSUFFICIENT')) return `Not enough stock — ${detail || 'check the quantity'}.`;
  if (text.includes('INVENTORY_NOT_EMPTY')) return 'There is still stock left. Check it out or transfer it first.';
  if (text.includes('INVENTORY_NOT_ALLOWED')) return 'Only approved staff can change inventory.';
  if (text.includes('INVENTORY_SAME_LOCATION')) return 'Choose two different locations.';
  if (text.includes('INVENTORY_')) return detail || 'That movement was not accepted. Check the details and try again.';
  if (/does not exist|schema cache|PGRST20/i.test(text)) return 'Inventory is not set up in the database yet.';
  return text || 'Something went wrong. Please try again.';
};

// ---- Condition (Good / Neutral / Bad) and bulk counts, matching the stock sheets staff keep ----

export type InventoryCondition = 'good' | 'neutral' | 'bad';
export const INVENTORY_CONDITIONS: readonly InventoryCondition[] = ['good', 'neutral', 'bad'];
export const CONDITION_LABELS: Record<InventoryCondition, string> = { good: 'Good', neutral: 'Neutral', bad: 'Bad' };

export interface ConditionCounts { quantity: number; good: number; neutral: number; bad: number; lastCounted: string | null }

/** Quantity and condition split of an item at one location, or summed over all (locationId null). */
export const conditionAt = (stock: InventoryStockRow[], itemId: string, locationId: string | null): ConditionCounts => {
  const rows = stock.filter(s => s.item_id === itemId && (!locationId || s.location_id === locationId));
  const sum = (pick: (s: InventoryStockRow) => number | undefined) => rows.reduce((t, s) => t + (Number(pick(s)) || 0), 0);
  const quantity = sum(s => s.quantity), neutral = sum(s => s.qty_neutral), bad = sum(s => s.qty_bad);
  const dates = rows.map(s => s.last_counted_at).filter(Boolean).sort() as string[];
  return { quantity, neutral, bad, good: Math.max(quantity - neutral - bad, 0), lastCounted: dates.length ? dates[dates.length - 1] : null };
};

/**
 * Item names are matched ignoring capitals, spaces, punctuation and a trailing "s",
 * so "FIRST AID KIT" and "First aid kits" are one item. Keep identical to inventory_norm_name in SQL.
 */
export const normalizeItemName = (name: string): string =>
  String(name ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '').replace(/s$/, '');

const blankToNull = (v: unknown): number | null => {
  if (v === null || v === undefined || String(v).trim() === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : NaN;
};

/**
 * Splits a quantity into Good / Neutral / Bad from the numbers written on a sheet.
 * Blank cells count as none; whatever is not marked Neutral or Bad is Good.
 * Returns null when the numbers are not valid or add up to more than the quantity.
 */
export const conditionSplit = (quantity: number, good: unknown, neutral: unknown, bad: unknown):
  { good: number; neutral: number; bad: number } | null => {
  const g = blankToNull(good), n = blankToNull(neutral) ?? 0, b = blankToNull(bad) ?? 0;
  if (!Number.isFinite(quantity) || quantity < 0) return null;
  if ([g ?? 0, n, b].some(x => !Number.isFinite(x) || x < 0)) return null;
  if ((g ?? 0) + n + b > quantity) return null;
  return { good: quantity - n - b, neutral: n, bad: b };
};

const UNIT_WORDS: Record<string, string> = {
  pc: 'pcs', pcs: 'pcs', piece: 'pcs', pieces: 'pcs', set: 'sets', sets: 'sets',
  pack: 'packs', packs: 'packs', packet: 'packs', packets: 'packs', box: 'boxes', boxes: 'boxes',
  pkt: 'pkt', pkts: 'pkt', kit: 'kits', kits: 'kits',
  kg: 'kg', kgs: 'kg', l: 'L', litre: 'L', litres: 'L', liter: 'L', liters: 'L', roll: 'rolls', rolls: 'rolls',
};

/** Reads a Unit cell: known spellings map to the app's units, anything else is kept as written. */
export const parseUnitCell = (value: unknown): string | undefined => {
  const text = String(value ?? '').trim();
  return text ? UNIT_WORDS[text.toLowerCase()] ?? text : undefined;
};

/** Reads a QUANTITY cell: 24, "24" or "2 PACKS" (2, unit packs). Words such as "AVAILABLE" give null. */
export const parseQuantityCell = (value: unknown): { quantity: number | null; unit?: string } => {
  if (typeof value === 'number') return { quantity: Number.isFinite(value) && value >= 0 ? value : null };
  const text = String(value ?? '').trim();
  if (!text) return { quantity: null };
  const m = text.match(/^(\d+(?:\.\d+)?)\s*([a-zA-Z]*)$/);
  if (!m) return { quantity: null };
  if (!m[2]) return { quantity: Number(m[1]) };
  const unit = UNIT_WORDS[m[2].toLowerCase()];
  return unit ? { quantity: Number(m[1]), unit } : { quantity: null };
};

/** One line of a count: a sheet row or a row of the on-screen bulk count. */
export interface CountRow {
  name: string;
  quantity: number | null;
  neutral: number;
  bad: number;
  /** Good as written on the sheet, kept only to catch rows whose numbers do not add up. */
  statedGood?: number | null;
  /** What the QUANTITY cell said when it could not be read as a number. */
  quantityText?: string;
  unit?: string;
  category?: string;
  /** Only when the sheet has a Location column: the store this line belongs to. */
  location?: string;
  price?: number | null;
  description?: string;
  skip?: boolean;
}

/** Returns a plain-worded problem with one row, or null when it can be saved. */
export const validateCountRow = (r: CountRow): string | null => {
  if (!r.name.trim()) return 'Give the item a name.';
  if (r.quantity === null || !Number.isFinite(r.quantity)) {
    return r.quantityText ? `Quantity says "${r.quantityText}" — type a number or skip the row.` : 'Quantity is empty — type a number or skip the row.';
  }
  if (r.quantity < 0 || r.neutral < 0 || r.bad < 0 || !Number.isFinite(r.neutral) || !Number.isFinite(r.bad)) return 'Numbers cannot be negative.';
  if ((r.statedGood ?? 0) + r.neutral + r.bad > r.quantity) return 'Good, Neutral and Bad add up to more than the quantity.';
  return null;
};

export type CountStatus = 'new' | 'changed' | 'unchanged' | 'held' | 'skipped';
export const COUNT_STATUS_LABELS: Record<CountStatus, string> = {
  new: 'New item', changed: 'Will change', unchanged: 'No change', held: 'Needs a decision', skipped: 'Skipped',
};
export interface CountLine { row: CountRow; status: CountStatus; problem?: string; itemId?: string }

/**
 * Compares a count against what one location holds. Rows with a problem, or listed twice,
 * are held for staff; an item that is not in the count at all is never touched.
 */
export const diffCount = (rows: CountRow[], items: InventoryItem[], stock: InventoryStockRow[], locationId: string | null): CountLine[] => {
  const byName = new Map(items.filter(i => i.is_active).map(i => [normalizeItemName(i.name), i]));
  const seen = new Map<string, number>();
  rows.forEach(r => { if (!r.skip) { const k = normalizeItemName(r.name); seen.set(k, (seen.get(k) || 0) + 1); } });
  return rows.map(row => {
    if (row.skip) return { row, status: 'skipped' as const };
    const key = normalizeItemName(row.name);
    const item = byName.get(key);
    const problem = validateCountRow(row) ?? ((seen.get(key) || 0) > 1 ? 'Listed more than once on this sheet — rename or skip one.' : null);
    if (problem) return { row, status: 'held' as const, problem, itemId: item?.id };
    if (!item) return { row, status: 'new' as const };
    const held = locationId ? stock.find(s => s.item_id === item.id && s.location_id === locationId) : undefined;
    const same = !!held && Number(held.quantity) === row.quantity && (Number(held.qty_neutral) || 0) === row.neutral && (Number(held.qty_bad) || 0) === row.bad;
    return { row, status: same ? 'unchanged' as const : 'changed' as const, itemId: item.id };
  });
};

/** True when every row is either saveable or skipped. */
export const countIsReady = (lines: CountLine[]): boolean => lines.every(l => l.status !== 'held');

/** The rows sent to inventory_bulk_count: everything that is not held or skipped. */
export const countPayload = (lines: CountLine[]) => lines
  .filter(l => l.status !== 'held' && l.status !== 'skipped')
  .map(({ row, itemId }) => ({
    item_id: itemId ?? null, name: row.name.trim(), quantity: row.quantity, neutral: row.neutral, bad: row.bad,
    unit: row.unit ?? null, category: row.category?.trim() || null, price: row.price ?? null, description: row.description?.trim() || null,
  }));

/** Validates a condition change: Neutral and Bad cannot exceed what is held. */
export const validateCondition = (quantity: number, neutral: number, bad: number): string | null => {
  if (![neutral, bad].every(n => Number.isFinite(n) && n >= 0)) return 'Enter numbers of zero or more.';
  if (neutral + bad > quantity) return `Neutral and Bad cannot add up to more than the ${quantity} held.`;
  return null;
};

/** How many units of one condition a location holds. */
export const availableIn = (c: ConditionCounts, condition: InventoryCondition): number => c[condition];

export const countSummary = (lines: CountLine[]) => {
  const n = (status: CountStatus) => lines.filter(l => l.status === status).length;
  return { new: n('new'), changed: n('changed'), unchanged: n('unchanged'), held: n('held'), skipped: n('skipped') };
};
