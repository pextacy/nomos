/**
 * Builds lists/data/lists.json (a ListBundle) and lists/data/manifest.json (the metas)
 * from the public OFAC SDN, UN Security Council and EU sanctions lists.
 *
 *   node lists/build.ts             download all three lists, then build
 *   node lists/build.ts --cached    reuse files in lists/raw/, download only what is missing
 *   node lists/build.ts --refresh   download, say what changed, replace the data only when the new lists are sound
 *
 * --mirror <url> takes the files from another place, under their names in lists/raw/.
 * --pause <ms> sets the first wait before a failed download is tried again.
 *
 * Nothing is replaced unless all three lists download, parse and pass their checks: new files wait
 * in lists/raw/new/ until then. Beside each raw file, <file>.meta.json holds the time of its download.
 *
 * How fields are filled:
 * - name: as published. The EU file marks no main name, so pickEuName() chooses one.
 * - aliases: weak when the publisher says "weak", "Low" or "low quality alias". Names that we
 *   take out of a longer published string (an acronym in brackets) are weak as well, and so
 *   are previous aircraft tail numbers, since registrations are reused. Crypto wallet addresses
 *   stand among the aliases too: OFAC gives them as identifiers, the EU in remarks.
 * - countries: every country the list links to the entry (nationality, address, flag, document
 *   issuer, place of birth). Not the same as nationality.
 * - birth_years: every year stated, ranges written out. "Circa 1960" gives 1960 only, and
 *   birth_approx is then true, so that a reader can allow a few years of difference.
 * - imo: every number that the list itself calls an IMO number of the entry. For a vessel that is the
 *   ship; for a company it is the number of the owner or manager. Ships that are only mentioned are left out.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { XMLParser } from "fast-xml-parser";
import type { EntryType, ListBundle, ListEntry, ListId, ListMeta } from "../src/types.ts";

type Alias = ListEntry["aliases"][number];
type Quality = Alias["quality"];
/** Parsed XML. Elements in ARRAYS are always arrays, attributes start with "@". */
type Node = { [key: string]: any };

const path = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const warnings: string[] = [];

interface SourceDef {
  id: ListId;
  name: string;
  page: string;
  download: string;
  file: string;
  /** Closing root tag: its absence means the download was cut short. */
  end: string;
  /** Opening tags of an entry, counted in the raw text as a check on the parser. */
  entryTag: RegExp;
  /** Well under today's size, well over what a broken or partial file would hold. */
  minEntries: number;
  arrays: string[];
  parse: (root: Node) => { date: string; entries: ListEntry[] };
}

const SOURCES: SourceDef[] = [
  {
    id: "OFAC_SDN",
    name: "OFAC Specially Designated Nationals and Blocked Persons List",
    page: "https://sanctionslist.ofac.treas.gov/Home/SdnList",
    download: "https://www.treasury.gov/ofac/downloads/sdn.xml",
    file: "ofac-sdn.xml",
    end: "</sdnList>",
    entryTag: /<sdnEntry>/g,
    minEntries: 14000,
    arrays: ["sdnEntry", "program", "aka", "address", "id", "dateOfBirthItem", "placeOfBirthItem", "nationality", "citizenship"],
    parse: parseOfac,
  },
  {
    id: "UN_SC",
    name: "United Nations Security Council Consolidated List",
    page: "https://main.un.org/securitycouncil/en/content/un-sc-consolidated-list",
    download: "https://scsanctions.un.org/resources/xml/en/consolidated.xml",
    file: "un-consolidated.xml",
    end: "</CONSOLIDATED_LIST>",
    entryTag: /<(INDIVIDUAL|ENTITY)>/g,
    minEntries: 700,
    arrays: [
      "INDIVIDUAL", "ENTITY", "INDIVIDUAL_ALIAS", "ENTITY_ALIAS", "INDIVIDUAL_ADDRESS", "ENTITY_ADDRESS",
      "INDIVIDUAL_DATE_OF_BIRTH", "INDIVIDUAL_PLACE_OF_BIRTH", "INDIVIDUAL_DOCUMENT", "NATIONALITY", "VALUE",
    ],
    parse: parseUn,
  },
  {
    id: "EU_FSF",
    name: "EU Consolidated Financial Sanctions List",
    page: "https://data.europa.eu/data/datasets/consolidated-list-of-persons-groups-and-entities-subject-to-eu-financial-sanctions",
    // The token is the public one printed in the EU's own open-data links, not a credential.
    download: "https://webgate.ec.europa.eu/fsd/fsf/public/files/xmlFullSanctionsList_1_1/content?token=dG9rZW4tMjAxNw",
    file: "eu-consolidated.xml",
    end: "</export>",
    entryTag: /<sanctionEntity /g,
    minEntries: 5500,
    arrays: ["sanctionEntity", "nameAlias", "citizenship", "birthdate", "address", "identification", "regulation", "remark"],
    parse: parseEu,
  },
];

// ---------------------------------------------------------------- text helpers
const text = (v: unknown): string => (v == null || typeof v === "object" ? "" : String(v).replace(/\s+/g, " ").trim());
const list = (v: unknown): Node[] => (v == null || v === "" ? [] : Array.isArray(v) ? v : [v as Node]);
const uniq = <T>(xs: T[]): T[] => [...new Set(xs)];

