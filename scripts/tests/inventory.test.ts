import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import {
  inventoryErrorMessage, isLoss, itemStatus, itemTotal, nextAverageCost, quantityAt, stockStatus,
  stockTakeDifference, stockValue, validateMove, validateTransfer,
  type InventoryItem, type InventoryStockRow,
} from "../../src/utils/inventory";

const arrows: InventoryItem = { id: "a", name: "Archery arrows", category: "Activity equipment", unit: "pcs", reorder_level: 10, avg_cost: 200, supplier: null, is_active: true };
const stock: InventoryStockRow[] = [
  { item_id: "a", location_id: "karura", quantity: 40 },
  { item_id: "a", location_id: "ngong", quantity: 8 },
];

describe("Stock never goes below zero", () => {
  test("a check out larger than the location holds is refused", () => {
    expect(validateMove({ kind: "out", itemId: "a", locationId: "ngong", quantity: 9, reason: "Lost", assignedTo: "Mary", available: 8 })).toContain("Only 8");
    expect(validateMove({ kind: "out", itemId: "a", locationId: "ngong", quantity: 8, reason: "Lost", assignedTo: "Mary", available: 8 })).toBeNull();
  });
  test("a transfer larger than the sending location holds is refused", () => {
    expect(validateTransfer({ itemId: "a", fromId: "ngong", toId: "karura", quantity: 9, available: 8 })).toContain("Only 8");
  });
  test("a check out needs a reason and a quantity above zero", () => {
    expect(validateMove({ kind: "out", itemId: "a", locationId: "karura", quantity: 1, available: 40 })).toContain("reason");
    expect(validateMove({ kind: "in", itemId: "a", locationId: "karura", quantity: 0, available: 40 })).toContain("above zero");
  });
});

describe("Transfers", () => {
  test("need two different locations", () => {
    expect(validateTransfer({ itemId: "a", fromId: "karura", toId: "karura", quantity: 1, available: 40 })).toBe("Choose two different locations.");
    expect(validateTransfer({ itemId: "a", fromId: "karura", toId: "ngong", quantity: 5, available: 40 })).toBeNull();
  });
});

describe("Low stock is checked per location", () => {
  test("each location has its own status", () => {
    expect(itemStatus(arrows, stock, "karura")).toBe("in");
    expect(itemStatus(arrows, stock, "ngong")).toBe("low");
    expect(itemStatus(arrows, stock, "main")).toBe("out");
  });
  test("across all locations the worst store that held the item wins", () => {
    expect(itemStatus(arrows, stock, null)).toBe("low");
    expect(itemStatus(arrows, [...stock, { item_id: "a", location_id: "main", quantity: 0 }], null)).toBe("out");
    expect(itemStatus(arrows, [], null)).toBe("out");
  });
  test("at the warning level counts as low", () => {
    expect(stockStatus(10, 10)).toBe("low");
    expect(stockStatus(11, 10)).toBe("in");
    expect(stockStatus(0, 0)).toBe("out");
  });
});

describe("Quantities and value", () => {
  test("totals add every location", () => {
    expect(itemTotal(stock, "a")).toBe(48);
    expect(quantityAt(stock, "a", "ngong")).toBe(8);
    expect(stockValue([arrows], stock, null)).toBe(9600);
    expect(stockValue([arrows], stock, "ngong")).toBe(1600);
  });
  test("check in updates the average cost by weight", () => {
    expect(nextAverageCost(48, 200, 12, 300)).toBe(220);
    expect(nextAverageCost(0, 0, 10, 150)).toBe(150);
  });
  test("a stock take records counted minus held", () => {
    expect(stockTakeDifference(40, 37)).toBe(-3);
    expect(stockTakeDifference(8, 10)).toBe(2);
    expect(validateMove({ kind: "adjust", itemId: "a", locationId: "karura", quantity: 37, available: 40 })).toContain("note");
    expect(validateMove({ kind: "adjust", itemId: "a", locationId: "karura", quantity: 0, note: "All used", available: 40 })).toBeNull();
  });
  test("only lost and damaged check-outs count as losses", () => {
    expect(isLoss({ kind: "out", reason: "Lost" })).toBe(true);
    expect(isLoss({ kind: "out", reason: "Party or event" })).toBe(false);
    expect(isLoss({ kind: "transfer_out", reason: "Lost" })).toBe(false);
  });
  test("database refusals read plainly", () => {
    expect(inventoryErrorMessage("INVENTORY_INSUFFICIENT: only 8 pcs at this location")).toContain("only 8 pcs");
    expect(inventoryErrorMessage("INVENTORY_NOT_EMPTY: x")).toContain("still stock left");
  });
});

