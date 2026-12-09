import { conditionAt, itemStatus, type InventoryItem, type InventoryLocation, type InventoryStockRow } from './inventory';

export function inventoryReportRows(items: InventoryItem[], stock: InventoryStockRow[], locationId: string | null) {
  return items.map(item => {
    const counts = conditionAt(stock, item.id, locationId);
    return { ...counts, item, status: itemStatus(item, stock, locationId), value: counts.quantity * (Number(item.avg_cost) || 0) };
  });
}

export type InventoryReportRow = ReturnType<typeof inventoryReportRows>[number];

export function inventoryReportSummary(rows: InventoryReportRow[]) {
  const units = new Map<string, { quantity: number; good: number; neutral: number; bad: number }>();
  for (const row of rows) {
    const current = units.get(row.item.unit) ?? { quantity: 0, good: 0, neutral: 0, bad: 0 };
    for (const key of ['quantity', 'good', 'neutral', 'bad'] as const) current[key] += row[key];
    units.set(row.item.unit, current);
  }
  return {
    items: rows.length,
    value: rows.reduce((sum, row) => sum + row.value, 0),
    lowOrOut: rows.filter(row => row.status !== 'in').length,
    needsAttention: rows.filter(row => row.bad > 0).length,
    unpriced: rows.filter(row => row.quantity > 0 && !Number(row.item.avg_cost)).length,
    units: [...units].map(([unit, counts]) => ({ unit, ...counts })),
  };
}

export function inventoryLocationReports(items: InventoryItem[], stock: InventoryStockRow[], locations: InventoryLocation[]) {
  return locations.map(location => ({
    location,
    rows: inventoryReportRows(items.filter(item => stock.some(row => row.item_id === item.id && row.location_id === location.id)), stock, location.id),
  })).filter(section => section.rows.length > 0);
}