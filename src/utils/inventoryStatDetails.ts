/**
 * The records behind each figure at the top of the Inventory page, and behind the check-out lists.
 * Pure: the screen, the downloads and the tests all read the same rows, so a figure always equals
 * the total of what its panel lists.
 */
import {
  STOCK_STATUS_LABELS, conditionAt, isLoss, itemStatus, itemTotal, lossQuantity, quantityAt, stockStatus,
  type InventoryItem, type InventoryLocation, type InventoryStockRow, type InventoryTransaction, type OpenCheckout,
} from './inventory';

export type StatKey = 'value' | 'low' | 'items' | 'losses';
export type Cell = string | number;
export interface DetailSection { title: string; columns: string[]; rows: Cell[][]; totalRow?: Cell[]; empty: string }
export interface InventoryDetail {
  key: string; title: string; description: string;
  /** The figure itself: an amount in KES when `money`, otherwise a count. */
  value: number; money: boolean;
  sections: DetailSection[];
}

export interface StatContext {
  /** Active items only. */
  items: InventoryItem[];
  /** Every item, retired ones included, to name old movements. */
  allItems: InventoryItem[];
  stock: InventoryStockRow[];
  locations: InventoryLocation[];
  locationId: string | null;
  /** This month's check-outs and returns. */
  monthMoves: InventoryTransaction[];
}

const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { timeZone: 'Africa/Nairobi', day: 'numeric', month: 'short', year: 'numeric' });
const blanks = (n: number): Cell[] => Array.from({ length: n }, () => '');

export const inventoryStatDetail = (key: StatKey, c: StatContext): InventoryDetail => {
  const locationName = (id: string) => c.locations.find(l => l.id === id)?.name ?? '—';
  const scope = c.locationId ? locationName(c.locationId) : 'all locations';
  const held = (i: InventoryItem) => (c.locationId ? quantityAt(c.stock, i.id, c.locationId) : itemTotal(c.stock, i.id));

  if (key === 'value') {
    const priced = c.items.filter(i => Number(i.avg_cost) > 0 && held(i) > 0)
      .map(i => [i.name, i.category, held(i), i.unit, Number(i.avg_cost), held(i) * Number(i.avg_cost)] as Cell[]);
    const value = priced.reduce((n, r) => n + Number(r[5]), 0);
    const unpriced = c.items.filter(i => !(Number(i.avg_cost) > 0) && held(i) > 0).map(i => [i.name, i.category, held(i), i.unit] as Cell[]);
    return {
      key, title: 'Stock value', money: true, value,
      description: `Quantity held at ${scope} multiplied by the recorded price per unit. Items without a price add nothing.`,
      sections: [
        { title: 'Priced items', columns: ['Item', 'Category', 'Quantity', 'Unit', 'Unit price (KES)', 'Total (KES)'], rows: priced, totalRow: ['Total', '', '', '', '', value], empty: 'No item in stock has a price yet.' },
        { title: 'In stock without a price', columns: ['Item', 'Category', 'Quantity', 'Unit'], rows: unpriced, empty: 'Every item in stock has a price.' },
      ],
    };
  }

  if (key === 'low') {
    const flagged = c.items.filter(i => itemStatus(i, c.stock, c.locationId) !== 'in');
    const rows: Cell[][] = [];
    for (const i of flagged) {
      const records = c.stock.filter(s => s.item_id === i.id && (!c.locationId || s.location_id === c.locationId));
      const short = records.filter(s => stockStatus(s.quantity, i.reorder_level) !== 'in');
      if (short.length === 0) rows.push([i.name, i.category, c.locationId ? locationName(c.locationId) : 'No stock recorded', 0, i.unit, Number(i.reorder_level) || 0, STOCK_STATUS_LABELS.out]);
      for (const s of short) rows.push([i.name, i.category, locationName(s.location_id), Number(s.quantity) || 0, i.unit, Number(i.reorder_level) || 0, STOCK_STATUS_LABELS[stockStatus(s.quantity, i.reorder_level)]]);
    }
    return {
      key, title: 'Low or out', money: false, value: flagged.length,
      description: `Items at or below their warning level, or with none left, at ${scope}. An item short at two locations is listed once per location and counted once.`,
      sections: [{ title: 'Low or out of stock', columns: ['Item', 'Category', 'Location', 'Quantity', 'Unit', 'Warn below', 'Status'], rows, empty: 'Nothing is low or out of stock.' }],
    };
  }

  if (key === 'items') {
    const rows = c.items.map(i => {
      const k = conditionAt(c.stock, i.id, c.locationId);
      return [i.name, i.category, i.unit, k.quantity, k.good, k.neutral, k.bad, i.description || ''] as Cell[];
    });
    return {
      key, title: 'Items tracked', money: false, value: rows.length,
      description: `Every item on the register, with what is held at ${scope}.`,
      sections: [{ title: 'Items tracked', columns: ['Item', 'Category', 'Unit', 'Quantity', 'Good', 'Neutral', 'Bad', 'Remarks'], rows, empty: 'No items yet.' }],
    };
  }

  const byId = new Map(c.allItems.map(i => [i.id, i]));
  const rows = c.monthMoves
    .filter(t => lossQuantity(t) > 0 && (!c.locationId || t.location_id === c.locationId))
    .map(t => {
      const item = byId.get(t.item_id), q = lossQuantity(t);
      const kind = t.kind === 'return' ? 'Damaged on return' : t.reason === 'Lost' ? 'Lost' : 'Damaged / worn out';
      return [day(t.created_at), item?.name ?? 'Removed item', locationName(t.location_id), kind, q, item?.unit ?? '',
        q * (Number(item?.avg_cost) || 0), t.assigned_to || '', t.logged_by_name || '',
        [t.kind === 'return' ? t.reason : null, t.note].filter(Boolean).join(' · ')] as Cell[];
    });
  const value = rows.reduce((n, r) => n + Number(r[6]), 0);
  return {
    key, title: 'Lost / damaged this month', money: true, value,
    description: `Check-outs written off as lost or damaged, and items that came back damaged, this month at ${scope}. Value uses the recorded price per unit.`,
    sections: [{
      title: 'Lost or damaged this month', columns: ['Date', 'Item', 'Location', 'What happened', 'Quantity', 'Unit', 'Value (KES)', 'Assigned to', 'Logged by', 'Reason / note'],
      rows, totalRow: ['Total', '', '', '', '', '', value, '', '', ''], empty: 'Nothing was lost or damaged this month.',
    }],
  };
};

