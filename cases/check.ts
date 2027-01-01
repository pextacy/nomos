/** Validates cases/data/*.json. Usage: node cases/check.ts [--data <folder>] [--quiet] */
import { parseArgs } from "node:util";
import { pathToFileURL } from "node:url";
import type { Case, Verdict } from "../src/types.ts";
import { DATA_DIR, INTENTS, LIMITS, die, length, loadDir, normalize, toRow } from "./lib.ts";
import type { Intent } from "./lib.ts";
import { measureForm, repeatedOpenings } from "./form.ts";
import type { FormReport } from "./form.ts";

export interface CheckReport {
  cases: Case[];
  errors: string[];
  warnings: string[];
  files: string[];
  /** How far form alone tells the good samples from the bad ones; null for a set too small to measure. */
  form: FormReport | null;
}

const VERDICTS: Verdict[] = ["match", "possible", "none"];
const CASE_KEYS = ["id", "intent", "category", "prompt", "params", "expected", "truth", "chosen", "rejected", "proof_urls", "data_date", "why_hard"];
const EXPECTED_KEYS = ["verdict", "also_ok", "must_include", "must_exclude", "active"];
/** The live intents' parameters: required first, then the extra ones our service accepts. */
const PARAMS: Record<Intent, { required: string[]; optional: string[] }> = {
  CORPORATE_REGISTRY_LOOKUP_GENERAL: { required: ["company", "jurisdiction"], optional: [] },
  SANCTIONS_SCREENING_MATCH_GENERAL: { required: ["name"], optional: ["country", "birth_year", "type"] },
};
const MAX_PAIR_CHARS = 2_000;
/** Below this number of pairs a share says little. */
const MIN_PAIRS = 20;
/** The aim is that form alone is right in at most 60% of the pairs; one standard error is allowed for chance. */
const formLimit = (pairs: number) => 0.6 + 0.5 / Math.sqrt(pairs);

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isStrings = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === "string");

function isIsoDate(v: unknown): v is string {
  if (typeof v !== "string") return false;
  const m = /^(\d{4}-\d{2}-\d{2})(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})?)?$/.exec(v);
  if (!m || Number.isNaN(Date.parse(v))) return false;
  // Rejects dates such as 2026-02-30, which Date.parse may roll over.
  return new Date(`${m[1]}T00:00:00Z`).toISOString().startsWith(m[1]!);
}

/** ISO 17442: letters become numbers (A = 10), and the whole number modulo 97 is 1. */
export function isLei(id: string): boolean {
  if (!/^[A-Z0-9]{18}\d{2}$/.test(id)) return false;
  let rest = 0;
  for (const ch of id) for (const d of String(parseInt(ch, 36))) rest = (rest * 10 + Number(d)) % 97;
  return rest === 1;
}

