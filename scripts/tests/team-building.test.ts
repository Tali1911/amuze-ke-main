import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import {
  DEFAULT_TB_PRICING,
  estimateTeamBuilding,
  generateTbQuoteNumber,
  normalizeTbPricing,
  tbEarliestDate,
  tbRuleErrors,
  tbShouldLock,
  teamBuildingDocument,
  teamBuildingExportCells,
  TEAM_BUILDING_EXPORT_HEADERS,
} from "../../src/utils/teamBuilding";
import { syncTeamBuildingPricing } from "../sync-team-building-pricing";

const p = DEFAULT_TB_PRICING;
const day = (venue: string, groupSize: number, more = {}) =>
  estimateTeamBuilding({ venue, format: "full-day", groupSize, extras: [], ...more }, p);

describe("Team Building price estimate", () => {
  test("own venue is KES 1,000 per person plus one KES 2,000 event fee", () => {
    const e = estimateTeamBuilding({ venue: "other", format: "2-3-hours", groupSize: 20 }, p);
    expect(e.calculatedTotal).toBe(20 * 1000 + 2000);
    expect(e.payable).toBe(true);
  });

  test("Karura Gate F, Ngong and Rowallan are KES 1,500 per person", () => {
    for (const venue of ["karura-gate-f", "ngong", "rowallan"]) expect(day(venue, 30).calculatedTotal).toBe(45000);
  });

  test("Karura Gate A is KES 2,500 per person", () => {
    expect(day("karura-gate-a", 40).calculatedTotal).toBe(100000);
  });

  test("overnights are quoted, not calculated, and cannot be paid in full", () => {
    const e = estimateTeamBuilding({ venue: "rowallan", format: "overnight", groupSize: 30 }, p);
    expect(e.calculatedTotal).toBeNull();
    expect(e.payable).toBe(false);
    expect(e.quoted[0]).toContain("Overnight");
  });

  test("quoted extras, catering and décor block paying in full but keep the estimate", () => {
    for (const more of [{ extras: ["speaker"] }, { extras: ["conference-room"] }, { extras: ["sound-system"] }, { extras: ["transport"] }, { extras: ["accommodation"] }, { catering: true }, { decor: true }]) {
      const e = day("ngong", 20, more);
      expect(e.calculatedTotal).toBe(30000);
      expect(e.payable).toBe(false);
      expect(e.quoted.length).toBe(1);
    }
  });

  test("a venue without a rate is quoted", () => {
    const e = day("bracken-hurst", 20);
    expect(e.calculatedTotal).toBeNull();
    expect(e.payable).toBe(false);
  });

  test("groups under the minimum of 15 cannot pay in full", () => {
    expect(day("ngong", 14).payable).toBe(false);
    expect(day("ngong", 15).payable).toBe(true);
  });

  test("rates come from the saved editor values", () => {
    const saved = normalizeTbPricing({ venues: [{ key: "ngong", perPerson: "1800" }, { key: "other", eventFee: 3000 }], minGroupSize: "10" });
    expect(estimateTeamBuilding({ venue: "ngong", format: "half-day", groupSize: 10 }, saved).calculatedTotal).toBe(18000);
    expect(estimateTeamBuilding({ venue: "other", format: "2-3-hours", groupSize: 10 }, saved).calculatedTotal).toBe(13000);
    expect(normalizeTbPricing(null)).toEqual(DEFAULT_TB_PRICING);
  });
});

