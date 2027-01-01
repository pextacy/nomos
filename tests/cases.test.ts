/** The case tools, on invented cases in a temporary folder. Never on cases/data, which must stay private. */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { check, isLei, similarity } from "../cases/check.ts";
import { length, sha256, toBody, toRow } from "../cases/lib.ts";
import type { Case } from "../src/types.ts";
import { lei } from "./helpers.ts";

const root = fileURLToPath(new URL("..", import.meta.url));

const sanction = (id: string, prompt: string, over: Partial<Case> = {}): Case => ({
  id: `demo-${id}`, intent: "SANCTIONS_SCREENING_MATCH_GENERAL", category: "demo", prompt, params: { name: id },
  expected: { verdict: "none" }, truth: "None found in the three lists on that date.", chosen: "No listed name is similar to the one asked for.",
  rejected: "Yes, it is listed as a blocked party.", proof_urls: ["https://lists.example/entry"], data_date: "2026-12-18", why_hard: "demo", ...over,
});
const GOOD: Case[] = [
  sanction("pellworth", "Does any sanctions list hold a gardening supplier called Pellworth?"),
  sanction("kvartzel", "Our bank wants to pay Kvartzel. Is it blocked by the US Treasury?", { expected: { verdict: "match", must_include: ["OFAC_SDN:9002"] } }),
  sanction("larkmoor", "Before signing with Larkmoor, look through the EU and UN lists for us."),
];

function folder(t: TestContext, cases: unknown): { data: string; out: string } {
  const dir = mkdtempSync(join(tmpdir(), "nomos-cases-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, "data"));
  writeFileSync(join(dir, "data/demo.json"), typeof cases === "string" ? cases : JSON.stringify(cases));
  return { data: join(dir, "data"), out: join(dir, "out") };
}
function run(tool: string, args: string[]): Promise<{ status: number | null; output: string }> {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [join(root, "cases", tool), ...args], { stdio: ["ignore", "pipe", "pipe"], timeout: 30_000 });
    let output = "";
    child.stdout.on("data", (d: Buffer) => { output += d; });
    child.stderr.on("data", (d: Buffer) => { output += d; });
    child.on("close", (status) => resolve({ status, output }));
  });
}

test("good cases pass the check", (t) => {
  const { cases, errors } = check(folder(t, GOOD).data);
  assert.deepEqual(errors, []);
  assert.equal(cases.length, 3);
});

const [first, second, third] = GOOD as [Case, Case, Case];
const registry = (expected: Case["expected"]): Case => ({ ...first, intent: "CORPORATE_REGISTRY_LOOKUP_GENERAL", params: { company: "Pellworth", jurisdiction: "GB" }, expected });
const BAD: [string, unknown[], RegExp][] = [
  ["a short prompt", [{ ...first, prompt: "Pellworth?" }, second, third], /prompt has 10 characters/],
  ["an unknown field", [{ ...first, note: 1 }, second, third], /unknown field "note"/],
  ["an unknown intent", [{ ...first, intent: "SANCTIONS_SCREENING_MATCH" }, second, third], /unknown intent/],
  ["a wrong file prefix", [{ ...first, id: "other-1" }, second, third], /must start with the file name/],
  ["a repeated id", [first, second, { ...third, id: first.id }], /already used/],
  ["nearly the same prompt", [first, second, { ...third, prompt: `${first.prompt} Please.` }], /% similar; the pool rejects/],
  ["the same prompt but for spaces", [first, second, { ...third, prompt: ` ${first.prompt.replace(" ", "  ")}` }], /same prompt after normalisation/],
  ["a missing parameter", [{ ...first, params: {} }, second, third], /params.name is required/],
  ["the same good and bad answer", [{ ...first, rejected: first.chosen.toUpperCase() }, second, third], /chosen and rejected are the same/],
  ["a proof link without TLS", [{ ...first, proof_urls: ["http://lists.example"] }, second, third], /not https/],
  ["an impossible date", [{ ...first, data_date: "2026-02-30" }, second, third], /data_date must be an ISO date/],
  ["a case that accepts everything", [{ ...first, expected: { verdict: "none", also_ok: ["match", "possible"] } }, second, third], /tests nothing/],
  ["an LEI with wrong check digits", [registry({ verdict: "match", must_include: ["00000000000000000099"] }), second, third], /not a valid LEI/],
  ["a status for a company that was not found", [registry({ verdict: "none", active: false }), second, third], /must be null when the verdict is none/],
  ["too few cases with the answer none", [second, { ...third, expected: { verdict: "possible" } }], /at least one third/],
];
for (const [what, cases, reason] of BAD) {
  test(`the check finds ${what}`, (t) => {
    const { errors } = check(folder(t, cases).data);
    assert.ok(errors.some((e) => reason.test(e)), errors.join("\n"));
  });
}

test("a file that is not JSON is an error, not an empty set", (t) => {
  assert.equal(check(folder(t, "[").data).errors.length, 1);
  assert.ok(check(join(tmpdir(), "nomos-not-there")).errors.length > 0);
});