const isLatin = (s: string) => /\p{Script=Latin}/u.test(s) && !/[^\p{Script=Latin}\P{L}]/u.test(s);
/** Runs of a script that never mixes with Latin inside one word. */
const FOREIGN_RUN = /[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Han}\p{Script=Hangul}][\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Han}\p{Script=Hangul}\p{M}\s]*/gu;

/** True when the letters of `acronym` occur in order in `full`, starting with its first letter. */
function isAcronymOf(acronym: string, full: string): boolean {
  const a = acronym.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  const f = full.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  if (a.length < 2 || a.length > 8 || a[0] !== f[0]) return false;
  let i = 0;
  for (const c of f) if (c === a[i]) i++;
  return i === a.length;
}

/**
 * Splits one published name string into the separate names that it holds. The first is the main one.
 * `scripts` also splits "Latin (original script)". Only the UN list uses brackets that way: in the
 * EU list they often hold a word such as "Dutch branch" in another language, which is no name.
 */
function readNames(raw: string, quality: Quality, scripts = false): Alias[] {
  const out: Alias[] = [];
  const add = (name: string, q: Quality) => {
    const n = text(name).replace(/^[\s,;:/]+|[\s,;:/]+$/g, "");
    if (/[\p{L}\p{N}]/u.test(n) && !/^(na|n\/a)$/i.test(n)) out.push({ name: n, quality: q });
  };
  // Outside brackets only: "A; B", and "A b) B" where a list letter was left in.
  const parts = text(raw).split(/\s[a-e]\)\s/).flatMap((x) => x.split(/;(?:\s+|$)(?![^(]*\))/));
  for (const part of parts) {
    // Notes that the publisher typed into the name field.
    const p = part
      .replace(/,? \(?born \d.*$/i, "")
      .replace(/\s*\((?:combat name|previously listed as|formerly listed as|third|false identity[^)]*)\)/gi, "");
    const bracket = /^(.*?)\s*\((?:original script:\s*)?([^()]+)\)[\s,]*$/i.exec(p);
    const base = bracket?.[1] ?? "";
    const inner = bracket?.[2] ?? "";
    if (scripts && base && /\p{L}/u.test(inner) && isLatin(base) !== isLatin(inner)) {
      add(base, quality);
      for (const x of inner.split(";")) add(x, quality);
    } else if (base && isAcronymOf(inner, base)) {
      add(p, quality);
      add(base, quality);
      add(inner, "weak");
    } else {
      const foreign = scripts ? (p.match(FOREIGN_RUN) ?? []) : [];
      const rest = p.replace(FOREIGN_RUN, " ");
      if (foreign.length === 1 && /\p{Script=Latin}{3}/u.test(rest) && isLatin(rest) && foreign[0]!.trim().length > 3) {
        add(rest, quality);
        add(foreign[0]!, quality);
      } else add(p, quality);
    }
  }
  return out;
}

/** Removes repeats and the main name itself; strong wins over weak. */
function dedupeAliases(main: string, aliases: Alias[]): Alias[] {
  const seen = new Map<string, Alias>();
  for (const a of aliases) {
    if (a.name === main) continue;
    const old = seen.get(a.name);
    if (!old || (old.quality === "weak" && a.quality === "strong")) seen.set(a.name, a);
  }
  return [...seen.values()];
}

// ---------------------------------------------------------------------- dates
const THIS_YEAR = new Date().getUTCFullYear();

function yearRange(from: number, to: number): number[] {
  if (!(from > 1850 && to <= THIS_YEAR && from <= to && to - from <= 30)) {
    warnings.push(`ignored birth year range ${from}-${to}`);
    return [];
  }
  return Array.from({ length: to - from + 1 }, (_, i) => from + i);
}
const yearsIn = (s: string): number[] => (s.match(/\b(?:1[89]|20)\d\d\b/g) ?? []).map(Number);
const sortedYears = (ys: number[]) => uniq(ys.filter((y) => y > 1850 && y <= THIS_YEAR)).sort((a, b) => a - b);

/** Hijri year to the Gregorian years it overlaps. */
function hijriYears(year: number, calendar: "islamic-umalqura" | "persian"): number[] {
  const estimate = calendar === "persian" ? year + 621 : Math.floor(year * 0.970224 + 621.5774);
  const fmt = new Intl.DateTimeFormat("en-u-nu-latn", { calendar, year: "numeric", timeZone: "UTC" });
  const found: number[] = [];
  for (let y = estimate - 1; y <= estimate + 2; y++)
    for (const [m, d] of [[0, 1], [2, 10], [2, 30], [5, 30], [8, 30], [11, 31]] as const) {
      const hy = Number(/\d+/.exec(fmt.formatToParts(Date.UTC(y, m, d)).find((p) => p.type === "year")?.value ?? "")?.[0]);
      if (hy === year) found.push(y);
    }
  return uniq(found);
}

