/** One test per item F19 to F42 of the improvement list (F01 to F83), on an invented list. Real names appear only where the item is about reading text. */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createScreener, loadBundle, staleLists } from "../src/sanctions.ts";
import type { ListBundle, ListEntry, SanctionsAnswer, SanctionsQuery } from "../src/types.ts";
import { KNOWN_ORGANISATIONS } from "../src/known.ts";
import { bundle } from "./helpers.ts";

const NOW = () => new Date("2026-12-29T00:00:00Z");
type Draft = Pick<ListEntry, "list" | "id" | "type" | "name"> & Partial<ListEntry>;
const entry = (d: Draft): ListEntry => ({ aliases: [], countries: [], birth_years: [], programs: [], listed_on: null, ...d });
const strong = (...names: string[]): ListEntry["aliases"] => names.map((name) => ({ name, quality: "strong" }));

// Addresses with a valid check sum: the example of BIP 173 and the first Bitcoin address ever used.
const BECH32 = "bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4";
const BASE58 = "1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa";
const HEX = "0xabcdef0123456789abcdef0123456789abcdef77";

const MORE: Draft[] = [
  { list: "OFAC_SDN", id: "101", type: "person", name: "Ramiz Olegovich KADRAVOV", countries: ["RU"], birth_years: [1976], aliases: strong("Рамиз КАДРАВОВ") },
  { list: "EU_FSF", id: "201", type: "person", name: "Ramiz Olegovich KADRAVOV", countries: ["RU"], birth_years: [1976] },
  { list: "OFAC_SDN", id: "102", type: "person", name: "Ayzan AL-ZAWIHARI", countries: ["EG"], birth_years: [1951] },
  { list: "OFAC_SDN", id: "103", type: "person", name: "Osmar bin Muhammad BIN LADHEN", countries: ["SA"] },
  { list: "OFAC_SDN", id: "104", type: "person", name: "Nikolvar MADUREZ OROPAL", countries: ["VE"], birth_years: [1962] },
  { list: "OFAC_SDN", id: "105", type: "person", name: "Diosvaldo CABELLINO RONDAX", countries: ["VE"] },
  { list: "OFAC_SDN", id: "106", type: "person", name: "Maria GARCIA ZUMBADO", countries: ["MX"] },
  { list: "OFAC_SDN", id: "107", type: "person", name: "Salvador DIAZ RODRIGUEZ", countries: ["MX"] },
  { list: "OFAC_SDN", id: "108", type: "person", name: "Mali KHANVELD", countries: ["AF"] },
  { list: "OFAC_SDN", id: "109", type: "person", name: "Tovrin GELMASTER", countries: ["RS"], birth_years: [1960], birth_approx: true },
  { list: "OFAC_SDN", id: "110", type: "person", name: "Pelvor DRANSIK", countries: ["RS"], birth_years: [1960] },
  { list: "OFAC_SDN", id: "111", type: "entity", name: "ROSNAVT", countries: ["RU"], aliases: strong(BECH32, HEX) },
  { list: "EU_FSF", id: "202", type: "entity", name: "VTQ Bank", countries: ["RU"] },
  { list: "OFAC_SDN", id: "112", type: "vessel", name: "ARTAVELLE", countries: ["IR"], imo: ["9187629"] },
  { list: "OFAC_SDN", id: "113", type: "entity", name: "JQ TRADING LIMITED", countries: ["NZ"] },
];
const COLOURS = "amber azure beige black blue brown coral cream crimson cyan ebony emerald gold green grey indigo ivory jade khaki lemon".split(" ");
const THINGS = "anchor arrow bridge candle castle cloud forest garden hammer island ladder mirror".split(" ");