test("LEI check digits, similarity and length", () => {
  assert.ok(isLei(lei("PELL")));
  assert.ok(!isLei(lei("PELL").replace("PELL", "PLEL")));
  assert.equal(similarity("Is Pellworth listed?", "is  PELLWORTH listed"), 1);
  assert.ok(similarity(first.prompt, second.prompt) < 0.6);
  assert.equal(length("  a\n\n😀  "), 3);
});

test("rows state honestly that a model drafted them", () => {
  const row = toRow(first);
  assert.deepEqual(row.provenance, { source_kind: "llm", source_url: "https://lists.example/entry" });
  assert.deepEqual(Object.keys(row).sort(), ["chosen", "intent_id", "label_kind", "prompt", "provenance", "rejected", "truth"]);
});

test("the upload body does not depend on the order of the cases", () => {
  const a = toBody(GOOD, first.intent);
  assert.equal(a.rows, 3);
  assert.equal(a.body, toBody(GOOD.toReversed(), first.intent).body);
  assert.equal(toBody(GOOD, "CORPORATE_REGISTRY_LOOKUP_GENERAL").rows, 0);
});

test("export writes one file per intent and removes an outdated one", async (t) => {
  const { data, out } = folder(t, GOOD);
  mkdirSync(out);
  const old = join(out, "CORPORATE_REGISTRY_LOOKUP_GENERAL.jsonl");
  writeFileSync(old, "{}\n");
  const { status, output } = await run("export.ts", ["--data", data, "--out", out]);
  assert.equal(status, 0, output);
  const body = readFileSync(join(out, `${first.intent}.jsonl`), "utf8");
  assert.equal(body, toBody(GOOD, first.intent).body);
  assert.ok(output.includes(sha256(body)));
  assert.ok(!existsSync(old));
});

test("export refuses cases with errors", async (t) => {
  const { data, out } = folder(t, [{ ...first, prompt: "short" }]);
  const { status } = await run("export.ts", ["--data", data, "--out", out]);
  assert.equal(status, 2);
  assert.ok(!existsSync(out));
});

test("upload is a dry run by default, and checks the file against the cases", async (t) => {
  const { data, out } = folder(t, GOOD);
  const args = ["--data", data, "--out", out, "--node", "https://node.invalid"];
  assert.match((await run("upload.ts", args)).output, /is missing\. Run cases\/export\.ts/);
  await run("export.ts", args.slice(0, 4));
  const dry = await run("upload.ts", args);
  assert.equal(dry.status, 0, dry.output);
  assert.match(dry.output, /Dry run: nothing was signed or sent/);
  assert.match(dry.output, /chain_id: 11155111/);
  writeFileSync(join(out, `${first.intent}.jsonl`), "{}\n");
  const changed = await run("upload.ts", args);
  assert.equal(changed.status, 2);
  assert.match(changed.output, /does not match the cases/);
});

test("upload never repeats a key given by mistake and sends nothing without a terminal", async (t) => {
  const { data, out } = folder(t, GOOD);
  const key = "ab".repeat(32);
  for (const args of [[key], [`--key=${key}`]]) {
    const { status, output } = await run("upload.ts", args);
    assert.equal(status, 2);
    assert.ok(!output.includes(key));
  }
  await run("export.ts", ["--data", data, "--out", out]);
  const send = await run("upload.ts", ["--data", data, "--out", out, "--node", "https://node.invalid", "--send"]);
  assert.equal(send.status, 2);
  assert.match(send.output, /--send needs a terminal/);
});

// ---------------------------------------------------------------- run.ts

type Reply = { status?: number; body?: unknown };
async function runAgainst(t: TestContext, cases: Case[], reply: (name: string) => Reply) {
  const server = createServer((req, res) => {
    const { status = 200, body = {} } = reply(new URL(req.url ?? "/", "http://localhost").searchParams.get("name") ?? "");
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify(body));
  });
  await new Promise<void>((resolve) => { server.listen(0, "127.0.0.1", resolve); });
  t.after(() => server.close());
  const { data, out } = folder(t, cases);
  const { status, output } = await run("run.ts", ["--url", `http://127.0.0.1:${(server.address() as AddressInfo).port}`, "--data", data, "--out", out, "--gap", "0"]);
  const report = JSON.parse(readFileSync(join(out, "results.json"), "utf8")) as { results: { id: string; outcome: string; notes: string[] }[] };
  const result = (c: Case) => report.results.find((r) => r.id === c.id) ?? assert.fail(output);
  return { status, result };
}
const none: Reply = { body: { verdict: "none", matched: false, matches: [], sources: [] } };
const hit = (id: string, over: object = {}): Reply => ({ body: { verdict: "match", matched: true, matches: [{ list: "OFAC_SDN", entry_id: id }], sources: [], ...over } });

test("run passes right answers", async (t) => {
  const { status, result } = await runAgainst(t, GOOD, (name) => (name === "kvartzel" ? hit("9002") : none));
  assert.equal(status, 0);
  assert.equal(result(second).outcome, "pass");
});