/** Validates a publisher's date and returns it as YYYY-MM-DD. */
function publisherDate(iso: string, what: string): string {
  const day = iso.slice(0, 10);
  const t = Date.parse(day);
  if (!/^\d{4}-\d\d-\d\d$/.test(day) || Number.isNaN(t)) throw new Error(`${what}: no usable publication date (found "${iso}")`);
  if (t > Date.now() + 2 * 86400e3) throw new Error(`${what}: publication date ${day} is in the future`);
  if (Date.now() - t > 60 * 86400e3) warnings.push(`${what}: published ${day}, more than 60 days ago`);
  return day;
}
const isoOrNull = (s: string) => (/^\d{4}-\d\d-\d\d/.test(s) ? s.slice(0, 10) : null);

// ----------------------------------------------------------------- IMO numbers
/** Reads "IMO 7406784" or "7406784". The publishers hold a few numbers of the wrong length. */
function imoNumber(value: string, what: string): string[] {
  const n = /^(?:IMO\D{0,3})?(\d{7})$/i.exec(value)?.[1];
  if (!n) warnings.push(`${what}: unread IMO number "${value}"`);
  return n ? [n] : [];
}
/** Optional fields are left out when they say nothing, which keeps the bundle small. */
const extras = (approx: boolean, imo: string[]): Pick<ListEntry, "birth_approx" | "imo"> => ({
  ...(approx ? { birth_approx: true } : {}),
  ...(imo.length ? { imo: uniq(imo) } : {}),
});

// ------------------------------------------------------------------ countries
const countryKey = (s: string) =>
  s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/&/g, " and ").replace(/\bst\b\.?/g, "saint")
    .replace(/[^a-z]+/g, " ").trim().replace(/^the /, "").replace(/ the$/, "");

/** Spellings used by the three lists that differ from the standard English names. */
const COUNTRY_SPELLINGS: Record<string, string> = {
  "Korea, North": "KP", "North Korea": "KP", "Democratic People's Republic of Korea": "KP", DPRK: "KP",
  "Korea, South": "KR", "South Korea": "KR", "Republic of Korea": "KR",
  Burma: "MM", Myanmar: "MM", Turkey: "TR", "Hong Kong": "HK", Macau: "MO",
  "China, Hong Kong Special Administrative Region": "HK",
  "Congo, Democratic Republic of the": "CD", "Democratic Republic of the Congo": "CD", DRC: "CD",
  "Congo, Republic of the": "CG", Congo: "CG",
  Palestinian: "PS", Palestine: "PS", "State of Palestine": "PS", "Palestinian Territories": "PS", Gaza: "PS", "Gaza Strip": "PS",
  "West Bank": "PS", "Northern Gaza": "PS", "North Gaza": "PS",
  "Virgin Islands, British": "VG", "Bosnia-Herzegovina": "BA", "Bosnia and Herzegovina": "BA",
  "Bahamas, The": "BS", Macedonia: "MK", "North Macedonia, The Republic of": "MK", "Czech Republic": "CZ",
  "Cote d Ivoire": "CI", "Cote D'Ivoire": "CI", "Ivory Coast": "CI", "Cabo Verde": "CV",
  "Man, Isle of": "IM", "Republic of Palau": "PW", "Republic of Serbia": "RS", "Iran (Islamic Republic of)": "IR",
  "Syrian Arab Republic": "SY", "Russian Federation": "RU", Crimea: "UA", "Northern Mali": "ML",
  "United Kingdom of Great Britain and Northern Ireland": "GB", England: "GB", UK: "GB",
  "United States of America": "US", USA: "US", "United Republic of Tanzania": "TZ", "Viet Nam": "VN",
  "Saint Vincent and the Grenadines": "VC", "Saint Vincent and Grenadines": "VC", "Sao Tome and Principe": "ST", "Trinidad and Tobago": "TT", Swaziland: "SZ", Kosovo: "XK",
  "Sint Maarten": "SX", "Comoros Islands": "KM",
};
/** Values that name no country, or a former or disputed one without a single code. */
const NO_COUNTRY = new Set(
  ["", "Unknown", "None Identified", "na", "former Soviet Union", "USSR", "Serbia and Montenegro", "Kafia Kingi",
    "Kashmir", "Jammu and Kashmir", "Commonwealth of Independent States"].map(countryKey),
);
const COUNTRY_CODES = (() => {
  const map = new Map<string, string>();
  const names = new Intl.DisplayNames(["en"], { type: "region", fallback: "none" });
  // Withdrawn and reserved codes, for which Intl still gives the name of a successor.
  const skip = new Set("AN BU CS DD DY EU EZ FX HV NH NT QO RH SU TP UK UN VD YD YU ZR XA XB ZZ AC CP CQ DG EA IC TA".split(" "));
  for (let i = 0; i < 676; i++) {
    const code = String.fromCharCode(65 + Math.floor(i / 26), 65 + (i % 26));
    const name = skip.has(code) ? undefined : names.of(code);
    if (name) map.set(countryKey(name), code);
  }
  if (map.size < 240) throw new Error("this Node build has no full English country names (ICU)");
  for (const [name, code] of Object.entries(COUNTRY_SPELLINGS)) map.set(countryKey(name), code);
  return map;
})();
const VALID_CODES = new Set(COUNTRY_CODES.values());

