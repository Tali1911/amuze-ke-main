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
const book = (venue: string, pkg: string, groupSize: number, more: Record<string, unknown> = {}) =>
  estimateTeamBuilding(
    { venue, package: pkg, format: pkg === "starter" ? "2-3-hours" : "half-day", groupSize, extras: [], includedAddOn: pkg === "ultimate" ? "painting" : undefined, ...more },
    p,
  );

describe("Team Building price estimate", () => {
  test("Team Starter is KES 1,000 per person at every group size", () => {
    for (const size of [15, 16, 40, 41, 200]) expect(book("ngong", "starter", size).calculatedTotal).toBe(size * 1000);
  });

  test("Team Challenge is KES 1,700 up to 15, 1,500 for 16 to 40 and 1,300 from 41", () => {
    expect(book("karura-gate-f", "challenge", 15).calculatedTotal).toBe(15 * 1700);
    expect(book("karura-gate-f", "challenge", 16).calculatedTotal).toBe(16 * 1500);
    expect(book("ngong", "challenge", 40).calculatedTotal).toBe(40 * 1500);
    expect(book("rowallan", "challenge", 41).calculatedTotal).toBe(41 * 1300);
    expect(book("rowallan", "challenge", 50).tierLabel).toBe("41+");
  });

  test("Team Ultimate is KES 2,300 up to 15, 2,100 for 16 to 40 and 1,900 from 41", () => {
    expect(book("ngong", "ultimate", 15).calculatedTotal).toBe(15 * 2300);
    expect(book("ngong", "ultimate", 40, { format: "full-day" }).calculatedTotal).toBe(40 * 2100);
    expect(book("ngong", "ultimate", 41).calculatedTotal).toBe(41 * 1900);
  });

  test("Karura Gate A adds KES 1,000 per person to any package", () => {
    expect(book("karura-gate-a", "starter", 20).calculatedTotal).toBe(20 * 2000);
    expect(book("karura-gate-a", "challenge", 50).calculatedTotal).toBe(50 * 2300);
    expect(book("karura-gate-a", "ultimate", 15).calculatedTotal).toBe(15 * 3300);
  });

  test("own venue is Team Starter only: KES 1,000 per person plus one KES 2,000 event fee", () => {
    const e = book("other", "starter", 20);
    expect(e.calculatedTotal).toBe(20 * 1000 + 2000);
    expect(e.payable).toBe(true);
    expect(e.entryAtGate).toBe(false);
    expect(book("other", "challenge", 20).calculatedTotal).toBeNull();
    expect(tbRuleErrors({ venue: "other", package: "challenge", format: "2-3-hours", groupSize: 20 }, p).package).toContain("Team Starter");
  });

  test("Team Starter at a forest venue can be paid in full, with entry paid at the gate", () => {
    const e = book("karura-gate-f", "starter", 30);
    expect(e.calculatedTotal).toBe(30000);
    expect(e.payable).toBe(true);
    expect(e.entryAtGate).toBe(true);
    expect(book("karura-gate-f", "challenge", 30).entryAtGate).toBe(false);
  });

  test("a booking without a package, or with a length the package does not run, is not priced", () => {
    expect(estimateTeamBuilding({ venue: "ngong", format: "half-day", groupSize: 20 }, p).calculatedTotal).toBeNull();
    expect(estimateTeamBuilding({ venue: "ngong", package: "family-corporate", format: "half-day", groupSize: 20 }, p).payable).toBe(false);
    expect(book("ngong", "challenge", 20, { format: "full-day" }).calculatedTotal).toBeNull();
    expect(book("ngong", "starter", 20, { format: "half-day" }).calculatedTotal).toBeNull();
  });

  test("overnights are quoted, not calculated, and cannot be paid in full", () => {
    const e = book("rowallan", "challenge", 30, { format: "overnight" });
    expect(e.calculatedTotal).toBeNull();
    expect(e.payable).toBe(false);
    expect(e.quoted[0]).toContain("Overnight");
  });

  test("quoted extras, catering and décor block paying in full but keep the estimate", () => {
    for (const more of [{ extras: ["speaker"] }, { extras: ["conference-room"] }, { extras: ["sound-system"] }, { extras: ["transport"] }, { extras: ["accommodation"] }, { catering: true }, { decor: true }]) {
      const e = book("ngong", "challenge", 20, more);
      expect(e.calculatedTotal).toBe(30000);
      expect(e.payable).toBe(false);
      expect(e.quoted.length).toBe(1);
    }
  });

  test("a quoted venue is never calculated", () => {
    const e = book("bracken-hurst", "challenge", 20);
    expect(e.calculatedTotal).toBeNull();
    expect(e.payable).toBe(false);
  });

  test("groups under the minimum of 15 cannot pay in full", () => {
    expect(book("ngong", "challenge", 14).payable).toBe(false);
    expect(book("ngong", "challenge", 15).payable).toBe(true);
  });

  test("rates come from the saved editor values", () => {
    const saved = normalizeTbPricing({
      venues: [{ key: "ngong", extraPerPerson: "200" }, { key: "other", eventFee: 3000 }],
      packages: [{ key: "challenge", rates: ["1800", 1600, 1400] }],
      tierLimits: [20, 50],
      minGroupSize: "10",
    });
    expect(estimateTeamBuilding({ venue: "ngong", package: "challenge", format: "half-day", groupSize: 20 }, saved).calculatedTotal).toBe(20 * 2000);
    expect(estimateTeamBuilding({ venue: "ngong", package: "challenge", format: "half-day", groupSize: 21 }, saved).calculatedTotal).toBe(21 * 1800);
    expect(estimateTeamBuilding({ venue: "other", package: "starter", format: "2-3-hours", groupSize: 10 }, saved).calculatedTotal).toBe(13000);
    expect(normalizeTbPricing(null)).toEqual(DEFAULT_TB_PRICING);
  });

  test("a page saved with the old venue prices takes the package rates, keeping quoted venues quoted", () => {
    const old = normalizeTbPricing({ venues: [{ key: "ngong", perPerson: 1500 }, { key: "karura-gate-a", perPerson: 2500 }, { key: "rowallan", perPerson: null }] });
    expect(estimateTeamBuilding({ venue: "ngong", package: "challenge", format: "half-day", groupSize: 50 }, old).calculatedTotal).toBe(50 * 1300);
    expect(estimateTeamBuilding({ venue: "karura-gate-a", package: "challenge", format: "half-day", groupSize: 50 }, old).calculatedTotal).toBe(50 * 2300);
    expect(estimateTeamBuilding({ venue: "rowallan", package: "challenge", format: "half-day", groupSize: 50 }, old).calculatedTotal).toBeNull();
  });
});

