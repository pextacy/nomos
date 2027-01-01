/**
 * Runs every case and compares the answer with what the primary source says.
 * Usage: node cases/run.ts [--url <base url>] [--intent <INTENT>] [--id <text>] [--gap <ms>] [--data <folder>] [--out <folder>]
 *
 * Without --url the handler of src/ runs in this process; GLEIF is still called over the network.
 * An unavailable source is "not run": it says nothing about the answer, so it is neither a pass nor a fail.
 * Exit code: 0 all passed, 1 at least one failed, 2 none failed but some did not run.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs } from "node:util";
import type { Case, ListMeta, RegistryAnswer, SanctionsAnswer, SanctionsQuery, Verdict } from "../src/types.ts";
import { check } from "./check.ts";
import { DATA_DIR, INTENTS, OUT_DIR, die } from "./lib.ts";
import type { Intent } from "./lib.ts";

type Outcome = "pass" | "fail" | "not run";
interface Result {
  id: string;
  intent: Intent;
  category: string;
  outcome: Outcome;
  /** What differed, or why the case did not run. */
  notes: string[];
  expected: Case["expected"];
  got: { verdict: unknown; active?: unknown; matched?: unknown; ids: string[]; summary: unknown; data_dates: unknown[] } | null;
  ms: number;
}
type Call = (request: Request) => Promise<Response>;

const USAGE = "Usage: node cases/run.ts [--url <base url>] [--intent <INTENT>] [--id <text>] [--gap <ms>] [--data <folder>] [--out <folder>]";
const REGISTRY: Intent = "CORPORATE_REGISTRY_LOOKUP_GENERAL";
const PATHS: Record<Intent, string> = { CORPORATE_REGISTRY_LOOKUP_GENERAL: "/registry", SANCTIONS_SCREENING_MATCH_GENERAL: "/sanctions" };
/** must_include has to be among this many leading candidates. */
const TOP = 5;
const TIMEOUT_MS = 60_000;
const RETRY_AFTER_MS = 30_000;
/** After this many cases in a row that did not run, the rest of the intent is skipped. */
const GIVE_UP_AFTER = 3;
/** Rate limits and unavailable upstreams or gateways. A 500 is our own bug and fails the case. */
const UNAVAILABLE = [429, 502, 503, 504];

class NotRun extends Error {}

async function localCall(): Promise<Call> {
  const { createHandler } = await import("../src/handler.ts");
  const { lookupCompany } = await import("../src/registry.ts");
  const { createScreener, loadBundle } = await import("../src/sanctions.ts");
  let lists: ListMeta[] = [];
  let screen: (query: SanctionsQuery) => SanctionsAnswer | Promise<SanctionsAnswer>;
  let missing: string | null = null;
  try {
    const bundle = await loadBundle();
    lists = bundle.lists;
    screen = createScreener(bundle);
  } catch (e) {
    // The registry cases can still run without the lists.
    missing = `the lists did not load: ${(e as Error).message}`;
    screen = () => {
      throw new Error("no lists");
    };
  }
  const handle = createHandler({ lookupCompany, screen, lists, onError: (event, name) => console.error(`  ${event} ${name}`) });
  return async (request) => {
    if (missing !== null && new URL(request.url).pathname.endsWith(PATHS.SANCTIONS_SCREENING_MATCH_GENERAL)) throw new NotRun(missing);
    return handle(request);
  };
}

async function remoteCall(request: Request): Promise<Response> {
  try {
    return await fetch(request);
  } catch (e) {
    const error = e as Error & { cause?: { code?: string } };
    throw new NotRun(`network error: ${error.cause?.code ?? error.message}`);
  }
}

