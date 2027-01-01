/**
 * Measures the sanctions screening on names that are certainly listed and on names that are certainly not.
 * Usage: node bench/run.ts [--label <name>] [--src <folder>] [--seed <n>] [--size <n>] [--out <file>]
 *
 * Listed names are drawn from the lists and changed the way people change names in practice. A `none` for one of
 * them is a miss. Ordinary names are put together from common first names and surnames; an alert for one of them is
 * a false alarm. --src points at another copy of src/, so that two versions meet the same questions and the same
 * lists. Each label is one run in results.json; the others stay. No network, and no private cases.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { ListBundle, ListEntry, SanctionsAnswer, SanctionsQuery } from "../src/types.ts";
import { ORDINARY, TRADES } from "./names.ts";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const { values: args } = parseArgs({
  options: {
    label: { type: "string", default: "after" },
    src: { type: "string", default: join(ROOT, "src") },
    seed: { type: "string", default: "20261231" },
    size: { type: "string", default: "40" },
    out: { type: "string", default: join(ROOT, "bench/results.json") },
  },
});
const seed = Number(args.seed);
const size = Number(args.size);
if (!Number.isInteger(seed) || !Number.isInteger(size) || size < 1) throw new Error("--seed and --size take whole numbers.");

// ---------------------------------------------------------------- drawing
/** mulberry32. Each kind draws from its own stream, so a new kind does not change the others. */
function random(name: string): () => number {
  let state = seed;
  for (const ch of name) state = Math.imul(state ^ ch.codePointAt(0)!, 0x9e3779b1) >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), state | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}
type Random = () => number;
const pick = <T>(list: readonly T[], next: Random): T => list[Math.floor(next() * list.length)]!;
function shuffle<T>(list: readonly T[], next: Random): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

// ------------------------------------------------------------- changes
const words = (name: string): string[] => name.split(/\s+/).filter(Boolean);
const LETTERS = "abcdefghijklmnopqrstuvwxyz";
/** One letter dropped, doubled, replaced or swapped with the next, never the first of a word. */
function typo(name: string, next: Random): string | null {
  const chars = [...name];
  const places = chars.flatMap((ch, i) => (i > 0 && /\p{L}/u.test(ch) && /\p{L}/u.test(chars[i - 1]!) ? [i] : []));
  if (places.length < 5) return null;
  const at = pick(places, next);
  const kind = Math.floor(next() * 4);
  if (kind === 0) chars.splice(at, 1);
  else if (kind === 1) chars.splice(at, 0, chars[at]!);
  else if (kind === 2) chars[at] = pick([...LETTERS].filter((l) => l !== chars[at]!.toLowerCase()), next);
  else if (/\p{L}/u.test(chars[at + 1] ?? "") && chars[at + 1] !== chars[at]) [chars[at], chars[at + 1]] = [chars[at + 1]!, chars[at]!];
  else return null;
  return chars.join("");
}
/** Common respellings of Arabic and Russian names; null when none applies. */
function respell(name: string): string | null {
  const out = name.replace(/ou/gi, "u").replace(/\bMohammed\b|\bMohammad\b/gi, "Muhammad").replace(/kh/gi, "h").replace(/iy\b/gi, "y").replace(/ks/gi, "x").replace(/yev/gi, "ev");
  return out === name ? null : out;
}
const swap = (from: RegExp, to: string) => (name: string): string | null => (from.test(name) ? name.replace(new RegExp(from.source, "giu"), to) : null);
/** First and last word: what is left when a patronymic or second given name is dropped. */
const short = (name: string): string | null => (words(name).length >= 3 ? `${words(name)[0]} ${words(name).at(-1)}` : null);
const around = (before: string, after = "") => (name: string): string | null => { const s = short(name) ?? name; return `${before}${s}${after}`; };

type Make = (e: ListEntry, next: Random) => string | SanctionsQuery | null;
const onName = (change: (name: string, next: Random) => string | null): Make => (e, next) => change(e.name, next);
const year = (by: number, change: (name: string) => string | null = (n) => n): Make => (e) => {
  const name = change(e.name);
  // Alone and exact, so that "off" means the same for every entry.
  return name && e.birth_years.length === 1 && !e.birth_approx ? { name, birth_year: e.birth_years[0]! + by } : null;
};
const elsewhere = (change: (name: string) => string | null): Make => (e) => {
  const name = change(e.name);
  return name && e.countries.length > 0 && !e.countries.includes("NL") ? { name, country: "Netherlands" } : null;
};

