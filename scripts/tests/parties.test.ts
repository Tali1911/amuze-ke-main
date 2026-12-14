import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import {
  DEFAULT_PARTIES_PRICING,
  estimateParty,
  generatePartyQuoteNumber,
  normalizePartiesPricing,
  partyAgeBand,
  partyAgeBandFromTurningAge,
  partyAgeBandLabel,
  partyAgeRuleErrors,
  partyDocument,
  partyExportCells,
  PARTY_EXPORT_HEADERS,
  partyPackageLabel,
  partyPackagesFor,
  partyRuleErrors,
  partySummary,
  partyShouldLock,
  partySlotAvailability,
  partySlotsOverlap,
  partyUsd,
} from "../../src/utils/parties";
import { syncPartiesPricing } from "../sync-parties-pricing";

const p = DEFAULT_PARTIES_PRICING;
const at = (pkg: string, childrenCount: number, more = {}) =>
  estimateParty({ venue: "karura-f", package: pkg, childrenCount, ageBand: "child", extras: [], ...more }, p);

describe("Party prices per child", () => {
  test("Little Explorers is KES 1,200 and Pick & Play KES 1,000 at every size", () => {
    for (const n of [5, 15, 16, 40, 41, 80]) {
      expect(estimateParty({ venue: "karura-f", package: "little-explorers", childrenCount: n, ageBand: "toddler" }, p).ratePerChild).toBe(1200);
      expect(at("pick-and-play", n).ratePerChild).toBe(1000);
    }
  });

  test("Amuse Party is 1,700 up to 15 children, 1,500 for 16-40 and 1,300 for 41+", () => {
    expect(at("amuse-party", 15).ratePerChild).toBe(1700);
    expect(at("amuse-party", 16).ratePerChild).toBe(1500);
    expect(at("amuse-party", 40).ratePerChild).toBe(1500);
    expect(at("amuse-party", 41).ratePerChild).toBe(1300);
  });

  test("Ultimate Celebration is 2,300 / 2,100 / 1,900", () => {
    expect(at("ultimate-celebration", 10).ratePerChild).toBe(2300);
    expect(at("ultimate-celebration", 30).ratePerChild).toBe(2100);
    expect(at("ultimate-celebration", 50).ratePerChild).toBe(1900);
  });

  test("estimate is children x tier rate; an extra given a fixed price in the editor is added", () => {
    expect(at("amuse-party", 20).calculatedTotal).toBe(20 * 1500);
    const priced = normalizePartiesPricing({ extras: [{ key: "face-painting", price: 700, per: "child" }] });
    const e = estimateParty({ venue: "karura-f", package: "amuse-party", childrenCount: 20, ageBand: "child", extras: ["face-painting"] }, priced);
    expect(e.calculatedTotal).toBe(20 * 1500 + 20 * 700);
    expect(e.payable).toBe(true);
  });

  test("every extra on the rate card is priced on request and makes the booking Book only", () => {
    for (const extra of p.extras) {
      expect(extra.price).toBeNull();
      const e = at("amuse-party", 20, { venue: "ngong", extras: [extra.key] });
      expect(e.payable).toBe(false);
      expect(e.calculatedTotal).toBe(20 * 1500);
    }
    expect(at("amuse-party", 20, { extras: ["face-painting"] }).quoted).toContain("Face painting (on request)");
  });

  test("billed adults are added at the forest entry rate set in the editor", () => {
    const pricing = normalizePartiesPricing({ adultEntryRate: 500 });
    const e = estimateParty({ venue: "karura-f", package: "amuse-party", childrenCount: 10, adultsBilled: 4, ageBand: "child" }, pricing);
    expect(e.calculatedTotal).toBe(10 * 1700 + 4 * 500);
    expect(e.entryAtGate).toBe(false);
    expect(e.payable).toBe(true);
  });

  test("forest entry is included at Karura and Ngong in every package except Pick & Play", () => {
    for (const venue of ["karura-f", "ngong"]) {
      expect(at("amuse-party", 10, { venue }).parkEntryIncluded).toBe(true);
      expect(at("ultimate-celebration", 10, { venue }).parkEntryIncluded).toBe(true);
      expect(at("amuse-party", 10, { venue }).entryAtGate).toBe(false);
      const pick = at("pick-and-play", 10, { venue });
      expect(pick.parkEntryIncluded).toBe(false);
      expect(pick.entryAtGate).toBe(true);
      expect(pick.calculatedTotal).toBe(10 * 1000);
      expect(pick.payable).toBe(true);
    }
    expect(at("pick-and-play", 10, { venue: "tigoni" }).entryAtGate).toBe(false);
  });

  test("adults with no entry rate are not charged, stay payable and carry the gate-fee note", () => {
    const e = at("amuse-party", 10, { adultsBilled: 6 });
    expect(e.calculatedTotal).toBe(10 * 1700);
    expect(e.payable).toBe(true);
    expect(e.quoted).toEqual([]);
    expect(e.entryAtGate).toBe(true);
    expect(p.gateFeeNote).toContain("does not include forest gate fees");
    expect(at("amuse-party", 10, { venue: "tigoni", adultsBilled: 6 }).entryAtGate).toBe(false);
  });

  test("US$ guide uses KES 130 to the dollar", () => {
    expect(partyUsd(1000, p)).toBe(8);
    expect(partyUsd(13000, p)).toBe(100);
  });
});