describe("Database safeguards", () => {
  const sql = readFileSync("supabase/legacy-sql/20261209_inventory.sql", "utf8");
  test("quantities cannot be negative and are not writable from the browser", () => {
    expect(sql).toContain("quantity numeric NOT NULL DEFAULT 0 CHECK (quantity >= 0)");
    expect(sql).toContain("GRANT SELECT ON public.inventory_stock TO authenticated");
    expect(sql).toContain("GRANT SELECT ON public.inventory_transactions TO authenticated");
    expect(sql).not.toMatch(/GRANT[^;]*(INSERT|UPDATE|DELETE)[^;]*inventory_(stock|transactions) TO authenticated/);
  });
  test("functions check staff, lock rows and refuse shortfalls and same-location transfers", () => {
    expect(sql.match(/is_approved_staff\(auth\.uid\(\)\)/g)!.length).toBeGreaterThanOrEqual(6);
    expect(sql).toContain("FOR UPDATE");
    expect(sql).toContain("INVENTORY_INSUFFICIENT");
    expect(sql).toContain("INVENTORY_SAME_LOCATION");
    expect(sql).toContain("INVENTORY_NOT_EMPTY");
  });
  test("every table has grants and row-level security", () => {
    for (const t of ["inventory_locations", "inventory_items", "inventory_stock", "inventory_transactions"]) {
      expect(sql).toContain(`ON public.${t} TO service_role`);
      expect(sql).toContain(`ALTER TABLE public.${t} ENABLE ROW LEVEL SECURITY`);
    }
  });
});

// ---- Condition and bulk updates, using the awkward rows from the stock workbook staff keep ----
import * as XLSX from "xlsx";
import {
  conditionAt, conditionSplit, countIsReady, countPayload, diffCount, normalizeItemName, parseQuantityCell,
  validateCondition, validateCountRow, type CountRow,
} from "../../src/utils/inventory";
import { buildInventoryWorkbook, parseInventoryRows, parseInventoryWorkbook } from "../../src/utils/inventorySheet";

const HEAD = [["ITEM(S)", "QUANTITY", "CONDITION", null, null, "PRICE PER UNIT", "TOTAL AMOUNT", "DESCRIPTION", "DATE UPDATED"],
  [null, null, "        GOOD", "    NEUTRAL", "            BAD", null, null, null, null]];
const sheet = (...rows: unknown[][]) => parseInventoryRows([...HEAD, ...rows]).rows;

describe("Condition: Good, Neutral and Bad always add up to the quantity", () => {
  test("whatever is not marked Neutral or Bad counts as Good (Helmets 24 with 9 Bad)", () => {
    expect(conditionSplit(24, null, null, 9)).toEqual({ good: 15, neutral: 0, bad: 9 });
    expect(conditionSplit(5, 3, null, 2)).toEqual({ good: 3, neutral: 0, bad: 2 });
    expect(conditionSplit(30, null, null, null)).toEqual({ good: 30, neutral: 0, bad: 0 });
  });
  test("numbers larger than the quantity are refused (Dodgeballs 5 with 4 Good and 5 Bad)", () => {
    expect(conditionSplit(5, 4, null, 5)).toBeNull();
    const [row] = sheet(["Dodgeballs", 5, 4, null, 5]);
    expect(validateCountRow(row)).toContain("more than the quantity");
    expect(validateCountRow({ ...row, bad: 1, statedGood: null })).toBeNull();
  });
  test("a condition change cannot exceed what is held", () => {
    expect(validateCondition(24, 0, 9)).toBeNull();
    expect(validateCondition(24, 20, 9)).toContain("24");
  });
  test("totals across locations add each location's split", () => {
    const s = [{ item_id: "a", location_id: "x", quantity: 24, qty_bad: 9 }, { item_id: "a", location_id: "y", quantity: 6, qty_neutral: 1 }];
    expect(conditionAt(s, "a", null)).toMatchObject({ quantity: 30, good: 20, neutral: 1, bad: 9 });
    expect(conditionAt(s, "a", "x")).toMatchObject({ quantity: 24, good: 15, bad: 9 });
  });
});

