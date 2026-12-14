import { describe, expect, test } from "bun:test";
import {
  DEFAULT_EXPERIENCE_AGE_BANDS,
  experienceAgeBandErrors,
  experienceAgeRange,
  experienceParticipantBreakdown,
  experienceParticipantRecords,
  experienceParticipantTotal,
  normalizeExperienceAgeBands,
} from "../../src/utils/experienceParticipants";

describe("Kenyan Experiences attendee counts", () => {
  test("default age bands are 9–12 and 13–17", () => {
    expect(DEFAULT_EXPERIENCE_AGE_BANDS.map(experienceAgeRange)).toEqual(["9–12", "13–17"]);
  });

  test("two counters create age-band records and the correct total", () => {
    const rows = experienceParticipantRecords({ younger: "3", older: "2" }, DEFAULT_EXPERIENCE_AGE_BANDS);
    expect(rows).toEqual([
      { key: "younger", ageRange: "9–12", count: 3 },
      { key: "older", ageRange: "13–17", count: 2 },
    ]);
    expect(experienceParticipantTotal(rows)).toBe(5);
    expect(experienceParticipantBreakdown(rows)).toBe("3 aged 9–12, 2 aged 13–17");
  });

  test("zero-count bands are omitted and zero attendees remains zero", () => {
    const rows = experienceParticipantRecords({ younger: "0", older: "" }, DEFAULT_EXPERIENCE_AGE_BANDS);
    expect(rows).toEqual([]);
    expect(experienceParticipantTotal(rows)).toBe(0);
  });

  test("old named-participant rows still count once each", () => {
    const rows = [{ name: "A", ageRange: "9-12" }, { name: "B", ageRange: "13-17" }];
    expect(experienceParticipantTotal(rows)).toBe(2);
    expect(experienceParticipantBreakdown(rows)).toBe("1 aged 9-12, 1 aged 13-17");
  });

  test("CMS cut-offs change stored ranges without changing stable band keys", () => {
    const bands = normalizeExperienceAgeBands([{ key: "younger", minAge: 8, maxAge: 11 }, { key: "older", minAge: 12, maxAge: 16 }]);
    expect(experienceParticipantRecords({ younger: 4, older: 1 }, bands)).toEqual([
      { key: "younger", ageRange: "8–11", count: 4 },
      { key: "older", ageRange: "12–16", count: 1 },
    ]);
  });

  test("CMS rejects decimals, reversed ranges, gaps and overlaps", () => {
    expect(experienceAgeBandErrors([{ key: "younger", minAge: 9.5, maxAge: 12 }, { key: "older", minAge: 13, maxAge: 17 }])).toHaveLength(1);
    expect(experienceAgeBandErrors([{ key: "younger", minAge: 12, maxAge: 9 }, { key: "older", minAge: 13, maxAge: 17 }])).toContain("Age band 1 must start at or before its ending age.");
    expect(experienceAgeBandErrors([{ key: "younger", minAge: 9, maxAge: 12 }, { key: "older", minAge: 14, maxAge: 17 }])).toContain("The second age band must start immediately after the first, with no gap or overlap.");
    expect(experienceAgeBandErrors([{ key: "younger", minAge: 9, maxAge: 12 }, { key: "older", minAge: 12, maxAge: 17 }])).toHaveLength(1);
    expect(experienceAgeBandErrors(DEFAULT_EXPERIENCE_AGE_BANDS)).toEqual([]);
  });
});
