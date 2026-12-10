import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import * as XLSX from "xlsx";
import {
  checkoutLedger, checkoutReason, countPayload, diffCount, outstandingCheckouts, validateMove, validateReturn,
  type InventoryItem, type InventoryStockRow, type InventoryTransaction,
} from "../../src/utils/inventory";
import { buildMasterRegisterWorkbook, isReportSheet, parseInventoryRows, parseInventoryWorkbook, registerLines, registerSummary } from "../../src/utils/inventorySheet";
import { damageDetail, inventoryStatDetail, outstandingDetail } from "../../src/utils/inventoryStatDetails";

const out = { kind: "out" as const, itemId: "h", locationId: "k", quantity: 12, available: 20 };

describe("Checking out", () => {
  test("the person the items are assigned to is required", () => {
    expect(validateMove({ ...out, reason: "Party or event" })).toContain("assigned");
    expect(validateMove({ ...out, reason: "Party or event", assignedTo: "  " })).toContain("assigned");
    expect(validateMove({ ...out, reason: "Party or event", assignedTo: "Mary W." })).toBeNull();
  });
  test('"Other" needs the reason typed, and it is saved with the check-out', () => {
    expect(validateMove({ ...out, reason: "Other", assignedTo: "Mary" })).toContain("Other");
    expect(validateMove({ ...out, reason: "Other", customReason: "School visit", assignedTo: "Mary" })).toBeNull();
    expect(checkoutReason("Other", " School visit ")).toBe("Other: School visit");
    expect(checkoutReason("Team building", "ignored")).toBe("Team building");
  });
  test('"Damaged / worn out" makes the note mandatory', () => {
    expect(validateMove({ ...out, reason: "Damaged / worn out", assignedTo: "Mary" })).toContain("note");
    expect(validateMove({ ...out, reason: "Damaged / worn out", assignedTo: "Mary", note: "Strap torn" })).toBeNull();
  });
});

const move = (m: Partial<InventoryTransaction> & { id: string }): InventoryTransaction => ({
  item_id: "h", location_id: "k", kind: "out", reason: "Party or event", quantity: -12, balance_after: 0, unit_cost: null,
  supplier: null, reference: null, note: null, transfer_id: null, logged_by_name: "Staff", created_at: "2026-12-05T09:00:00Z", ...m,
});
const helmets: InventoryItem = { id: "h", name: "Helmet", category: "Safety & Protective Equipment", unit: "pcs", reorder_level: 5, avg_cost: 500, supplier: null, is_active: true };
const locations = [{ id: "k", name: "Karura Gate F", is_active: true }, { id: "n", name: "Ngong Sanctuary", is_active: true }];