const PERSON: Record<string, Make> = {
  "name as listed": onName((n) => n),
  "one typo": onName(typo),
  "two typos": onName((n, next) => { const once = typo(n, next); return once && typo(once, next); }),
  "first and last word only": onName(short),
  "surname first": onName((n) => [words(n).at(-1), ...words(n).slice(0, -1)].join(" ")),
  "SURNAME, Given": onName((n) => `${words(n).at(-1)}, ${words(n).slice(0, -1).join(" ")}`),
  "first name as an initial": onName((n) => `${n[0]}. ${words(n).slice(1).join(" ")}`),
  "Mr in front": onName((n) => `Mr ${n}`),
  "lower case": onName((n) => n.toLowerCase()),
  "two words joined": onName((n) => n.replace(" ", "")),
  "another transliteration": onName(respell),
  "CHOE as Choi": onName(swap(/\bCHOE\b/iu, "Choi")),
  "RI as Lee": onName(swap(/\bRI\b/u, "Lee")),
  "Jong as Jeong": onName(swap(/\bJong\b/iu, "Jeong")),
  "Abdul X as Abd al-X": onName(swap(/\bAbdul[ -]/iu, "Abd al-")),
  "Abdul X as AbdulX": onName((n) => (/\babd[au]l[ -]/iu.test(n) ? n.replace(/\b(abd[au]l)[ -]/giu, "$1") : null)),
  "birth year 1 off": year(1),
  "birth year 2 off": year(2),
  "short name, birth year 2 off": year(2, short),
  "short name, other country": elsewhere(short),
  "short name, type entity": (e) => { const name = short(e.name); return name ? { name, type: "entity" } : null; },
};
const SENTENCES: Record<string, (name: string) => string | null> = {
  "Is X on a sanctions list?": around("Is ", " on a sanctions list?"),
  "Is X still sanctioned?": around("Is ", " still sanctioned?"),
  "CEO X": around("CEO "),
  "Was X delisted by OFAC?": around("Was ", " delisted by OFAC?"),
  "Can we onboard X?": around("Can we onboard ", "?"),
  "Payment from X, can we process it?": around("Payment from ", ", can we process it?"),
  "in French": around("Est-ce que ", " est sous sanctions ?"),
  "in Spanish": around("¿Está ", " en una lista de sanciones?"),
  "in German": around("Steht ", " auf einer Sanktionsliste?"),
  "in Turkish": around("", " yaptırım listesinde mi?"),
};
const LEGAL: [RegExp, string][] = [[/\bLIMITED LIABILITY COMPANY$/i, "LLC"], [/\bLIMITED$/i, "Ltd."], [/\bLTD\.?$/i, "Limited"], [/\bANONIM SIRKETI$/i, "A.S."], [/\bLLC$/i, "L.L.C."], [/\bGMBH$/i, "G.m.b.H."], [/\bCORPORATION$/i, "Corp."]];
const legal = (to?: string) => (name: string): string | null => {
  const form = LEGAL.find(([from]) => from.test(name));
  const out = form && name.replace(form[0], to ?? form[1]).replace(/[\s,]+$/, "");
  return out && words(out).length > 1 ? out : null;
};
const COMPANY: Record<string, Make> = {
  "name as listed": onName((n) => n),
  "one typo": onName(typo),
  "legal form written differently": onName(legal()),
  "legal form left out": onName(legal("")),
  "SANAYI, TICARET as San., Tic.": onName((n) => (/\bSANAY[Iİ]\b|\bT[Iİ]CARET\b/iu.test(n) ? n.replace(/\bSANAY[Iİ]\b/giu, "San.").replace(/\bT[Iİ]CARET\b/giu, "Tic.") : null)),
  "two words joined": onName((n) => n.replace(" ", "")),
  "Can we pay X?": onName((n) => `Can we pay ${n}?`),
};
const VESSEL: Record<string, Make> = {
  "name as listed": (e) => ({ name: e.name, type: "vessel" }),
  "M/V in front": onName((n) => `M/V ${n}`),
  "MT in front": onName((n) => `MT ${n}`),
  "IMO number alone": (e) => (e.imo?.length ? `IMO ${e.imo[0]}` : null),
};
const isWallet = (alias: string) => /^(?:0x[0-9a-f]{40}|bc1[0-9a-z]{20,}|[13T][1-9A-HJ-NP-Za-km-z]{25,40})$/.test(alias);

// -------------------------------------------------------------- the runs
interface Row { group: string; kind: string; asked: number; match: number; possible: number; none: number; wrong_entry: number; bad: number; examples: string[] }
type Screen = (q: SanctionsQuery) => SanctionsAnswer;

