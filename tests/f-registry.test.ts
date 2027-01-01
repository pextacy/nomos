/** One test per improvement F43 to F66. All companies are invented. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { PLACE_ALIASES, authorityName, nationalRegister } from "../src/places.ts";
import { lookupCompany } from "../src/registry.ts";
import type { RegistryAnswer } from "../src/types.ts";
import { fakeFetch, gleif, lei, page, record, reply } from "./helpers.ts";
import type { Company, Gleif } from "./helpers.ts";

const ask = (register: Gleif, company: string, jurisdiction?: string): Promise<RegistryAnswer> =>
  lookupCompany({ company, ...(jurisdiction === undefined ? {} : { jurisdiction }) }, { fetch: register.fetch });
async function check(companies: Company[], company: string, jurisdiction?: string): Promise<RegistryAnswer> {
  const register = gleif(companies);
  const a = await ask(register, company, jurisdiction);
  assert.ok(register.urls.length <= 4, `${register.urls.length} requests`);
  if (a.verdict !== "match") assert.equal(a.active, null);
  assert.doesNotMatch(a.summary, /different compan/);
  return a;
}
const firstSentence = (a: RegistryAnswer): string => a.summary.split(/(?<=register of legal entities[^.]*)\.\s/)[0] ?? "";

const PELL: Company = { lei: lei("PELL"), name: "Pellworth Gardening Limited", number: "01234567", created: "1998-03-04T00:00:00Z", issued: "2014-01-01T00:00:00Z" };
const at = (c: Partial<Company>): Promise<RegistryAnswer> => check([{ ...PELL, ...c }], PELL.name, "GB");

test("F43 a liquidation or insolvency in progress opens the summary and leaves active undecided", async () => {
  const a = await at({ events: [["LIQUIDATION", "IN_PROGRESS", "2024-12-02"], ["CHANGE_LEGAL_NAME", "COMPLETED", "2020-01-01"]] });
  assert.equal(a.verdict, "match");
  assert.equal(a.active, null);
  assert.equal(a.entity_status, "ACTIVE");
  assert.match(firstSentence(a), /IN LIQUIDATION \(effective date on record: 2024-12-02\)/);
  assert.deepEqual(a.legal_events?.[0], { type: "LIQUIDATION", status: "IN_PROGRESS", effective_date: "2024-12-02" });
  assert.equal(a.legal_events?.length, 2);
  // With a lapsed LEI too, nothing may reassure.
  const both = await at({ leiStatus: "LAPSED", events: [["INSOLVENCY", "IN_PROGRESS", "2023-05-01"]] });
  assert.match(firstSentence(both), /IN INSOLVENCY PROCEEDINGS \(.*2023-05-01\)/);
  assert.doesNotMatch(both.summary, /not that the company is dissolved/);
  // Counter-examples: a change of name, and a liquidation that was called off.
  for (const events of [[["CHANGE_LEGAL_NAME", "IN_PROGRESS", "2024-01-01"]], [["LIQUIDATION", "WITHDRAWN_CANCELLED", "2024-06-01"], ["LIQUIDATION", "IN_PROGRESS", "2024-01-01"]]] as Company["events"][]) {
    const fine = await at({ events });
    assert.equal(fine.active, true);
    assert.match(fine.summary, /^Pellworth Gardening Limited is an active registered entity/);
  }
});

test("F44 an inactive company comes with the event that ended it and its date", async () => {
  const gone = await at({ status: "INACTIVE", events: [["DISSOLUTION", "COMPLETED", "2021-07-08"]] });
  assert.equal(gone.active, false);
  assert.match(firstSentence(gone), /INACTIVE.*dissolved on 2021-07-08/);
  assert.match(firstSentence(await at({ status: "INACTIVE", events: [["MERGERS_AND_ACQUISITIONS", "COMPLETED", "2019-02-03"]] })), /merged or acquired on 2019-02-03/);
  const bare = await at({ status: "INACTIVE" });
  assert.match(firstSentence(bare), /INACTIVE/);
  assert.doesNotMatch(firstSentence(bare), /dissolved|merged/);
});

test("F45 a number or LEI from another state than the one asked for is only possible", async () => {
  const inc: Company = { lei: lei("HOLLOW"), name: "Hollowbrook Quarries Inc.", jurisdiction: "US-CA", number: "806593" };
  const scot: Company = { lei: lei("SCOT"), name: "Larkmoor Whisky Limited", number: "SC295398" };
  for (const [c, text, place] of [[inc, "806593", "Texas"], [inc, inc.lei, "Nevada"], [scot, "SC295398", "England"]] as const) {
    const a = await check([c], text, place);
    assert.equal(a.verdict, "possible", `${text} ${place}`);
    assert.equal(a.candidates[0]?.in_jurisdiction, false);
    assert.match(a.summary, new RegExp(`not in ${place}`));
  }
  for (const [c, text, place] of [[inc, "806593", "California"], [inc, inc.lei, "US"], [scot, "SC295398", "Scotland"]] as const) {
    assert.equal((await check([c], text, place)).verdict, "match", `${text} ${place}`);
  }
});

test("F46 a bare number without a country is only possible", async () => {
  for (const number of ["01234567", "1234567"]) {
    const a = await check([PELL], number);
    assert.equal(a.verdict, "possible", number);
    assert.equal(a.candidates[0]?.lei, PELL.lei);
    assert.match(a.summary, /no country or name was given/);
  }
  assert.equal((await check([PELL], "01234567", "GB")).verdict, "match");
  assert.equal((await check([PELL], "Pellworth Gardening Limited, company number 01234567")).verdict, "match");
});

test("F47 Georgia is tried as the country and as the US state", async () => {
  const us: Company = { lei: lei("PEACH"), name: "Ozmarin Peach Incorporated", jurisdiction: "US-GA", number: "J512345" };
  const ge: Company = { lei: lei("TBIL"), name: "Kvartzel Tbilisi LLC", jurisdiction: "GE" };
  for (const text of ["Ozmarin Peach Incorporated", us.lei]) {
    const a = await check([us, ge], text, "Georgia");
    assert.equal(a.verdict, "match", text);
    assert.equal(a.jurisdiction, "US-GA");
    assert.match(a.summary, /read as the US state/);
  }
  assert.equal((await check([us, ge], "Kvartzel Tbilisi LLC", "Georgia")).jurisdiction, "GE");
  assert.match((await check([us, ge], "Hollowbrook Quarries", "Georgia")).summary, /in the country Georgia/);
  // The country code is not ambiguous, and "GA" is Gabon by the standard: a hint, no more.
  assert.equal((await check([us, ge], "Ozmarin Peach Incorporated", "GE")).verdict, "none");
  const gabon = await check([us, ge], "Ozmarin Peach Incorporated", "GA");
  assert.equal(gabon.verdict, "none");
  assert.match(gabon.summary, /"GA" was read as Gabon; if Georgia, United States was meant, send "US-GA"/);
});

test("F48 the present holder of the name elsewhere is always shown", async () => {
  const former: Company = { lei: lei("FORMER"), name: "Larkmoor Holdings PLC", number: "01691929", otherNames: [{ name: "Pellworth Group PLC", type: "PREVIOUS_LEGAL_NAME" }] };
  const scot: Company = { lei: lei("SCOT"), name: "Pellworth Group PLC", number: "SC045559" };
  const irish: Company = { lei: lei("IRISH"), name: "Pellworth Group PLC", jurisdiction: "IE" };
  for (const [there, place] of [[scot, "England"], [irish, "GB"]] as const) {
    const a = await check([former, there], "Pellworth Group plc", place);
    assert.equal(a.verdict, "possible", place);
    assert.ok(a.candidates.some((c) => c.lei === there.lei && c.in_jurisdiction === false));
    assert.ok(a.summary.includes(there.lei));
  }
  const otherForm = await check([{ ...former, otherNames: [], name: "Pellworth Group Limited" }, scot], "Pellworth Group plc", "England");
  assert.ok(otherForm.summary.includes(scot.lei));
  // Nobody else bears it: the previous name still leads to the company.
  assert.equal((await check([former], "Pellworth Group plc", "England")).verdict, "match");
});

test("F49 initials are found with and without dots and spaces", async () => {
  const joined: Company = { lei: lei("QV"), name: "QVLARKMOOR CHASE & CO.", jurisdiction: "US-DE" };
  const a = await check([joined], "Q.V. Larkmoor Chase & Co.", "US");
  assert.equal(a.verdict, "match");
  const dotted: Company = { lei: lei("AZ"), name: "A.Z. Tamrel - Morsk A/S", jurisdiction: "DK" };
  assert.equal((await check([dotted], "AZ Tamrel Morsk", "Denmark")).lei, dotted.lei);
  // The words after the initials alone do not make it the same company.
  assert.notEqual((await check([{ ...joined, name: "Larkmoor Chase Inc." }], "Q.V. Larkmoor Chase & Co.", "US")).verdict, "match");
});

test("F50 related names are never called different companies; with all telling words they are possible", async () => {
  const full: Company = { lei: lei("VEST"), name: "Vestrel Elektromak Pazarlama Yatırım Limited", jurisdiction: "GB" };
  const a = await check([full], "Vestrel Elektromak Limited", "GB");
  assert.equal(a.verdict, "possible");
  assert.equal(a.candidates[0]?.lei, full.lei);
  assert.match(a.summary, /not confirmed that this is the same company/);
  const b = await check([{ lei: lei("HW"), name: "Hollowbrook Quarries Pension Trustees Limited" }], "Hollowbrook Quarries Limited", "GB");
  assert.equal(b.verdict, "possible");
  // One shared word is not enough.
  assert.equal((await check([full], "Vestrel Tarım Limited", "GB")).verdict, "none");
  assert.equal((await check([{ lei: lei("ONE"), name: "Kvartzel Energy Services Limited" }], "Kvartzel Limited", "GB")).verdict, "none");
});

test("F51 a legal form in the middle of a name", async () => {
  const tr: Company = { lei: lei("RAF"), name: "KARADAĞ PETROL RAFİNE ANONİM ŞİRKETİ KARPET", jurisdiction: "TR" };
  assert.equal((await check([tr], "Karadağ Petrol Rafine Anonim Şirketi", "TR")).lei, tr.lei);
  const de: Company = { lei: lei("MUE"), name: "Kvartzel Rückversicherungs-Gesellschaft Aktiengesellschaft in München", jurisdiction: "DE" };
  assert.equal((await check([de], "Kvartzel Rückversicherungs-Gesellschaft AG", "DE")).lei, de.lei);
  const branch: Company = { lei: lei("FIL"), name: "Kvartzel Rückversicherungs-Gesellschaft Aktiengesellschaft Filiale London", jurisdiction: "DE" };
  assert.notEqual((await check([branch], "Kvartzel Rückversicherungs-Gesellschaft AG", "DE")).verdict, "match");
});

test("F52 ue, oe and ae are also searched as ü, ö and ä", async () => {
  const mu: Company = { lei: lei("MUEN"), name: "Münkener Rückhalt AG", jurisdiction: "DE" };
  const search = gleif([mu]);
  assert.equal((await ask(search, "Muenkener Rueckhalt AG", "Germany")).lei, mu.lei);
  assert.ok(search.urls.some((u) => u.searchParams.get("filter[entity.names]") === "Münkener Rückhalt"), "without the legal form");
  const oel: Company = { lei: lei("OEL"), name: "Tamröder Öl GmbH", jurisdiction: "AT" };
  assert.equal((await check([oel], "Tamroeder Oel GmbH", "Austria")).lei, oel.lei);
  // "Neue" holds no umlaut.
  const register = gleif([]);
  await ask(register, "Neue Bauer Kvartzel GmbH", "Germany");
  assert.ok(register.urls.every((u) => !/[üöä]/i.test(decodeURIComponent(u.search))));
});

test("F53 a near spelling is searched in the country asked for", async () => {
  const right: Company = { lei: lei("RIGHT"), name: "Tamrelens AG", jurisdiction: "DE" };
  const abroad: Company = { lei: lei("ABR"), name: "Tamrelens Bulgaria EOOD", jurisdiction: "BG", otherNames: [{ name: "Tamrlens", type: "TRADING_OR_OPERATING_NAME" }] };
  const register = fakeFetch((url) => {
    const names = url.searchParams.get("filter[entity.names]")?.toLowerCase();
    const country = url.searchParams.get("filter[entity.legalAddress.country]") ?? url.searchParams.get("filter[entity.jurisdiction]");
    if (url.pathname.endsWith("fuzzycompletions")) return reply({ data: ["TAMRELENS", "Tamrelens AS", "TAMRLONS"].map((value) => ({ attributes: { value } })) });
    if (names === "tamrlens") return reply(page(country ? [] : [record(abroad)]));
    return reply(page(names === "tamrelens" && country === "DE" ? [record(right)] : []));
  });
  const a = await ask(register, "Tamrlens AG", "Germany");
  assert.ok(register.urls.length <= 4);
  assert.equal(a.verdict, "possible");
  assert.equal(a.candidates[0]?.lei, right.lei);
  // The exact company elsewhere shows that the spelling was right.
  const exact = gleif([{ ...PELL, jurisdiction: "FR" }]);
  assert.equal((await ask(exact, PELL.name, "GB")).verdict, "none");
  assert.ok(exact.urls.every((u) => !u.pathname.endsWith("fuzzycompletions")));
});

test("F54 a lapsed LEI is said in the first sentence, with the year", async () => {
  const a = await at({ leiStatus: "LAPSED", renewal: "2020-11-05T00:00:00Z" });
  assert.equal(a.active, true);
  assert.match(firstSentence(a), /LEI lapsed in 2020/);
  assert.doesNotMatch(a.summary, /is an active registered/);
  assert.ok(a.reasons.some((r) => /lapsed in 2020/.test(r)));
  assert.equal(a.national_register?.name, "Companies House");
  assert.doesNotMatch((await at({})).summary, /lapsed/);
});

test("F55 the register behind the number is named", async () => {
  const a = await at({ authority: "RA000585" });
  assert.equal(a.registered_at, "Companies House, England and Wales");
  assert.match(a.summary, /register number 01234567 \(Companies House, England and Wales\)/);
  assert.match((await at({ authority: "RA000744" })).registered_at ?? "", /Federal Deposit Insurance Corporation/);
  assert.equal(authorityName("RA000304"), "Commercial Register, Local Court München");
  assert.equal((await at({ authority: "RA009876" })).registered_at, "RA009876");
  assert.equal((await at({ authority: "RA999999" })).registered_at, null);
});

test("F56 sole traders and funds are not described as companies", async () => {
  const trader = await at({ category: "SOLE_PROPRIETOR" });
  assert.match(trader.summary, /active registered sole trader/);
  assert.match(trader.summary, /not a company/);
  assert.doesNotMatch(trader.summary, /incorporation/);
  assert.equal(trader.incorporated, null);
  assert.equal(trader.category, "SOLE_PROPRIETOR");
  const fund = await at({ category: "FUND" });
  assert.match(fund.summary, /active registered fund/);
  assert.match(fund.summary, /not as an operating company/);
  assert.doesNotMatch((await at({ category: "GENERAL" })).summary, /recorded as a/);
});

test("F57 the day the LEI was issued is not an incorporation date", async () => {
  const a = await at({ created: "2017-12-14T00:00:00Z", issued: "2017-12-14T00:00:00Z" });
  assert.equal(a.incorporated, null);
  assert.match(a.summary, /2017-12-14, is the day the LEI was issued/);
  assert.equal((await at({ created: "2017-12-13T23:00:00Z", issued: "2017-12-14T09:30:00Z" })).incorporated, null);
  assert.equal((await at({})).incorporated, "1998-03-04");
});

test("F58 the country is never dropped from the address", async () => {
  const lu = await check([{ ...PELL, jurisdiction: "LU", city: "LUXEMBOURG" }], PELL.name, "LU");
  assert.match(lu.registered_address ?? "", /LUXEMBOURG, T1, Luxembourg$/);
  assert.match((await check([{ ...PELL, jurisdiction: "SG", city: "Singapore" }], PELL.name, "SG")).registered_address ?? "", /Singapore, T1, Singapore$/);
  assert.equal((await at({})).registered_address, "1 Test Street, Testville, T1, United Kingdom");
});

test("F59 each candidate has a readable page next to the API link", async () => {
  const [c] = (await at({})).candidates;
  assert.equal(c?.page, `https://search.gleif.org/#/record/${PELL.lei}`);
  assert.ok(c?.url.startsWith("https://api.gleif.org/"));
});

test("F60 candidates_total counts them all, and in_jurisdiction says who is in the place asked for", async () => {
  const many = Array.from({ length: 9 }, (_, i): Company => ({ ...PELL, lei: lei(`T${i}`), number: `0000001${i}` }));
  const a = await check(many, PELL.name, "GB");
  assert.equal(a.candidates.length, 5);
  assert.equal(a.candidates_total, 9);
  assert.ok(a.candidates.every((c) => c.in_jurisdiction === true));
  const away = await check([PELL], PELL.name, "Ireland");
  assert.equal(away.candidates_total, 0);
  assert.equal(away.candidates[0]?.in_jurisdiction, false);
  const anywhere = await check([PELL], PELL.name);
  assert.equal(anywhere.candidates_total, 1);
  assert.equal(anywhere.candidates[0]?.in_jurisdiction, null);
});

test("F61 'none' names the national register, with its link", async () => {
  for (const [place, link] of [["GB", "company-information.service.gov.uk"], ["Türkiye", "ticaretsicil.gov.tr"], ["Delaware", "delaware.gov"], ["US-NV", "nass.org"]] as const) {
    const a = await check([], "Hollowbrook Quarries", place);
    assert.equal(a.verdict, "none");
    assert.ok(a.national_register?.url.includes(link), place);
    assert.ok(a.summary.includes(a.national_register!.url), place);
  }
  const known = "GB DE FR ES IT NL BE LU CH AT DK SE NO FI PL CZ SK HU BG HR SI GR CY MT PT TR UA IL SA SG HK JP AU NZ ZA BR CA US".split(" ");
  for (const code of known) assert.match(nationalRegister(code)?.url ?? "", /^https:\/\//, code);
  // A settled answer needs no next step, and an unknown register is not invented.
  assert.equal((await at({})).national_register, null);
  assert.equal(nationalRegister("KP"), null);
});

test("F62 a phone number, web address or email is not searched as a company name", async () => {
  const cases = [["+90 532 123 45 67", /phone/], ["0532 123 45 67", /phone/], ["www.siemens.com", /web address/], ["Is https://siemens.com a real company?", /web address/], ["info@siemens.com", /email/]] as const;
  for (const [text, what] of cases) {
    const register = gleif([PELL]);
    const a = await ask(register, text, "Germany");
    assert.equal(register.urls.length, 0, text);
    assert.match(a.summary, /^No answer/);
    assert.match(a.summary, what);
    assert.equal(a.warnings?.[0]?.param, "company");
  }
  // Names and numbers that only resemble them.
  assert.equal((await check([PELL], "Pellworth Gardening Limited (www.pellworth.example)", "GB")).verdict, "match");
  const dotcom: Company = { lei: lei("DOTCOM"), name: "Pellworth.com B.V.", jurisdiction: "NL" };
  assert.notEqual((await check([dotcom], "Pellworth.com", "NL")).verdict, "none");
  assert.equal((await check([{ ...PELL, jurisdiction: "FR", number: "552 032 999" }], "552 032 999", "France")).verdict, "match");
  assert.equal((await check([{ ...PELL, number: "00445799" }], "00445799", "GB")).verdict, "match");
});

test("F63 search operators do not reach GLEIF", async () => {
  for (const text of ["!Pellworth Gardening Limited", "Pellworth!! Gardening <Limited>", "Pellworth..Gardening Limited*"]) {
    const register = gleif([PELL]);
    const a = await ask(register, text, "GB");
    for (const url of register.urls) assert.doesNotMatch(url.searchParams.get("filter[entity.names]") ?? "", /[!<>*|]|\.\./, text);
    if (!text.includes("..")) assert.equal(a.verdict, "match", text);
  }
  const plus = gleif([]);
  await ask(plus, "Kvartzel+ & Söhne S.A.", "FR");
  assert.match(plus.urls[0]?.searchParams.get("filter[entity.names]") ?? "", /^Kvartzel\+ Söhne$/);
});

test("F64 at most three pages are read per search, also when all are cached", async () => {
  const many = Array.from({ length: 900 }, (_, i): Company => ({ lei: lei(`M${i}`), name: `Kvartzel Fund ${i} Limited` }));
  const register = gleif(many);
  for (let i = 0; i < 6; i++) {
    const a = await ask(register, "Kvartzel Limited", "GB");
    assert.match(a.summary, /Only (?:200|300) of the 900 register entries/);
  }
  const pages = register.urls.map((u) => Number(u.searchParams.get("page[number]") ?? 1));
  assert.ok(Math.max(...pages) <= 3, String(pages));
});

test("F65 the page cache is limited by size and drops expired answers", async () => {
  const long = "x".repeat(20_000);
  const rows = Array.from({ length: 10 }, (_, i) => record({ ...PELL, lei: lei(`BIG${i}`), name: `${long} ${i}` }));
  const big = fakeFetch(() => reply(page(rows)));
  const names = Array.from({ length: 60 }, (_, i) => `Kvartzel ${String.fromCharCode(97 + (i % 26))}${String.fromCharCode(97 + Math.floor(i / 26))}lo`);
  for (const n of names.slice(0, 2)) await ask(big, n, "GB");
  const before = big.urls.length;
  await ask(big, names[0]!, "GB");
  assert.equal(big.urls.length, before, "a recent answer is still there");
  for (const n of names) await ask(big, n, "GB");
  const after = big.urls.length;
  await ask(big, names[0]!, "GB");
  assert.ok(big.urls.length > after, "the oldest answer made room, long before 200 entries");
  // Small answers stay.
  const small = gleif([PELL]);
  for (let i = 0; i < 40; i++) await ask(small, `Pellworth Gardening ${i} Limited`, "FR");
  const calls = small.urls.length;
  await ask(small, "Pellworth Gardening 0 Limited", "FR");
  assert.equal(small.urls.length, calls);
});

test("F66 countries are read in more languages and by their everyday names", async () => {
  const places: [string, string][] = [
    ["İngiltere", "GB"], ["ABD", "US"], ["Amerika", "US"], ["Polska", "PL"], ["Danmark", "DK"], ["Sverige", "SE"], ["BAE", "AE"], ["Çek Cumhuriyeti", "CZ"],
    ["Росія", "RU"], ["Ρωσία", "RU"], ["ایران", "IR"], ["북한", "KP"], ["США", "US"], ["Hrvatska", "HR"], ["Eesti", "EE"], ["საქართველო", "GE"], ["État-Unis", ""],
  ];
  for (const [text, code] of places) {
    const a = await check([{ ...PELL, jurisdiction: code || "GB" }], PELL.name, text);
    assert.equal(a.verdict, code ? "match" : "possible", text);
  }
  // The more exact place wins over the everyday name.
  assert.equal((await check([{ ...PELL, number: "SC123456" }], PELL.name, "England")).verdict, "none");
  for (const code of PLACE_ALIASES.values()) assert.match(code, /^[A-Z]{2}$/);
});

test("F78 verdict and summary come first, then the six fields of the live schema", async () => {
  const live = ["legal_name", "registration_id", "active", "jurisdiction", "registered_address", "incorporated"];
  for (const place of ["GB", "Ireland"]) assert.deepEqual(Object.keys(await check([PELL], PELL.name, place)).slice(0, 8), ["verdict", "summary", ...live]);
});

test("a name in single quotes is read like one in double quotes", async () => {
  const mac: Company = { lei: lei("MAC"), name: "O'Pellmoor's Bakery Limited" };
  for (const [c, text] of [
    [PELL, "What is the status of 'Pellworth Gardening Limited'?"], [PELL, "'Pellworth Gardening Limited'"],
    [PELL, "Please tell me whether ‘Pellworth Gardening Limited’ exists"], [mac, "What is the status of 'O'Pellmoor's Bakery Limited'?"],
    [mac, "O'Pellmoor's Bakery Limited"],
  ] as const) assert.equal((await check([PELL, mac], text, "GB")).lei, c.lei, text);
});

test("lei_status and latin_name are given with a match", async () => {
  const jp: Company = { lei: lei("JP"), name: "架空自動車株式会社", jurisdiction: "JP", leiStatus: "LAPSED", otherNames: [{ name: "KAKUU MOTOR CORPORATION", type: "ALTERNATIVE_LANGUAGE_LEGAL_NAME" }] };
  const a = await check([jp], "架空自動車株式会社", "JP");
  assert.equal(a.latin_name, "KAKUU MOTOR CORPORATION");
  assert.equal(a.lei_status, "LAPSED");
  assert.equal((await check([{ ...jp, otherNames: [] }], "架空自動車株式会社", "JP")).latin_name, null);
  const latin = await at({});
  assert.equal(latin.latin_name, null);
  assert.equal(latin.lei_status, "ISSUED");
});

test("no missing or odd field of a record can throw", async () => {
  type Row = { id: string; attributes: { entity: Record<string, unknown>; registration: Record<string, unknown> }; relationships?: unknown };
  const fresh = (c: Partial<Company> = {}): Row => structuredClone(record({
    ...PELL, events: [["LIQUIDATION", "IN_PROGRESS", "2024-01-01"]], authority: "RA000585", successor: { lei: lei("NEXT"), name: "Next Ltd" }, ...c,
  })) as Row;
  const odd = [undefined, null, "", "x", 7, [], [null], {}, { id: 5, name: 5 }, [{ events: null }, { events: [null, {}, { type: 3 }, { type: "LIQUIDATION" }] }]];
  const rows: [string, Row][] = [];
  const add = (what: string, change: (r: Row) => void): void => {
    for (const status of ["ACTIVE", "INACTIVE"]) {
      const r = fresh({ status, leiStatus: "LAPSED" });
      change(r);
      rows.push([`${what} ${status}`, r]);
    }
  };
  for (const v of odd) {
    for (const k of Object.keys(fresh().attributes.entity).concat("expiration", "transliteratedOtherNames", "successorEntity")) {
      if (k !== "legalName") add(`entity.${k}=${JSON.stringify(v)}`, (r) => { r.attributes.entity[k] = v; });
    }
    for (const k of Object.keys(fresh().attributes.registration).concat("validatedAt", "validatedAs")) add(`registration.${k}=${JSON.stringify(v)}`, (r) => { r.attributes.registration[k] = v; });
    add(`relationships=${JSON.stringify(v)}`, (r) => { r.relationships = v; });
  }
  add("nothing but a name", (r) => { r.attributes.entity = { legalName: { name: PELL.name } }; r.attributes.registration = {}; delete r.relationships; });
  for (const [what, row] of rows) {
    const register = (): Gleif => fakeFetch(() => reply(page([row])));
    for (const text of [PELL.name, PELL.lei, PELL.number!]) {
      for (const place of ["GB", "England", undefined]) {
        await assert.doesNotReject(async () => JSON.stringify(await ask(register(), text, place)), `${what} / ${text} / ${place}`);
      }
    }
  }
});