describe("Checking in is a return against a check-out at its location", () => {
  const checkout = move({ id: "c1", assigned_to: "Mary W.", expects_return: true });
  test("12 checked out means 12 expected back", () => {
    const [l] = checkoutLedger([checkout], []);
    expect(l.outstanding).toBe(12);
    expect(validateReturn({ checkoutId: "c1", outstanding: 12, good: 12, bad: 0 })).toBeNull();
    expect(validateReturn({ checkoutId: "c1", outstanding: 12, good: 10, bad: 3, reason: "Cracked" })).toContain("Only 12");
  });
  test("nothing can be checked in without a check-out", () => {
    expect(validateReturn({ checkoutId: "", outstanding: 0, good: 1, bad: 0 })).toContain("check-out");
    expect(outstandingCheckouts(checkoutLedger([checkout], []), "n")).toEqual([]);
    expect(outstandingCheckouts(checkoutLedger([checkout], []), "k")).toHaveLength(1);
  });
  test("items that come back bad need a reason", () => {
    expect(validateReturn({ checkoutId: "c1", outstanding: 12, good: 9, bad: 3 })).toContain("reason");
    expect(validateReturn({ checkoutId: "c1", outstanding: 12, good: 9, bad: 3, reason: "Cracked shells" })).toBeNull();
    expect(validateReturn({ checkoutId: "c1", outstanding: 12, good: 0, bad: 12, reason: "Left in the rain" })).toBeNull();
  });
  const partGood = move({ id: "r1", kind: "return", quantity: 8, checkout_id: "c1", settled_qty: 8, returned_bad: 0, assigned_to: "Mary W." });
  const restBad = move({ id: "r2", kind: "return", quantity: 4, checkout_id: "c1", settled_qty: 4, returned_bad: 3, reason: "Cracked shells", assigned_to: "Mary W." });
  test("a return in parts leaves the rest outstanding until everything is accounted for", () => {
    expect(checkoutLedger([checkout], [partGood])[0]).toMatchObject({ outstanding: 4, returnedGood: 8, returnedBad: 0 });
    expect(checkoutLedger([checkout], [partGood, restBad])[0]).toMatchObject({ outstanding: 0, returnedGood: 9, returnedBad: 3 });
    expect(outstandingCheckouts(checkoutLedger([checkout], [partGood, restBad]), null)).toEqual([]);
  });
  test("written-off check-outs are not expected back, and used-up items can be closed", () => {
    expect(checkoutLedger([move({ id: "c2", reason: "Lost", assigned_to: "Mary W.", expects_return: false })], [])).toEqual([]);
    const closed = move({ id: "x1", kind: "close", quantity: 0, checkout_id: "c1", settled_qty: 12 });
    expect(checkoutLedger([checkout], [closed])[0]).toMatchObject({ outstanding: 0, usedUp: 12 });
  });
  test("damage stays on record against the person the items were given to", () => {
    const d = damageDetail([checkout, partGood, restBad], [helmets], locations, null, "all locations");
    expect(d.sections[0].rows).toEqual([["Mary W.", 1, 1500]]);
    expect(d.sections[1].rows[0]).toEqual(expect.arrayContaining(["Mary W.", "Helmet", "Damaged on return", 3, 1500, "Cracked shells"]));
    expect(d.value).toBe(1500);
  });
  test("the outstanding list names who holds what", () => {
    const d = outstandingDetail(outstandingCheckouts(checkoutLedger([checkout], [partGood]), "k"), [helmets], locations, "Karura Gate F");
    expect(d.sections[0].rows[0]).toEqual(expect.arrayContaining(["Helmet", "Karura Gate F", "Mary W.", 12, 8, 4]));
  });
});

const REGISTER = [
  ["AMUSE KENYA | MASTER EQUIPMENT & MATERIALS INVENTORY"], ["PROCUREMENT & INVENTORY | Updated stock records supplied by user"], [],
  ["No.", "Category", "Item Description", "Quantity Recorded", "Unit", "Damaged Qty", "Unit Price (KSh)", "Remarks"],
  [1, "Safety & Protective Equipment", "Helmet", 29, "pcs", 6, null, "29 recorded; 6 damaged"],
  [4, "Safety & Protective Equipment", "Bike first aid kit", 4, "kits", null, null, null],
  [6, "Safety & Protective Equipment", "Water bottle", 7, "pcs", 1, null, "7 recorded; 1 damaged"],
  [8, "Safety & Protective Equipment", "Tent", 7, "pcs", 7, null, "All 7 bad"],
  [10, "Arts, Crafts & Painting", "Craft glue", 5, "pcs", null, 650, null],
  [66, "Sports & Outdoor Equipment", "Football", 6, "pcs", null, null, "2 good; condition of remaining 4 not specified"],
  [90, "General Equipment & Materials", "Water bottle", 7, "pcs", 1, null, "Repeated entry retained; confirm if separate stock"],
];

