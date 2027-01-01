/** Faults found in the code review of 1 January 2027. The third test guards behaviour that had to stay. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { createHandler } from "../src/handler.ts";
import { lookupCompany } from "../src/registry.ts";
import { createScreener } from "../src/sanctions.ts";
import type { CheckAnswer, RegistryAnswer, SanctionsAnswer } from "../src/types.ts";
import { bundle, gleif, lei } from "./helpers.ts";
import type { Company } from "./helpers.ts";

const NOW = () => new Date("2026-12-29T00:00:00Z");
const screen = createScreener(bundle(), NOW);
const LISTED = "Dravik Olegovich Morvenko";
const resultFor = (a: SanctionsAnswer, name: string) => a.results?.find((r) => r.name === name);

function service(companies: Company[] = []) {
  const { fetch } = gleif(companies);
  const handle = createHandler({ lookupCompany: (q) => lookupCompany(q, { fetch, now: NOW }), screen, lists: bundle().lists });
  return async <T>(path: string, body?: object): Promise<T> => {
    const res = await handle(new Request(`http://x${path}`, body ? { method: "POST", body: JSON.stringify(body) } : {}));
    assert.equal(res.status, 200);
    return await res.json() as T;
  };
}

test("each of several names is compared with its own details, in any order", () => {
  for (const text of [
    `Jane Roe, 1990, Canada\n${LISTED}, 1961, Russia`,
    `${LISTED}, 1961, Russia\nJane Roe, 1990, Canada`,
    `Jane Roe (1990); ${LISTED} (1961)`,
    `Jane Roe\n1990\nCanada\n${LISTED}\n1961\nRussia`,
  ]) {
    const a = screen({ name: text });
    assert.equal(a.verdict, "match", text);
    assert.equal(resultFor(a, LISTED)?.verdict, "match", text);
    assert.equal(resultFor(a, "Jane Roe")?.verdict, "none", text);
    assert.doesNotMatch(a.summary, /differs|compared with every name/, text);
  }
});

test("details of several names that cannot be assigned are left out, and the answer says so", () => {
  const a = screen({ name: `Are Jane Roe (1990) and ${LISTED} (1961) sanctioned?` });
  assert.equal(a.verdict, "match");
  assert.ok(a.warnings?.some((w) => w.param === "birth_year" && /not used/.test(w.message)));
});

test("a detail for all names, and one record cut by semicolons, are read as before", () => {
  const shared = screen({ name: `Jane Roe; ${LISTED}; Russia` });
  assert.match(shared.summary, /Russia\) were compared with every name/);
  const one = screen({ name: `${LISTED}; 1961; Russia` });
  assert.equal(one.verdict, "match");
  assert.equal(one.results, undefined);
  // What the caller sends in its own field goes for every name.
  const field = screen({ name: `Jane Roe (1990); ${LISTED} (1961)`, birth_year: 1990 });
  assert.equal(resultFor(field, LISTED)?.verdict, "possible");
});

test("NA is Namibia in a country field, and nothing in the others", async () => {
  const ask = service([{ lei: lei("NAM"), name: "Kalvarden Mining Ltd", jurisdiction: "NA" }, { lei: lei("GBR"), name: "Kalvarden Mining Ltd" }]);
  const a = await ask<RegistryAnswer>("/registry?company=Kalvarden+Mining+Ltd&jurisdiction=NA");
  assert.deepEqual([a.verdict, a.jurisdiction], ["match", "NA"]);
  const s = await ask<SanctionsAnswer>("/sanctions?name=Jane+Roe&type=NA&birth_year=na&country=n/a");
  assert.deepEqual(s.warnings, []);
});

test("fields in the address of a POST are used", async () => {
  const a = await service()<SanctionsAnswer>("/sanctions?birth_year=1900", { name: LISTED });
  assert.match(a.summary, /Birth year differs: 1900 asked/);
});

test("a branch points to one register, that of the country where it is", async () => {
  const { fetch } = gleif([{ lei: lei("BRA"), name: "Kalvarden Bank", jurisdiction: "DE", address: "FR", category: "BRANCH", leiStatus: "LAPSED" }]);
  const a = await lookupCompany({ company: "Kalvarden Bank", jurisdiction: "France" }, { fetch, now: NOW });
  assert.match(a.national_register!.url, /inpi\.fr/);
  assert.ok(a.summary.includes(a.national_register!.url));
});

test("a listed company does not get 'no findings' by changing its name", async () => {
  const ask = service([{ lei: lei("NEW"), name: "Plumeria Holdings Ltd", otherNames: [{ name: "Ozmarin Bank", type: "PREVIOUS_LEGAL_NAME" }] }]);
  const a = await ask<CheckAnswer>("/check?company=Plumeria+Holdings+Ltd");
  assert.equal(a.outcome, "review");
  assert.match(a.summary, /former name of the company, "Ozmarin Bank", matches a listed name/);
  assert.ok(a.next_steps.some((s) => s.includes("eusanctionstracker/subjects/7002")));
});

test("names that arrived with broken letters are not reported as clear one by one", () => {
  const a = screen({ name: "JÃ¼rgen Roe; Jane Roe" });
  assert.equal(a.verdict, "possible");
  assert.equal(a.results?.length, 2);
  for (const r of a.results!) assert.deepEqual([r.verdict, r.matched, r.screened], ["possible", null, false]);
});