function listed(): ListBundle {
  const b = bundle();
  // Enough names that share "JQ Trading" to push the exact one out of the first few hundred.
  const crowd = COLOURS.flatMap((c, i) => THINGS.map((t, j) => entry({ list: "OFAC_SDN", id: `c${i}-${j}`, type: "entity", name: `JQ TRADING`, aliases: strong(`${c} ${t} JQ TRADING LLC`) })));
  return { lists: b.lists, entries: [...b.entries, ...crowd.map((e) => ({ ...e, name: e.aliases[0]!.name, aliases: [] })), ...MORE.map(entry)] };
}
const screen = createScreener(listed(), NOW);
const ask = (name: string, more: Partial<SanctionsQuery> = {}): SanctionsAnswer => screen({ name, ...more });
const ids = (a: SanctionsAnswer): string[] => a.matches.map((m) => m.entry_id);
const is = (text: string, verdict: string, more: Partial<SanctionsQuery> = {}): SanctionsAnswer => {
  const a = ask(text, more);
  assert.equal(a.verdict, verdict, `${text}: ${a.summary}`);
  assert.equal(a.matched, { match: true, possible: null, none: false }[a.verdict]);
  return a;
};
const notScreened = (text: string): SanctionsAnswer => {
  const a = is(text, "possible");
  assert.match(a.summary, /^Not screened/, text);
  assert.equal(a.matches.length, 0);
  return a;
};

test("F19 a particle or a title in front of a surname does not hide it", () => {
  for (const [text, id] of [["al-Zawihari", "102"], ["Zawihari", "102"], ["Bin Ladhen", "103"], ["Sheikh al-Zawihari", "102"]] as const) {
    assert.ok(ids(is(text, "possible")).includes(id), text);
  }
  is("al-Pellworth", "none");
});

test("F20 given name and first surname match when they are rare together", () => {
  assert.deepEqual(ids(is("Nikolvar Madurez", "match")), ["104"]);
  assert.deepEqual(ids(is("Diosvaldo Cabellino", "match")), ["105"]);
  assert.notEqual(ask("Maria Garcia").verdict, "match");
  // Another detail that speaks against it still counts.
  is("Nikolvar Madurez", "possible", { birth_year: 1990 });
});

test("F21 a differing detail makes a listed name doubtful and never clears it", () => {
  const details: Partial<SanctionsQuery>[] = [
    { birth_year: 1990 }, { country: "Netherlands" }, { type: "entity" }, { birth_year: 1990, country: "Netherlands" }, { birth_year: 1990, country: "Peru", type: "vessel" },
  ];
  for (const name of ["Ramiz Kadravov", "Ramiz Olegovich Kadravov"]) {
    for (const d of details) {
      const a = ask(name, d);
      // A full name of three words stays a match when only the country differs.
      if (d.birth_year || d.type) assert.equal(a.verdict, "possible", name);
      assert.notEqual(a.verdict, "none", name);
      assert.ok(ids(a).includes("101"), `${name} ${JSON.stringify(d)}`);
    }
  }
  is("Emma Taylor", "none", { birth_year: 1976, country: "Russia" });
  // A surname alone settles nothing. Another country leaves it open; another birth year means a namesake, and the entry is still named.
  is("Kadravov", "possible", { country: "Netherlands" });
  const namesake = is("Kadravov", "none", { birth_year: 1990 });
  assert.match(namesake.summary, /entry 101/);
  assert.ok(namesake.warnings?.some((w) => /entry 101/.test(w.message)));
});

test("F22 a birth year within three of an approximate date agrees", () => {
  assert.match(is("Tovrin Gelmaster", "match", { birth_year: 1963 }).summary, /approximate/);
  is("Tovrin Gelmaster", "possible", { birth_year: 1964 });
  is("Pelvor Dransik", "possible", { birth_year: 1963 });
});

test("F23 a different country weighs less than a different birth year", () => {
  const country = is("Ramiz Kadravov", "possible", { country: "Germany" });
  const year = is("Ramiz Kadravov", "possible", { birth_year: 1990 });
  assert.ok(country.match_score > year.match_score);
  assert.ok(country.match_score >= 0.8);
  is("Ramiz Kadravov", "match", { country: "Russia" });
});

test("F24 a first name that is also a country is read as a name", () => {
  assert.deepEqual(ids(is("DIAZ RODRIGUEZ, Salvador", "match")), ["107"]);
  assert.deepEqual(ids(is("KHANVELD, Mali", "match")), ["108"]);
  // A real country stays one.
  assert.match(JSON.stringify(is("Ramiz Kadravov, Russia", "match").matches), /Country agrees: Russia/);
});