describe("Reading the Master Inventory Register", () => {
  const { rows } = parseInventoryRows(REGISTER);
  test("category, unit, damaged quantity, price and remarks are read from their columns", () => {
    expect(rows).toHaveLength(7);
    expect(rows[0]).toMatchObject({ name: "Helmet", category: "Safety & Protective Equipment", quantity: 29, bad: 6, neutral: 0, unit: "pcs", description: "29 recorded; 6 damaged" });
    expect(rows[1]).toMatchObject({ name: "Bike first aid kit", unit: "kits", bad: 0 });
    expect(rows[3]).toMatchObject({ name: "Tent", quantity: 7, bad: 7 });
    expect(rows[4]).toMatchObject({ name: "Craft glue", price: 650 });
    expect(rows[5]).toMatchObject({ name: "Football", quantity: 6, bad: 0 });
  });
  test("an item listed twice is held for staff, never added together", () => {
    const lines = diffCount(rows, [], [], null);
    expect(lines.filter(l => l.status === "held").map(l => l.row.name)).toEqual(["Water bottle", "Water bottle"]);
    expect(countPayload(lines)).toHaveLength(5);
    expect(countPayload(lines)[0]).toMatchObject({ category: "Safety & Protective Equipment", unit: "pcs", bad: 6 });
  });
  test("Summary, Priced Items and Notes are reports and are never imported", () => {
    expect(["Summary", "Priced Items", "Notes", " summary "].every(isReportSheet)).toBe(true);
    expect(isReportSheet("Master Inventory")).toBe(false);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(REGISTER), "Master Inventory");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([["AMUSE KENYA | PRICED ITEMS"], [], ["Item", "Quantity", "Unit Price (KSh)"], ["Craft glue", 5, 650]]), "Priced Items");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([["AMUSE KENYA | INVENTORY SUMMARY"]]), "Summary");
    expect(parseInventoryWorkbook(XLSX.write(wb, { type: "array", bookType: "xlsx" })).map(s => s.name)).toEqual(["Master Inventory"]);
  });
});

const items: InventoryItem[] = [
  helmets,
  { id: "g", name: "Craft glue", category: "Arts, Crafts & Painting", unit: "pcs", reorder_level: 0, avg_cost: 650, supplier: null, is_active: true, description: "PVA" },
  { id: "t", name: "Tent", category: "Safety & Protective Equipment", unit: "pcs", reorder_level: 2, avg_cost: 0, supplier: null, is_active: true },
];
const stock: InventoryStockRow[] = [
  { item_id: "h", location_id: "k", quantity: 29, qty_bad: 6 },
  { item_id: "h", location_id: "n", quantity: 3 },
  { item_id: "g", location_id: "k", quantity: 5 },
  { item_id: "t", location_id: "n", quantity: 7, qty_bad: 7 },
];

describe("Downloading the register", () => {
  test("stock stays per location: a Location column sends each line back to its own store", () => {
    const lines = registerLines(locations, items, stock, null);
    const wb = buildMasterRegisterWorkbook(lines, { scope: "All locations", withLocation: true, date: "2026-12-11" });
    expect(wb.SheetNames).toEqual(["Master Inventory", "Summary", "Priced Items"]);
    const back = parseInventoryWorkbook(XLSX.write(wb, { type: "array", bookType: "xlsx" }));
    expect(back.map(b => b.name)).toEqual(["Karura Gate F", "Ngong Sanctuary"]);
    expect(back[0].rows).toEqual([
      expect.objectContaining({ name: "Helmet", quantity: 29, bad: 6, price: 500, category: "Safety & Protective Equipment" }),
      expect.objectContaining({ name: "Craft glue", quantity: 5, bad: 0, price: 650, description: "PVA" }),
    ]);
    expect(back[1].rows.map(r => [r.name, r.quantity, r.bad])).toEqual([["Helmet", 3, 0], ["Tent", 7, 7]]);
  });
  test("one location downloads in the register's own columns", () => {
    const wb = buildMasterRegisterWorkbook(registerLines(locations, items, stock, "k"), { scope: "Karura Gate F", withLocation: false, date: "2026-12-11" });
    const cells = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets["Master Inventory"], { header: 1 });
    expect(cells[3]).toEqual(["No.", "Category", "Item Description", "Quantity Recorded", "Unit", "Damaged Qty", "Unit Price (KSh)", "Remarks"]);
    expect(cells[4].slice(0, 7)).toEqual([1, "Safety & Protective Equipment", "Helmet", 29, "pcs", 6, 500]);
  });
  test("Summary and Priced Items are worked out from the register lines", () => {
    const lines = registerLines(locations, items, stock, null);
    expect(registerSummary(lines)).toMatchObject({ lines: 4, damagedLines: 2, damagedUnits: 13, pricedSubtotal: 29 * 500 + 3 * 500 + 5 * 650 });
    const wb = buildMasterRegisterWorkbook(lines, { scope: "All locations", withLocation: true, date: "2026-12-11" });
    const priced = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets["Priced Items"], { header: 1 });
    expect(priced[priced.length - 1][4]).toBe(19250);
    expect(priced.slice(3, -1).reduce((n, r) => n + Number(r[4]), 0)).toBe(19250);
  });
});

