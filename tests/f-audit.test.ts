/** Faults found by reading the code on 2027-01-01. Every name here is invented. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { checkPartner } from "../src/check.ts";
import { createHandler } from "../src/handler.ts";
import { lookupCompany } from "../src/registry.ts";
import { createScreener } from "../src/sanctions.ts";
import { bundle, gleif, lei } from "./helpers.ts";
import type { Company } from "./helpers.ts";

const NOW = () => new Date("2026-12-29T00:00:00Z");
const screen = createScreener(bundle(), NOW);
const PELL: Company = { lei: lei("PELL"), name: "Pellworth Gardening Limited", number: "01234567" };
const look = (company: string, companies = [PELL]) => lookupCompany({ company, jurisdiction: "GB" }, { fetch: gleif(companies).fetch });

test("a long question with a register number does not stop the service", async () => {
  const start = performance.now();
  await look(`Is company number 12345 ${"a".repeat(200)} 1?`);
  await look(`What is the status of company number 12345678 ${"Internationale Beteiligungsverwaltung ".repeat(4)}24 GmbH?`);
  assert.ok(performance.now() - start < 2000);
});

test("a name beside a register number in a question is compared with the record", async () => {
  assert.equal((await look("Is Pellworth Gardening Limited, company number 01234567, active?")).verdict, "match");
  const other = await look("Is Hollowbrook Quarries Limited, company number 01234567, active?");
  assert.equal(other.verdict, "possible");
  assert.match(other.summary, /belongs to a different name/);
});

test("the words of a question about a number are not taken for a name", async () => {
  for (const q of [
    "When was company number 01234567 incorporated?", "Does company number 01234567 exist?", "Is the Turkish company with registration number 01234567 active?",
    "Is the business registered as company number 01234567 dissolved?", "Can you look up the legal name for company number 01234567?",
  ]) assert.equal((await look(q)).verdict, "match", q);
});

test("text beyond the word limit is never reported as none found", () => {
  for (const name of [`${"a ".repeat(70)}Dravik Morvenko`, `${"kolm lind munk falk gram holt juul roth beck dahl ekli fohn garn hult iver jorn krog ".repeat(1)}Dravik Morvenka`]) {
    assert.notEqual(screen({ name }).verdict, "none", name);
  }
});

test("invisible signs and a long number do not hide a listed name", () => {
  for (const sign of ["\u{e0061}", "\u2062", "\u2068", "\u180e"]) assert.equal(screen({ name: [..."Dravik Morvenko"].join(sign) }).verdict, "match");
  assert.notEqual(screen({ name: "Ozmarin 48213377" }).verdict, "none");
  assert.notEqual(screen({ name: "Kvartzel 48213377" }).verdict, "none");
});

test("damaged text gives the same verdict in the results as above them", () => {
  const a = screen({ name: "Dravik Morvenko\ufffd; Kvartzel Trading Company" });
  assert.equal(a.verdict, "possible");
  assert.ok(a.results!.every((r) => r.verdict !== "match" && r.matched === null));
});

test("former names beyond the limit leave the outcome open", async () => {
  const names = ["Aldmoor", "Birkvale", "Corrant", "Dunfell", "Eskholm"].map((n) => ({ name: `${n} Plc`, type: "PREVIOUS_LEGAL_NAME" }));
  const ask = (otherNames: Company["otherNames"]) => checkPartner({ name: PELL.name, country: "GB" }, [], {
    lookup: (q) => lookupCompany(q, { fetch: gleif([{ ...PELL, otherNames }]).fetch }), screen: async (q) => screen(q),
  });
  assert.equal((await ask(names.slice(0, 4))).outcome, "no_findings");
  const five = await ask(names);
  assert.equal(five.outcome, "review");
  assert.ok(five.next_steps.some((s) => s.includes("Eskholm Plc")));
});

test("a private-use sign cannot add quotation marks to a question", async () => {
  let asked = "";
  const handle = createHandler({ lookupCompany: (q) => { asked = q.company; return look("Pellworth"); }, screen, lists: bundle().lists });
  await handle(new Request(`http://x/registry?${new URLSearchParams({ company: 'Is "Acme \ue000 Ltd" registered?' })}`));
  assert.equal(asked.match(/"/g)?.length, 2);
});