describe("Team Building venue rules", () => {
  const rules = (input: Record<string, unknown>) => tbRuleErrors({ groupSize: 20, extras: [], package: "challenge", ...input }, p);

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
    expect(rules({ venue: "other", package: "starter", format: "2-3-hours" })).toEqual({});
  });

  test("a package is required and sets the length", () => {
    expect(rules({ venue: "ngong", package: undefined, format: "half-day" }).package).toContain("select a package");
    expect(rules({ venue: "ngong", package: "starter", format: "half-day" }).format).toContain("Team Starter");
    expect(rules({ venue: "ngong", package: "challenge", format: "full-day" }).format).toContain("Team Challenge");
    expect(rules({ venue: "ngong", package: "ultimate", format: "full-day", includedAddOn: "painting" })).toEqual({});
  });

  test("Team Ultimate needs its one included add-on; archery only where it is offered", () => {
    expect(rules({ venue: "ngong", package: "ultimate", format: "half-day" }).includedAddOn).toContain("Choose the add-on");
    expect(rules({ venue: "karura-gate-f", package: "ultimate", format: "half-day", includedAddOn: "archery" }).includedAddOn).toContain("Archery is not available");
    expect(rules({ venue: "ngong", package: "ultimate", format: "half-day", includedAddOn: "archery" }).includedAddOn).toBeUndefined();
    expect(rules({ venue: "ngong", package: "challenge", format: "half-day" }).includedAddOn).toBeUndefined();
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
    id: "1", organisation: "=Acme", contact_person: "Jane", group_size: 20, package: "challenge", format: "half-day", programme: "nyati",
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
    expect(cells[3]).toBe("Team Challenge");
    expect(cells[9]).toBe("Enquiry");
    expect(cells[10]).toBe("Not paid");
  });

  test("Gate A quotations show the venue extra on its own line; old bookings keep their saved figure", () => {
    const doc = teamBuildingDocument({ ...row, location: "karura-gate-a", extras: [], group_size: 50, estimated_total: 50 * 2300 });
    expect(doc.lines.map((l) => l.unit_price)).toEqual([1300, 1000]);
    expect(doc.total).toBe(115000);
    const old = teamBuildingDocument({ ...row, package: "family-corporate" });
    expect(old.lines).toHaveLength(1);
    expect(old.total).toBe(30000);
  });

  test("quote numbers follow the PREFIX-BASE36-TOKEN shape", () => {
    expect(generateTbQuoteNumber()).toMatch(/^TBQ-[0-9A-Z]+-[0-9A-Z]{4}$/);
  });
});

describe("Team Building server safeguards", () => {
  test("the payment function prices bookings with the same rules as the form", () => {
    expect(() => syncTeamBuildingPricing(true)).not.toThrow();
  });

  test("the booking table accepts the new package names and keeps older bookings valid", () => {
    const sql = readFileSync(new URL("../../supabase/legacy-sql/20261214_team_building_packages.sql", import.meta.url), "utf8");
    expect(sql).toContain("ADD COLUMN IF NOT EXISTS included_addon text");
    expect(sql).toMatch(/package IN \('starter', 'challenge', 'ultimate', 'adventure'/);
  });

  test("the database allows one live lock per venue and day and re-checks on submit", () => {
    const sql = readFileSync(new URL("../../supabase/legacy-sql/20261207_team_building_bookings.sql", import.meta.url), "utf8");
    expect(sql).toMatch(/CREATE UNIQUE INDEX IF NOT EXISTS team_building_locked_dates_one_lock\s+ON public\.team_building_locked_dates \(venue, event_date\) WHERE status = 'locked'/);
    expect(sql).toContain("BEFORE INSERT ON public.team_building_registrations");
    expect(sql).toContain("REVOKE ALL ON public.team_building_locked_dates FROM anon");
    expect(sql).not.toMatch(/GRANT[^;]*team_building_locked_dates[^;]*anon/);
  });
});