const unmapped = new Map<string, number>();
/** For fields that hold a country name. Unknown spellings are counted and reported. */
function country(name: unknown): string[] {
  const raw = text(name);
  if (/\bfalse\b/i.test(raw)) return []; // the list says this document is false
  const key = countryKey(raw.replace(/^Region:/, ""));
  if (NO_COUNTRY.has(key)) return [];
  const code = COUNTRY_CODES.get(key);
  if (!code) unmapped.set(raw, (unmapped.get(raw) ?? 0) + 1);
  return code ? [code] : [];
}
/** For free text such as "Baghdad, Iraq": the last part, when it is a country. */
function countryAtEnd(place: string): string[] {
  const code = COUNTRY_CODES.get(countryKey(place.split(",").at(-1)!));
  return code ? [code] : [];
}
/** EU codes. "00" is unknown; AN, CS and YU are withdrawn codes without one successor. */
function euCountry(code: unknown): string[] {
  const c = text(code);
  if (VALID_CODES.has(c)) return [c];
  if (!["", "00", "AN", "CS", "YU"].includes(c)) unmapped.set(c, (unmapped.get(c) ?? 0) + 1);
  return [];
}

// ----------------------------------------------------------------------- OFAC
const OFAC_TYPES: Record<string, EntryType> = { Individual: "person", Entity: "entity", Vessel: "vessel", Aircraft: "aircraft" };

function parseOfac(root: Node): { date: string; entries: ListEntry[] } {
  const doc = root.sdnList;
  const info = doc?.publshInformation; // spelled this way in the file
  const [, m, d, y] = /^(\d\d)\/(\d\d)\/(\d{4})$/.exec(text(info?.Publish_Date)) ?? [];
  const date = publisherDate(y ? `${y}-${m}-${d}` : text(info?.Publish_Date), "OFAC SDN");
  const fullName = (n: Node) => text(`${text(n.firstName)} ${text(n.lastName)}`);

  const entries = list(doc.sdnEntry).map((e): ListEntry => {
    const type = OFAC_TYPES[text(e.sdnType)];
    if (!type) warnings.push(`OFAC ${text(e.uid)}: unknown type "${text(e.sdnType)}"`);
    const name = fullName(e);
    const ids = list(e.idList?.id);
    const aliases = readNames(name, "strong").concat(
      list(e.akaList?.aka).flatMap((a) => readNames(fullName(a), text(a.category) === "weak" ? "weak" : "strong")),
    );
    for (const id of ids) {
      const kind = text(id.idType);
      if (kind === "Aircraft Tail Number") aliases.push(...readNames(text(id.idNumber), "strong"));
      if (kind.startsWith("Digital Currency Address")) aliases.push({ name: text(id.idNumber), quality: "strong" });
      if (kind === "Previous Aircraft Tail Number") aliases.push(...readNames(text(id.idNumber), "weak"));
    }
    return {
      list: "OFAC_SDN",
      id: text(e.uid),
      type: type ?? "other",
      name,
      aliases: dedupeAliases(name, aliases),
      countries: uniq([
        ...list(e.nationalityList?.nationality).flatMap((x) => country(x.country)),
        ...list(e.citizenshipList?.citizenship).flatMap((x) => country(x.country)),
        ...country(e.vesselInfo?.vesselFlag),
        ...list(e.addressList?.address).flatMap((x) => country(x.country)),
        ...ids.flatMap((x) => country(x.idCountry)),
        ...list(e.placeOfBirthList?.placeOfBirthItem).flatMap((x) => countryAtEnd(text(x.placeOfBirth))),
      ]),
      birth_years: sortedYears(
        list(e.dateOfBirthList?.dateOfBirthItem).flatMap((x) => {
          const ys = yearsIn(text(x.dateOfBirth));
          if (!ys.length) warnings.push(`OFAC ${text(e.uid)}: unread birth date "${text(x.dateOfBirth)}"`);
          return ys.length === 2 ? yearRange(ys[0]!, ys[1]!) : ys;
        }),
      ),
      ...extras(
        list(e.dateOfBirthList?.dateOfBirthItem).some((x) => /\bcirca\b/i.test(text(x.dateOfBirth))),
        ids.filter((x) => text(x.idType) === "Vessel Registration Identification" || /^IMO\b/i.test(text(x.idNumber)))
          .flatMap((x) => imoNumber(text(x.idNumber), `OFAC ${text(e.uid)}`)),
      ),
      programs: uniq(list(e.programList?.program).map(text)),
      listed_on: null, // the SDN file does not state it
    };
  });
  const stated = Number(text(info?.Record_Count));
  if (stated !== entries.length) throw new Error(`OFAC SDN: the file states ${stated} records, we read ${entries.length}`);
  return { date, entries };
}

