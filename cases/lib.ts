/** Shared by check, run, export and upload: loading cases, the pool limits, building rows. */
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Case } from "../src/types.ts";

export type Intent = Case["intent"];
export const INTENTS: Intent[] = ["CORPORATE_REGISTRY_LOOKUP_GENERAL", "SANCTIONS_SCREENING_MATCH_GENERAL"];
export const DATA_DIR = fileURLToPath(new URL("./data/", import.meta.url));
export const OUT_DIR = fileURLToPath(new URL("./out/", import.meta.url));

/** Node defaults, from the "Contribute Evaluation Data" page (17 Dec 2026). */
export const LIMITS = {
  prompt: { min: 16, max: 16_000 },
  answer: { min: 8, max: 32_000 },
  judgeReadsPrompt: 400,
  judgeReadsTruth: 700,
  rowBytes: 64 * 1024,
  bodyBytes: 32 * 1024 * 1024,
  rowsPerDay: 5_000,
  nearDuplicate: 0.85,
};

export interface Located {
  /** File name without .json. */
  label: string;
  /** "<file>.json[index]" */
  where: string;
  value: unknown;
}

export function loadDir(dir: string): { items: Located[]; problems: string[]; files: string[] } {
  const items: Located[] = [];
  const problems: string[] = [];
  if (!existsSync(dir)) return { items, problems: [`folder not found: ${dir}`], files: [] };
  const files = readdirSync(dir).filter((f) => f.endsWith(".json")).sort();
  if (files.length === 0) problems.push(`no .json files in ${dir}`);
  for (const file of files) {
    try {
      const parsed: unknown = JSON.parse(readFileSync(join(dir, file), "utf8"));
      if (!Array.isArray(parsed)) problems.push(`${file}: the top level must be an array of cases`);
      else parsed.forEach((value, i) => items.push({ label: basename(file, ".json"), where: `${file}[${i}]`, value }));
    } catch (e) {
      problems.push(`${file}: ${(e as Error).message}`);
    }
  }
  return { items, problems, files };
}

/** As the node does it: Unicode NFC, whitespace runs collapsed to one space, ends trimmed. */
export function normalize(text: string): string {
  return text.normalize("NFC").replace(/[\s\u0085]+/gu, " ").trim();
}
/** Characters after normalisation, counted as code points. */
export function length(text: string): number {
  return [...normalize(text)].length;
}
export function sha256(data: string | Uint8Array): string {
  return createHash("sha256").update(data).digest("hex");
}

export interface PoolRow {
  prompt: string;
  truth: string;
  chosen: string;
  rejected: string;
  label_kind: "preference_pair";
  intent_id: Intent;
  provenance: { source_kind: "llm"; source_url: string };
}
/** The text is drafted by AI agents from public records, so source_kind is "llm". Do not change it to "human". */
export function toRow(c: Case): PoolRow {
  return {
    prompt: c.prompt,
    truth: c.truth,
    chosen: c.chosen,
    rejected: c.rejected,
    label_kind: "preference_pair",
    intent_id: c.intent,
    provenance: { source_kind: "llm", source_url: c.proof_urls[0]! },
  };
}
/** The exact upload body for one intent. Ordered by id, so the hash depends on the content only. */
export function toBody(cases: Case[], intent: Intent): { rows: number; body: string } {
  const rows = cases
    .filter((c) => c.intent === intent)
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map((c) => JSON.stringify(toRow(c)));
  return { rows: rows.length, body: rows.map((r) => r + "\n").join("") };
}

/** Prints an error without a stack trace and exits 2 (a usage problem, not a finding). */
export function die(message: string): never {
  console.error(message);
  process.exit(2);
}