/** Who still holds what: check-outs with something expected back. */
export const outstandingDetail = (open: OpenCheckout[], allItems: InventoryItem[], locations: InventoryLocation[], scope: string): InventoryDetail => {
  const byId = new Map(allItems.map(i => [i.id, i]));
  const rows = open.map(o => {
    const item = byId.get(o.checkout.item_id);
    return [day(o.checkout.created_at), item?.name ?? 'Removed item', locations.find(l => l.id === o.checkout.location_id)?.name ?? '—',
      o.checkout.assigned_to || '', o.checkout.reason || '', o.quantity, o.returnedGood, o.returnedBad, o.usedUp, o.outstanding, item?.unit ?? '',
      o.checkout.logged_by_name || ''] as Cell[];
  });
  return {
    key: 'outstanding', title: 'Checked out and still expected back', money: false, value: rows.length,
    description: `Items checked out from ${scope} that have not all come back yet, with the person they were given to.`,
    sections: [{
      title: 'Outstanding check-outs', empty: 'Everything checked out has been accounted for.',
      columns: ['Date out', 'Item', 'Location', 'Assigned to', 'Reason', 'Checked out', 'Returned good', 'Returned bad', 'Used up', 'Still expected', 'Unit', 'Logged by'], rows,
    }],
  };
};

/** Damage on record against the person the items were given to. */
export const damageDetail = (moves: InventoryTransaction[], allItems: InventoryItem[], locations: InventoryLocation[], locationId: string | null, scope: string): InventoryDetail => {
  const byId = new Map(allItems.map(i => [i.id, i]));
  const damaged = moves.filter(t => (!locationId || t.location_id === locationId) && t.assigned_to
    && ((t.kind === 'return' && Number(t.returned_bad) > 0) || isLoss(t)));
  const rows = damaged.map(t => {
    const item = byId.get(t.item_id), q = lossQuantity(t);
    return [t.assigned_to || '', day(t.created_at), item?.name ?? 'Removed item', locations.find(l => l.id === t.location_id)?.name ?? '—',
      t.kind === 'return' ? 'Damaged on return' : t.reason || '', q, item?.unit ?? '', q * (Number(item?.avg_cost) || 0),
      [t.kind === 'return' ? t.reason : null, t.note].filter(Boolean).join(' · ')] as Cell[];
  }).sort((a, b) => String(a[0]).localeCompare(String(b[0])));
  const people = new Map<string, { records: number; value: number }>();
  rows.forEach(r => { const p = people.get(String(r[0])) ?? { records: 0, value: 0 }; p.records += 1; p.value += Number(r[7]); people.set(String(r[0]), p); });
  const value = rows.reduce((n, r) => n + Number(r[7]), 0);
  return {
    key: 'damage', title: 'Damage and loss by person', money: true, value,
    description: `Items that came back damaged, or were written off, at ${scope}, against the person they were assigned to.`,
    sections: [
      { title: 'By person', columns: ['Assigned to', 'Records', 'Value (KES)'], rows: [...people].map(([name, p]) => [name, p.records, p.value]), totalRow: ['Total', rows.length, value], empty: 'No damage or loss is recorded against anyone.' },
      { title: 'Records', columns: ['Assigned to', 'Date', 'Item', 'Location', 'What happened', 'Quantity', 'Unit', 'Value (KES)', 'Reason / note'], rows, totalRow: ['Total', ...blanks(6), value, ''], empty: 'No damage or loss is recorded against anyone.' },
    ],
  };
};