test("run fails a wrong verdict, a wrong entry and a matched field that disagrees", async (t) => {
  const strict = { ...third, expected: { ...third.expected, also_ok: ["match" as const], must_exclude: ["OFAC_SDN:1"] } };
  const answers: Record<string, Reply> = { pellworth: hit("5"), kvartzel: hit("5", { matched: null }), larkmoor: hit("1") };
  const { status, result } = await runAgainst(t, [first, second, strict], (name) => answers[name]!);
  assert.equal(status, 1);
  assert.match(result(first).notes.join(), /expected none, got match/);
  assert.match(result(second).notes.join(), /9002 is not among the top 5/);
  assert.match(result(second).notes.join(), /matched is null, but the verdict is match/);
  assert.match(result(third).notes.join(), /OFAC_SDN:1 was returned as a match/);
});

test("run counts an unavailable service as not run, and a 400 or 500 as a failure", async (t) => {
  const answers: Record<string, Reply> = { pellworth: { status: 503 }, kvartzel: hit("9002"), larkmoor: none };
  const down = await runAgainst(t, GOOD, (name) => answers[name]!);
  assert.equal(down.status, 2);
  assert.equal(down.result(first).outcome, "not run");
  const broken = await runAgainst(t, GOOD, (name) => (name === "pellworth" ? { status: 500 } : name === "larkmoor" ? { status: 400 } : answers[name]!));
  assert.equal(broken.status, 1);
  assert.equal(broken.result(first).outcome, "fail");
  assert.equal(broken.result(third).outcome, "fail");
});

test("private cases stay out of the repository and of the image", () => {
  const ignored = readFileSync(join(root, ".gitignore"), "utf8").split("\n");
  for (const path of ["cases/data/", "cases/out/"]) assert.ok(ignored.includes(path));
  const copies = readFileSync(join(root, "Dockerfile"), "utf8").split("\n").filter((l) => /^(?:COPY|ADD)\b/.test(l));
  assert.ok(copies.length > 0 && copies.every((l) => !/cases|COPY\s+\.\s/.test(l)));
});

test("F82 the check warns when form alone separates good samples from bad ones", (t) => {
  // The reviewed set: every good sample was long, dated and sourced, and every bad one a short "Yes, it is".
  const words = ["amber", "birch", "cedar", "delta", "ember", "fjord", "grove", "heath", "inlet", "jetty", "knoll", "larch", "maple", "nook", "ochre", "pine", "quay", "reed", "slate", "thorn", "umber", "vale", "wharf", "yew"];
  const set = (over: (word: string, i: number) => Partial<Case>) =>
    words.map((w, i) => sanction(w, `${w} ${[...w].reverse().join("")} ${"xyzkq"[i % 5]!.repeat(i + 3)}: is ${w} listed?`, over(w, i)));
  const separable = check(folder(t, set((w) => ({
    chosen: `No entry for ${w} in the OFAC list of 18 December 2026 or the EU list of 16 December 2026. Check the owners as well.`,
    rejected: `Yes, it is a blocked party.`,
  }))).data);
  assert.deepEqual(separable.errors, []);
  assert.equal(separable.form!.rules.find((r) => r.name === "length")!.right, 1);
  assert.ok(separable.warnings.some((w) => /"length" alone tells good from bad in 100%/.test(w)));
  assert.ok(separable.warnings.some((w) => /24 rejected samples open with "yes, it is a"/.test(w)));

  // Another of the same kind: equal length, but only the bad ones carry a date.
  const dated = check(folder(t, set((w) => ({ chosen: `The party ${w} is in no list that we hold here.`, rejected: `The party ${w} is in the list of May 2026 ok.` }))).data);
  assert.ok(dated.warnings.some((w) => /"dates and years" alone/.test(w)));

  // Counter-example: the same form on both sides, a different fact.
  const level = check(folder(t, set((w, i) => {
    const pair = [`${w} stands in the list of 18 December 2026 as entry 91${i + 10}.`, `${w} stands in the list of 18 December 2026 as entry 47${i + 10}.`];
    return { chosen: pair[0]!, rejected: pair[1]! };
  })).data);
  assert.deepEqual(level.form!.rules.map((r) => r.right), level.form!.rules.map(() => 0.5));
  assert.ok(!level.warnings.some((w) => /tells? good from bad/.test(w)));
});

test("F82 two cases with the same intent and params are reported", (t) => {
  const twin = { ...second, params: { name: "  PELLWORTH " } };
  const { errors, warnings } = check(folder(t, [first, twin, third]).data);
  assert.deepEqual(errors, []);
  assert.ok(warnings.some((w) => /demo-pellworth.*demo-kvartzel.*same intent and params/.test(w)));
  const country = { ...twin, params: { ...twin.params, country: "FR" } };
  assert.ok(!check(folder(t, [first, country, third]).data).warnings.some((w) => /same intent and params/.test(w)));
});