function checkCase(label: string, v: unknown): { errors: string[]; warnings: string[] } {
  const errors: string[] = [];
  const warnings: string[] = [];
  const done = () => ({ errors, warnings });
  if (!isObject(v)) {
    errors.push("is not an object");
    return done();
  }
  for (const k of Object.keys(v)) if (!CASE_KEYS.includes(k)) errors.push(`unknown field "${k}"`);
  for (const k of ["id", "category", "prompt", "truth", "chosen", "rejected", "why_hard"]) {
    const text = v[k];
    if (typeof text !== "string" || normalize(text) === "") errors.push(`${k} must be a non-empty string`);
  }
  if (!INTENTS.includes(v.intent as Intent)) errors.push(`unknown intent ${JSON.stringify(v.intent)}`);
  if (!isObject(v.params)) errors.push("params must be an object");
  if (!isObject(v.expected)) errors.push("expected must be an object");
  if (!isStrings(v.proof_urls) || v.proof_urls.length === 0) errors.push("proof_urls must be a non-empty array of strings");
  if (!isIsoDate(v.data_date)) errors.push("data_date must be an ISO date");
  else if (Date.parse(v.data_date) > Date.now() + 86_400_000) errors.push(`data_date ${v.data_date} is in the future`);
  if (errors.some((e) => !e.startsWith("unknown field"))) return done();

  const c = v as unknown as Case;
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(c.id)) errors.push("id must be kebab-case");
  if (!c.id.startsWith(`${label}-`)) errors.push(`id must start with the file name, "${label}-"`);

  // Text limits
  for (const k of ["prompt", "truth", "chosen", "rejected"] as const) {
    const { min, max } = k === "prompt" ? LIMITS.prompt : LIMITS.answer;
    const n = length(c[k]);
    if (n < min || n > max) errors.push(`${k} has ${n} characters; the pool takes ${min} to ${max}`);
    if (/\p{Cs}/u.test(c[k])) errors.push(`${k} is not valid Unicode`);
    if (/(?![\t\n\r])\p{Cc}/u.test(c[k])) errors.push(`${k} has control characters`);
  }
  if (length(c.prompt) > LIMITS.judgeReadsPrompt) warnings.push(`prompt has ${length(c.prompt)} characters; the judge reads the first ${LIMITS.judgeReadsPrompt}`);
  if (length(c.truth) > LIMITS.judgeReadsTruth) warnings.push(`truth has ${length(c.truth)} characters; the judge reads the first ${LIMITS.judgeReadsTruth}`);
  const same = (a: string, b: string) => normalize(a).toLowerCase() === normalize(b).toLowerCase();
  if (same(c.chosen, c.rejected)) errors.push("chosen and rejected are the same");
  if (same(c.truth, c.rejected)) errors.push("truth and rejected are the same");
  if (same(c.truth, c.chosen)) errors.push("truth and chosen are the same");

  // Parameters
  const { required, optional } = PARAMS[c.intent];
  for (const k of required) if (typeof c.params[k] !== "string" || normalize(c.params[k]) === "") errors.push(`params.${k} is required`);
  for (const [k, p] of Object.entries(c.params)) {
    if (!required.includes(k) && !optional.includes(k)) errors.push(`unknown parameter "${k}"`);
    else if (k === "birth_year" ? !Number.isInteger(p) : typeof p !== "string") errors.push(`params.${k} has the wrong type`);
  }
  const subject = c.params[required[0]!];
  if (typeof subject === "string" && !normalize(c.prompt).toLowerCase().includes(normalize(subject).toLowerCase())) {
    warnings.push(`the prompt does not contain params.${required[0]} ("${subject}")`);
  }

  // Expected answer
  const x = c.expected;
  for (const k of Object.keys(x)) if (!EXPECTED_KEYS.includes(k)) errors.push(`unknown field expected.${k}`);
  if (!VERDICTS.includes(x.verdict)) errors.push(`unknown verdict ${JSON.stringify(x.verdict)}`);
  if (x.also_ok !== undefined) {
    if (!Array.isArray(x.also_ok) || !x.also_ok.every((a) => VERDICTS.includes(a))) errors.push("expected.also_ok must be an array of verdicts");
    else if (new Set([x.verdict, ...x.also_ok]).size === 3) errors.push("expected accepts every verdict, so the case tests nothing");
  }
  const registry = c.intent === "CORPORATE_REGISTRY_LOOKUP_GENERAL";
  for (const k of ["must_include", "must_exclude"] as const) {
    const ids = x[k];
    if (ids === undefined) continue;
    if (!isStrings(ids)) {
      errors.push(`expected.${k} must be an array of strings`);
      continue;
    }
    for (const id of ids) {
      if (registry ? !isLei(id) : !/^(OFAC_SDN|UN_SC|EU_FSF):\S/.test(id)) {
        errors.push(`expected.${k}: "${id}" is not ${registry ? "a valid LEI (check digits included)" : 'of the form "<ListId>:<entry id>"'}`);
      }
    }
  }
  const include = isStrings(x.must_include) ? x.must_include : [];
  const exclude = isStrings(x.must_exclude) ? x.must_exclude : [];
  for (const id of include) if (exclude.includes(id)) errors.push(`${id} is in both must_include and must_exclude`);
  if (x.verdict === "match" && include.length === 0) warnings.push("the verdict is match but must_include names no entry");
  if (x.active !== undefined) {
    if (!registry) errors.push("expected.active is for the registry intent only");
    else if (x.active !== null && typeof x.active !== "boolean") errors.push("expected.active must be true, false or null");
    else if (x.verdict === "none" && x.active !== null) errors.push("expected.active must be null when the verdict is none");
  }

  // Proof
  for (const url of c.proof_urls) {
    try {
      const u = new URL(url);
      if (u.protocol !== "https:") errors.push(`proof link is not https: ${url}`);
      if (u.username || u.password) errors.push(`proof link holds credentials: ${u.host}`);
    } catch {
      errors.push(`proof link is not a URL: ${url}`);
    }
  }
  const bytes = Buffer.byteLength(JSON.stringify(toRow(c)));
  if (bytes > LIMITS.rowBytes) errors.push(`the row is ${bytes} bytes; the pool takes ${LIMITS.rowBytes}`);
  return done();
}

