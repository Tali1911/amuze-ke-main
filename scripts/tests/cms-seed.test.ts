import { describe, expect, test } from "bun:test";
import { buildSeedSql, SEED_PAGES, seedConfigFor, selectSeedPages } from "../cms-seed";
import { HOMESCHOOLING_DEFAULT_CONFIG, mergeHomeschoolingConfig } from "../../src/hooks/useHomeschoolingPageConfig";
import { SCHOOL_ADVENTURES_DEFAULT_CONFIG, mergeSchoolAdventuresConfig } from "../../src/hooks/useSchoolAdventuresPageConfig";
import { defaultPageConfig, mergeLittleForestPageConfig } from "../../src/hooks/useLittleForestConfig";
import { defaultWeekendTamashaConfig } from "../../src/hooks/useWeekendTamashaConfig";
import { defaultTeamBuildingConfig, mergeTeamBuildingConfig } from "../../src/hooks/useTeamBuildingPageConfig";
import { defaultPartiesConfig, mergePartiesConfig } from "../../src/hooks/usePartiesPageConfig";

const json = (value: unknown) => JSON.parse(JSON.stringify(value));
const page = (slug: string) => SEED_PAGES.find((p) => p.slug === slug)!;

const DEFAULTS: Record<string, unknown> = {
  "homeschooling-page": HOMESCHOOLING_DEFAULT_CONFIG,
  "little-forest-page": defaultPageConfig,
  "school-adventures-page": SCHOOL_ADVENTURES_DEFAULT_CONFIG,
  "weekend-tamasha-page": defaultWeekendTamashaConfig,
  "team-building-page": defaultTeamBuildingConfig,
  "parties-page": defaultPartiesConfig,
};

// A Homeschooling entry as saved before the Explorers/Adventure programme existed.
const legacyHomeschooling = {
  title: "Homeschooling Programs (Ages 4-16)",
  subtitle: "Old subtitle",
  description: "Old description",
  featuredImage: "https://example.com/forest.jpg",
  packages: [{ id: "1-day", name: "1 Day a Week", price: "KES 8,000/month" }],
  activities: ["Staff-edited activity"],
  pageConfig: { title: "stray nested copy" },
  formConfig: { fields: { parentName: { label: "Guardian name", placeholder: "Your name" } } },
};

describe("Seeding the CMS with what the public pages show", () => {
  test("covers the three Schools pages and the three Group Activities pages", () => {
    expect(SEED_PAGES.map((p) => p.slug).sort()).toEqual(Object.keys(DEFAULTS).sort());
  });

  test("a page with nothing saved is seeded with the wording the public page falls back to", () => {
    for (const p of SEED_PAGES) expect(seedConfigFor(p, undefined)).toEqual(json(DEFAULTS[p.slug]));
  });

  test("seeding never changes what a public page shows", () => {
    const saved: Record<string, unknown> = {
      "homeschooling-page": legacyHomeschooling,
      "little-forest-page": { title: "Staff title", formConfig: { pricing: { halfDayRate: 1234 } } },
      "school-adventures-page": { title: "Staff title", pageConfig: { title: "stray" } },
      "weekend-tamasha-page": { title: "Staff title", faqs: [] },
      "team-building-page": { featuredMediaUrl: "https://example.com/tb.jpg", content: { heading: "Retired wording" } },
      "parties-page": { featuredMediaUrl: "https://example.com/party.jpg", content: { heading: "Retired wording" } },
    };
    for (const p of SEED_PAGES) {
      const shownBefore = json(p.merge(saved[p.slug]));
      const seeded = seedConfigFor(p, saved[p.slug]);
      expect(json(p.merge(seeded))).toEqual(shownBefore);
      expect(seedConfigFor(p, seeded)).toEqual(seeded);
    }
  });

  test("an old Homeschooling save becomes the new programme and keeps staff edits and the picture", () => {
    const seeded = seedConfigFor(page("homeschooling-page"), legacyHomeschooling) as typeof HOMESCHOOLING_DEFAULT_CONFIG & { pageConfig?: unknown };
    expect(seeded.title).toBe(HOMESCHOOLING_DEFAULT_CONFIG.title);
    expect(seeded.packages).toEqual(json(HOMESCHOOLING_DEFAULT_CONFIG.packages));
    expect(seeded.segments).toEqual(json(HOMESCHOOLING_DEFAULT_CONFIG.segments));
    expect(seeded.featuredImage).toBe("https://example.com/forest.jpg");
    expect((seeded as { activities?: unknown }).activities).toEqual(["Staff-edited activity"]);
    expect(seeded.formConfig.fields.parentName.label).toBe("Guardian name");
    expect(seeded.pageConfig).toBeUndefined();
    // Once seeded it is no longer treated as an old save, so later title edits stick.
    expect(mergeHomeschoolingConfig({ ...seeded, title: "Edited later" }).title).toBe("Edited later");
  });

  test("Team Building and Parties seeds carry the current content version so their text is used", () => {
    const tb = seedConfigFor(page("team-building-page"), { featuredMediaUrl: "x.jpg", content: { heading: "Old" } }) as typeof defaultTeamBuildingConfig;
    expect(tb.featuredMediaUrl).toBe("x.jpg");
    expect(tb.content.heading).toBe(defaultTeamBuildingConfig.content.heading);
    expect(mergeTeamBuildingConfig({ ...tb, content: { ...tb.content, heading: "Edited later" } }).content.heading).toBe("Edited later");
    const party = seedConfigFor(page("parties-page"), { featuredMediaUrl: "y.jpg", content: { heading: "Old" } }) as typeof defaultPartiesConfig;
    expect(party.featuredMediaUrl).toBe("y.jpg");
    expect(party.content.heading).toBe(defaultPartiesConfig.content.heading);
    expect(mergePartiesConfig({ ...party, content: { ...party.content, heading: "Edited later" } }).content.heading).toBe("Edited later");
  });

  test("editors and public pages share one rule and one set of defaults", () => {
    expect(mergeHomeschoolingConfig(null)).toBe(HOMESCHOOLING_DEFAULT_CONFIG);
    expect(mergeSchoolAdventuresConfig(null)).toBe(SCHOOL_ADVENTURES_DEFAULT_CONFIG);
    expect(mergeLittleForestPageConfig(null)).toBe(defaultPageConfig);
  });
});

