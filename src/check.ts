/**
 * /check: the company register and the sanctions lists for one business partner.
 * The outcome is strict: "hold" only for a listed name that matches, "review" for anything open.
 * It is never a clearance, and its words must not sound like one.
 */
import { foldName } from "./names.ts";
import { UpstreamError } from "./registry.ts";
import type {
  CheckAnswer, NameResult, RegistryAnswer, RegistryQuery, SanctionsAnswer, SanctionsMatch, SanctionsQuery, Verdict, Warning,
} from "./types.ts";

export interface CheckDeps {
  /** Throws UpstreamError when the register cannot be asked. */
  lookup: (query: RegistryQuery) => Promise<RegistryAnswer>;
  screen: (query: SanctionsQuery) => Promise<SanctionsAnswer>;
}

const RANK: Record<Verdict, number> = { none: 0, possible: 1, match: 2 };
/** Events that put a company's existence or its power to sign in doubt. */
const ENDING = /LIQUID|INSOLV|BANKRUPT|DISSOL|WIND|RESTRUCTUR|REORGANI|ADMINISTRATION|CEAS/i;
/** Details that can change the answer, and the words with which a warning says that one was left out. */
const DETAILS = new Set(["country", "birth_year", "type"]);
const UNREAD = /\bnot (?:used|recognised|read)\b/;
/** Former names on record that are screened too. */
const MAX_FORMER = 4;
const CHANGING = /MERGER|ABSORPTION|DEMERGER|SPINOFF|BREAKUP|TRANSFORMATION/i;