describe("Team Building venue rules", () => {
  const rules = (input: Record<string, unknown>) => tbRuleErrors({ groupSize: 20, extras: [], ...input }, p);

  test("archery is not offered at Karura", () => {
    expect(rules({ venue: "karura-gate-f", format: "half-day", extras: ["archery"] }).extras).toContain("Archery is not available");
    expect(rules({ venue: "karura-gate-a", format: "half-day", extras: ["archery"] }).extras).toContain("Archery is not available");
    expect(rules({ venue: "ngong", format: "half-day", extras: ["archery"] }).extras).toBeUndefined();
  });

  test("sound systems are not allowed at Karura Gate F", () => {
    expect(rules({ venue: "karura-gate-f", format: "half-day", extras: ["sound-system"] }).extras).toContain("Sound systems are not allowed");
    expect(rules({ venue: "karura-gate-a", format: "half-day", extras: ["sound-system"] }).extras).toBeUndefined();
  });

  test("overnight is not allowed at Karura", () => {
    expect(rules({ venue: "karura-gate-f", format: "overnight" }).format).toContain("never run");
    expect(rules({ venue: "karura-gate-a", format: "overnight" }).format).toContain("never run");
    expect(rules({ venue: "rowallan", format: "overnight" }).format).toBeUndefined();
  });

  test("own venue is 2–3 hours only", () => {
    expect(rules({ venue: "other", format: "half-day" }).format).toContain("2–3 hour");
    expect(rules({ venue: "other", format: "overnight" }).format).toContain("2–3 hour");
    expect(rules({ venue: "other", format: "2-3-hours" }).format).toBeUndefined();
  });

  test("group size is at least 15", () => {
    expect(rules({ venue: "ngong", format: "half-day", groupSize: 14 }).groupSize).toContain("15");
    expect(rules({ venue: "ngong", format: "half-day", groupSize: 400 }).groupSize).toBeUndefined();
  });

  test("overnight needs four weeks' notice; day programmes do not", () => {
    expect(tbEarliestDate("2026-12-07", "overnight", p)).toBe("2027-01-04");
    expect(tbEarliestDate("2026-12-07", "full-day", p)).toBe("2026-12-07");
  });

  test("a paid booking locks listed venues but not the client's own venue", () => {
    expect(tbShouldLock(p, "karura-gate-f")).toBe(true);
    expect(tbShouldLock(p, "other")).toBe(false);
    expect(tbShouldLock(normalizeTbPricing({ venues: [{ key: "other", lockOnPayment: true }] }), "other")).toBe(true);
  });
});

describe("Team Building documents and exports", () => {
  const row = {
    id: "1", organisation: "=Acme", contact_person: "Jane", group_size: 20, format: "half-day", programme: "nyati",
    location: "ngong", event_date: "2027-02-10", extras: ["speaker"], estimated_total: 30000, status: "enquiry",
    payment_status: "unpaid", quote_number: "TBQ-1", team_change_note: "New team", email: "a@b.co",
  };

  test("quotation lines add up to the stored estimate and name what is quoted", () => {
    const doc = teamBuildingDocument(row);
    expect(doc.total).toBe(30000);
    expect(doc.lines[0]).toMatchObject({ quantity: 20, unit_price: 1500 });
    expect(doc.notes).toContain("Themed talk or speaker session");
    expect(doc.notes).toContain("Final pricing depends on group size, venue and activities.");
  });

  test("export cells match the headers and neutralise spreadsheet formulas", () => {
    const cells = teamBuildingExportCells(row);
    expect(cells.length).toBe(TEAM_BUILDING_EXPORT_HEADERS.length);
    expect(cells[0]).toBe("'=Acme");
    expect(cells[7]).toBe("Enquiry");
    expect(cells[8]).toBe("Not paid");
  });

  test("quote numbers follow the PREFIX-BASE36-TOKEN shape", () => {
    expect(generateTbQuoteNumber()).toMatch(/^TBQ-[0-9A-Z]+-[0-9A-Z]{4}$/);
  });
});

describe("Team Building server safeguards", () => {
  test("the payment function prices bookings with the same rules as the form", () => {
    expect(() => syncTeamBuildingPricing(true)).not.toThrow();
  });

  test("the database allows one live lock per venue and day and re-checks on submit", () => {
    const sql = readFileSync(new URL("../../supabase/legacy-sql/20261207_team_building_bookings.sql", import.meta.url), "utf8");
    expect(sql).toMatch(/CREATE UNIQUE INDEX IF NOT EXISTS team_building_locked_dates_one_lock\s+ON public\.team_building_locked_dates \(venue, event_date\) WHERE status = 'locked'/);
    expect(sql).toContain("BEFORE INSERT ON public.team_building_registrations");
    expect(sql).toContain("REVOKE ALL ON public.team_building_locked_dates FROM anon");
    expect(sql).not.toMatch(/GRANT[^;]*team_building_locked_dates[^;]*anon/);
  });
});