describe("The seed file", () => {
  const rows = [{ slug: "homeschooling-page", updated_at: "2026-01-23T22:33:28.1+00:00", metadata: { pageConfig: legacyHomeschooling } }];
  const sql = buildSeedSql(rows, "2026-12-10T00:00:00.000Z");

  test("only updates an entry nobody has edited since it was read", () => {
    expect(sql).toContain("where slug = 'homeschooling-page'");
    expect(sql).toContain("and updated_at = '2026-01-23T22:33:28.1+00:00'::timestamptz");
    expect(sql).toContain("skipped (edited since, or already seeded)");
    expect(sql.match(/update public\.content_items/g)).toHaveLength(1);
  });

  test("inserts a page only when it has no entry, and never deletes anything", () => {
    expect(sql.match(/insert into public\.content_items/g)).toHaveLength(5);
    expect(sql.match(/where not exists/g)).toHaveLength(5);
    expect(sql).not.toMatch(/\bdelete\b|\btruncate\b|\bdrop\b/i);
    expect(sql.trimStart().split("\n").find((l) => !l.startsWith("--") && l.trim())).toBe("begin;");
    expect(sql.trimEnd().endsWith("commit;")).toBe(true);
  });

  test("refuses page text that would break out of the update block", () => {
    const bad = [{ ...rows[0], metadata: { pageConfig: { ...legacyHomeschooling, activities: ["x $do$ y"] } } }];
    expect(() => buildSeedSql(bad, "now")).toThrow("$do$");
  });

  test("can generate a guarded seed for Homeschooling only", () => {
    const selected = selectSeedPages("homeschooling-page");
    expect(selected.map((p) => p.slug)).toEqual(["homeschooling-page"]);
    const homeschoolSql = buildSeedSql(rows, "2026-12-10T00:00:00.000Z", selected);
    expect(homeschoolSql.match(/update public\.content_items/g)).toHaveLength(1);
    expect(homeschoolSql.match(/insert into public\.content_items/g)).toBeNull();
    expect(homeschoolSql).toContain("where slug = 'homeschooling-page'");
    for (const other of SEED_PAGES.filter((p) => p.slug !== "homeschooling-page")) {
      expect(homeschoolSql).not.toContain(`where slug = '${other.slug}'`);
    }
  });

  test("rejects an unknown single-page seed instead of touching every page", () => {
    expect(() => selectSeedPages("unknown-page")).toThrow("Unknown CMS page");
  });
});