const { loadBundle, createScreener } = (await import(pathToFileURL(join(resolve(args.src), "sanctions.ts")).href)) as {
  loadBundle: (path?: string) => ListBundle;
  createScreener: (bundle: ListBundle) => Screen;
};
const started = Date.now();
const bundle = loadBundle(join(ROOT, "lists/data/lists.json"));
const screen = createScreener(bundle);
const startMs = Date.now() - started;
const rows: Row[] = [];
const newRow = (group: string, kind: string): Row => ({ group, kind, asked: 0, match: 0, possible: 0, none: 0, wrong_entry: 0, bad: 0, examples: [] });
const times: number[] = [];

function ask(row: Row, q: SanctionsQuery, by: Screen = screen): SanctionsAnswer {
  const t = performance.now();
  const a = by(q);
  times.push(performance.now() - t);
  row.asked++;
  row[a.verdict]++;
  return a;
}
const show = (q: SanctionsQuery): string => [q.name, q.birth_year, q.country, q.type].filter((v) => v !== undefined).join(" | ").replace(/\n/g, " ⏎ ");

/** Only `none` is a miss. An alert that names other entries is counted beside it. */
function listed(group: string, kind: string, entries: ListEntry[], make: Make, by: Screen = screen): void {
  const next = random(`${group}/${kind}`);
  const row = newRow(group, kind);
  for (const e of shuffle(entries, next)) {
    if (row.asked >= size) break;
    const made = make(e, next);
    if (!made) continue;
    const q = typeof made === "string" ? { name: made } : made;
    const a = ask(row, q, by);
    if (a.verdict === "none") {
      row.bad++;
      if (row.examples.length < 3) row.examples.push(show(q));
    } else if (!a.matches.some((m) => m.list === e.list && m.entry_id === e.id)) row.wrong_entry++;
  }
  if (row.asked > 0) rows.push(row);
}

const latin = bundle.entries.filter((e) => /^[\p{Script=Latin}\p{N}\p{P}\p{Zs}]+$/u.test(e.name));
const people = latin.filter((e) => e.type === "person" && words(e.name).length >= 2);
const companies = latin.filter((e) => e.type === "entity" && words(e.name).length >= 2);
const vessels = latin.filter((e) => e.type === "vessel");
for (const [kind, make] of Object.entries(PERSON)) listed("listed person", kind, people, make);
for (const [kind, change] of Object.entries(SENTENCES)) listed("listed person in a sentence", kind, people, onName(change));
listed("listed person in a sentence", "second line of a list", people, onName(around("Emma Taylor\n")));
for (const [kind, make] of Object.entries(COMPANY)) listed("listed company", kind, companies, make);
for (const [kind, make] of Object.entries(VESSEL)) listed("listed vessel", kind, vessels, make);
const wallets = bundle.entries.flatMap((e) => e.aliases.filter((a) => isWallet(a.name)).map((a) => ({ ...e, name: a.name })));
listed("listed wallet", "as listed", wallets, onName((n) => n));
listed("listed wallet", "in upper case", wallets, onName((n) => (/^(?:0x|bc1)/.test(n) ? n.toUpperCase() : null)));