/** `ignored` are values of the caller that were not used: a check without them is not complete. */
export async function checkPartner(
  asked: SanctionsQuery,
  ignored: readonly Warning[],
  deps: CheckDeps,
): Promise<CheckAnswer> {
  const { name, country } = asked;
  const warnings: Warning[] = [];

  let registry: RegistryAnswer | null = null;
  try {
    registry = await deps.lookup({ company: name.replace(/\n/g, " "), ...(country && { jurisdiction: country }) });
  } catch (err) {
    if (!(err instanceof UpstreamError)) throw err;
    warnings.push({ param: "company", message: "The company register could not be reached, so the company was not looked up. This says nothing about whether it exists." });
  }

  const query: SanctionsQuery = { ...asked };
  // The lists know countries, not states: Delaware is asked as the United States.
  const place = country && registry?.verdict === "match" ? registry.jurisdiction : country;
  if (country && place) query.country = place.replace(/^([A-Za-z]{2})-[A-Za-z0-9]{1,3}$/, "$1");

  const native = registry?.legal_name ?? null;
  // The same record often gives the name in Latin letters too, which the lists can be compared with.
  const legal = registry?.latin_name ?? native;
  // An LEI or a register number is no name; the name it stands for is screened instead.
  const byCode = legal !== null && [registry?.lei, registry?.registration_id].some((id) => isCode(name, id));
  // The code can name a company although the register leaves the question open, for example in another country than asked.
  const holders = registry?.verdict === "possible" ? registry.candidates.filter((c) => isCode(name, c.lei) || isCode(name, c.registration_id)) : [];
  const holder = holders.length === 1 && (registry?.candidates_total ?? 1) <= 1 ? holders[0]! : null;
  // Its own country counts then: the one asked is what does not fit.
  if (holder?.jurisdiction) query.country = holder.jurisdiction.slice(0, 2);
  const names = holder ? [holder.legal_name] : byCode ? [legal] : legal && foldName(legal) !== foldName(name) ? [name, legal] : [name];
  const screened: SanctionsAnswer[] = [];
  for (const n of names) screened.push(await deps.screen({ ...query, name: n }));
  if (native && native !== legal && foldName(native) !== foldName(name)) {
    // With the Latin name compared, the native one counts only when it finds an entry.
    const own = await deps.screen({ ...query, name: native });
    if (own.matches.length && RANK[own.verdict] > Math.max(...screened.map((a) => RANK[a.verdict]))) {
      if (screened.length > 1) screened[1] = own;
      else screened.push(own);
    }
  }
  const sanctions = combine(name, screened);
  // A listed company that changed its name is still the listed company.
  const former: { name: string; hit: SanctionsMatch }[] = [];
  let unscreened: string[] = [];
  if (registry?.verdict === "match" && sanctions.verdict !== "match") {
    const known = new Set([...names, name, native ?? name].map(foldName));
    const older = registry.previous_names.filter((p) => { const k = foldName(p); return !known.has(k) && known.add(k); });
    unscreened = older.slice(MAX_FORMER);
    for (const n of older.slice(0, MAX_FORMER)) {
      const own = await deps.screen({ ...query, name: n });
      if (own.verdict === "match" && own.matches[0]) former.push({ name: n, hit: own.matches[0] });
    }
  }
  // A name on record in an alphabet that cannot be compared, while the name asked was screened.
  const foreign = names.length === 2 && screened[0]!.verdict === "none" && screened[1]!.verdict === "possible" && !screened[1]!.matches.length ? legal : null;

  for (const w of [...(registry?.warnings ?? []), ...(sanctions.warnings ?? [])]) {
    const own = w.param === "jurisdiction" ? { param: "country", message: w.message.replace(/\bjurisdiction\b/g, "country") } : w;
    // Both halves report a country that neither knows; once is enough.
    if (!warnings.some((x) => x.param === own.param && (x.message === own.message || (own.param === "country" && UNREAD.test(x.message) && UNREAD.test(own.message))))) {
      warnings.push(own);
    }
  }

  const open: string[] = [];
  const steps: string[] = [];
  registryFindings(registry, country, open, steps);
  if (sanctions.verdict === "possible") {
    const near = sanctions.matches[0];
    if (near) {
      open.push(`the name resembles a listed one, ${near.entry_name}`);
      steps.push(`Compare the partner's country, address and dates with the closest listed entry, ${near.entry_name}: ${near.source.url}`);
    } else if (foreign) {
      open.push(`no similar name was found for the name as you wrote it, but the legal name on record, ${quote(foreign)}, could not be compared in its own alphabet`);
      steps.push("Ask the partner how it writes its legal name in Latin letters in contracts, and check that spelling too if it differs from yours.");
    } else {
      open.push("the name could not be screened against the sanctions lists in full");
      steps.push("Send one name at a time, in Latin letters as in the partner's papers, and check again.");
    }
  }
  for (const { name: n, hit } of former) {
    open.push(`a former name of the company, ${quote(n)}, matches a listed name, ${hit.entry_name}`);
    steps.push(`Compare the company's history and address with the listed entry, ${hit.entry_name}: ${hit.source.url}`);
  }
  if (unscreened.length) {
    open.push(`${unscreened.length} more former ${unscreened.length === 1 ? "name" : "names"} of the company ${unscreened.length === 1 ? "was" : "were"} not screened`);
    steps.push(`Screen the other former names too: ${unscreened.map(quote).join(", ")}.`);
  }
  const part = sanctions.verdict === "none" ? sanctions.warnings?.find((w) => w.param === "name" && w.message.startsWith("It contains the word")) : undefined;
  if (part) {
    // Said, but not held against the partner: many ordinary companies share a word such as "Elektronik".
    steps.push("Ask whether the partner is connected with the listed company named in the note, and screen that name too.");
  }
  if (sanctions.stale) {
    open.push("our copy of the sanctions lists is old");
    steps.push(`Repeat the check on the publishers' own pages: ${sanctions.sources.map((s) => s.url).join(" , ")}`);
  }
  // A field we do not know changes nothing; a country or date that we could not read does.
  const unread = [...new Set([...ignored, ...warnings].filter((w) => DETAILS.has(w.param) && UNREAD.test(w.message)).map((w) => w.param))];
  if (unread.length) {
    const words = unread.map((p) => p.replace("_", " ")).join(" and ");
    open.push(`the ${words} that you gave could not be used`);
    steps.unshift(`Correct the ${words} and check again.`);
  }

  const outcome = sanctions.verdict === "match" ? "hold" : open.length || registry === null ? "review" : "no_findings";
  if (outcome === "hold") {
    const hit = sanctions.matches[0];
    steps.unshift(
      `Do not pay, ship or sign yet. Compare the partner's country, address and identifiers with the listed entry${hit ? `, ${hit.entry_name}: ${hit.source.url}` : "."}`,
      "If they agree, or you cannot tell, take it to your compliance officer or a lawyer before you go on.",
    );
  } else {
    steps.push("Ask who owns or controls the partner, and screen those names too: a company held 50 percent or more by listed persons can be blocked without being listed.");
  }
  if (outcome === "no_findings") steps.push("Repeat the check before each larger payment, because the lists change often.");

  return { name, outcome, summary: `${summarize(name, outcome, registry, sanctions, open)}${part ? ` ${part.message}` : ""}`, next_steps: steps, registry, sanctions, warnings };
}