// ------------------------------------------------------------------------- UN
function parseUn(root: Node): { date: string; entries: ListEntry[] } {
  const doc = root.CONSOLIDATED_LIST;
  const date = publisherDate(text(doc?.["@dateGenerated"]), "UN list");
  const values = (v: unknown) => list(v).flatMap((x) => list(x.VALUE).map(text));

  const read = (e: Node, type: EntryType): ListEntry => {
    const p = type === "person" ? "INDIVIDUAL" : "ENTITY";
    const full = [e.FIRST_NAME, e.SECOND_NAME, e.THIRD_NAME, e.FOURTH_NAME].map(text).filter((x) => x && !/^na$/i.test(x)).join(" ");
    const own = readNames(full, "strong", true);
    const name = own[0]?.name ?? "";
    const aliasNodes = list(e[`${p}_ALIAS`]);
    const aliases = [
      ...own,
      ...readNames(text(e.NAME_ORIGINAL_SCRIPT), "strong", true),
      ...aliasNodes.flatMap((a) => {
        const q: Quality = text(a.QUALITY) === "Low" ? "weak" : "strong";
        const inNote = /arabic|^[^a-z]+$/i.test(text(a.NOTE)) ? (text(a.NOTE).match(FOREIGN_RUN) ?? []) : [];
        return [...readNames(text(a.ALIAS_NAME), q, true), ...inNote.flatMap((n) => readNames(n, q, true))];
      }),
    ];
    const births = list(e.INDIVIDUAL_DATE_OF_BIRTH).flatMap((b) => {
      if (text(b.FROM_YEAR) && text(b.TO_YEAR)) return yearRange(Number(text(b.FROM_YEAR)), Number(text(b.TO_YEAR)));
      const stated = yearsIn(`${text(b.DATE)} ${text(b.YEAR)}`);
      if (stated.length) return stated;
      const hijri = /\b(1[34]\d\d)\b.*hijri/i.exec(text(b.NOTE));
      return hijri ? hijriYears(Number(hijri[1]), "islamic-umalqura") : yearsIn(text(b.NOTE));
    });
    for (const a of aliasNodes) {
      births.push(...yearsIn(text(a.DATE_OF_BIRTH)));
      // Some alias notes read "DOB: 11 Apr. 1963. POB: ..., passport ... 2005".
      const note = /(?:\bborn\b|\bDP?OB\b)([^;]*?)(?=\bPOB|passport|\bin\s+[A-Z]|;|$)/i.exec(text(a.NOTE));
      births.push(...yearsIn(note?.[1] ?? ""));
    }
    const programme = text(e.UN_LIST_TYPE);
    // The file has no type for ships. Those named under resolution 2146 open their comment with the IMO number.
    const ship = /^IMO:?\s*\d{7}\b/.test(text(e.COMMENTS1)) && /resolution 2146 \(2014\)/.test(text(e.COMMENTS1));
    // For companies the comment gives their own number, "IMO number: 5571322".
    const imo = type === "person" ? undefined : /\bIMO\)?(?: number)?:?\s*(\d{7})\b/i.exec(text(e.COMMENTS1))?.[1];
    return {
      list: "UN_SC",
      id: text(e.REFERENCE_NUMBER),
      type: ship ? "vessel" : type,
      name,
      aliases: dedupeAliases(name, aliases),
      countries: uniq([
        ...values(e.NATIONALITY).flatMap(country),
        ...list(e[`${p}_ADDRESS`]).flatMap((x) => country(x.COUNTRY)),
        ...list(e.INDIVIDUAL_DOCUMENT).flatMap((x) => [...country(x.ISSUING_COUNTRY), ...country(x.COUNTRY_OF_ISSUE)]),
        ...list(e.INDIVIDUAL_PLACE_OF_BIRTH).flatMap((x) => country(x.COUNTRY)),
        ...aliasNodes.flatMap((x) => country(x.COUNTRY_OF_BIRTH)),
      ]),
      birth_years: sortedYears(births),
      ...extras(
        list(e.INDIVIDUAL_DATE_OF_BIRTH).some((b) => /^approx/i.test(text(b.TYPE_OF_DATE)) || /\b(?:approx|circa)/i.test(text(b.NOTE))),
        imo ? [imo] : [],
      ),
      // The file writes "GB" for Guinea-Bissau, which reads as the United Kingdom.
      programs: programme ? [programme === "GB" ? "Guinea-Bissau" : programme] : [],
      listed_on: isoOrNull(text(e.LISTED_ON)),
    };
  };
  return {
    date,
    entries: [
      ...list(doc.INDIVIDUALS?.INDIVIDUAL).map((e) => read(e, "person")),
      ...list(doc.ENTITIES?.ENTITY).map((e) => read(e, "entity")),
    ],
  };
}

// ------------------------------------------------------------------------- EU
/** Wallet addresses that the EU file states only in remarks ("Known blockchain wallet addresses: ..."). */
function walletsIn(remark: string): string[] {
  if (!/\bwallet\b/i.test(remark)) return [];
  const words = remark.split(/[\s,;]+/);
  return words.flatMap((w, i) => {
    const next = words[i + 1] ?? "";
    // One Tron address, always 34 characters, is broken by a space.
    const whole = /^T[1-9A-HJ-NP-Za-km-z]{19,32}$/.test(w) && w.length + next.length === 34 ? w + next : w;
    const base58 = /^[1-9A-HJ-NP-Za-km-z]{25,110}$/.test(whole) && /[a-z]/.test(whole) && /[A-Z]/.test(whole);
    return base58 || /^(?:0x[0-9a-fA-F]{40}|(?:bc1|ltc1)[a-z0-9]{20,90})$/.test(whole) ? [whole] : [];
  });
}
const remarks = (n: Node) => list(n.remark).map(text).join(" ");
const isLowQuality = (a: Node) => /\blow?[\s-]*quality/i.test(remarks(a));