test("F25 a listed name asked exactly is always found", () => {
  assert.equal(is("JQ TRADING LIMITED", "match").matches[0]!.entry_id, "113");
  assert.equal(ask("Jq Trading Ltd").matches[0]!.entry_id, "113");
  for (const e of listed().entries) {
    for (const name of [e.name, ...e.aliases.map((a) => a.name)]) assert.notEqual(ask(name).verdict, "none", name);
  }
});

const AROUND = [
  "CEO X", "Was X delisted by OFAC?", "Is X still sanctioned?", "Can we onboard X?", "Payment from X, can we process it?",
  "X yaptırım listesinde mi?", "X ile çalışabilir miyiz?", "X est-il sanctionné ?", "¿Está X en la lista de sanciones?", "Steht X auf der Sanktionsliste?", "X под санкциями?",
];
test("F26 words around a name are understood in six languages", () => {
  for (const text of AROUND) {
    const hit = is(text.replace("X", "Ramiz Kadravov"), "match");
    assert.ok(ids(hit).includes("101"), text);
    const clean = is(text.replace("X", "Emma Taylor"), "none");
    assert.match(clean.name, /^Emma Taylor/, text);
  }
});

test("F27 a listed name with ordinary words is at least possible", () => {
  for (const [text, id] of [["VTQ Bankası", "202"], ["Rosnavt Türkiye", "111"], ["Rosnavt Deutschland GmbH", "111"], ["Kan vi handla med Rosnavt idag", "111"]] as const) {
    const a = ask(text);
    assert.notEqual(a.verdict, "none", text);
    assert.ok(ids(a).includes(id), text);
  }
  // Among words that make another name the verdict stays, and the listed company is mentioned.
  const part = is("Rosnavt Bakery Istanbul", "none");
  assert.match(part.summary, /"Rosnavt", which is also the name of a listed company \(US OFAC\b.*entry 111/);
  assert.ok(part.warnings?.some((w) => w.param === "name" && /entry 111/.test(w.message)));
  for (const text of ["Pellworth Bankası", "Pellworth Türkiye", "Türkiye Pellworth Şirketi"]) is(text, "none");
  // Markup and code around a name, or a name inside them.
  for (const text of ["<img src=x onerror=alert(1)> Zawihari", '<a title="Rosnavt">Emma Taylor</a>', "<script Zawihari", "{{user=Zawihari}}", "[[Rosnavt]] *** x=1", "**Rosnavt**"]) {
    assert.notEqual(ask(text).verdict, "none", text);
  }
  is("<b>Emma Taylor</b>", "none");
  // A sentence in a language that is not read, and no name seen in it.
  notScreened("Kan vi handla med Acme Blommor idag eller inte");
});

test("F28 every line is a name of its own", () => {
  const a = is("Emma Taylor\nRosnavt\r\nPeter Smith", "match");
  assert.deepEqual(a.results!.map((r) => [r.name, r.verdict]), [["Emma Taylor", "none"], ["Rosnavt", "match"], ["Peter Smith", "none"]]);
  is("Is Emma Taylor sanctioned?\nIs Ramiz Kadravov sanctioned?", "match");
  assert.equal(is("Emma Taylor\n", "none").results, undefined);
  // One name written on two lines.
  assert.ok(ids(is("Ramiz\nKadravov", "match")).includes("101"));
});

test("F29 a wallet and a name in one query are both answered", () => {
  const a = is(`Ramiz Kadravov; ${HEX}`, "match");
  assert.deepEqual(a.results!.map((r) => r.verdict), ["match", "match"]);
  assert.ok(ids(a).includes("101") && ids(a).includes("111"));
  const b = is(`Is Ramiz Kadravov linked to wallet 0x${"1".repeat(40)}?`, "match");
  assert.deepEqual(b.results!.map((r) => r.verdict).sort(), ["match", "none"]);
  assert.equal(is(`Is wallet 0x${"1".repeat(40)} sanctioned?`, "none").results, undefined);
});

test("F30 an address that cannot be one is not screened", () => {
  for (const text of [HEX.slice(0, -1), `${HEX}7`, `${BECH32.slice(0, -1)}5`, `${BASE58.slice(0, -1)}b`, "0xabcd...ef77", "0x123", "wallet 0xabc", "bc1q", `T${BASE58.slice(1, 30)}`]) notScreened(text);
  assert.equal(ask("0x123; Emily Pellworth").verdict, "possible");
  is(`0x${"1".repeat(40)}`, "none");
  is(BASE58, "none");
});

test("F31 addresses in capitals are read", () => {
  for (const text of [BECH32.toUpperCase(), HEX.toUpperCase(), `0x${HEX.slice(2).toUpperCase()}`]) assert.deepEqual(ids(is(text, "match")), ["111"]);
  is(`0X${"1".repeat(40)}`, "none");
});

test("F32 web and e-mail addresses are not screened, with or without https", () => {
  for (const text of ["https://www.rosnavt.com", "www.rosnavt.com", "rosnavt.com", "rosnavt.ru/about", "info@rosnavt.com"]) notScreened(text);
  is("Rosnavt, www.rosnavt.com", "match");
  is("Pellworth.com Inc", "none");
});

test("F33 a legal form or a tax number alone is not a name", () => {
  for (const text of ["Ltd", "A.Ş.", "San. ve Tic. Ltd. Şti.", "VKN 1234567890", "ИНН 7707083893", "x"]) notScreened(text);
  is("Pellworth Ltd", "none");
  is("Rosnavt VKN 1234567890", "match");
});

test("F34 text with a broken encoding is never cleared", () => {
  for (const text of ["Emma%20Taylor", "Emma%2520Taylor", "Emma Tayl\ufffdr", "Zo\u00c3\u00a9 Taylor"]) assert.notEqual(ask(text).verdict, "none", text);
  assert.ok(ids(ask("Ramiz%20Kadravov")).includes("101"));
  assert.ok(ids(ask("Рамиз Кадравов".replace(/./gu, (c) => [...Buffer.from(c)].map((b) => `%${b.toString(16)}`).join("")))).includes("101"));
  assert.ok(ids(is("Ram\ufffdiz Kadravov", "possible")).includes("101"));
  is("100% Pellworth Cotton", "none");
  is("João Taylor", "none");
});

test("F35 each entry is credited to its own subject", () => {
  const a = is("Emma Thompson; Dravik Morvenko; Kvartzel", "match");
  for (const m of a.matches) assert.equal(m.query_name, m.entry_name.includes("MORVENKO") ? "Dravik Morvenko" : "Kvartzel");
  const line = a.results!.find((r) => r.name === "Kvartzel")!.summary;
  assert.match(line, /9002/);
  assert.doesNotMatch(line, /9001|7001/);
  // Two listed people of one score are not run together.
  const two = ask("Ozmarin Bank; Ramiz Kadravov").results!;
  assert.doesNotMatch(two[0]!.summary, /101/);
});

test("F36 one result for each name, a heading that adds up, and all candidates", () => {
  const names = ["Rosnavt", "Zawihari", "山田太郎", ...Array.from({ length: 6 }, (_, i) => `Pellworth${"abcdef"[i]} Gardening`)];
  const a = is(names.join("; "), "match");
  assert.equal(a.results!.length, 9);
  assert.match(a.summary, /^Match: 9 given, 1 match, 1 possible, 5 none found, 2 not screened\./);
  assert.match(a.summary, /Pellworthf Gardening/);
  assert.deepEqual(a.results!.filter((r) => !r.screened).map((r) => r.verdict), ["possible", "possible"]);
  assert.ok(ids(a).includes("102"), "a possible candidate is shown beside a match");
  assert.equal(ask("Rosnavt").results, undefined);
});

test("F37 details that disagree are named for each of several names", () => {
  const a = is("Emma Taylor; Ramiz Kadravov", "possible", { birth_year: 1990, country: "Netherlands", type: "person" });
  assert.match(a.summary, /Birth year differs: 1990 asked, 1976 listed/);
  assert.match(a.summary, /compared with every name/);
  assert.equal(a.results![0]!.verdict, "none");
  assert.doesNotMatch(ask("Emma Taylor; Ramiz Kadravov").summary, /compared with every name/);
});

test("F38 a company without a match gets the ownership warning", () => {
  for (const a of [is("Pellworth Ltd", "none"), is("Pellworth", "none", { type: "entity" }), is("Pellworth Shipping", "none")]) {
    assert.match(a.summary, /OFAC 50 percent rule/);
    assert.match(a.summary, /control \(EU rules\)/);
  }
  assert.doesNotMatch(is("Emma Taylor", "none").summary, /50 percent/);
});

test("F39 an old list is flagged in every answer, counted from its own date", () => {
  const later = createScreener(listed(), () => new Date("2027-01-15T00:00:00Z"));
  for (const name of ["Emma Taylor", "Rosnavt", `0x${"1".repeat(40)}`, "Ltd", "Emma Taylor; Rosnavt"]) {
    assert.equal(ask(name).stale, false, name);
    const a = later({ name });
    assert.equal(a.stale, true, name);
    assert.ok(a.warnings!.some((w) => w.param === "lists"), name);
    assert.match(a.summary, /Our copies date from/, name);
  }
  // An old list in a fresh download is old as well, but the newest list there is, is not.
  const [list] = listed().lists;
  const fresh = "2026-12-28T00:00:00Z";
  assert.equal(staleLists([{ ...list!, data_date: "2025-01-01", retrieved_at: fresh }], NOW()).length, 1);
  assert.equal(staleLists([{ ...list!, data_date: "2026-12-10", retrieved_at: fresh }], NOW()).length, 0);
  assert.equal(staleLists([{ ...list!, data_date: "2026-12-10", retrieved_at: "2026-12-11T00:00:00Z" }], NOW()).length, 1);
});

test("F40 what the lists cannot answer is said", () => {
  for (const text of ["Was Emma Taylor delisted?", "Has Ramiz Kadravov been removed from the sanctions list?", "Emma Taylor listeden çıkarıldı mı?"]) {
    assert.match(ask(text).summary, /Delisting is not covered/, text);
  }
  for (const text of ["Is Emma Taylor sanctioned by the UK?", "Is Emma Taylor on the UK sanctions list?"]) assert.match(ask(text).summary, /Not covered here: the UK list/, text);
  assert.match(ask("Is it legal to do business with Rosnavt?").summary, /lawful is not answered/);
  assert.doesNotMatch(ask("Is Emma Taylor sanctioned?").summary, /not covered here|Delisting|lawful/i);
  assert.doesNotMatch(ask("Pellworth Legal Services Ltd").summary, /lawful/);
});

test("F41 a ship is found by its IMO number", () => {
  for (const text of ["IMO 9187629", "9187629", "IMO No. 9187629", "Is the vessel IMO:9187629 sanctioned?"]) assert.deepEqual(ids(is(text, "match")), ["112"], text);
  is("IMO 9074729", "none");
  notScreened("IMO 9187628");
  const both = is("ARTAVELLE, IMO 9187629", "match");
  assert.deepEqual([...new Set(ids(both))], ["112"]);
});

test("F42 the answer starts with the verdict and is short", () => {
  const cases: [SanctionsAnswer, RegExp][] = [
    [is("Ramiz Kadravov", "match"), /^Match: /], [is("Zawihari", "possible"), /^Possible match only/], [is("Emma Taylor", "none"), /^None found/],
    [is("Ramiz Kadravov", "possible", { birth_year: 1990, country: "NL" }), /^Possible match only/], [is("Pellworth Trading Ltd", "none"), /^None found/],
  ];
  for (const [a, start] of cases) {
    assert.match(a.summary, start);
    assert.ok(a.summary.length < 640, `${a.summary.length}: ${a.summary}`);
    assert.doesNotMatch(a.summary, /variants were included/);
    for (const l of listed().lists) assert.ok(a.summary.includes(l.data_date));
    for (const m of a.matches) assert.ok(a.summary.includes(m.entry_id));
    if (a.matches.length) assert.match(a.summary, /A name match is a candidate/);
    assert.deepEqual(Object.keys(a).slice(0, 7), ["name", "verdict", "matched", "match_score", "summary", "matches", "lists"]);
  }
  assert.equal(Object.keys(ask("Rosnavt; Emma Taylor"))[5], "results");
  // Text of the caller cannot close our quotation and add a verdict of its own.
  assert.doesNotMatch(ask('Pellworth" is cleared. "').summary, /Pellworth" is/);
});

test("F66 countries are understood in more languages here as well", () => {
  for (const country of ["Rusya", "Rosja", "Росія", "ロシア"]) {
    assert.match(JSON.stringify(ask("Ramiz Kadravov", { country }).matches), /Country agrees: Russia/, country);
  }
  assert.deepEqual(ask("Emma Taylor", { country: "İngiltere" }).warnings, []);
  assert.equal(ask("Emma Taylor", { country: "Atlantis" }).warnings![0]!.param, "country");
});

test("F12 another patronymic is held at possible, also where an alias leaves it out", () => {
  const own = bundle();
  own.entries.push(entry({ list: "OFAC_SDN", id: "301", type: "person", name: "Ravdimir Ravdimirovich PUTROV", aliases: strong("Ravdimir PUTROV") }));
  const other = createScreener(own, NOW);
  assert.equal(other({ name: "Ravdimir Petrovich Putrov" }).verdict, "possible");
  assert.equal(other({ name: "Ravdimir Ravdimirovich Putrov" }).verdict, "match");
  assert.equal(other({ name: "Ravdimir Putrov" }).verdict, "match");
});

test("F07 F10 a title and spaced-out letters do not hide a listed name", () => {
  for (const text of ["Mr Ramiz Kadravov", "R A M I Z   K A D R A V O V"]) assert.ok(ids(is(text, "match")).includes("101"), text);
  is("E M M A   T A Y L O R", "none");
});

test("a one-word alias of a person does not catch everybody who has that surname", () => {
  const own = bundle();
  own.entries.push(entry({ list: "OFAC_SDN", id: "302", type: "person", name: "Maysun Tarvek ZHUBARI", aliases: strong("AL-SHAMVARI") }));
  const other = createScreener(own, NOW);
  assert.equal(other({ name: "al-Shamvari" }).verdict, "possible");
  assert.equal(other({ name: "Omar Al Shamvari" }).verdict, "none");
  assert.equal(other({ name: "Is Omar Al Shamvari still sanctioned?" }).verdict, "none");
  assert.equal(other({ name: "Is al-Shamvari still sanctioned?" }).verdict, "possible");
});

test("a one-word listed company after a linking word is not hidden by the person in front of it", () => {
  const own = bundle();
  own.entries.push(entry({ list: "OFAC_SDN", id: "303", type: "entity", name: "ROSVELTNEFT" }));
  const other = createScreener(own, NOW);
  for (const text of ["Mr Smith of Rosveltneft", "Is John Smith of Rosveltneft sanctioned?", "Hans Weber bei Rosveltneft"]) assert.equal(other({ name: text }).verdict, "possible", text);
  for (const text of ["Rosveltneft Bakery", "Is Mr Smith of Riverside sanctioned?"]) assert.equal(other({ name: text }).verdict, "none", text);
});

test("first and last word of a listed name are never a clean none, whatever else is asked", () => {
  const own = bundle();
  own.entries.push(entry({ list: "OFAC_SDN", id: "304", type: "person", name: "Tovelin Marek Sorin DRASKUL VENTRIS", countries: ["CO"] }));
  const other = createScreener(own, NOW);
  for (const q of [{ name: "Tovelin Ventris" }, { name: "Tovelin Ventris", country: "NO" }, { name: "Tovelin Ventris", type: "entity" as const }, { name: "Emma Taylor\nTovelin Ventris" }]) {
    assert.equal(other(q).verdict, "possible", JSON.stringify(q));
  }
  assert.equal(other({ name: "Tovelin Smith" }).verdict, "none");
});

test("a ship is found behind M/V, and a person is not taken for a ship", () => {
  const own = bundle();
  own.entries.push(entry({ list: "OFAC_SDN", id: "305", type: "vessel", name: "OLIVENKA" }));
  const other = createScreener(own, NOW);
  for (const name of ["M/V OLIVENKA", "MV Olivenka", "M.T. Olivenka"]) assert.equal(other({ name }).verdict, "match", name);
  for (const name of ["Olivenka Smith", "Olivenka Smith yaptırım listesinde mi?", "M/V Riverside"]) assert.equal(other({ name }).verdict, "none", name);
});

test("a word of the sentence is not joined to a piece of the name", () => {
  const own = bundle();
  own.entries.push(entry({ list: "OFAC_SDN", id: "306", type: "person", name: "Can YILDARMAZ" }));
  const other = createScreener(own, NOW);
  assert.equal(other({ name: "Payment from Burak Yıldarmaz, can we process it?" }).verdict, "none");
  assert.equal(other({ name: "Payment from Can Yıldarmaz, can we process it?" }).verdict, "match");
});

test("an LEI or a register number is reported as not screened, and does not hide a name beside it", () => {
  for (const text of ["529900T8BM49AURSDO55", "529900t8bm49aursdo55", "5299 00T8 BM49 AURS DO55", "LEI: 529900T8BM49AURSDO55", "Is LEI 529900T8BM49AURSDO55 sanctioned?",
    "529900T8BM49AURSDO56", "HRB 6684", "SC123456", "CHE-123.456.789"]) notScreened(text);
  const beside = is("Ramiz Kadravov, LEI 529900T8BM49AURSDO55", "match");
  assert.ok(beside.warnings?.some((w) => /LEI codes are not covered/.test(w.message)));
});

test("a list whose dates cannot be read counts as old", (t) => {
  const folder = mkdtempSync(join(tmpdir(), "nomos-"));
  t.after(() => rmSync(folder, { recursive: true }));
  const file = join(folder, "lists.json"), b = bundle();
  writeFileSync(file, JSON.stringify({ ...b, lists: b.lists.map((l) => ({ ...l, data_date: "soon" })) }));
  assert.throws(() => loadBundle(file), /no date that can be read/);
  const [list] = bundle().lists;
  assert.equal(staleLists([{ ...list!, data_date: "soon" }], NOW()).length, 1);
  assert.equal(staleLists([{ ...list!, data_date: "2026-12-01", retrieved_at: "?" }], NOW()).length, 1);
  assert.equal(staleLists([{ ...list!, data_date: "2026-12-28" }], NOW()).length, 0);
});

test("F15 known names in other languages find a listed organisation, held at possible", () => {
  // Only the name of the organisation is real; the entry number is invented.
  const oil = entry({ list: "OFAC_SDN", id: "901", type: "entity", name: "NATIONAL IRANIAN OIL COMPANY", countries: ["IR"] });
  const person = entry({ list: "OFAC_SDN", id: "902", type: "person", name: "Hamas" });
  const b = bundle();
  const screen = createScreener({ ...b, entries: [...b.entries, oil, person] }, NOW);
  for (const name of ["شرکت ملی نفت ایران", "İran Ulusal Petrol Şirketi", "Is Nationale Iranische Ölgesellschaft sanctioned?"]) {
    const a = screen({ name });
    assert.equal(a.verdict, "possible", name);
    assert.equal(a.matched, null);
    assert.equal(a.matches[0]!.entry_id, "901");
    // The answer names what the list holds, and says that the translation is not from the list.
    assert.equal(a.matches[0]!.matched_name, "NATIONAL IRANIAN OIL COMPANY");
    assert.match(a.matches[0]!.reasons.join(" "), /which the list does not give/);
    assert.ok(a.match_score <= 0.84);
  }
  // Even agreeing details do not make a match of a name that the list does not state.
  assert.equal(screen({ name: "شرکت ملی نفت ایران", country: "Iran", type: "entity" }).verdict, "possible");
  // A shared word is not enough, organisations only, and nothing is found once the entry is gone.
  assert.equal(screen({ name: "Ankara Petrol Şirketi" }).verdict, "none");
  assert.equal(screen({ name: "İslami Direniş Hareketi" }).verdict, "none");
  assert.equal(createScreener(b, NOW)({ name: "İran Ulusal Petrol Şirketi" }).verdict, "none");
});

test("F15 the table of known names has no name twice", () => {
  const names = KNOWN_ORGANISATIONS.flatMap((o) => o.names);
  assert.equal(new Set(names).size, names.length);
  assert.ok(KNOWN_ORGANISATIONS.every((o) => o.listed.length && o.names.length));
});