/** Another alphabet: the listed spelling is taken out of the lists first, so that the reading itself is measured. */
{
  const LATIN = /\p{Script=Latin}|\p{N}/u;
  const scripts: [string, RegExp][] = [["Cyrillic", /^[\p{Script=Cyrillic}\s'’-]+$/u], ["Arabic", /^[\p{Script=Arabic}\s]+$/u], ["Hangul", /^[\p{Script=Hangul}\s]+$/u]];
  // Korean writes a full name without a space.
  const full = (name: string) => words(name).length >= 2 || /^\p{Script=Hangul}{3,}$/u.test(name);
  const inScript = (e: ListEntry, script: RegExp) => e.aliases.find((a) => script.test(a.name) && full(a.name))?.name;
  const asked = scripts.map(([kind, script]) => [kind, people.flatMap((e) => { const name = inScript(e, script); return name ? [{ ...e, name }] : []; })] as const);
  const latinOnly = createScreener({ lists: bundle.lists, entries: bundle.entries.map((e) => ({ ...e, aliases: e.aliases.filter((a) => LATIN.test(a.name)) })) });
  for (const [kind, entries] of asked) listed("listed person, alphabet not on the list", kind, entries, onName((n) => n), latinOnly);
}

// ------------------------------------------------------- ordinary names
/** Independent of src/, so that every version is measured on the same names. */
const plain = (s: string): string[] => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/ı/g, "i").replace(/ł/g, "l").split(/[^\p{L}\p{N}]+/u).filter(Boolean);
const tokensOfListed = bundle.entries.filter((e) => e.type === "person").flatMap((e) => [e.name, ...e.aliases.map((a) => a.name)]).map((n) => new Set(plain(n)));
/** A listed person who bears all these names is a fair alert, not a false one. */
const borneByListed = (name: string): boolean => { const own = plain(name); return tokensOfListed.some((t) => own.every((w) => t.has(w))); };

let leftOut = 0;
const ordinary: { language: string; name: string }[] = [];
for (const [language, { first, last, surnameFirst }] of Object.entries(ORDINARY)) {
  const all = shuffle(first.flatMap((f) => last.map((l) => (surnameFirst ? `${l} ${f}` : `${f} ${l}`))), random(`ordinary/${language}`));
  let taken = 0;
  for (const name of all) {
    if (taken >= size) break;
    if (borneByListed(name)) { leftOut++; continue; }
    ordinary.push({ language, name });
    taken++;
  }
}
function unlisted(group: string, kind: string, queries: SanctionsQuery[]): void {
  const row = newRow(group, kind);
  for (const q of queries) {
    const a = ask(row, q);
    if (a.verdict === "none") continue;
    row.bad++;
    if (row.examples.length < 3) row.examples.push(`${show(q)} -> ${a.matches[0]?.entry_name ?? "not screened"}`);
  }
  rows.push(row);
}
for (const language of Object.keys(ORDINARY)) unlisted("ordinary person", language, ordinary.filter((o) => o.language === language).map(({ name }) => ({ name })));
const some = (kind: string) => shuffle(ordinary.filter((o) => !o.language.includes("Cyrillic")), random(`some/${kind}`)).slice(0, size);
for (const kind of ["Is X still sanctioned?", "CEO X", "Can we onboard X?", "Payment from X, can we process it?", "in French", "in Turkish"]) {
  unlisted("ordinary person in a sentence", kind, some(kind).map(({ name }) => ({ name: SENTENCES[kind]!(name)! })));
}
{
  const next = random("companies");
  const made = new Set<string>();
  while (made.size < size) made.add(`${pick(TRADES.words, next)} ${pick(TRADES.trades, next)} ${pick(TRADES.forms, next)}`);
  unlisted("invented company", "word, trade and legal form", [...made].map((name) => ({ name })));
}

// ------------------------------------------------------------- the report
const percent = (n: number, of: number) => Number(((n / Math.max(of, 1)) * 100).toFixed(1));
const isListed = (r: Row) => r.group.startsWith("listed");
const total = (list: Row[]) => { const asked = list.reduce((s, r) => s + r.asked, 0); const bad = list.reduce((s, r) => s + r.bad, 0); return { asked, bad, percent: percent(bad, asked) }; };
for (const [title, list, bad] of [["Listed names: a none is a miss", rows.filter(isListed), "missed"], ["Names that are not listed: an alert is a false alarm", rows.filter((r) => !isListed(r)), "false alarms"]] as const) {
  console.log(`\n${title}`);
  console.table(list.map((r) => ({ group: r.group, kind: r.kind, asked: r.asked, match: r.match, possible: r.possible, none: r.none, ...(isListed(r) ? { "other entry": r.wrong_entry } : {}), [`${bad} %`]: percent(r.bad, r.asked) })));
}
const totals = {
  missed: total(rows.filter(isListed)),
  false_alarms_people: total(rows.filter((r) => r.group === "ordinary person")),
  false_alarms_people_in_sentences: total(rows.filter((r) => r.group === "ordinary person in a sentence")),
  false_alarms_companies: total(rows.filter((r) => r.group === "invented company")),
};
console.table(totals);
times.sort((a, b) => a - b);
const run = {
  ran_at: new Date().toISOString(), seed, size,
  lists: bundle.lists.map(({ id, data_date, entries }) => ({ id, data_date, entries })),
  totals,
  ordinary_names_left_out: leftOut,
  ms: { start: startMs, median: Number(times[times.length >> 1]!.toFixed(1)), p95: Number(times[Math.floor(times.length * 0.95)]!.toFixed(1)), all: Date.now() - started },
  rows,
};
let results: Record<string, unknown> = {};
try {
  results = JSON.parse(readFileSync(args.out, "utf8")) as Record<string, unknown>;
} catch (e) {
  if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
}
results[args.label] = run;
writeFileSync(args.out, `${JSON.stringify(results, null, 1)}\n`);
console.log(`Lists: ${run.lists.map((l) => `${l.id} ${l.data_date}`).join(", ")}. ${leftOut} ordinary names left out, because a listed person bears them.`);
console.log(`${times.length} questions in ${(run.ms.all / 1000).toFixed(0)} s, median ${run.ms.median} ms. Written to ${args.out} as "${args.label}".`);