// ------------------------------------------------------------- similarity
/** The node does not publish its measure, so we take the highest of three common ones. */
export function similarity(a: string, b: string): number {
  const x = simplify(a);
  const y = simplify(b);
  if (x === y) return 1;
  return Math.max(editRatio(x, y), dice(trigrams(x), trigrams(y)), jaccard(new Set(x.split(" ")), new Set(y.split(" "))));
}
function simplify(text: string): string {
  const plain = normalize(text).toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();
  return [...plain].slice(0, MAX_PAIR_CHARS).join("");
}
function editRatio(a: string, b: string): number {
  const s = [...a];
  const t = [...b];
  let row = t.map((_, j) => j + 1);
  s.forEach((ch, i) => {
    let diagonal = i;
    let left = i + 1;
    row = row.map((up, j) => {
      left = Math.min(up + 1, left + 1, diagonal + (t[j] === ch ? 0 : 1));
      diagonal = up;
      return left;
    });
  });
  const distance = row.at(-1) ?? s.length;
  return 1 - distance / Math.max(s.length, t.length, 1);
}
function trigrams(text: string): Set<string> {
  const chars = [...` ${text} `];
  return new Set(chars.slice(2).map((_, i) => chars.slice(i, i + 3).join("")));
}
function shared(a: Set<string>, b: Set<string>): number {
  let n = 0;
  for (const t of a) if (b.has(t)) n++;
  return n;
}
const dice = (a: Set<string>, b: Set<string>) => (2 * shared(a, b)) / Math.max(a.size + b.size, 1);
const jaccard = (a: Set<string>, b: Set<string>) => shared(a, b) / Math.max(a.size + b.size - shared(a, b), 1);

// ------------------------------------------------------------------ whole set
/** Params as the service sees them: the order of the keys, upper case and spacing change nothing. */
function question(c: Case): string {
  const params = Object.entries(c.params).map(([k, v]) => [k, typeof v === "string" ? normalize(v).toLowerCase() : v] as const);
  return JSON.stringify(params.sort(([a], [b]) => (a < b ? -1 : 1)));
}

function checkForm(cases: Case[]): { form: FormReport | null; warnings: string[] } {
  if (cases.length < MIN_PAIRS) return { form: null, warnings: [] };
  const warnings: string[] = [];
  const percent = (n: number) => `${(n * 100).toFixed(0)}%`;
  // Each intent is a file of its own in the pool, so it must hold on its own too.
  for (const [where, list] of [["", cases], ...INTENTS.map((i) => [` in ${i}`, cases.filter((c) => c.intent === i)])] as [string, Case[]][]) {
    if (list.length < MIN_PAIRS || (where && list.length === cases.length)) continue;
    const { rules, combined } = measureForm(list);
    const limit = formLimit(list.length);
    for (const r of rules) if (r.right > limit) warnings.push(`form: "${r.name}" alone tells good from bad in ${percent(r.right)} of the pairs${where}; the aim is 60%`);
    if (combined > limit) warnings.push(`form: all properties together tell good from bad in ${percent(combined)} of the pairs${where}; the aim is 60%`);
  }
  for (const k of ["chosen", "rejected"] as const) {
    for (const { opening, times } of repeatedOpenings(cases.map((c) => c[k]))) warnings.push(`form: ${times} ${k} samples open with "${opening}"`);
  }
  return { form: measureForm(cases), warnings };
}