/** The EU file marks no main name. Prefer a full, strong, current English or Latin-script one. */
function pickEuName(aliases: Node[], type: EntryType): string {
  let best = "";
  let bestScore = -1;
  for (const a of aliases) {
    const name = text(a["@wholeName"]);
    const lang = text(a["@nameLanguage"]);
    const score =
      (isLatin(name) ? 16 : 0) +
      (isLowQuality(a) || /former|previous|maiden|guerre|combat/i.test(remarks(a).slice(0, 60)) ? 0 : 8) +
      (type === "person" && text(a["@lastName"]) && text(a["@firstName"]) ? 6 : 0) +
      (lang === "EN" ? 4 : lang === "" ? 3 : 0) +
      (name.length > 5 ? 2 : 0);
    if (score > bestScore) [best, bestScore] = [name, score];
  }
  return best;
}

function parseEu(root: Node): { date: string; entries: ListEntry[] } {
  const doc = root.export;
  const date = publisherDate(text(doc?.["@generationDate"]), "EU list");
  const entries = list(doc.sanctionEntity).map((e): ListEntry => {
    const code = text(e.subjectType?.["@code"]);
    // Vessels are not a type in this file.
    const type: EntryType = code === "person" ? "person" : code === "enterprise" ? "entity" : "other";
    if (type === "other") warnings.push(`EU ${text(e["@logicalId"])}: unknown type "${code}"`);
    const nodes = list(e.nameAlias);
    const name = readNames(pickEuName(nodes, type), "strong")[0]?.name ?? "";
    const aliases = nodes.flatMap((a) => {
      const q: Quality = text(a["@strong"]) === "false" || isLowQuality(a) ? "weak" : "strong";
      // A few whole names lost a letter that the separate parts still have.
      const parts = text([a["@firstName"], a["@middleName"], a["@lastName"]].map(text).join(" "));
      return [...readNames(text(a["@wholeName"]), q), ...readNames(parts, q)];
    });
    for (const n of [e, ...nodes, ...list(e.address), ...list(e.identification)]) {
      for (const w of walletsIn(remarks(n))) aliases.push({ name: w, quality: "strong" });
    }
    return {
      list: "EU_FSF",
      id: text(e["@logicalId"]),
      type,
      name,
      aliases: dedupeAliases(name, aliases),
      countries: uniq([
        ...list(e.citizenship).flatMap((x) => euCountry(x["@countryIso2Code"])),
        ...list(e.address).flatMap((x) => euCountry(x["@countryIso2Code"])),
        ...list(e.identification).filter((x) => text(x["@knownFalse"]) !== "true").flatMap((x) => euCountry(x["@countryIso2Code"])),
        ...list(e.birthdate).flatMap((x) => euCountry(x["@countryIso2Code"])),
      ]),
      birth_years: sortedYears(
        list(e.birthdate).flatMap((b) => {
          const [from, to, year] = [b["@yearRangeFrom"], b["@yearRangeTo"], b["@year"]].map((x) => Number(text(x)));
          if (from && to) return yearRange(from, to);
          if (text(b["@birthdate"])) return yearsIn(text(b["@birthdate"])); // Gregorian even in Hijri rows
          if (year && text(b["@calendarType"]) === "ISLAMIC")
            return hijriYears(year, /iranian/i.test(remarks(b)) || text(b["@countryIso2Code"]) === "IR" ? "persian" : "islamic-umalqura");
          return [year || to || from || 0];
        }),
      ),
      ...extras(
        list(e.birthdate).some((b) => text(b["@circa"]) === "true"),
        list(e.identification).filter((x) => text(x["@identificationTypeCode"]) === "imo")
          .flatMap((x) => imoNumber(text(x["@number"]), `EU ${text(e["@logicalId"])}`)),
      ),
      programs: uniq(list(e.regulation).map((r) => text(r["@programme"])).filter(Boolean)),
      listed_on: isoOrNull(text(e["@designationDate"])),
    };
  });
  return { date, entries };
}

// ------------------------------------------------------------ download, check, write
const sha256 = (body: Buffer): string => createHash("sha256").update(body).digest("hex");

/** Written beside each raw file. A copied file gets a new mtime, so the time has to be stored. */
interface Download {
  url: string;
  retrieved_at: string;
  sha256: string;
}
const metaFile = (raw: string) => `${raw}.meta.json`;

