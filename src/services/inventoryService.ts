import type { SupabaseClient } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';
import type {
  InventoryCondition, InventoryItem, InventoryLocation, InventoryMoveKind, InventoryStockRow, InventoryTransaction,
} from '@/utils/inventory';

// The inventory tables are not in the generated types yet.
const db = supabase as unknown as SupabaseClient;
const PAGE = 1000;

/** Loads every row of a query in pages and throws on any failure, so totals are never partial. */
type PagedQuery = { range(from: number, to: number): PromiseLike<{ data: unknown[] | null; error: { message: string } | null }> };
async function loadAll<T>(build: () => PagedQuery): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await build().range(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    rows.push(...((data || []) as T[]));
    if (!data || data.length < PAGE) return rows;
  }
}

export const INVENTORY_HISTORY_LIMIT = 500;

export interface BulkCountRow {
  item_id: string | null; name: string; quantity: number | null; neutral: number; bad: number;
  unit: string | null; price: number | null; description: string | null;
}
export interface BulkCountResult { created: number; changed: number; unchanged: number }

export interface InventoryData {
  locations: InventoryLocation[];
  items: InventoryItem[];
  stock: InventoryStockRow[];
  history: InventoryTransaction[];
  monthLosses: InventoryTransaction[];
}

export const inventoryService = {
  async load(): Promise<InventoryData> {
    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
    const [locations, items, stock, history, monthLosses] = await Promise.all([
      loadAll<InventoryLocation>(() => db.from('inventory_locations').select('id,name,is_active').order('name')),
      loadAll<InventoryItem>(() => db.from('inventory_items').select('*').order('name').order('id')),
      loadAll<InventoryStockRow>(() => db.from('inventory_stock').select('*').order('item_id').order('location_id')),
      db.from('inventory_transactions').select('*').order('created_at', { ascending: false }).limit(INVENTORY_HISTORY_LIMIT)
        .then(({ data, error }) => { if (error) throw new Error(error.message); return (data || []) as InventoryTransaction[]; }),
      loadAll<InventoryTransaction>(() => db.from('inventory_transactions').select('*').eq('kind', 'out')
        .gte('created_at', monthStart).order('created_at').order('id')),
    ]);
    return { locations, items, stock, history, monthLosses };
  },

  async saveItem(item: Partial<InventoryItem> & { name: string }): Promise<void> {
    const values = {
      name: item.name.trim(), category: item.category, unit: item.unit,
      reorder_level: Number(item.reorder_level) || 0, supplier: item.supplier?.trim() || null,
      description: item.description?.trim() || null,
    };
    const { error } = item.id
      ? await db.from('inventory_items').update({ ...values, updated_at: new Date().toISOString() }).eq('id', item.id)
      : await db.from('inventory_items').insert(values);
    if (error) throw new Error(error.message);
  },

  async retireItem(id: string): Promise<void> {
    const { error } = await db.from('inventory_items').update({ is_active: false }).eq('id', id);
    if (error) throw new Error(error.message);
  },

  async saveLocation(loc: { id?: string; name: string }): Promise<void> {
    const { error } = loc.id
      ? await db.from('inventory_locations').update({ name: loc.name.trim() }).eq('id', loc.id)
      : await db.from('inventory_locations').insert({ name: loc.name.trim() });
    if (error) throw new Error(error.code === '23505' ? 'A location with that name already exists.' : error.message);
  },

  /** Adds a location and returns its id, for sheets that name a store not listed yet. */
  async createLocation(name: string): Promise<string> {
    const { data, error } = await db.from('inventory_locations').insert({ name: name.trim() }).select('id').single();
    if (error) throw new Error(error.code === '23505' ? 'A location with that name already exists.' : error.message);
    return (data as { id: string }).id;
  },

  async setLocationActive(id: string, active: boolean): Promise<void> {
    const { error } = await db.from('inventory_locations').update({ is_active: active }).eq('id', id);
    if (error) throw new Error(error.message);
  },

  async move(m: {
    itemId: string; locationId: string; kind: InventoryMoveKind; quantity: number;
    reason?: string; unitCost?: number | null; supplier?: string; reference?: string; note?: string; name?: string;
  }): Promise<void> {
    const { error } = await db.rpc('inventory_move', {
      p_item: m.itemId, p_location: m.locationId, p_kind: m.kind, p_quantity: m.quantity,
      p_reason: m.reason || null, p_unit_cost: m.unitCost ?? null, p_supplier: m.supplier || null,
      p_reference: m.reference || null, p_note: m.note || null, p_name: m.name || null,
    });
    if (error) throw new Error(error.message);
  },

  async transfer(t: { itemId: string; fromId: string; toId: string; quantity: number; condition?: InventoryCondition; note?: string; name?: string }): Promise<void> {
    const { error } = await db.rpc('inventory_transfer', {
      p_item: t.itemId, p_from: t.fromId, p_to: t.toId, p_quantity: t.quantity,
      p_note: t.note || null, p_name: t.name || null,
      // Sent only when it is not the default, so a plain transfer needs nothing new in the database.
      ...(t.condition && t.condition !== 'good' ? { p_condition: t.condition } : {}),
    });
    if (error) throw new Error(error.message);
  },

  /** Moves units between Good, Neutral and Bad without changing the quantity. */
  async setCondition(c: { itemId: string; locationId: string; neutral: number; bad: number; note?: string; name?: string }): Promise<void> {
    const { error } = await db.rpc('inventory_set_condition', {
      p_item: c.itemId, p_location: c.locationId, p_neutral: c.neutral, p_bad: c.bad,
      p_note: c.note || null, p_name: c.name || null,
    });
    if (error) throw new Error(error.message);
  },

  /** Saves a whole count for one location: all rows are saved together or none are. */
  async bulkCount(b: { locationId: string; rows: BulkCountRow[]; note?: string; name?: string }): Promise<BulkCountResult> {
    const { data, error } = await db.rpc('inventory_bulk_count', {
      p_location: b.locationId, p_rows: b.rows, p_note: b.note || null, p_name: b.name || null,
    });
    if (error) throw new Error(error.message);
    return (data || { created: 0, changed: 0, unchanged: 0 }) as BulkCountResult;
  },
};
