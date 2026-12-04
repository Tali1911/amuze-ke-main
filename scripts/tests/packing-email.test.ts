import { describe, expect, test } from "bun:test";
import {
  buildChildPackingLists,
  buildPackingEmail,
  defaultPackingConfig,
  isPackingCampType,
  kenyaTodayKey,
  normalizePackingConfig,
} from "../../supabase/functions/send-confirmation-email/packingList";

const config = defaultPackingConfig("end-year");
const today = "2026-12-04";

describe("packing email", () => {
  test("a 2-3 year old at Karura is in Neem and brings a balance bike on Mon, Tue and Thu only", () => {
    const [list] = buildChildPackingLists({
      config,
      today,
      location: "Kurura Gate F",
      children: [{ childName: "Amani", ageRange: "3-below", selectedDates: ["2026-12-07", "2026-12-09"], selectedSessions: { "2026-12-07": "half", "2026-12-09": "half" } }],
    });
    expect(list.group).toBe("Neem");
    expect(list.bikeDays).toEqual(["Mon 7 Dec"]);
    expect(list.bikeItems).toEqual(["A balance bike and helmet (not a pedal bike)"]);
    expect(list.horseDays).toEqual(["Wed 9 Dec"]);
  });

  test("Ngong uses its own groups and bike days (Mon, Fri), and 11-15s get long sleeves for archery", () => {
    const [list] = buildChildPackingLists({
      config,
      today,
      location: "Ngong Sanctuary",
      children: [{ childName: "Baraka", ageRange: "11-15", selectedDates: ["2026-12-08", "2026-12-11"] }],
    });
    expect(list.group).toBe("Crown Eagle");
    expect(list.bikeDays).toEqual(["Fri 11 Dec"]);
    expect(list.horseDays).toEqual(["Tue 8 Dec"]);
    expect(list.ageItems).toContain("Long sleeves for archery");
  });

  test("packed lunch is added only when a full day is booked", () => {
    const half = buildChildPackingLists({ config, today, children: [{ ageRange: "4-6", selectedDates: ["2026-12-07"], selectedSessions: { "2026-12-07": "half" } }] });
    const full = buildChildPackingLists({ config, today, children: [{ ageRange: "4-6", selectedDates: ["2026-12-07"], selectedSessions: { "2026-12-07": "full" } }] });
    expect(half[0].everyday).not.toContain("Packed lunch");
    expect(full[0].everyday).toContain("Packed lunch");
  });

  test("special-day items appear only for families booked on that date", () => {
    const booked = buildChildPackingLists({ config, today, children: [{ ageRange: "7-10", selectedDates: ["2026-12-11", "2026-12-23", "2026-12-31"] }] });
    const notBooked = buildChildPackingLists({ config, today, children: [{ ageRange: "7-10", selectedDates: ["2026-12-14"] }] });
    expect(booked[0].specialDays).toEqual([
      { label: "Fri 11 Dec", item: "Costume or traditional wear" },
      { label: "Wed 23 Dec", item: "Something festive" },
      { label: "Thu 31 Dec", item: "A plain T-shirt for painting" },
    ]);
    expect(notBooked[0].specialDays).toEqual([]);
  });

  test("the medicine reminder shows only when the form has a real medical note", () => {
    const lists = buildChildPackingLists({
      config,
      today,
      children: [
        { childName: "A", ageRange: "4-6", selectedDates: ["2026-12-07"], specialNeeds: "Asthma, uses an inhaler" },
        { childName: "B", ageRange: "4-6", selectedDates: ["2026-12-07"], specialNeeds: "None" },
        { childName: "C", ageRange: "4-6", selectedDates: ["2026-12-07"] },
      ],
    });
    expect(lists.map((l) => Boolean(l.medicalReminder))).toEqual([true, false, false]);
  });

  test("no email for a walk-in today, a past booking or a switched-off list", () => {
    const walkIn = { today, children: [{ ageRange: "4-6", selectedDates: ["2026-12-04", "2026-12-01"] }] };
    expect(buildPackingEmail({ config, ...walkIn })).toBeNull();
    expect(buildPackingEmail({ config: { ...config, enabled: false }, today, children: [{ ageRange: "4-6", selectedDates: ["2026-12-07"] }] })).toBeNull();
  });

  test("a camp with no bike weekdays set says 'On bike days' instead of naming dates", () => {
    const [list] = buildChildPackingLists({ config: defaultPackingConfig("easter"), today, children: [{ ageRange: "4-6", selectedDates: ["2026-12-07"] }] });
    expect(list.bikeDays).toEqual([]);
    expect(list.ageItems).toContain("On bike days: Own bike with a working bell, and a helmet");
  });

  test("Marketing's saved wording wins and anything they left out keeps its default", () => {
    const saved = normalizePackingConfig({ subject: "Pack for camp", everydayItems: ["Water"], bikeDays: { karura: ["friday"] }, ageBands: [{ ageRange: "4-6", karuraGroup: "Acacia" }] }, "end-year");
    expect(saved.subject).toBe("Pack for camp");
    expect(saved.everydayItems).toEqual(["Water"]);
    expect(saved.bikeDays).toEqual({ karura: ["Fri"], ngong: ["Mon", "Fri"] });
    expect(saved.ageBands.find((b) => b.ageRange === "4-6")?.karuraGroup).toBe("Acacia");
    expect(saved.houseRules).toEqual(config.houseRules);
  });

  test("names typed by parents are escaped in the email", () => {
    const email = buildPackingEmail({ config, today, parentName: "<b>Jane</b>", children: [{ childName: "<script>x</script>", ageRange: "4-6", selectedDates: ["2026-12-07"] }] });
    expect(email?.subject).toBe("Amuse Kenya Camp: What to Pack & Prepare");
    expect(email?.html).not.toContain("<script>");
    expect(email?.html).toContain("&lt;b&gt;Jane&lt;/b&gt;");
  });

  test("only seasonal camps get the email, and Kenya's date rolls over at 21:00 UTC", () => {
    expect(isPackingCampType("end-year")).toBe(true);
    expect(isPackingCampType("weekend-tamasha")).toBe(false);
    expect(isPackingCampType("homeschooling")).toBe(false);
    expect(kenyaTodayKey(new Date("2026-12-04T21:30:00Z"))).toBe("2026-12-05");
  });
});