const compact = (s: string): string => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
/** The text is only this LEI or register number, with or without a word that announces it. */
const isCode = (text: string, id: string | null | undefined): boolean => {
  const code = compact(id ?? "");
  return code !== "" && compact(text).endsWith(code) &&
    /^(?:lei|crn|(?:company|registration|registered|register|registry)?(?:code|number|no|nr|id)?)$/.test(compact(text).slice(0, -code.length));
};
const quote = (s: string): string => `"${s.replace(/"/g, "'").replace(/\n/g, "; ")}"`;
const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** One answer for the name asked and the legal name on record: the more serious one leads. */
function combine(name: string, answers: SanctionsAnswer[]): SanctionsAnswer {
  const [first, second] = answers;
  if (!second) return { ...first!, name };
  // Of two open answers, the one that names an entry says more than the one that could not be compared.
  const ahead = RANK[second.verdict] - RANK[first!.verdict] || second.match_score - first!.match_score;
  const lead = ahead > 0 ? second : first!;
  const other = lead === second ? first! : second;
  // Below a match, look-alikes of the other name would only confuse.
  const seen = new Set<string>();
  const matches: SanctionsMatch[] = [lead, other].filter((a) => a.verdict === lead.verdict)
    .flatMap((a) => a.matches.map((m) => ({ ...m, query_name: m.query_name ?? a.name })))
    .filter((m) => !seen.has(`${m.list}:${m.entry_id}`) && seen.add(`${m.list}:${m.entry_id}`));
  const results: NameResult[] = answers.flatMap((a) => a.results ?? [{
    name: a.name, verdict: a.verdict, matched: a.matched, match_score: a.match_score,
    screened: a.verdict !== "possible" || a.matches.length > 0, summary: a.summary,
  }]);
  const warnings = [first!, second].flatMap((a) => a.warnings ?? []);
  return {
    ...lead, name, matches, results,
    summary: `${lead.summary} The ${lead === second ? "name as you wrote it" : "legal name on record"}, ${quote(other.name)}, was screened too: ${
      { match: "it matches a listed name", possible: "undecided", none: "none found" }[other.verdict]}.`,
    ...(warnings.length && { warnings: warnings.filter((w, i) => warnings.findIndex((x) => x.message === w.message) === i) }),
  };
}

const regions = new Intl.DisplayNames(["en"], { type: "region" });
/** "US-DE" as "United States (US-DE)". */
function countryName(code: string | null): string {
  if (!code) return "another country";
  try {
    return `${regions.of(code.slice(0, 2).toUpperCase())}${code.length > 2 ? ` (${code})` : ""}`;
  } catch {
    return code;
  }
}
/** "US OFAC (2026-12-18)": the full names are in the answer itself. */
function listNames(s: SanctionsAnswer): string {
  const names = s.sources.map(({ name, data_date }) => {
    const short = /OFAC/.test(name) ? "US OFAC" : /United Nations|\bUN\b/.test(name) ? "UN" : /\bEU\b|European/.test(name) ? "EU" : name;
    return `${short}${data_date ? ` (${data_date.slice(0, 10)})` : ""}`;
  });
  return `${names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0]} sanctions list${names.length > 1 ? "s" : ""}`;
}