const TRIES = 4;
async function download(src: SourceDef, target: string, url: string, pause: number): Promise<void> {
  let last: unknown;
  for (let attempt = 1; attempt <= TRIES; attempt++) {
    try {
      const res = await fetch(url, { headers: { "User-Agent": "nomos/0.1" }, signal: AbortSignal.timeout(300_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = Buffer.from(await res.arrayBuffer());
      if (!body.subarray(-200).toString("utf8").trimEnd().endsWith(src.end)) throw new Error(`file does not end with ${src.end}`);
      const note: Download = { url, retrieved_at: new Date().toISOString(), sha256: sha256(body) };
      writeWhole(target, body);
      writeWhole(metaFile(target), `${JSON.stringify(note, null, 2)}\n`);
      return;
    } catch (err) {
      last = err;
      const cause = (err as { cause?: { code?: string } }).cause?.code;
      console.error(`${src.id}: attempt ${attempt} of ${TRIES} failed: ${String(err)}${cause ? ` (${cause})` : ""}`);
      // 5, 15 and 45 seconds: a publisher that restarts is usually back within a minute.
      if (attempt < TRIES) await new Promise((r) => setTimeout(r, pause * 3 ** (attempt - 1)));
    }
  }
  throw new Error(`${src.id}: download failed`, { cause: last });
}

/** When and from where the raw file was downloaded. The hash ties the note to the file. */
function downloadOf(src: SourceDef, target: string, hash: string): Download {
  const file = metaFile(target);
  const note = existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as Download) : null;
  if (!note || note.sha256 !== hash || Number.isNaN(Date.parse(note.retrieved_at)))
    throw new Error(`${src.id}: the download time of ${src.file} is not known. Download it again: run without --cached`);
  return note;
}

function build(src: SourceDef, target: string): Built {
  const raw = readFileSync(target);
  const hash = sha256(raw);
  const xml = raw.toString("utf8");
  if (!xml.trimEnd().endsWith(src.end)) throw new Error(`${src.id}: ${src.file} is cut short`);
  const arrays = new Set(src.arrays);
  const parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: "@",
    parseTagValue: false, // "007" must stay "007"
    parseAttributeValue: false,
    htmlEntities: false,
    // The files hold thousands of plain &amp;, above the parser's default expansion limit.
    processEntities: { enabled: true, maxTotalExpansions: 1e6, maxExpandedLength: 1e8 },
    isArray: (tag: string) => arrays.has(tag),
  });
  const { date, entries } = src.parse(parser.parse(xml));

  const counted = xml.match(src.entryTag)?.length ?? 0;
  if (counted !== entries.length) throw new Error(`${src.id}: raw text has ${counted} entries, we read ${entries.length}`);
  if (entries.length < src.minEntries) throw new Error(`${src.id}: only ${entries.length} entries, expected at least ${src.minEntries}`);
  const bad = entries.find((e) => !e.id || !e.name || /&(amp|quot|lt|gt|apos|#\w+);/.test(JSON.stringify(e)));
  if (bad) throw new Error(`${src.id}: entry without id or name, or with raw XML: ${JSON.stringify(bad).slice(0, 300)}`);
  if (new Set(entries.map((e) => e.id)).size !== entries.length) throw new Error(`${src.id}: duplicate entry ids`);
  const persons = entries.filter((e) => e.type === "person");
  const share = (n: number, of: number) => n / Math.max(of, 1);
  if (share(persons.filter((e) => e.birth_years.length).length, persons.length) < 0.6) throw new Error(`${src.id}: too few birth years, the format may have changed`);
  if (share(entries.filter((e) => e.aliases.length).length, entries.length) < 0.4) throw new Error(`${src.id}: too few aliases, the format may have changed`);
  if (share(entries.filter((e) => e.countries.length).length, entries.length) < 0.6) throw new Error(`${src.id}: too few countries, the format may have changed`);

  const { url, retrieved_at } = downloadOf(src, target, hash);
  return {
    meta: {
      id: src.id,
      name: src.name,
      page: src.page,
      download: url,
      data_date: date,
      retrieved_at,
      sha256: hash,
      entries: entries.length,
    },
    entries,
  };
}

function writeWhole(target: string, body: string | Buffer): void {
  writeFileSync(`${target}.tmp`, body);
  renameSync(`${target}.tmp`, target);
}

// -------------------------------------------------------------------- refresh
interface Built {
  meta: ListMeta;
  entries: ListEntry[];
}
/** More entries than this do not leave a list at once. Then the file is probably incomplete. */
const MAX_REMOVED = 0.1;

/** Prints what is new against the data in use. Throws when the new list looks worse than the old one. */
function compare(old: ListBundle, built: Built[]): void {
  for (const { meta, entries } of built) {
    const was = old.lists.find((l) => l.id === meta.id);
    const before = new Map(old.entries.filter((e) => e.list === meta.id).map((e) => [e.id, e]));
    if (!was) {
      console.log(`${meta.id}: new, dated ${meta.data_date}, ${entries.length} entries`);
      continue;
    }
    if (meta.data_date < was.data_date) throw new Error(`${meta.id}: the download is dated ${meta.data_date}, older than ours of ${was.data_date}`);
    const now = new Map(entries.map((e) => [e.id, e]));
    const added = entries.filter((e) => !before.has(e.id));
    const removed = [...before.values()].filter((e) => !now.has(e.id));
    const changed = entries.filter((e) => before.has(e.id) && JSON.stringify(e) !== JSON.stringify(before.get(e.id)));
    const limit = Math.max(20, before.size * MAX_REMOVED);
    if (removed.length > limit)
      throw new Error(`${meta.id}: ${removed.length} of ${before.size} entries are gone, which looks like an incomplete file. If it is right, run: npm run lists`);
    const file = meta.sha256 === was.sha256 ? "same file" : "new file";
    const dates = meta.data_date === was.data_date ? `still dated ${meta.data_date}` : `dated ${was.data_date} -> ${meta.data_date}`;
    console.log(`${meta.id}: ${file}, ${dates}; ${added.length} added, ${removed.length} removed, ${changed.length} changed (${before.size} -> ${entries.length})`);
    for (const [sign, group] of [["+", added], ["-", removed], ["~", changed]] as const) {
      for (const e of group.slice(0, 20)) {
        const old = before.get(e.id);
        const fields = sign === "~" && old
          ? `: ${uniq([...Object.keys(old), ...Object.keys(e)] as (keyof ListEntry)[]).filter((k) => JSON.stringify(old[k]) !== JSON.stringify(e[k])).join(", ")}`
          : "";
        console.log(`  ${sign} ${e.id} ${e.name}${fields}`);
      }
      if (group.length > 20) console.log(`  ${sign} and ${group.length - 20} more`);
    }
  }
}

async function main(): Promise<void> {
  const { values: args } = parseArgs({
    options: {
      cached: { type: "boolean", default: false },
      refresh: { type: "boolean", default: false },
      mirror: { type: "string" },
      pause: { type: "string", default: "5000" },
    },
  });
  if (args.cached && args.refresh) throw new Error("--refresh downloads, so it does not go with --cached");
  const pause = Number(args.pause);
  if (!Number.isFinite(pause) || pause < 0) throw new Error("--pause must be a number of milliseconds");
  mkdirSync(path("raw"), { recursive: true });
  mkdirSync(path("data"), { recursive: true });

  const kept = (s: SourceDef) => path(`raw/${s.file}`);
  const fresh = (s: SourceDef) => path(`raw/new/${s.file}`);
  const wanted = SOURCES.filter((s) => !args.cached || !existsSync(kept(s)));
  rmSync(path("raw/new"), { recursive: true, force: true });
  let bundle: ListBundle;
  let built: Built[];
  let body: string;
  try {
    if (wanted.length) mkdirSync(path("raw/new"), { recursive: true });
    await Promise.all(wanted.map((s) => download(s, fresh(s), args.mirror ? `${args.mirror.replace(/\/$/, "")}/${s.file}` : s.download, pause)));
    built = SOURCES.map((s) => build(s, wanted.includes(s) ? fresh(s) : kept(s)));

    const missed = [...unmapped.values()].reduce((a, b) => a + b, 0);
    if (missed) warnings.push(`country values without a code: ${[...unmapped].map(([k, n]) => `${k} (${n})`).join(", ")}`);
    if (missed > 200) throw new Error(`${missed} country values could not be read: ${[...unmapped.keys()].slice(0, 20).join(", ")}`);
    if (args.refresh) {
      const current = path("data/lists.json");
      if (existsSync(current)) compare(JSON.parse(readFileSync(current, "utf8")) as ListBundle, built);
      else console.log("There is no list data yet, so everything is new.");
    }

    bundle = { lists: built.map((b) => b.meta), entries: built.flatMap((b) => b.entries) };
    // One entry per line, so the file can be searched and compared with plain tools.
    body = `{"lists":${JSON.stringify(bundle.lists)},"entries":[\n${bundle.entries.map((e) => JSON.stringify(e)).join(",\n")}\n]}\n`;
    JSON.parse(body);
    // Everything passed. The files in use are replaced only from here on.
    writeWhole(path("data/lists.json"), body);
    writeWhole(path("data/manifest.json"), `${JSON.stringify(bundle.lists, null, 2)}\n`);
    for (const s of wanted) {
      renameSync(fresh(s), kept(s));
      renameSync(metaFile(fresh(s)), metaFile(kept(s)));
    }
  } finally {
    rmSync(path("raw/new"), { recursive: true, force: true });
  }

  for (const w of uniq(warnings)) console.warn(`warning: ${w}`);
  for (const { meta, entries } of built) {
    const types = uniq(entries.map((e) => e.type)).map((t) => `${t} ${entries.filter((e) => e.type === t).length}`).join(", ");
    const aliases = entries.flatMap((e) => e.aliases);
    console.log(
      `${meta.id}: ${meta.entries} entries (${types}), ${aliases.length} aliases, ${aliases.filter((a) => a.quality === "weak").length} weak, ` +
        `${entries.filter((e) => e.imo).length} with an IMO number, ${entries.filter((e) => e.birth_approx).length} with an approximate birth date, dated ${meta.data_date}`,
    );
  }
  console.log(`wrote lists/data/lists.json (${(Buffer.byteLength(body) / 1e6).toFixed(1)} MB) and lists/data/manifest.json`);
}

main().catch((err: unknown) => {
  console.error(err);
  console.error("No list data was written. Data that was there before is unchanged.");
  process.exitCode = 1;
});
