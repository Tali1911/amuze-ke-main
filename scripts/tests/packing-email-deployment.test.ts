import { describe, expect, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { generatedPackingBlock, PACKING_END, PACKING_START, syncPackingEmail } from "../sync-packing-email";
import { buildPackingEmail, normalizePackingConfig } from "../../supabase/functions/send-confirmation-email/packingList";

const entryUrl = new URL("../../supabase/functions/send-confirmation-email/index.ts", import.meta.url);

describe("packing email deployment", () => {
  test("index.ts bundles when it is the only uploaded source file", async () => {
    const directory = await mkdtemp(join(tmpdir(), "packing-deploy-"));
    try {
      const entry = join(directory, "index.ts");
      await writeFile(entry, await readFile(entryUrl, "utf8"));
      const result = await Bun.build({
        entrypoints: [entry],
        target: "browser",
        external: ["https://*", "npm:*"],
        write: false,
      });
      expect(result.logs.filter((log) => log.level === "error")).toEqual([]);
      expect(result.success).toBe(true);
      expect(result.outputs.length).toBe(1);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  test("the shipped packing implementation stays synchronized with the CMS helper", async () => {
    expect(() => syncPackingEmail(true)).not.toThrow();
    const entry = await readFile(entryUrl, "utf8");
    const start = entry.indexOf(PACKING_START);
    const end = entry.indexOf(PACKING_END);
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    const block = entry.slice(start, end + PACKING_END.length);
    expect(block).toBe(generatedPackingBlock());
    // The generated block is plain JavaScript and has no external services or side effects.
    const shipped = new Function(`${block}\nreturn { buildPackingEmail, normalizePackingConfig };`)() as {
      buildPackingEmail: typeof buildPackingEmail;
      normalizePackingConfig: typeof normalizePackingConfig;
    };
    const saved = { everydayItems: ["CMS packing item"], bikeDays: { karura: ["Mon"], ngong: ["Fri"] } };
    const config = normalizePackingConfig(saved, "end-year");
    expect(shipped.normalizePackingConfig(saved, "end-year")).toEqual(config);
    for (const location of ["Karura Gate F", "Ngong Sanctuary"]) {
      const input = {
        config, location, today: "2026-12-04",
        children: [{ childName: "Deployment Test", ageRange: "4-6", selectedDates: ["2026-12-07", "2026-12-11"] }],
      };
      expect(shipped.buildPackingEmail(input)).toEqual(buildPackingEmail(input));
      expect(shipped.buildPackingEmail({ ...input, config: { ...config, enabled: false } })).toBeNull();
    }
  });
});