describe("Each figure equals the records its panel lists", () => {
  const lost = move({ id: "l1", reason: "Lost", quantity: -2, assigned_to: "Tom" });
  const badReturn = move({ id: "r9", kind: "return", quantity: 4, returned_bad: 3, reason: "Cracked", assigned_to: "Mary W.", location_id: "n" });
  const ctx = { items, allItems: items, stock, locations, locationId: null as string | null, monthMoves: [lost, badReturn, move({ id: "ok" })] };
  test("stock value is the total of the priced rows, and unpriced stock is listed apart", () => {
    const d = inventoryStatDetail("value", ctx);
    expect(d.value).toBe(19250);
    expect(d.sections[0].rows.reduce((n, r) => n + Number(r[5]), 0)).toBe(d.value);
    expect(d.sections[1].rows.map(r => r[0])).toEqual(["Tent"]);
    expect(inventoryStatDetail("value", { ...ctx, locationId: "n" }).value).toBe(1500);
  });
  test("low or out counts each item once and shows the short locations", () => {
    const d = inventoryStatDetail("low", ctx);
    expect(d.value).toBe(1);
    expect(d.sections[0].rows).toEqual([["Helmet", "Safety & Protective Equipment", "Ngong Sanctuary", 3, "pcs", 5, "Low stock"]]);
  });
  test("items tracked lists every item", () => {
    const d = inventoryStatDetail("items", ctx);
    expect(d.value).toBe(3);
    expect(d.sections[0].rows).toHaveLength(3);
  });
  test("lost / damaged this month includes write-offs and bad returns, per location", () => {
    const d = inventoryStatDetail("losses", ctx);
    expect(d.sections[0].rows).toHaveLength(2);
    expect(d.value).toBe(2 * 500 + 3 * 500);
    expect(d.sections[0].rows.reduce((n, r) => n + Number(r[6]), 0)).toBe(d.value);
    expect(inventoryStatDetail("losses", { ...ctx, locationId: "n" }).value).toBe(1500);
  });
});

describe("Check-out and return safeguards in the database", () => {
  const sql = readFileSync("supabase/legacy-sql/20261212_inventory_master_register.sql", "utf8");
  test("a check-out needs the person, a typed Other reason and a damage note", () => {
    expect(sql).toContain("INVENTORY_ASSIGNEE_REQUIRED");
    expect(sql).toContain("'^other\\s*:?\\s*$'");
    expect(sql).toContain("add a note describing the damage");
  });
  test("a return is staff-only, locks the check-out, refuses over-returns and needs a reason for bad items", () => {
    const fn = sql.slice(sql.indexOf("FUNCTION public.inventory_return"), sql.indexOf("FUNCTION public.inventory_close_checkout"));
    expect(fn).toContain("is_approved_staff(auth.uid())");
    expect(fn).toContain("WHERE id = p_checkout FOR UPDATE");
    expect(fn).toContain("INVENTORY_OVER_RETURN");
    expect(fn).toContain("INVENTORY_NO_CHECKOUT");
    expect(fn).toContain("v_bad > 0 AND coalesce(trim(p_reason), '') = ''");
    expect(fn).toContain("v_out.location_id");
    expect(fn).toContain("v_out.assigned_to");
  });
  test("new functions are closed to the public and history stays read-only", () => {
    for (const f of ["inventory_return(uuid, numeric, numeric, text, text, text)", "inventory_close_checkout(uuid, text, text)", "inventory_move(uuid, uuid, text, numeric, text, numeric, text, text, text, text, text)"]) {
      expect(sql).toContain(`REVOKE ALL ON FUNCTION public.${f} FROM public, anon`);
    }
    expect(sql).not.toMatch(/GRANT[^;]*(INSERT|UPDATE|DELETE)[^;]*inventory_transactions TO authenticated/);
  });
  test("a bulk save keeps the register's category and unit", () => {
    expect(sql).toContain("category = coalesce(nullif(trim(v_row->>'category'), ''), category)");
    expect(sql).toContain("unit = coalesce(nullif(trim(v_row->>'unit'), ''), unit)");
  });
});