async function ask(call: Call, base: string, c: Case): Promise<{ status: number; body: unknown }> {
  const url = new URL(base.replace(/\/$/, "") + PATHS[c.intent]);
  for (const [k, v] of Object.entries(c.params)) url.searchParams.set(k, String(v));
  const request = new Request(url, { headers: { "User-Agent": "nomos/0.1", Accept: "application/json" }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  const response = await call(request);
  if (UNAVAILABLE.includes(response.status)) throw new NotRun(`HTTP ${response.status}: source or service unavailable`);
  let text: string;
  try {
    text = await response.text();
  } catch (e) {
    throw new NotRun(`network error while reading the answer: ${(e as Error).message}`);
  }
  try {
    return { status: response.status, body: JSON.parse(text) };
  } catch {
    return { status: response.status, body: null };
  }
}

function judge(c: Case, status: number, body: unknown): { notes: string[]; got: Result["got"] } {
  if (status !== 200) return { notes: [`HTTP ${status}, which the network counts as unanswered`], got: null };
  if (typeof body !== "object" || body === null || !("verdict" in body)) return { notes: ["the answer is not JSON with a verdict"], got: null };
  const notes: string[] = [];
  const x = c.expected;
  const verdict = (body as { verdict: Verdict }).verdict;
  const accepted = [x.verdict, ...(x.also_ok ?? [])];
  if (!accepted.includes(verdict)) notes.push(`verdict: expected ${accepted.join(" or ")}, got ${verdict}`);

  let ids: string[];
  /** Ids the answer presents as a match, as opposed to a mere candidate. */
  let asMatch: string[];
  let got: NonNullable<Result["got"]>;
  if (c.intent === REGISTRY) {
    const a = body as RegistryAnswer;
    const main = a.lei ? [a.lei] : [];
    ids = [...new Set([...main, ...(a.candidates ?? []).map((m) => m.lei)])];
    asMatch = verdict === "match" ? main : [];
    got = { verdict, active: a.active, ids, summary: a.summary, data_dates: [a.source?.data_date ?? null] };
    // With an accepted second verdict the service may honestly leave the status open.
    const open = a.active === null && verdict !== x.verdict && accepted.includes(verdict);
    if (x.active !== undefined && a.active !== x.active && !open) notes.push(`active: expected ${x.active}, got ${a.active}`);
  } else {
    const a = body as SanctionsAnswer;
    ids = (a.matches ?? []).map((m) => `${m.list}:${m.entry_id}`);
    asMatch = verdict === "match" ? ids : [];
    got = { verdict, matched: a.matched, ids, summary: a.summary, data_dates: (a.sources ?? []).map((s) => s.data_date) };
    // `matched` is the scored field of the live schema, so it must agree with the verdict.
    const matched = { match: true, possible: null, none: false }[verdict];
    if (a.matched !== matched) notes.push(`matched is ${a.matched}, but the verdict is ${verdict}`);
  }
  for (const id of x.must_include ?? []) if (!ids.slice(0, TOP).includes(id)) notes.push(`${id} is not among the top ${TOP} candidates`);
  for (const id of x.must_exclude ?? []) if (asMatch.includes(id)) notes.push(`${id} was returned as a match`);
  return { notes, got };
}

async function runCase(call: Call, base: string, c: Case): Promise<Result> {
  const start = performance.now();
  const finish = (outcome: Outcome, notes: string[], got: Result["got"] = null): Result => ({
    id: c.id, intent: c.intent, category: c.category, outcome, notes, expected: c.expected, got, ms: Math.round(performance.now() - start),
  });
  try {
    const { status, body } = await ask(call, base, c);
    const { notes, got } = judge(c, status, body);
    return finish(notes.length > 0 ? "fail" : "pass", notes, got);
  } catch (e) {
    if (e instanceof NotRun) return finish("not run", [e.message]);
    return finish("fail", [`error in the service or the runner: ${(e as Error).message}`]);
  }
}

async function main(): Promise<void> {
  let args;
  try {
    args = parseArgs({
      options: {
        url: { type: "string" },
        intent: { type: "string" },
        id: { type: "string" },
        gap: { type: "string", default: "5000" },
        data: { type: "string", default: DATA_DIR },
        out: { type: "string", default: OUT_DIR },
      },
    }).values;
  } catch (e) {
    die(`${(e as Error).message}\n${USAGE}`);
  }
  const gap = Number(args.gap);
  if (args.gap.trim() === "" || !Number.isFinite(gap) || gap < 0) die("--gap must be a number of milliseconds.");
  if (args.intent !== undefined && !INTENTS.includes(args.intent as Intent)) die(`Unknown intent. Use one of: ${INTENTS.join(", ")}`);
  if (args.url !== undefined && !/^https?:$/.test(URL.canParse(args.url) ? new URL(args.url).protocol : "")) die("--url must be an http or https URL.");

  const { cases: all, errors } = check(args.data);
  if (errors.length > 0) console.error(`${errors.length} errors from cases/check.ts; cases that are not valid are left out.`);
  const { intent, id } = args;
  const cases = all.filter((c) => (intent === undefined || c.intent === intent) && (id === undefined || c.id.includes(id)));
  if (cases.length === 0) die("There are no valid cases to run.");

  const target = args.url ?? "local src/";
  const base = args.url ?? "http://localhost";
  const call = args.url === undefined ? await localCall() : remoteCall;
  console.log(`${cases.length} cases against ${target}`);

  const startedAt = new Date().toISOString();
  const results: Result[] = [];
  const streak: Record<Intent, number> = { CORPORATE_REGISTRY_LOOKUP_GENERAL: 0, SANCTIONS_SCREENING_MATCH_GENERAL: 0 };
  let lastRegistryCall = -Infinity;
  for (const c of cases) {
    const run = async () => {
      if (c.intent === REGISTRY) await sleep(Math.max(0, lastRegistryCall + gap - performance.now()));
      const result = await runCase(call, base, c);
      if (c.intent === REGISTRY) lastRegistryCall = performance.now();
      return result;
    };
    let result: Result;
    if (streak[c.intent] >= GIVE_UP_AFTER) {
      const notes = [`skipped: ${GIVE_UP_AFTER} cases in a row did not run`];
      result = { id: c.id, intent: c.intent, category: c.category, outcome: "not run", notes, expected: c.expected, got: null, ms: 0 };
    } else {
      result = await run();
      if (result.outcome === "not run" && c.intent === REGISTRY) {
        console.log(`  ${c.id}: ${result.notes.join("; ")}. One more try in ${RETRY_AFTER_MS / 1000} s.`);
        await sleep(RETRY_AFTER_MS);
        result = await run();
      }
      streak[c.intent] = result.outcome === "not run" ? streak[c.intent] + 1 : 0;
    }
    results.push(result);
    console.log(`${result.outcome.toUpperCase().padEnd(8)} ${c.id}${result.notes.map((n) => `\n           ${n}`).join("")}`);
  }

  const count = (list: Result[]) => {
    const n = (o: Outcome) => list.filter((r) => r.outcome === o).length;
    return { pass: n("pass"), fail: n("fail"), "not run": n("not run"), total: list.length };
  };
  const rows = INTENTS.flatMap((i) => {
    const list = results.filter((r) => r.intent === i);
    return [...new Set(list.map((r) => r.category))].sort().map((category) => ({
      intent: i.replace("_GENERAL", ""), category, ...count(list.filter((r) => r.category === category)),
    }));
  });
  const totals = count(results);
  console.table([...rows, { intent: "TOTAL", category: "", ...totals }]);

  mkdirSync(args.out, { recursive: true });
  const file = join(args.out, "results.json");
  const filter = { intent: intent ?? null, id: id ?? null };
  const report = { target, started_at: startedAt, finished_at: new Date().toISOString(), filter, check_errors: errors.length, totals, by_category: rows, results };
  writeFileSync(file, JSON.stringify(report, null, 2) + "\n");
  console.log(file);
  process.exitCode = totals.fail > 0 ? 1 : totals["not run"] > 0 ? 2 : 0;
}
main().catch((e: unknown) => die((e as Error).message));