describe("Reading the stock sheet", () => {
  test("quantity cells: numbers, '2 PACKS', and words that need a decision", () => {
    expect(parseQuantityCell(24)).toEqual({ quantity: 24 });
    expect(parseQuantityCell("2 PACKS")).toEqual({ quantity: 2, unit: "packs" });
    expect(parseQuantityCell("AVAILABLE").quantity).toBeNull();
    expect(parseQuantityCell(null).quantity).toBeNull();
  });
  test("rows without a usable quantity are held, not guessed", () => {
    const rows = sheet(["ROCKS", "AVAILABLE"], ["BEADS", null], ["CRAYONS", "2 PACKS"]);
    expect(validateCountRow(rows[0])).toContain("AVAILABLE");
    expect(validateCountRow(rows[1])).toContain("empty");
    expect(validateCountRow(rows[2])).toBeNull();
    expect(rows[2]).toMatchObject({ quantity: 2, unit: "packs" });
  });
  test("the same item on different sheets is one item", () => {
    expect(normalizeItemName("FIRST AID KIT")).toBe(normalizeItemName("First aid kits"));
    expect(normalizeItemName("Jerrycans ")).toBe(normalizeItemName("jerry can"));
    expect(normalizeItemName("Tents")).not.toBe(normalizeItemName("Tent pegs"));
  });
  test("a downloaded workbook reads back to the same numbers, one sheet per location", () => {
    const items = [{ ...arrows, description: "Carbon" }];
    const s = [{ item_id: "a", location_id: "g", quantity: 24, qty_neutral: 3, qty_bad: 9, last_counted_at: "2026-12-01T08:00:00Z" }];
    const wb = buildInventoryWorkbook([{ id: "g", name: "Gachie", is_active: true }, { id: "n", name: "Ngong Sanctuary", is_active: true }], items, s);
    const back = parseInventoryWorkbook(XLSX.write(wb, { type: "array", bookType: "xlsx" }));
    expect(back.map(b => b.name)).toEqual(["Gachie", "Ngong Sanctuary"]);
    expect(back[0].rows).toEqual([expect.objectContaining({ name: "Archery arrows", quantity: 24, neutral: 3, bad: 9, price: 200, description: "Carbon" })]);
    expect(back[1].rows).toEqual([]);
    expect(wb.Sheets.Gachie["!merges"]).toEqual([{ s: { r: 0, c: 2 }, e: { r: 0, c: 4 } }]);
  });
});

describe("Bulk updates", () => {
  const held = [{ item_id: "a", location_id: "g", quantity: 40, qty_neutral: 0, qty_bad: 0 }];
  const row = (name: string, quantity: number | null, extra: Partial<CountRow> = {}): CountRow => ({ name, quantity, neutral: 0, bad: 0, ...extra });
  test("rows are sorted into new, changed and unchanged", () => {
    const lines = diffCount([row("ARCHERY ARROW", 40), row("Tents", 2)], [arrows], held, "g");
    expect(lines.map(l => l.status)).toEqual(["unchanged", "new"]);
    expect(diffCount([row("Archery arrows", 38, { bad: 2 })], [arrows], held, "g")[0]).toMatchObject({ status: "changed", itemId: "a" });
    expect(diffCount([row("Archery arrows", 40)], [arrows], held, "other")[0].status).toBe("changed");
  });
  test("an item listed twice on one sheet is held until one is renamed or skipped", () => {
    const twice = [row("Tents", 7), row("TENTS", 2)];
    expect(diffCount(twice, [], [], null).map(l => l.status)).toEqual(["held", "held"]);
    expect(countIsReady(diffCount(twice, [], [], null))).toBe(false);
    expect(diffCount([twice[0], { ...twice[1], skip: true }], [], [], null).map(l => l.status)).toEqual(["new", "skipped"]);
  });
  test("held and skipped rows are never sent, and an empty price is left alone", () => {
    const lines = diffCount([row("Tents", 2), row("ROCKS", null, { quantityText: "AVAILABLE" }), row("Beads", 1, { skip: true })], [], [], null);
    expect(countPayload(lines)).toEqual([{ item_id: null, name: "Tents", quantity: 2, neutral: 0, bad: 0, unit: null, category: null, price: null, description: null }]);
  });
});

describe("Condition and bulk-count safeguards in the database", () => {
  const sql = readFileSync("supabase/legacy-sql/20261210_inventory_conditions.sql", "utf8");
  test("Neutral and Bad can never exceed the quantity", () => {
    expect(sql).toContain("qty_neutral + qty_bad <= quantity");
  });
  test("a bulk count is staff-only, refuses duplicates and writes history", () => {
    const fn = sql.slice(sql.indexOf("FUNCTION public.inventory_bulk_count"));
    expect(fn).toContain("is_approved_staff(auth.uid())");
    expect(fn).toContain("INVENTORY_DUPLICATE_ROW");
    expect(fn).toContain("INSERT INTO public.inventory_transactions");
    expect(fn).toContain("REVOKE ALL ON FUNCTION public.inventory_bulk_count");
  });
  test("name matching is the same in the database and the screen", () => {
    expect(sql).toContain("regexp_replace(regexp_replace(lower(coalesce(p_name, '')), '[^a-z0-9]+', '', 'g'), 's$', '')");
  });
});