describe("Pay in full only when the whole amount is calculable", () => {
  test("on-request extras, overnight and home travel are quoted and block paying", () => {
    expect(at("amuse-party", 10, { extras: ["catering"] }).payable).toBe(false);
    expect(at("amuse-party", 10, { venue: "overnight" }).payable).toBe(false);
    expect(at("amuse-party", 10, { venue: "other" }).payable).toBe(false);
  });

  test("a package that does not fit the age band cannot be paid", () => {
    expect(at("little-explorers", 10).payable).toBe(false);
    expect(estimateParty({ venue: "karura-f", package: "amuse-party", childrenCount: 10, ageBand: "toddler" }, p).payable).toBe(false);
  });
});

describe("Age bands and packages", () => {
  test("bands come from the date of birth on the party day", () => {
    expect(partyAgeBand("2024-06-10", "2027-06-09")).toBe("toddler"); // still 2
    expect(partyAgeBand("2024-06-10", "2027-06-10")).toBe("child"); // turns 3
    expect(partyAgeBand("2011-06-10", "2027-06-09")).toBe("child"); // still 15
    expect(partyAgeBand("2011-06-10", "2027-06-10")).toBe("teen"); // turns 16
    expect(partyAgeBand("2028-01-01", "2027-06-10")).toBeNull();
  });

  test("Little Explorers only for 2 and under; the others only for 3+", () => {
    expect(partyPackagesFor(p, "toddler").map((x) => x.key)).toEqual(["little-explorers"]);
    expect(partyPackagesFor(p, "child").map((x) => x.key)).toEqual(["pick-and-play", "amuse-party", "ultimate-celebration"]);
    expect(partyRuleErrors({ venue: "karura-f", package: "little-explorers", childrenCount: 5, ageBand: "child", startTime: "10:00", endTime: "12:00" }, p).package).toBeTruthy();
  });

  test("16+ sees Adventure Package and Ultimate Adventure", () => {
    const [, , amuse, ultimate] = p.packages;
    expect(partyPackageLabel(amuse, "teen")).toBe("Adventure Package");
    expect(partyPackageLabel(ultimate, "teen")).toBe("Ultimate Adventure");
    expect(partyPackageLabel(amuse, "child")).toBe("Amuse Party");
  });
  test("Age Turning uses default boundaries and 18+ is teen", () => {
    expect(partyAgeBandFromTurningAge("2", p.ageRules)).toBe("toddler");
    expect(partyAgeBandFromTurningAge("3", p.ageRules)).toBe("child");
    expect(partyAgeBandFromTurningAge("15", p.ageRules)).toBe("child");
    expect(partyAgeBandFromTurningAge("16", p.ageRules)).toBe("teen");
    expect(partyAgeBandFromTurningAge("18+", p.ageRules)).toBe("teen");
    expect(partyAgeBandFromTurningAge("0", p.ageRules)).toBeNull();
  });

  test("CMS age cut-offs control package eligibility and generated labels", () => {
    const custom = normalizePartiesPricing({ ageRules: { toddlerMaxAge: 3, teenMinAge: 14 } });
    expect(partyAgeBandFromTurningAge("3", custom.ageRules)).toBe("toddler");
    expect(partyAgeBandFromTurningAge("4", custom.ageRules)).toBe("child");
    expect(partyAgeBandFromTurningAge("13", custom.ageRules)).toBe("child");
    expect(partyAgeBandFromTurningAge("14", custom.ageRules)).toBe("teen");
    expect(partyPackagesFor(custom, "toddler").map((x) => x.key)).toEqual(["little-explorers"]);
    expect(partyRuleErrors({ venue: "karura-f", package: "little-explorers", childrenCount: 5, ageBand: "child", startTime: "10:00", endTime: "12:00" }, custom).package).toContain("3 and under");
    expect(partyAgeBandLabel("child", custom.ageRules)).toBe("4 to 13 years");
  });

  test("invalid CMS cut-offs fail closed instead of guessing a band", () => {
    expect(partyAgeRuleErrors({ toddlerMaxAge: 2.5, teenMinAge: 16 })).toHaveLength(1);
    expect(partyAgeRuleErrors({ toddlerMaxAge: 15, teenMinAge: 16 })).toContain("Leave at least one age between the Little Explorers and teen bands.");
    expect(partyAgeRuleErrors({ toddlerMaxAge: 2, teenMinAge: 19 })).toContain("The first teen age must be a whole number no greater than 18.");
    expect(partyAgeBandFromTurningAge("3", { toddlerMaxAge: 2, teenMinAge: 19 })).toBeNull();
  });

  test("new party rows expose Age Turning and keep their booked age-band label", () => {
    const custom = normalizePartiesPricing({ ageRules: { toddlerMaxAge: 3, teenMinAge: 14 } });
    const summary = partySummary({ children_count: 4, children: [{ childName: "A", ageTurning: "4", ageBand: "child", ageBandLabel: "4 to 13 years" }] }, custom);
    expect(summary.ageTurning).toBe("4");
    expect(summary.ageBand).toBe("4 to 13 years");
  });
});

