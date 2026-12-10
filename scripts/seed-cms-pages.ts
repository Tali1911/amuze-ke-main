/** Reads the live CMS entries and writes the seed SQL file. Run with `bun run seed:cms`. */
import { readFileSync, writeFileSync } from "node:fs";
import { buildSeedSql, SavedRow, selectSeedPages } from "./cms-seed";

const args = process.argv.slice(2).filter((arg) => arg !== "--");
if (args.length > 1) throw new Error("Pass at most one CMS page slug, for example: bun run seed:cms -- homeschooling-page");
const pages = selectSeedPages(args[0]);
const OUT = pages.length === 1
  ? `supabase/legacy-sql/20261211_seed_${pages[0].slug.replace(/-/g, "_")}.sql`
  : "supabase/legacy-sql/20261211_seed_cms_pages.sql";
const client = readFileSync("src/integrations/supabase/client.ts", "utf8");
const url = client.match(/https:\/\/[a-z0-9]+\.supabase\.co/)?.[0];
const key = client.match(/eyJ[\w.-]+/)?.[0];
if (!url || !key) throw new Error("Could not find the project address or public key in the database client file.");

const slugs = pages.map((p) => p.slug).join(",");
const response = await fetch(
  `${url}/rest/v1/content_items?select=slug,updated_at,metadata&content_type=eq.experience_page&slug=in.(${slugs})`,
  { headers: { apikey: key, Authorization: `Bearer ${key}` } },
);
if (!response.ok) throw new Error(`Could not read the saved pages (${response.status}). Nothing was written.`);
const rows = (await response.json()) as SavedRow[];

writeFileSync(OUT, buildSeedSql(rows, new Date().toISOString(), pages));
for (const page of pages) {
  const row = rows.find((r) => r.slug === page.slug);
  console.log(`${page.slug}: ${row ? `update (last saved ${row.updated_at})` : "insert (no saved entry)"}`);
}
console.log(`Wrote ${OUT}`);
