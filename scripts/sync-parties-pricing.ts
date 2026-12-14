import { readFileSync, writeFileSync } from "node:fs";
import ts from "typescript";

export const PARTY_START = "// BEGIN GENERATED PARTIES PRICING — run bun run sync:parties; do not edit this block.";
export const PARTY_END = "// END GENERATED PARTIES PRICING";
const helperUrl = new URL("../src/utils/partiesPricing.ts", import.meta.url);
const entryUrl = new URL("../supabase/functions/parties-payment/index.ts", import.meta.url);
const USED = ["normalizePartiesPricing", "estimateParty", "partyRuleErrors", "partyShouldLock", "partyAgeBand", "partyAgeBandFromTurningAge", "partyAgeRuleErrors"];

/** The payment function is deployed as one file, so the shared pricing rules are inlined into it. */
export function generatedPartiesBlock(): string {
  const javascript = ts
    .transpileModule(readFileSync(helperUrl, "utf8"), {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
    })
    .outputText.replace(/^export /gm, "");
  return [
    PARTY_START,
    `const { ${USED.join(", ")} }: Record<string, any> = (() => {`,
    javascript.trimEnd(),
    `return { ${USED.join(", ")} };`,
    "})();",
    PARTY_END,
  ].join("\n");
}

export function syncPartiesPricing(check = false): void {
  const entry = readFileSync(entryUrl, "utf8");
  const start = entry.indexOf(PARTY_START);
  const end = entry.indexOf(PARTY_END);
  if (start < 0 || end < start) throw new Error("Parties pricing markers are missing from the payment function");
  const next = entry.slice(0, start) + generatedPartiesBlock() + entry.slice(end + PARTY_END.length);
  if (check) {
    if (next !== entry) throw new Error("Payment function pricing is out of date: run bun run sync:parties");
    return;
  }
  if (next !== entry) writeFileSync(entryUrl, next);
}

if (import.meta.main) syncPartiesPricing(process.argv.includes("--check"));