export function check(dir: string): CheckReport {
  const { items, problems, files } = loadDir(dir);
  const errors = [...problems];
  const warnings: string[] = [];
  const cases: Case[] = [];
  for (const { label, where, value } of items) {
    const id = isObject(value) && typeof value.id === "string" ? value.id : "no id";
    const found = checkCase(label, value);
    errors.push(...found.errors.map((e) => `${where} (${id}): ${e}`));
    warnings.push(...found.warnings.map((w) => `${where} (${id}): ${w}`));
    if (found.errors.length === 0) cases.push(value as Case);
  }

  // Ids and prompts are compared for every readable case, so one error does not hide another.
  const readable = items.filter(({ value: v }) => isObject(v) && typeof v.id === "string" && typeof v.prompt === "string");
  const ids = new Map<string, string>();
  for (const { where, value } of readable) {
    const { id } = value as Case;
    if (ids.has(id)) errors.push(`${where}: id "${id}" is already used in ${ids.get(id)}`);
    else ids.set(id, where);
  }
  readable.forEach((a, i) => {
    for (const b of readable.slice(i + 1)) {
      const p = a.value as Case;
      const q = b.value as Case;
      if (p.intent !== q.intent) continue;
      const pair = `${a.where} (${p.id}) and ${b.where} (${q.id})`;
      if (normalize(p.prompt) === normalize(q.prompt)) {
        errors.push(`${pair}: the same prompt after normalisation`);
        continue;
      }
      if (isObject(p.params) && isObject(q.params) && question(p) === question(q)) warnings.push(`${pair}: the same intent and params, so the service is asked the same thing twice`);
      const s = similarity(p.prompt, q.prompt);
      const text = `${pair}: prompts are ${(s * 100).toFixed(1)}% similar`;
      if (s >= LIMITS.nearDuplicate) errors.push(`${text}; the pool rejects 85% or more`);
      else if (s >= LIMITS.nearDuplicate - 0.1) warnings.push(`${text}, close to the 85% limit`);
    }
  });

  const share = (list: Case[]) => list.filter((c) => c.expected.verdict === "none").length;
  if (cases.length > 0 && share(cases) * 3 < cases.length) {
    errors.push(`only ${share(cases)} of ${cases.length} valid cases have the verdict "none"; at least one third is needed`);
  }
  for (const intent of INTENTS) {
    const list = cases.filter((c) => c.intent === intent);
    if (list.length > 0 && share(list) * 3 < list.length) warnings.push(`${intent}: only ${share(list)} of ${list.length} cases have the verdict "none"`);
    if (list.length > LIMITS.rowsPerDay) warnings.push(`${intent}: ${list.length} rows; the pool admits ${LIMITS.rowsPerDay} a day per contributor`);
  }
  const { form, warnings: byForm } = checkForm(cases);
  warnings.push(...byForm);
  return { cases, errors, warnings, files, form };
}

function main(): void {
  let args;
  try {
    args = parseArgs({ options: { data: { type: "string", default: DATA_DIR }, quiet: { type: "boolean", default: false } } }).values;
  } catch (e) {
    die(`${(e as Error).message}\nUsage: node cases/check.ts [--data <folder>] [--quiet]`);
  }
  const { cases, errors, warnings, files, form } = check(args.data);
  console.log(`${files.length} files, ${cases.length} valid cases`);
  console.table(
    Object.fromEntries(
      INTENTS.map((intent) => {
        const list = cases.filter((c) => c.intent === intent);
        const n = (v: Verdict) => list.filter((c) => c.expected.verdict === v).length;
        return [intent, { cases: list.length, match: n("match"), possible: n("possible"), none: n("none"), "none %": list.length ? Math.round((n("none") / list.length) * 100) : 0 }];
      }),
    ),
  );
  if (form) {
    const columns = { all: form, ...Object.fromEntries(INTENTS.map((i) => [i.split("_")[0]!.toLowerCase(), measureForm(cases.filter((c) => c.intent === i))])) };
    const row = (value: (f: FormReport) => number) => Object.fromEntries(Object.entries(columns).map(([k, f]) => [k, Number(value(f).toFixed(2))]));
    console.log("Share of pairs that form alone gets right (0.50 is chance, the aim is at most 0.60):");
    console.table({
      ...Object.fromEntries(form.rules.map(({ name }) => [name, row((f) => f.rules.find((r) => r.name === name)!.right)])),
      "all together": row((f) => f.combined),
      "length, good / bad": row((f) => f.lengthRatio),
    });
  }
  if (!args.quiet) for (const w of warnings) console.log(`warning  ${w}`);
  for (const e of errors) console.log(`ERROR    ${e}`);
  console.log(`${errors.length} errors, ${warnings.length} warnings`);
  process.exitCode = errors.length > 0 ? 1 : 0;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