/** What the register leaves open, as clauses, and what to do about each. */
function registryFindings(r: RegistryAnswer | null, country: string | undefined, open: string[], steps: string[]): void {
  if (!r) {
    open.push("the company register could not be reached");
    steps.push("Check again in a minute, or look the company up at https://search.gleif.org/");
    return;
  }
  const national = r.national_register ? `the ${r.national_register.name.replace(/^the /i, "")} (${r.national_register.url})` : "the national company register";
  if (r.verdict === "none") {
    const elsewhere = country ? r.candidates.find((c) => c.in_jurisdiction !== true && c.score >= 0.95) : undefined;
    if (elsewhere) {
      const where = countryName(elsewhere.jurisdiction);
      open.push(`the GLEIF register has no company of this name in the country given, but it has ${elsewhere.legal_name} in ${where}`);
      steps.push(`Ask the partner which company would sign, and for its register number. If it is the one in ${where}, check again with that country.`);
      return;
    }
    open.push("the company was not found in the GLEIF register, which holds only companies with an LEI");
    steps.push(`Ask the partner for its register number and a recent extract, and compare them with ${national}.`);
    return;
  }
  if (r.verdict === "possible") {
    open.push("the company register does not settle which company this is");
    steps.push("Ask the partner for its register number or LEI, and check again with that.");
    return;
  }
  const events = (r.legal_events ?? []).filter((e) => !/WITHDRAWN|CANCEL/i.test(e.status) &&
    (ENDING.test(e.type) || (CHANGING.test(e.type) && !/COMPLETED/i.test(e.status))));
  if (r.active !== true) {
    open.push(r.active === false ? "the register marks the company as not active" : "the register does not say whether the company is active");
    steps.push(`Ask who carries on the business and may sign for it, and confirm that with ${national}.`);
  }
  if (events.length) {
    open.push(`the register records ${events[0]!.type.toLowerCase().replace(/_/g, " ")}${events[0]!.effective_date ? ` of ${events[0]!.effective_date.slice(0, 10)}` : ""}`);
    steps.push(`Ask for a current extract that shows who may sign for the company, for example from ${national}.`);
  }
  if (r.lei_status === "LAPSED") {
    open.push("the LEI has lapsed, so the record may be out of date");
    steps.push(`Confirm the address and status with ${national}, because nobody has renewed the LEI record.`);
  }
}

function summarize(name: string, outcome: CheckAnswer["outcome"], r: RegistryAnswer | null, s: SanctionsAnswer, open: string[]): string {
  const asked = quote(name);
  const record = r?.verdict === "match" && r.legal_name
    ? `${r.legal_name} is on record in the GLEIF register${r.jurisdiction ? ` (${countryName(r.jurisdiction)}${r.registration_id ? `, number ${r.registration_id}` : ""})` : ""}${r.active ? " as active" : ""}.` : "";
  const issues = open.length ? ` ${capital(open.join("; "))}.` : "";
  const hit = s.matches[0];
  if (outcome === "hold") {
    return `Hold: ${asked} matches a listed name${hit ? `, ${hit.entry_name} (${hit.source.name})` : ""}. ` +
      `A name match is a candidate, not proof of identity, so compare the details first.${record && ` ${record}`}${issues}`;
  }
  const lists = `No similar name was found in the ${listNames(s)}.`;
  if (outcome === "review") {
    return [`Review ${asked} before you go on.${issues}`, record, s.verdict === "none" ? lists : ""].filter(Boolean).join(" ");
  }
  return `No findings for ${asked}. ${record} ${lists} This covers only these sources on these dates, and not who owns the company.`;
}
