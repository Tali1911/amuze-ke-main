import { describe, expect, test } from 'bun:test';
import { inventoryLocationReports, inventoryReportRows, inventoryReportSummary } from '../../src/utils/inventoryReport';
import type { InventoryItem, InventoryStockRow } from '../../src/utils/inventory';

const items: InventoryItem[] = [
  { id: 'h', name: 'Helmets', category: 'Activity equipment', unit: 'pcs', reorder_level: 5, avg_cost: 1500, supplier: null, is_active: true },
  { id: 'c', name: 'Crayons', category: 'Art & craft', unit: 'packs', reorder_level: 0, avg_cost: 0, supplier: null, is_active: true },
];
const stock: InventoryStockRow[] = [
  { item_id: 'h', location_id: 'k', quantity: 24, qty_neutral: 0, qty_bad: 9 },
  { item_id: 'h', location_id: 'n', quantity: 4, qty_neutral: 1, qty_bad: 0 },
  { item_id: 'c', location_id: 'k', quantity: 2 },
];

describe('Inventory report totals', () => {
  test('a location report values exactly its listed rows and their conditions', () => {
    const rows = inventoryReportRows(items, stock, 'k');
    expect(rows[0]).toMatchObject({ quantity: 24, good: 15, neutral: 0, bad: 9, value: 36000 });
    expect(inventoryReportSummary(rows).value).toBe(36000);
  });
  test('all locations are counted once, using only the filtered items', () => {
    const summary = inventoryReportSummary(inventoryReportRows([items[0]], stock, null));
    expect(summary).toMatchObject({ items: 1, value: 42000, needsAttention: 1, lowOrOut: 1 });
  });
  test('quantities are grouped by unit rather than adding packs to pieces', () => {
    const summary = inventoryReportSummary(inventoryReportRows(items, stock, null));
    expect(summary.units).toEqual([
      { unit: 'pcs', quantity: 28, good: 18, neutral: 1, bad: 9 },
      { unit: 'packs', quantity: 2, good: 2, neutral: 0, bad: 0 },
    ]);
    expect(summary.unpriced).toBe(1);
  });
  test('location breakdowns exclude never-stocked pairs and retain recorded zero stock', () => {
    const sections = inventoryLocationReports(items, [...stock, { item_id: 'c', location_id: 'n', quantity: 0 }], [
      { id: 'k', name: 'Karura', is_active: true }, { id: 'n', name: 'Ngong', is_active: true }, { id: 'm', name: 'Main store', is_active: true },
    ]);
    expect(sections.map(section => section.location.id)).toEqual(['k', 'n']);
    expect(sections[1].rows.map(row => row.quantity)).toEqual([4, 0]);
    expect(sections.reduce((sum, section) => sum + inventoryReportSummary(section.rows).value, 0)).toBe(42000);
  });
});