import { readFileSync, writeFileSync } from "node:fs";
import ts from "typescript";

export const PACKING_START = "// BEGIN GENERATED PACKING EMAIL — run bun run sync:packing-email; do not edit this block.";
export const PACKING_END = "// END GENERATED PACKING EMAIL";
const helperUrl = new URL("../supabase/functions/send-confirmation-email/packingList.ts", import.meta.url);
const entryUrl = new URL("../supabase/functions/send-confirmation-email/index.ts", import.meta.url);
const originalImport = 'import { buildPackingEmail, isPackingCampType, kenyaTodayKey, normalizePackingConfig } from "./packingList.ts";';

/** Keep dashboard single-file deployments independent of sibling-file uploads. */
export function generatedPackingBlock(): string {
  const source = readFileSync(helperUrl, "utf8");
  const javascript = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
  }).outputText.replace(/^export /gm, "");
  return [
    PACKING_START,
    "const { buildPackingEmail, isPackingCampType, kenyaTodayKey, normalizePackingConfig } = (() => {",
    javascript.trimEnd(),
    "return { buildPackingEmail, isPackingCampType, kenyaTodayKey, normalizePackingConfig };",
    "})();",
    PACKING_END,
  ].join("\n");
}

export function syncPackingEmail(check = false): void {
  const entry = readFileSync(entryUrl, "utf8");
  const start = entry.indexOf(PACKING_START);
  const end = entry.indexOf(PACKING_END);
  let updated: string;
  if (start >= 0 && end > start) {
    updated = entry.slice(0, start) + generatedPackingBlock() + entry.slice(end + PACKING_END.length);
  } else if (entry.includes(originalImport)) {
    updated = entry.replace(originalImport, generatedPackingBlock());
  } else {
    throw new Error("Packing-email import or generated block not found; refusing to overwrite the email function.");
  }
  if (check && updated !== entry) {
    throw new Error("Packing email is out of sync. Run bun run sync:packing-email before deploying.");
  }
  if (!check && updated !== entry) writeFileSync(entryUrl, updated);
}

if (import.meta.main) {
  syncPackingEmail(process.argv.includes("--check"));
  console.log("Packing email deployment block is synchronized.");
}