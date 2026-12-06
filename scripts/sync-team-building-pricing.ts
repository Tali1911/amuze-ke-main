import { readFileSync, writeFileSync } from "node:fs";
import ts from "typescript";

export const TB_START = "// BEGIN GENERATED TEAM BUILDING PRICING — run bun run sync:team-building; do not edit this block.";
export const TB_END = "// END GENERATED TEAM BUILDING PRICING";
const helperUrl = new URL("../src/utils/teamBuildingPricing.ts", import.meta.url);
const entryUrl = new URL("../supabase/functions/team-building-payment/index.ts", import.meta.url);
const USED = ["normalizeTbPricing", "estimateTeamBuilding", "tbRuleErrors", "tbShouldLock"];

/** The payment function is deployed as one file, so the shared pricing rules are inlined into it. */
export function generatedTeamBuildingBlock(): string {
  const javascript = ts
    .transpileModule(readFileSync(helperUrl, "utf8"), {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
    })
    .outputText.replace(/^export /gm, "");
  return [
    TB_START,
    `const { ${USED.join(", ")} }: Record<string, any> = (() => {`,
    javascript.trimEnd(),
    `return { ${USED.join(", ")} };`,
    "})();",
    TB_END,
  ].join("\n");
}

export function syncTeamBuildingPricing(check = false): void {
  const entry = readFileSync(entryUrl, "utf8");
  const start = entry.indexOf(TB_START);
  const end = entry.indexOf(TB_END);
  if (start < 0 || end < start) throw new Error("Team building pricing markers are missing from the payment function");
  const next = entry.slice(0, start) + generatedTeamBuildingBlock() + entry.slice(end + TB_END.length);
  if (check) {
    if (next !== entry) throw new Error("Payment function pricing is out of date: run bun run sync:team-building");
    return;
  }
  if (next !== entry) writeFileSync(entryUrl, next);
}

if (import.meta.main) syncTeamBuildingPricing(process.argv.includes("--check"));