describe("Venue rules", () => {
  test("archery is offered at Ngong only", () => {
    const input = { package: "amuse-party", childrenCount: 10, extras: ["archery"], startTime: "10:00", endTime: "12:00" };
    expect(partyRuleErrors({ ...input, venue: "karura-f" }, p).extras).toContain("Archery is not available");
    expect(partyRuleErrors({ ...input, venue: "ngong" }, p).extras).toBeUndefined();
  });

  test("a DJ or sound system cannot be added at Karura Gate F", () => {
    const input = { package: "amuse-party", childrenCount: 10, extras: ["dj-sound"], startTime: "10:00", endTime: "12:00" };
    expect(partyRuleErrors({ ...input, venue: "karura-f" }, p).extras).toContain("Sound systems are not allowed");
    expect(partyRuleErrors({ ...input, venue: "ngong" }, p).extras).toBeUndefined();
  });

  test("sound systems are not allowed at Karura Gate F; overnight is always quoted", () => {
    expect(p.venues.find((v) => v.key === "karura-f")!.soundSystemAllowed).toBe(false);
    expect(normalizePartiesPricing({ venues: [{ key: "overnight", quoteOnly: false }] }).venues.find((v) => v.key === "overnight")!.quoteOnly).toBe(true);
  });

  test("end time must be after start time", () => {
    expect(partyRuleErrors({ venue: "ngong", package: "amuse-party", childrenCount: 5, startTime: "14:00", endTime: "13:00" }, p).time).toBeTruthy();
  });
});

describe("Slot locking", () => {
  test("overlapping times clash; back-to-back times do not", () => {
    expect(partySlotsOverlap({ start: "10:00", end: "13:00" }, { start: "12:00", end: "15:00" })).toBe(true);
    expect(partySlotsOverlap({ start: "10:00:00", end: "13:00:00" }, { start: "13:00", end: "15:00" })).toBe(false);
  });

  test("Karura Gate F takes one party per day by default; Ngong is limited only by overlap", () => {
    const taken = [{ start: "09:00", end: "11:00" }];
    expect(p.venues.find((v) => v.key === "karura-f")!.maxPerDay).toBe(1);
    expect(partySlotAvailability(taken, 1, { start: "14:00", end: "16:00" }).available).toBe(false);
    expect(partySlotAvailability(taken, 0, { start: "14:00", end: "16:00" }).available).toBe(true);
    expect(partySlotAvailability(taken, 0, { start: "10:00", end: "12:00" }).available).toBe(false);
  });

  test("home parties and overnights do not lock on payment", () => {
    expect(partyShouldLock(p, "karura-f")).toBe(true);
    expect(partyShouldLock(p, "other")).toBe(false);
    expect(partyShouldLock(p, "overnight")).toBe(false);
  });
});

describe("Documents, exports and server safeguards", () => {
  const row = {
    id: "1", parent_name: "=Jane", package: "amuse-party", children_count: 20, adults_billed: 3, extras: [],
    location: "karura-f", event_date: "2027-03-06", start_time: "10:00:00", end_time: "13:00:00",
    estimated_total: 20 * 1500, children: [{ dateOfBirth: "2020-03-01" }],
  };

  test("quotation lines add up to the stored estimate", () => {
    const doc = partyDocument(row);
    expect(doc.total).toBe(30000);
    expect(doc.lines).toHaveLength(1);
    expect(doc.notes).toContain("does not include forest gate fees");
  });

  test("export has one cell per header", () => {
    expect(partyExportCells(row)).toHaveLength(PARTY_EXPORT_HEADERS.length);
  });

  test("quote numbers follow the PREFIX-BASE36-TOKEN shape", () => {
    expect(generatePartyQuoteNumber()).toMatch(/^PTQ-[0-9A-Z]+-[0-9A-Z]{4}$/);
  });

  test("the payment function prices bookings with the same rules as the form", () => {
    expect(() => syncPartiesPricing(true)).not.toThrow();
    const fn = readFileSync(new URL("../../supabase/functions/parties-payment/index.ts", import.meta.url), "utf8");
    expect(fn).toContain("transaction/verify/");
    expect(fn).toContain(".neq('payment_status', 'paid')");
    expect(fn).not.toMatch(/from ['"]\.\.?\//);
  });

  test("the database rejects overlapping party locks, re-checks on submit and leaves Team Building's rule in place", () => {
    const sql = readFileSync(new URL("../../supabase/legacy-sql/20261208_parties_bookings.sql", import.meta.url), "utf8");
    expect(sql).toContain("d.start_time < p_end AND p_start < d.end_time");
    expect(sql).toContain("pg_advisory_xact_lock");
    expect(sql).toContain("CREATE TRIGGER parties_guard_insert");
    expect(sql).toContain("WHERE status = 'locked' AND program = 'team-building'");
    expect(sql).toContain("NEW.payment_status := 'unpaid'");
  });
});
