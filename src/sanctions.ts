/** Name screening against the OFAC SDN, UN Security Council and EU financial sanctions lists. */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { KNOWN_ORGANISATIONS } from "./known.ts";
import { compareNames, foldName, isLegalFormOnly, isParticle, isTitle, makeTokenWeight, normalizeName, patronymicOf, patronymicsDiffer, prepareName, readBySound, tokenKey } from "./names.ts";
import type { PreparedName } from "./names.ts";
import { PLACE_ALIASES, PLACE_LANGUAGES, SUBDIVISIONS } from "./places.ts";
import type {
  EntryType, ListBundle, ListEntry, ListId, ListMeta, NameResult, NormalizedName, SanctionsAnswer, SanctionsMatch, SanctionsQuery,
  Source, TokenWeight, Verdict, Warning,
} from "./types.ts";

/** Scores from here up are a match, unless a rule below holds them back. */
const MATCH = 0.85;
/** Scores from here up are worth showing. */
const POSSIBLE = 0.72;
/** Highest score of a candidate that a rule keeps at "possible". */
const HELD = 0.84;
const MAX_MATCHES = 10;
/** A list is called old when it was published more than this many days ago. */
const OLD_AFTER_DAYS = 14;
/**
 * A copy this fresh holds the newest list there is, however long ago that was published. The UN and the EU can go
 * weeks without a change, and calling such a list old would put a warning on every answer that no download can clear.
 */
const COPY_FRESH_DAYS = 2;
/** No publisher is silent for so long: then the date or the download is wrong, even in a fresh copy. */
const SILENT_DAYS = 45;
/** Years by which an approximate birth date ("circa 1960") can be off. */
const APPROXIMATE_YEARS = 3;
/** Names compared in full for each query, best estimates first. */
const COMPARED = 200;
/** A token no heavier than this is widely borne and proves little alone. */
const COMMON_WEIGHT = 0.5;
/** A word from this weight up stands in about ten names on the lists or fewer. */
const RARE_WEIGHT = 0.8;
/** Score of a full name that lacks only the patronymic. */
const PATRONYMIC = 0.87;
/** Score of first name and surname when one other word of a listed person's name is missing. */
const SHORT_FORM = 0.8;
/** Different words of one query that are looked up; a name has fewer. */
const MAX_WORDS = 16;
/** Words of one text that are read. */
const MAX_TEXT_WORDS = 60;
/** Names screened from one query. */
const MAX_NAMES = 8;
/** Words such as "trading" or "bank" weigh no more than this. */
const GENERIC_WEIGHT = 0.2;
/** A word in this many listed names is taken as the meaning of an unknown word one letter away. */
const FREQUENT = 40;

const NOTICE =
  "A name match is a candidate, not an identification: different people and companies share names. Before acting, compare " +
  "the date of birth, nationality, address and identifiers with the official entry. Finding nothing means only that no " +
  "similar name is in these lists on these dates. Not covered: sectoral and other measures without an asset freeze (OFAC's " +
  "non-SDN lists, EU Regulation 833/2014 and the like), companies owned by listed parties, document numbers and other " +
  "countries' lists. Not legal advice.";
const OWNERSHIP = "Ownership was not checked: a company that listed parties own (OFAC 50 percent rule) or own or control (EU rules) can be blocked without being listed.";

/** Scripts that names.ts keeps as they are, without a Latin form. */
const UNROMANISED = /[^\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}\p{Script=Arabic}\p{Script=Georgian}\p{Script=Common}\p{Script=Inherited}]/u;
const ROMANISED = /[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}\p{Script=Arabic}\p{Script=Georgian}]/u;

/** The query holds nothing to screen. */
export class EmptyQueryError extends Error {
  readonly status = 400;
  constructor() {
    super("A name is required.");
    this.name = "EmptyQueryError";
  }
}

export function loadBundle(path?: string): ListBundle {
  const file = path ?? new URL("../lists/data/lists.json", import.meta.url);
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
    throw new Error("The list bundle is missing. Build it with: npm run lists", { cause: err });
  }
  const bundle = JSON.parse(text) as ListBundle;
  // An empty list would answer "none found" to everything.
  if (!bundle.lists?.length || !bundle.entries?.length) throw new Error("The list bundle is empty.");
  for (const l of bundle.lists) {
    if (Number.isNaN(Date.parse(l.data_date)) || Number.isNaN(Date.parse(l.retrieved_at)) || !bundle.entries.some((e) => e.list === l.id)) throw new Error(`List ${l.id} has no entries or no date that can be read.`);
  }
  return bundle;
}

// ------------------------------------------------------------------- links

const SHORT: Record<ListId, string> = {
  OFAC_SDN: "US OFAC SDN List",
  UN_SC: "UN Security Council Consolidated List",
  EU_FSF: "EU Consolidated Financial Sanctions List",
};

/** Shorter still, for the summary. */
const BRIEF: Record<ListId, string> = { OFAC_SDN: "US OFAC SDN list", UN_SC: "UN list", EU_FSF: "EU list" };

const daysSince = (date: string, now: Date): number => (now.getTime() - Date.parse(date)) / 86_400_000;
/** The lists that are too old for a decision, counted from the date of the list. */
export function staleLists(lists: readonly ListMeta[], now: Date): ListMeta[] {
  return lists.filter((l) => {
    const age = daysSince(l.data_date, now);
    // Written so that a date that cannot be read counts as old.
    return !(age <= SILENT_DAYS && (age <= OLD_AFTER_DAYS || daysSince(l.retrieved_at, now) <= COPY_FRESH_DAYS));
  });
}

/**
 * EU entries that the Commission's Sanctions Tracker does not show, although the list holds them
 * (mostly UN listings applied provisionally). Compared with the tracker's own data on 2026-12-28.
 */
const NOT_IN_TRACKER = new Set((
  "114826 114830 114848 114855 114860 114866 114872 114878 114884 114898 114913 114925 114931 114937 114942 " +
  "115304 115307 115699 115714 115730 115820 115829 116106 116156 116162 116167 116172 116175 116182 116185 " +
  "116188 116192 116195 116198 116205 116209 116212 116215 116219 116223 116226 116229 116233 116236 118274 " +
  "118362 119746 120040 121825 121867 122706 122710 122719 123766 124886 125879 128012 128020 128031 130611 " +
  "131688 131805 131821 131829 132191 132874 132888 132966 132976 136506 144289 144297 144603 149088 153124 " +
  "153130 159126 159131 159136 159141 170139 170142 170430 170436 176206 176973 176979 179927 179929 181709 " +
  "181713 181929 181942 182062 "
).trim().split(" "));

/** Where a reader can check one entry. Only OFAC and the EU have a page for each. */
function entrySource(meta: ListMeta, id: string): Source {
  let url: string;
  let name = `${SHORT[meta.id]}, entry ${id}`;
  if (meta.id === "OFAC_SDN") {
    url = `https://sanctionssearch.ofac.treas.gov/Details.aspx?id=${encodeURIComponent(id)}`;
  } else if (meta.id === "UN_SC") {
    url = "https://scsanctions.un.org/consolidated/";
    name += ` (link opens the full list; search it for ${id})`;
  } else if (!NOT_IN_TRACKER.has(id)) {
    url = `https://data.europa.eu/apps/eusanctionstracker/subjects/${encodeURIComponent(id)}`;
  } else {
    url = meta.download;
    name += ` (no page of its own; link opens the full XML list, search it for logicalId="${id}")`;
  }
  return { name, url, data_date: meta.data_date, retrieved_at: meta.retrieved_at };
}

// --------------------------------------------------------------- countries

/** ISO 3166-1, alpha-3 followed by alpha-2. */
const ISO =
  "AFGAF ALAAX ALBAL DZADZ ASMAS ANDAD AGOAO AIAAI ATAAQ ATGAG ARGAR ARMAM ABWAW AUSAU AUTAT AZEAZ BHSBS BHRBH " +
  "BGDBD BRBBB BLRBY BELBE BLZBZ BENBJ BMUBM BTNBT BOLBO BESBQ BIHBA BWABW BVTBV BRABR IOTIO BRNBN BGRBG BFABF " +
  "BDIBI CPVCV KHMKH CMRCM CANCA CYMKY CAFCF TCDTD CHLCL CHNCN CXRCX CCKCC COLCO COMKM COGCG CODCD COKCK CRICR " +
  "CIVCI HRVHR CUBCU CUWCW CYPCY CZECZ DNKDK DJIDJ DMADM DOMDO ECUEC EGYEG SLVSV GNQGQ ERIER ESTEE SWZSZ ETHET " +
  "FLKFK FROFO FJIFJ FINFI FRAFR GUFGF PYFPF ATFTF GABGA GMBGM GEOGE DEUDE GHAGH GIBGI GRCGR GRLGL GRDGD GLPGP " +
  "GUMGU GTMGT GGYGG GINGN GNBGW GUYGY HTIHT HMDHM VATVA HNDHN HKGHK HUNHU ISLIS INDIN IDNID IRNIR IRQIQ IRLIE " +
  "IMNIM ISRIL ITAIT JAMJM JPNJP JEYJE JORJO KAZKZ KENKE KIRKI PRKKP KORKR KWTKW KGZKG LAOLA LVALV LBNLB LSOLS " +
  "LBRLR LBYLY LIELI LTULT LUXLU MACMO MDGMG MWIMW MYSMY MDVMV MLIML MLTMT MHLMH MTQMQ MRTMR MUSMU MYTYT MEXMX " +
  "FSMFM MDAMD MCOMC MNGMN MNEME MSRMS MARMA MOZMZ MMRMM NAMNA NRUNR NPLNP NLDNL NCLNC NZLNZ NICNI NERNE NGANG " +
  "NIUNU NFKNF MKDMK MNPMP NORNO OMNOM PAKPK PLWPW PSEPS PANPA PNGPG PRYPY PERPE PHLPH PCNPN POLPL PRTPT PRIPR " +
  "QATQA REURE ROURO RUSRU RWARW BLMBL SHNSH KNAKN LCALC MAFMF SPMPM VCTVC WSMWS SMRSM STPST SAUSA SENSN SRBRS " +
  "SYCSC SLESL SGPSG SXMSX SVKSK SVNSI SLBSB SOMSO ZAFZA SGSGS SSDSS ESPES LKALK SDNSD SURSR SJMSJ SWESE CHECH " +
  "SYRSY TWNTW TJKTJ TZATZ THATH TLSTL TGOTG TKLTK TONTO TTOTT TUNTN TURTR TKMTM TCATC TUVTV UGAUG UKRUA AREAE " +
  "GBRGB USAUS UMIUM URYUY UZBUZ VUTVU VENVE VNMVN VGBVG VIRVI WLFWF ESHEH YEMYE ZMBZM ZWEZW XKXXK";

const ALIASES = `uk:GB|great britain:GB|england:GB|scotland:GB|wales:GB|usa:US|us:US|america:US|united states of america:US|uae:AE|emirates:AE
holland:NL|the netherlands:NL|turkey:TR|turkiye:TR|czech republic:CZ|ivory coast:CI|hong kong:HK|macau:MO|macao:MO|south korea:KR|korea:KR
republic of korea:KR|north korea:KP|dprk:KP|democratic peoples republic of korea:KP|russian federation:RU|prc:CN|peoples republic of china:CN
viet nam:VN|islamic republic of iran:IR|syrian arab republic:SY|palestine:PS|gaza:PS|burma:MM|myanmar:MM|cabo verde:CV|drc:CD|dr congo:CD
democratic republic of the congo:CD|congo:CG|republic of the congo:CG|vatican:VA|bosnia:BA|bosnia and herzegovina:BA|bvi:VG|swaziland:SZ
macedonia:MK|taiwan:TW|crimea:UA|car:CF|republic of cyprus:CY|kosovo:XK|libyan arab jamahiriya:LY
iran islamic republic of:IR|korea democratic peoples republic of:KP|korea republic of:KR|congo democratic republic of the:CD
congo the democratic republic of the:CD|taiwan province of china:TW|venezuela bolivarian republic of:VE|bolivia plurinational state of:BO
moldova republic of:MD|tanzania united republic of:TZ|palestine state of:PS|virgin islands british:VG|virgin islands us:VI`;
const DEMONYMS = `russian:RU|iranian:IR|syrian:SY|cypriot:CY|chinese:CN|north korean:KP|south korean:KR|ukrainian:UA|belarusian:BY|belarussian:BY
turkish:TR|iraqi:IQ|lebanese:LB|libyan:LY|yemeni:YE|afghan:AF|pakistani:PK|indian:IN|german:DE|french:FR|british:GB|american:US|italian:IT
spanish:ES|dutch:NL|swiss:CH|austrian:AT|greek:GR|serbian:RS|venezuelan:VE|cuban:CU|colombian:CO|mexican:MX|nicaraguan:NI|somali:SO
sudanese:SD|south sudanese:SS|congolese:CD|malian:ML|egyptian:EG|jordanian:JO|saudi:SA|emirati:AE|kuwaiti:KW|qatari:QA|tunisian:TN
algerian:DZ|moroccan:MA|nigerian:NG|kenyan:KE|haitian:HT|burmese:MM|indonesian:ID|filipino:PH|malaysian:MY|vietnamese:VN|japanese:JP
georgian:GE|armenian:AM|azerbaijani:AZ|kazakh:KZ|uzbek:UZ|tajik:TJ|kyrgyz:KG|moldovan:MD|polish:PL|bulgarian:BG|romanian:RO|israeli:IL
palestinian:PS|zimbabwean:ZW|eritrean:ER|ethiopian:ET|bosnian:BA|finnish:FI|swedish:SE|latvian:LV|lithuanian:LT|estonian:EE`;

const foldPlace = (s: string): string =>
  s.normalize("NFKD").replace(/[\p{M}'’.]/gu, "").toLowerCase().replace(/ı/g, "i").replace(/&/g, " and ")
    .replace(/[^\p{L}\p{N}]+/gu, " ").trim().replace(/^the /, "");
const pairsOf = (s: string): [string, string][] => s.split(/[|\n]/).map((p) => p.split(":") as [string, string]);

const CODES = new Map<string, string>();
for (const c of ISO.split(" ")) { CODES.set(c.slice(0, 3), c.slice(3)); CODES.set(c.slice(3), c.slice(3)); }
const regionName = new Intl.DisplayNames(["en"], { type: "region" });
const PLACES = new Map<string, string>();
for (const lang of PLACE_LANGUAGES) {
  const names = new Intl.DisplayNames([lang], { type: "region" });
  for (const c of new Set(CODES.values())) {
    const k = foldPlace(names.of(c) ?? "");
    if (k && !PLACES.has(k)) PLACES.set(k, c);
  }
}
for (const [k, c] of [...PLACE_ALIASES, ...pairsOf(ALIASES)]) PLACES.set(foldPlace(k), c);
const DEMONYM = new Map(pairsOf(DEMONYMS));
/** "Delaware" in the country field means the United States. In a text it can be a name, so it is not read there. */
const STATES = new Map(Object.entries(SUBDIVISIONS).map(([code, name]) => [foldPlace(name), code.slice(0, 2)]));

const countryName = (c: string): string => (c === "HK" ? "Hong Kong" : c === "MO" ? "Macao" : CODES.has(c) ? regionName.of(c) ?? c : c);

/** Codes that are at least as often a legal form or a US state when they follow a name. */
const UNCLEAR_CODES = new Set("SA AG SE AS CO KG PA MD IN LA IL DE CA AL AR GA MO MS MT NE NC SC SD ID ME VA TN KY AB BV SL PT TT AO AD BT".split(" "));

/** A country from a name, adjective or code. Text of a question is stricter about codes than the country field. */
function parseCountry(text: string, strict: boolean): string | null {
  const s = text.trim();
  const code = CODES.get(strict ? s : s.toUpperCase());
  if (code && !(strict && UNCLEAR_CODES.has(s))) return code;
  // "Abd" and "Car" are names; "ABD" and "CAR" can be countries.
  if (strict && /^\p{Lu}\p{Ll}{1,2}$/u.test(s)) return null;
  const k = foldPlace(s).replace(/ (?:national|nationality|citizen|passport|passport holder)$/, "");
  const found = PLACES.get(k) ?? DEMONYM.get(k);
  if (found || strict) return found ?? null;
  const state = STATES.get(k);
  if (state) return state;
  const sub = /^([A-Za-z]{2})-[A-Za-z0-9]{1,3}$/.exec(s)?.[1];
  if (sub) return CODES.get(sub.toUpperCase()) ?? null;
  // "Limassol, Cyprus"
  const last = s.split(/[,;(]/).at(-1)!.replace(")", "");
  return last !== s ? parseCountry(last, false) : null;
}

// ------------------------------------------------------ reading the question

interface Parsed {
  name: string;
  country: string | null;
  birthYear: number | null;
  type: EntryType | null;
  /** What the query asked for and we did not do. */
  notes: string[];
  /** Names given in quotation marks, when there are several. */
  names: string[];
  /** Other ways to read the name, tried when the first finds no match. */
  readings: string[];
  /** Wallet addresses in the query. */
  wallets: string[];
  /** Text that looks like a wallet address and cannot be one. */
  broken: string[];
  /** IMO numbers in the query. */
  imos: string[];
  /** "KHAN, Mali" as one name, where the part behind the comma was read as a country. */
  asName: string | null;
  /** The text with the details taken out, but with the words around the name. */
  plain: string;
  /** Names beyond the limit. */
  skipped: string[];
}

const WALLET = new RegExp([
  "\\b0[xX](?:[0-9a-fA-F]{64}|[0-9a-fA-F]{40})\\b", "\\b(?:BC1|LTC1|TB1|BNB1)[02-9AC-HJ-NP-Z]{20,90}\\b", "\\b(?:(?:bc1|ltc1|tb1|bnb1|bitcoincash:)[02-9ac-hj-np-z]{20,90}|[qp][02-9ac-hj-np-z]{41}|[0-9a-f]{64})\\b", "\\bT[1-9A-HJ-NP-Za-km-z]{33}\\b",
  // Base58 of Bitcoin, Solana, XRP, Monero and others: mixed case with digits, which no name has at this length.
  "\\b(?=[1-9A-HJ-NP-Za-km-z]*\\d)(?=[1-9A-HJ-NP-Za-km-z]*[a-z])(?=[1-9A-HJ-NP-Za-km-z]*[A-HJ-NP-Z])[1-9A-HJ-NP-Za-km-z]{25,110}\\b",
  "\\b[\\w-]{2,}\\.eth\\b",
].join("|"), "g");
const isWallet = (s: string): boolean => s.length >= 25 && !/\s/.test(s) && s.replace(WALLET, "") === "" && !s.endsWith(".eth");
/** Only base58 addresses tell capitals from small letters. */
const walletKey = (s: string): string => (/^(?:0x|bc1|ltc1|tb1|bnb1|[qp][02-9ac-hj-np-z]{41}$)/i.test(s) ? s.toLowerCase() : s.replace(/^bitcoincash:/, ""));
const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
/** The check sum of Bitcoin (1..., 3...) and TRON (T...) addresses. */
function base58Holds(s: string): boolean {
  let n = 0n;
  for (const c of s) n = n * 58n + BigInt(B58.indexOf(c));
  const hex = n.toString(16);
  if (hex.length > 50) return false;
  const bytes = Buffer.from(hex.padStart(50, "0"), "hex");
  const sha = (b: Uint8Array): Buffer => createHash("sha256").update(b).digest();
  return sha(sha(bytes.subarray(0, 21))).subarray(0, 4).equals(bytes.subarray(21));
}
/** The check sum of bc1... addresses (BIP 173 and BIP 350). */
function bech32Holds(address: string): boolean {
  const s = address.toLowerCase(), cut = s.lastIndexOf("1");
  const values = [...s.slice(cut + 1)].map((c) => "qpzry9x8gf2tvdw0s3jn54khce6mua7l".indexOf(c));
  const head = [...s.slice(0, cut)].map((c) => c.charCodeAt(0));
  let sum = 1;
  for (const v of [...head.map((c) => c >> 5), 0, ...head.map((c) => c & 31), ...values]) {
    const top = sum >>> 25;
    sum = ((sum & 0x1ffffff) << 5) ^ v;
    [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3].forEach((g, i) => { if ((top >> i) & 1) sum ^= g; });
  }
  return !values.includes(-1) && (sum === 1 || sum === 0x2bc830a3);
}
/** A word that is meant as a wallet address and cannot be one: cut short, too long, or mistyped. */
function brokenWallet(s: string): boolean {
  if (/^0x[\da-f]{2,}(?:\.{2,}|…)/i.test(s) || /^(?:bc1|ltc1|tb1|bnb1)\w{2,}(?:\.{2,}|…)/i.test(s)) return true;
  if (/^0x[\da-f]+$/i.test(s) || /^0x\w{6,}$/i.test(s)) return !/^0x(?:[\da-f]{64}|[\da-f]{40})$/i.test(s);
  if (/^(?:bc1|ltc1|tb1)[qp]\w*$/i.test(s) || /^(?:bc1|ltc1|tb1|bnb1)(?=\w*\d)\w{8,}$/i.test(s)) return !isWallet(s) || !bech32Holds(s);
  if (/^(?:[13][1-9A-HJ-NP-Za-km-z]{25,34}|T[1-9A-HJ-NP-Za-km-z]{33})$/.test(s) && /\d/.test(s.slice(1)) && /[a-z]/.test(s)) return !base58Holds(s);
  // Base58 this short is an address only for Bitcoin (1, 3) and XRP (r).
  if (s.length >= 25 && s.length < 32 && isWallet(s) && !/^[13r]/.test(s)) return true;
  // Letters and digits mixed at this length are no name.
  return s.length >= 25 && /^\w+$/.test(s) && (s.match(/\d/g)?.length ?? 0) >= 3 && /[a-z]/i.test(s) && !isWallet(s);
}

const IMO = /\bIMO(?:\s*(?:no\.?|number|numarası))?[\s:#.]*(\d{5,9})\b/giu;
/** The last digit is a check digit, counted one way for ships and another way for companies. */
function imoHolds(s: string): boolean {
  if (s.length !== 7) return false;
  const d = [...s].map(Number);
  const by = (weights: number[]): number => weights.reduce((sum, w, i) => sum + w * d[i]!, 0);
  return by([7, 6, 5, 4, 3, 2]) % 10 === d[6] || (11 - (by([8, 6, 4, 2, 9, 7]) % 11)) % 10 === d[6];
}
const DOCUMENT = new RegExp("(?<![\\p{L}\\p{N}])(?:passport|national id|id card|tax id|tax (?=no|number)|registration|vkn|tckn|vergi (?:kimlik )?(?:no|numarası)|t\\.?c\\.? kimlik|mersis|tin|ein|vat|kdv|" +
  "инн|огрн|кпп|inn|ogrn|nip|regon|krs|cif|nif|siren|siret|hrb|ust-?id(?:nr)?|steuernummer|numéro de tva|company (?=no|number))" +
  "\\s*(?:no\\.?|number|numarası|numéro|número|nummer|#)?[\\s:#.]*(?=[A-Z0-9-]*\\d{3})[A-Z0-9-]{5,}(?![\\p{L}\\p{N}])", "giu");
/** Codes of the company register. No list holds them, and beside a name they would hide it. */
const LEI = /(?<![\p{L}\p{N}])(?:LEI(?:\s*(?:code|no\.?|number))?[\s:#]*)?((?:[A-Z0-9]{4}[ -]){4}[A-Z0-9]{2}\d{2}|[A-Z0-9]{18}\d{2})(?![\p{L}\p{N}])/giu;
/** A mistyped code is still a code: no name has so many digits among twenty signs. */
function isLei(code: string): boolean {
  const s = code.toUpperCase().replace(/[ -]/g, "");
  let rest = 0;
  for (const c of s) { const v = parseInt(c, 36); rest = (rest * (v > 9 ? 100 : 10) + v) % 97; }
  return rest === 1 || (s === code.toUpperCase() && (s.match(/\d/g)?.length ?? 0) >= 6);
}
const NO_DOCUMENTS = "Document, tax and registration numbers are not covered: the number was not screened.";
/** A text that is nothing but a register number: "HRB 6684", "SC123456", "CHE-123.456.789". */
const REGISTER_NUMBER = /^(?:(?:HR[AB]|CHE|CRN|KVK|UEN|SC|NI|OC)[\s.:#-]*\d(?:[\s.-]?\d){3,}|[A-Z][\s.-]?\d{6,})\s?[A-Z]?$/i;
const IBAN = /(?<![\p{L}\p{N}])(?:IBAN[\s:]*)?[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){3,7}(?: ?[A-Z0-9]{1,3})?(?![\p{L}\p{N}])/gu;
const WEB = /\b[\w.+-]+@[\w-]+\.[\w.-]+\b|\bhttps?:\/\/\S+|\bwww\.[^\s,;]+/gi;
/** "rosneft.com", but not "St.Petersburg" or "Amazon.com Inc", which is a name. */
const SITE = /(?<![\p{L}\p{N}.@-])[\p{L}\p{N}][\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]{2,})*\.(\p{L}{2,})(?:\/\S*)?(?![\p{L}\p{N}.])/giu;
const ENDINGS = new Set("com net org info biz gov edu mil int aero ship bank shop online site app dev xyz eu uk su рф".split(" "));
const isSite = (s: string, ending: string): boolean => ENDINGS.has(ending.toLowerCase()) || (/^[a-z]{2}$/.test(ending) && CODES.has(ending.toUpperCase()) && s.length >= 6);

const OPENING = /^(?:please|kindly|is|are|was|were|does|do|did|has|have|can|could|would|check|screen|search|look|run|find|verify|tell|determine|confirm|i|we|whether|what|who|which|any|sanctions?)\b/i;
const TOPIC = /\b(?:sanction\w*|ofac|sdn|lists?|listed|watchlists?|blacklist\w*|designated|screen\w*|whether|hits?|compliance)\b|\?\s*$/i;
const STRONG_TOPIC = /\b(?:sanctioned|sanctions? (?:list|status|check|screening|match|hit)s?|ofac|sdn|watchlists?|blacklist(?:ed|s)?)\b|\S\s+sanctions?\W*$/i;
const ASKING = /^(?:(?:check|screen|verify|see|determine|confirm|find out|tell me) (?:if|whether|that)|who(?: is| are| was)|what is)\b/i;
const KINDS: [RegExp, EntryType][] = [
  [/^(?:person|individual|man|woman|people|mr|mrs|ms)$/i, "person"],
  [/^(?:company|entity|firm|organi[sz]ation|business|supplier|counterparty|corporation|bank)$/i, "entity"],
  [/^(?:vessel|ship|tanker|boat)$/i, "vessel"],
  [/^(?:aircraft|airplane|plane|jet)$/i, "aircraft"],
];
const kindOf = (w: string): EntryType | null => KINDS.find(([re]) => re.test(w))?.[1] ?? null;

const LEADS = [
  /^(?:on|in|under) (?:which|what|any)\b.{0,60}?\b(?:does|do|is|are|was|has)\s+/i,
  // "Search the UN list for", "Give me the sanctions status of", but not "Is Acme on the list for ..."
  /^(?!(?:is|are|was|were|does|do|did|has|have)\b)[^,;"]{0,80}?\b(?:lists?|status|check|screening|sanctions?|search|records?|database|exposure)\s+(?:for|of|on)\s+(?!(?:the |any |all )?(?:ofac|sdn|eu|un|uk|sanctions?|consolidated)\b)/i,
  /^(?:please|kindly|(?:can|could|would) you(?: please)?|(?:i|we) (?:need|want|would like) (?:you )?to(?: know)?|tell me|find out|let me know|determine|confirm|help me)\b[\s,:]*/i,
  /^(?:screen|check|search|look up|run|verify|find|see|know|compare|give me|show me)\b(?: (?:for|if|whether|that|on))?\b[\s,:]*/i,
  /^(?:is|are|was|were|does|do|did|has|have|if|whether)\b[\s,:]*/i,
  /^(?:what|who|which)\b(?: (?:is|are|was))?\b[\s,:]*/i,
  // "we have to worry about Mahan Air"
  /^(?:[Ii]|[Ww]e|[Yy]ou|[Tt]hey)\b[^,;"]{0,80}?\b(?:about|with|from|to|for|of|by)\s+(?=["“\p{Lu}])/u,
  /^(?:there )?(?:(?:is|are) )?(?:any|a|an|the)?\s*(?:sanctions? )?(?:match(?:es)?|hits?|records?|entry|entries|listings?|sanctions?|status|screening|check|search|name)(?: (?:status|screening|check|search|match(?:es)?|lists?))?\s*(?:for|on|of|against|:)\s*/i,
];
const NATION_LEAD = /^(?:(?:the|a|an|this|our|my)\s+)?([a-z]+(?: korean| sudanese)?)\s+(?=(?:[a-z]+\s+)?(?:person|individual|man|woman|citizen|national|company|entity|firm|organi[sz]ation|business|supplier|vessel|ship|tanker|aircraft|bank)\s)/i;
const KIND_LEAD = /^(?:(?:the|a|an|this|our|my)\s+)?(?:(?:new|potential|named)\s+)?(person|individual|man|woman|company|entity|firm|organi[sz]ation|business|supplier|counterparty|vessel|ship|tanker|aircraft|airplane|plane)\b(?:\s+(?:named|called|known as|by the name of))?[\s,:]+(?=\S)/i;
/** "the software company Sirius Group", where the name shows by its capital. */
const DESCRIBED = /^(?:[Tt]he|[Aa]n?|[Tt]his|[Oo]ur|[Mm]y)\s+(?:[a-z-]+\s+){0,2}(company|entity|firm|organi[sz]ation|business|supplier|corporation|bank|vessel|ship|tanker|aircraft|person|man|woman)\s+(?:(?:named|called|known as)\s+)?(?=["“\p{Lu}])/u;
/** A command in front of a bare name. Some companies are called so, so the full text is tried first. */
const COMMAND = /^(?:(?:please|kindly|(?:can|could|would) you(?: please)?)\s+)?(?:check|screen|search|look ?up|verify|find|run|vet|scan|query|investigate|lookup)\b(?:\s+(?:for|on|up|out|against|the|following|these|this|names?|part(?:y|ies)|compan(?:y|ies)|person|people|entit(?:y|ies)|vessels?|ships?)\b)*[\s:,-]*(?=\S)/i;
/** The list of a country we do not hold: "on the Japanese sanctions list". */
const OTHER_LIST = /\s+(?:(?:on|in|under|against|by|to|from)\s+)?(?:(?:the|any|an?)\s+)?([\p{L}]+(?:\s(?!sanction)[\p{L}]+)??)(?:['’]s)?\s+(?:(?:government|consolidated|national|official|financial|economic|domestic|own)\s+)*(?:(?:sanctions?|watch|black)\s?-?(?:lists?|listings?|regimes?|programmes?|programs?|registers?)|sanctions)\b(?:\s+list)?/iu;

const LISTS = "(?:ofac|sdn|sanctions?|eu|un|u\\.n\\.|e\\.u\\.|united nations|european union|us treasury|consolidated|lists?|blacklists?|watchlists?|ofsi|uk|hmt)";
const TAIL = new RegExp(
  "[\\s,]+(?:(?:on|in|against|under|by|for|from|with|to)\\s+(?:(?:any|the|a|all|our|your|every|either|both|these|those|us|u\\.s\\.|uk|current|latest|official|public|international|global|active|major|main|economic|financial|security council|european|american)\\s+){0,4}" +
  `${LISTS}\\b|${LISTS.replace("|eu|un|", "|")}(?=\\W*$|\\s+(?:status|check|screening|list|match))` +
  "|(?:is|are|was|were|has|have|been|currently|appears?|appearing|listed|sanctioned|designated|subject to|under sanctions?|comes? up|shows? up|included|blocked|blacklisted)\\b" +
  "|(?:and|then|,)\\s+(?:report|return|tell|give|list|show|say|provide|state|include|let|whether|if)\\b).*$", "is");

const YEAR = "(?:1[89]\\d\\d|20[0-2]\\d)";
const BORN = new RegExp(`[\\s,;(]*\\b(?:d\\.?\\s?o\\.?\\s?b\\b\\.?|y\\.?o\\.?b\\b\\.?|date of birth|year of birth|birth ?(?:date|year)|born|b\\.)[\\s:]*(?:(?:on|in|around|about|circa|c\\.|is|was)\\s+)?((?:[\\w./-]+\\s+|[\\w./-]*?\\W|[a-z]+,\\s*){0,3}?)(${YEAR})(?!\\d)(?:[-/.]\\d\\d?[-/.]\\d\\d?)?\\)?`, "i");
const BARE_DATE = new RegExp(`^(?:\\d\\d?[-/. ](?:\\d\\d?|[a-z]{3,9})[-/. ])?(${YEAR})(?:[-/.]\\d\\d?[-/.]\\d\\d?)?$`, "i");
const FULL_DATE = new RegExp(`[\\s,;(]+(?:\\d\\d?[-/.]\\d\\d?[-/.](${YEAR})|(${YEAR})[-/.]\\d\\d?[-/.]\\d\\d?)(?!\\d)\\)?`);
const AGE = /[\s,;(]*\b(?:(?:aged?|about|around)?\s*\d{1,3}[ -]years?[ -]old|aged:?\s+\d{1,3}(?:\s+years?)?)\b\)?/i;
const WALLET_WORDS = /\b(?:the\s+)?(?:(?:crypto(?:currency)?|bitcoin|ethereum|btc|eth|usdt|tron)\s+)?(?:wallet|address)(?:\s+address)?\b(?:\s+(?:of|belonging to|owned by|held by|controlled by|linked to))?/i;
const PLACE_LABEL = /[\s,;(]*\b(?:nationality|citizenship|country|citizen of|national of|(?:who is |is )?(?:from|based in|located in|resident in|residing in|registered in|incorporated in|born in|flagged in))\b[\s:]*(?:the\s+)?([\p{L}][\p{L}.'’ -]*)/iu;
/** Country names that are also given names or surnames: "SMITH, Jordan". */
const ALSO_NAMES = new Set(["JO", "TD", "GE", "IL", "CU", "DM"]);

const NOT_LOADED: [RegExp, string][] = [
  [/\b(?:ofsi|hmt|hm treasury|uk (?:sanctions?|list|consolidated)|united kingdom sanctions?)\b|\bsanction\w* (?:by|in|under) (?:the )?(?:uk|u\.k\.|united kingdom|great britain|britain|british)\b/i, "the UK list"],
  [/(?<!\p{L})(?:ingiltere|İngiltere|birleşik krallık|royaume-uni|reino unido|großbritannien|великобритани)[^,;?]{0,40}(?:yaptırım|liste|sanction|sanci|sanktion|санкци)/iu, "the UK list"],
  [/\b(?:seco|swiss (?:sanctions?|list))\b/i, "the Swiss list"],
  [/\b(?:canad(?:a|ian) (?:sanctions?|list|consolidated)|sema list)\b/i, "the Canadian list"],
  [/\b(?:dfat|australian (?:sanctions?|list|consolidated))\b/i, "the Australian list"],
  [/\binterpol\b/i, "Interpol notices"],
  [/\b(?:peps?|politically exposed)\b/i, "politically exposed persons"],
  [/\bworld bank (?:debar\w*|list|sanction\w*)\b/i, "the World Bank debarment list"],
  [/\b833\/2014\b|\b(?:eu|e\.u\.|european)\b.{0,40}\bsectoral\b|\bsectoral\b.{0,40}\b(?:eu|e\.u\.|european)\b/i, "EU sectoral measures, such as Regulation (EU) No 833/2014"],
  [/\b(?:non-sdn|ssi list)\b|\b(?:us|u\.s\.|ofac|american|treasury)\b.{0,40}\bsectoral\b|\bsectoral\b.{0,40}\b(?:us|u\.s\.|ofac|american|treasury)\b/i, "OFAC's non-SDN lists, which hold its sectoral sanctions"],
  [/^(?!.*\b(?:eu|e\.u\.|european|us|u\.s\.|ofac|american|treasury)\b).*\bsectoral\b/is, "sectoral sanctions of any country"],
];

/** Questions that no list answers. */
const NOT_ANSWERED: [RegExp, string][] = [
  [/(?<!\p{L})(?:de-?list\w*|(?:removed|taken off|struck off|dropped) (?:from|by)|(?:taken|struck) off|no longer (?:listed|sanctioned|on)|listeden (?:çık|sil)\p{L}*|radié\p{L}*|retirée?s? de|(?:retirad|eliminad|excluid)[oa]s? de|gestrichen|von der (?:\p{L}+ )?liste entfernt|исключ[её]н\p{L}*|сняты? с)(?!\p{L})/iu,
    "Delisting is not covered: only the current lists are held, so a delisted party looks the same as one that was never listed."],
  [/(?<!\p{L})(?:(?:il)?legal(?:ly)?|(?:un)?lawful(?:ly)?|against the law|permitted|prohibited|yasal|yasadışı|yasak|légale?(?:ment)?|illégale?|legalmente|erlaubt|verboten|rechtmäßig|законно|незаконно)(?!\p{L})(?=.*(?:\?|\s(?:to|with|mı|mi|de|zu)\s)|\s*\?)/iu,
    "Whether a deal is lawful is not answered here: that depends on the rules and the facts, so take advice."],
];

/** Invisible signs are not spaces: Persian joins the parts of a word with one, and others can be put between letters to hide a name. */
const clean = (s: string): string => s.normalize("NFKC").replace(/[\p{Cf}\p{Default_Ignorable_Code_Point}]/gu, "").replace(/[\p{Cc}\s]+/gu, " ").trim();
const tidy = (s: string): string => s.replace(/\s+/g, " ").replace(/^[\s,;:.\-]+|[\s,;:\-]+$/g, "").trim();

const fromBytes = new TextDecoder("utf-8", { fatal: true });
/** Windows-1252 letters of the bytes 80 to 9f. */
const CP1252 = "€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f\u0090‘’“”•–—˜™š›œ\u009džŸ";
/** UTF-8 that was read as Windows-1252: "NicolÃ¡s". */
const MOJIBAKE = /[\u00c2-\u00c5\u00ce\u00cf\u00d0\u00d1\u00d7-\u00db][\u0080-\u00bf€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ]/u;
/** Text whose letters were damaged on the way, put right as far as possible, or null when it looks sound. */
function repairEncoding(text: string): string | null {
  if (text.includes("\ufffd")) return text.replace(/\ufffd+/g, "");
  if (/%[0-9a-f]{2}/i.test(text)) {
    const spaced = /\s/.test(text) ? text : text.replace(/\+/g, " ");
    try { return decodeURIComponent(spaced.replace(/%(?![0-9a-f]{2})/gi, "%25")); } catch {
      // Not UTF-8, so an old page sent single bytes: "Nicol%E1s".
      return spaced.replace(/%([0-9a-f]{2})/gi, (_, hex: string) => { const b = parseInt(hex, 16); return b >= 0x80 && b < 0xa0 ? CP1252[b - 0x80]! : String.fromCharCode(b); });
    }
  }
  if (!MOJIBAKE.test(text)) return null;
  const bytes = [...text].map((c) => (c.charCodeAt(0) < 256 ? c.charCodeAt(0) : CP1252.includes(c) ? 0x80 + CP1252.indexOf(c) : -1));
  try { return bytes.includes(-1) ? text : fromBytes.decode(Uint8Array.from(bytes)); } catch { return text; }
}

/** "V L A D I M I R   P U T I N": the wider gap parts the words, and would be lost with the other spaces. */
const closeUp = (s: string): string =>
  /\s{2,}/.test(s) ? s.replace(/(?<![\p{L}\p{N}])\p{L}(?:\s\p{L}){3,}(?![\p{L}\p{N}])/gu, (m) => m.replace(/\s/g, "")) : s;

/** Text that asks something, as opposed to a bare name with or without details. */
function looksLikeQuestion(text: string): boolean {
  return (OPENING.test(text) && TOPIC.test(text.replace(OPENING, ""))) || ASKING.test(text) || STRONG_TOPIC.test(text) ||
    (/\?\s*$/.test(text) && /\s/.test(text));
}

/** Lists of several countries can be named, and a country can be written in two words. */
function dropOtherLists(text: string, notes: string[]): string {
  for (let from = 0, i = 0; i < 4; i++) {
    const m = OTHER_LIST.exec(text.slice(from));
    if (!m) break;
    const at = from + m.index;
    const words = m[1]!.split(/\s+/);
    const place = [words.join(" "), words.at(-1)!].map((w) => (DEMONYM.get(w.toLowerCase()) ?? (w.length > 3 ? parseCountry(w, true) : null))).find(Boolean);
    if (!place || place === "US") { from = at + m[0].length; continue; }
    const known = NOT_LOADED.find(([re]) => re.test(m[0]))?.[1];
    const note = `Not covered here: ${known ?? `the sanctions list of ${countryName(place)}`}.`;
    if (!notes.includes(note)) notes.push(note);
    text = `${text.slice(0, at)} ${text.slice(at + m[0].length)}`.trim();
    from = Math.min(at, text.length);
  }
  return text;
}

/** Details in a text about several names that cannot be assigned to one of them. */
interface Unclear { birthYear: boolean; country: boolean }
const SEVERAL_YEARS = "The birth years in the text were not used, because it gives several for several names. Send each name on a line of its own, followed by its details.";
const SEVERAL_COUNTRIES = "The countries in the text were not used, because it gives several for several names. Send each name on a line of its own, followed by its details.";

/** The country at the start of a text that follows "from", "nationality" and the like, with the words that name it. */
function leadingCountry(text: string): { code: string; part: string } | null {
  const words = text.split(" ");
  for (let n = Math.min(words.length, 6); n >= 1; n--) {
    const part = words.slice(0, n).join(" ");
    const code = parseCountry(part, true);
    // "from ABD AL-MALIK": Abd begins a name here, and is not the Turkish word for the United States.
    if (code && !(/^abd$/i.test(part) && /^abd[\s'’-]+[aeu][a-z](?![a-z])/i.test(text))) return { code, part };
  }
  return null;
}

/** Which details a text gives more than once, with different values. */
function repeatedDetails(text: string): Unclear {
  const years = new Set((text.match(new RegExp(`(?<!\\d)${YEAR}(?!\\d)`, "g")) ?? []));
  const countries = new Set<string>();
  for (const m of text.matchAll(new RegExp(PLACE_LABEL.source, "giu"))) { const c = leadingCountry(m[1]!); if (c) countries.add(c.code); }
  // The first piece is a name, whatever it looks like.
  for (const piece of text.split(/[,;()|]/).slice(1)) { const c = parseCountry(tidy(piece), true); if (c) countries.add(c); }
  return { birthYear: years.size > 1, country: countries.size > 1 };
}

function parseQuery(q: SanctionsQuery, isListed: (name: string) => boolean, isKnown: (number: string) => boolean, listedInside: (text: string) => string[]): Parsed {
  const raw = clean(q.name);
  const out: Parsed = { name: raw, country: null, birthYear: q.birth_year ?? null, type: q.type ?? null, notes: [], names: [], readings: [], wallets: [], broken: [], imos: [], asName: null, plain: "", skipped: [] };
  if (q.country?.trim()) {
    out.country = parseCountry(q.country, false);
    if (!out.country) out.notes.push(`The country "${q.country.trim().slice(0, 60)}" was not recognised and was not used.`);
  }
  if (isListed(raw)) return out;

  let text = raw;
  const drop = (re: RegExp, note: string): void => {
    const next = text.replace(re, " ");
    if (next !== text) { text = next; out.notes.push(note); }
  };
  out.broken = [...new Set(text.match(/[^\s,;|()"'?]+/g) ?? [])].filter((w) => brokenWallet(w) && !isKnown(w));
  for (const b of out.broken) text = text.replaceAll(b, " ");
  out.wallets = [...new Set(text.match(WALLET) ?? [])].filter(isWallet);
  if (out.wallets.length) text = text.replace(WALLET, (w) => (isWallet(w) ? " " : w));
  text = text.replace(IMO, (_, n: string) => { if (!out.imos.includes(n)) out.imos.push(n); return " "; });
  if (/^\d{7}$/.test(text.trim()) && (q.type === "vessel" || imoHolds(text.trim()) && isKnown(text.trim()))) { out.imos.push(text.trim()); text = ""; }
  drop(WALLET, "Wallet names are not covered: the name was not screened.");
  drop(IBAN, "Account numbers are not covered: the number was not screened.");
  text = text.replace(LEI, (m, code: string) => {
    if (!isLei(code)) return m;
    const note = "LEI codes are not covered: the code was not screened. Send the name of the company, or use /check, which looks the code up.";
    if (!out.notes.includes(note)) out.notes.push(note);
    return " ";
  });
  drop(DOCUMENT, NO_DOCUMENTS);
  if (REGISTER_NUMBER.test(text.trim())) { text = ""; out.notes.push(NO_DOCUMENTS); }
  drop(WEB, "Web and e-mail addresses are not covered: the address was not screened.");
  const noSite = text.replace(SITE, (m, ending: string) => (isSite(m, ending) ? " " : m));
  // "Amazon.com Inc" is a name; "Acme Trading, acme.com" is a name with its address.
  if (noSite !== text && (!noSite.trim() || !isLegalFormOnly(noSite))) drop(SITE, "Web and e-mail addresses are not covered: the address was not screened.");
  if (out.wallets.length || out.broken.length || out.notes.some((n) => n.startsWith("Wallet"))) text = text.replace(WALLET_WORDS, " ");
  text = text.replace(/\s+/g, " ").trim();

  const sentence = looksLikeQuestion(raw);
  out.plain = text;
  if (sentence || /[.?!]\s*$/.test(raw)) for (const [re, note] of NOT_ANSWERED) if (re.test(text)) out.notes.push(note);
  let rest = "";
  if (sentence) {
    for (const [re, label] of NOT_LOADED) {
      const note = `Not covered here: ${label}.`;
      if (re.test(text) && !out.notes.includes(note)) out.notes.push(note);
    }
    text = dropOtherLists(text, out.notes);
    const quoted = [...text.matchAll(/["“”«„]([^"“”«»„]{2,})["“”»]|(?<=^|[\s(:])['‘](.{2,}?)['’](?=$|[\s,.;:?)])/g)].map((m) => (m[1] ?? m[2])!);
    if (quoted.length) {
      const before = text.slice(0, text.indexOf(quoted[0]!)).split(/[^\p{L}]+/u).filter(Boolean);
      out.type ??= before.slice(-3).map(kindOf).find((k) => k !== null) ?? null;
      rest = text.replace(quoted[0]!, " ");
      // Quotation marks can stand inside a name: Children's camp "Rainbow".
      const whole = listedInside(text).find((s) => s.includes(quoted[0]!) && s.length > quoted[0]!.length + 2);
      const run = /((?:\p{Lu}[\p{L}\p{N}.'’-]*\s+)+)["“”«„'‘]$/u.exec(text.slice(0, text.indexOf(quoted[0]!)))?.[1]?.trim();
      if (!whole && run && !OPENING.test(run) && !kindOf(run)) out.readings.push(`${run} ${quoted[0]!}`);
      text = whole ?? quoted[0]!;
      if (quoted.length > 1 && !whole) out.names = quoted.map(tidy).filter(Boolean);
    } else {
      text = text.replace(/[?!.\s]+$/, "");
      for (let again = true; again;) {
        again = false;
        for (const re of LEADS) {
          const next = text.replace(re, "");
          if (next !== text && next.trim()) { text = next; again = true; }
        }
      }
    }
  } else {
    const label = /^[{\s"']*(name|person|individual|company|entity|vessel|ship|aircraft)["'\s]*[:=][\s"']*(?=\S)/i.exec(text);
    if (label) { out.type ??= kindOf(label[1]!); text = text.slice(label[0].length).replace(/["'\s]*\}\s*$/, ""); }
    const command = COMMAND.exec(text);
    if (command) {
      const bare = text.slice(command[0].length);
      if (/following|these|:\s*$/i.test(command[0])) text = bare; else out.readings.push(tidy(bare));
    }
  }

  if (sentence || /^(?:the|a|an)\s/i.test(text)) {
    const nation = NATION_LEAD.exec(text);
    const c = nation && DEMONYM.get(nation[1]!.toLowerCase());
    if (nation && c && (sentence || !/^bank\s/i.test(text.slice(nation[0].length)))) { out.country ??= c; text = text.slice(nation[0].length); }
    const kind = KIND_LEAD.exec(text) ?? (sentence ? DESCRIBED.exec(text) : null);
    if (kind) { out.type ??= kindOf(kind[1]!); text = text.slice(kind[0].length); }
  }

  const details = (s: string): string => {
    if (AGE.test(s)) {
      s = s.replace(AGE, " , ");
      out.notes.push("The age was not used; give a birth year instead.");
    }
    const born = BORN.exec(s);
    if (born) {
      out.birthYear ??= Number(born[2]);
      s = `${s.slice(0, born.index)} , ${s.slice(born.index + born[0].length)}`;
    }
    const date = FULL_DATE.exec(s);
    if (date) {
      out.birthYear ??= Number(date[1] ?? date[2]);
      s = s.replace(date[0], " , ");
    }
    const place = PLACE_LABEL.exec(s);
    if (place) {
      const found = leadingCountry(place[1]!);
      if (found) {
        out.country ??= found.code;
        const end = place.index + place[0].length - place[1]!.length + found.part.length;
        s = `${s.slice(0, place.index)} , ${s.slice(end)}`;
      }
    }
    return s;
  };
  text = details(text);
  out.plain = details(out.plain);
  if (rest) details(rest);
  else if (sentence) {
    text = tidy(` ${text}`.replace(TAIL, "")) || (out.notes.length ? "" : text);
    const inside = /^(.+)\s+in\s+([\p{L} .'-]+)$/iu.exec(text);
    const c = inside && parseCountry(inside[2]!, true);
    if (inside && c) { out.country ??= c; text = inside[1]!; }
  }

  // "Ivan Petrov, 1974, Cyprus" and "Ivan Petrov (Cyprus)"
  const marks = [...text.matchAll(/[,;()|]/g)].map((m) => m[0]);
  const pieces = text.split(/[,;()|]/).map((s, i) => ({ text: tidy(s), hard: i > 0 && /[;|]/.test(marks[i - 1]!) }));
  const parts = pieces.map((p) => p.text).filter(Boolean);
  let first = true;
  out.name = "";
  let hard = false;
  for (const { text: part, hard: cutHere } of pieces) {
    hard ||= cutHere;
    if (!part) continue;
    if (!first) {
      const date = BARE_DATE.exec(part);
      if (date) { out.birthYear ??= Number(date[1]); continue; }
      const c = parseCountry(part, true);
      // "KHAN, Mali" can be a surname and a first name as well.
      if (c && parts.length === 2 && !cutHere && /^\p{L}+$/u.test(part)) out.asName = `${parts[0]}, ${part}`;
      if (c && !(parts.length === 2 && !parts[0]!.includes(" ") && ALSO_NAMES.has(c))) { out.country ??= c; continue; }
      const k = kindOf(part);
      if (k) { out.type ??= k; continue; }
    }
    out.name += first ? part : `${hard ? ";" : ","} ${part}`;
    first = hard = false;
  }
  out.name = tidy(out.name);
  return out;
}

// ------------------------------------------------------ words around a name

const wordSet = (text: string): Set<string> => new Set(text.split(/\s+/).filter(Boolean).map(foldPlace));
/** Words that show a sentence: verbs, pronouns, question words and the vocabulary of screening, in six languages. */
const SENTENCE = wordSet(`
  is are was were be been being does do did has have had can could would should will may might shall must cannot don't doesn't didn't isn't aren't wasn't
  we i you they he she it me us them who whom whose which what when where why how whether if please kindly hello hi hey dear regards thanks thank
  know tell check screen search find verify confirm determine look lookup vet still currently now already yet ever anymore ok okay
  sanction sanctions sanctioned sanctioning unsanctioned listed delisted delist listing removed blocked blacklisted blacklist watchlist ofac sdn ofsi
  buy buying sell selling pay paid paying transfer transferred process processed accept receive received send sent ask asks asked asking want wants wanted
  need needs like linked connected related associated owned controlled onboard onboarding named called known deal dealing work works working allowed
  appear appears appearing subject match matches hit hits like about our my your their his her its this that these those there here
  mi mı mu mü midir mıdır mudur müdür musunuz misiniz mısınız var yok ile ilgili hakkında için bu şu biz ben siz onlar bize bana lütfen merhaba selam acaba
  yaptırım yaptırımda yaptırımlı yaptırımlar yaptırımlarda listede listesinde listelerinde listesi yer alıyor geçiyor bulunuyor olan olarak güvenilir güvenli
  yapabilir miyim miyiz muyum muyuz ödeme gönderebilir alabilir satabilir çalışabilir kontrol et eder edin misin sorgula ara bak hâlâ hala şimdi nedir kimdir kim ne neden nasıl
  çalışmak satmak almak ticaret sakıncalı yasaklı yasak engelli çıkarıldı çıktı istiyor istiyoruz istiyorum gönderdi aldık
  est sont était a-t-il a-t-elle ont été il elle ils elles nous vous je on que qui quoi dont où quand comment pourquoi est-ce si s'il merci bonjour svp veuillez
  sanctionné sanctionnée sanctionnés sanctionnées figure figurent toujours encore peut peut-on pouvons puis-je payer payé payée travailler acheter vendre faire vérifier vérifiez avec notre votre leur cette cet ce ces
  está esta están son es fue ha han sido ser quién qué cuál cuándo dónde cómo podemos puedo puede pueden hola gracias favor sancionado sancionada sancionados sancionadas
  sigue todavía aún figura figuran aparece comprobar verificar verifique podríamos trabajar con nuestro nuestra su este ese pagar vender comprar
  ist sind war waren wird werden wurde hat haben möchte möchten bezahlen zahlen kaufen verkaufen arbeiten handeln liefern kann können darf dürfen sollen soll muss wir ich sie ihr uns bitte hallo danke ob wer wen wem welche welcher was wann warum wie
  sanktioniert sanktionierte steht stehen noch immer schon prüfen prüfe überprüfen auf mit unser unsere unserem ihre diese dieser dieses gelistet
  под санкциями санкции санкций ли есть был была были быть находится находятся входит входят в списке списках список внесен внесена внесён это этот эта мы я вы он она они нам мне вас нас
  можно можем могу может нужно надо пожалуйста здравствуйте спасибо проверить проверьте проверь работать платить заплатить купить продать кто что какой когда почему как еще ещё все всё с со наш наша у
`);
/** Nouns that stand beside a name. They separate, but alone they do not show a sentence: "Payment Systems Ltd". */
const BESIDE = wordSet(`
  payment payments ref reference iban invoice invoices order orders contract client customer supplier vendor counterparty partner beneficiary sender receiver recipient wallet address business
  director directors ceo cfo coo cto chairman chairwoman chair president owner founder manager minister secretary shareholder chief officer executive head boss
  person individual man woman company firm entity vessel ship tanker aircraft name names status list lists screening compliance risk question report file account
  safe fine new potential from to with by at on in under against via per for as into onto or not no yes any some also only just today the a an same following
  müdürü müdür başkanı başkan genel yönetici sahibi ortağı firma firması firmasına firmasından firmayı firmanın şirketi şirketine şirketinden şirketinin müşteri müşterimiz tedarikçi fatura sipariş sözleşme cüzdan adresi kişi gemisi gemi adlı isimli
  bir ve veya da de mi paiement facture commande contrat fournisseur directeur directrice président gérant propriétaire société entreprise personne navire liste listes de du des sur sous dans par pour au aux le la les un une l d
  pago factura pedido contrato cliente proveedor presidente dueño empresa compañía persona buque lista listas en el los las por para del al una un sobre
  zahlung rechnung auftrag vertrag kunde kunden lieferant geschäftsführer präsident inhaber firma unternehmen gesellschaft schiff sanktionsliste sanktionslisten liste der die das dem den ein eine einen einer von vom zu zum zur für bei an im oder nicht
  платеж платёж платежа счет счёт заказ договор клиент поставщик директор президент владелец компания компании компанией фирма фирмы лицо судно от для по на из к о и или не за до
`);
/** An office in front of a name or behind it: "CEO Jane Roe". It says who is meant and adds no other party. */
const OFFICE = wordSet("director directors ceo cfo coo cto chairman chairwoman president owner founder manager minister secretary shareholder chief executive müdürü müdür başkanı başkan sahibi ortağı directeur directrice président gérant geschäftsführer präsident inhaber presidente dueño директор президент владелец");
/** Of these, the ones that also are names, or stand inside names. They count only beside a surer word. */
const UNSURE = wordSet(`can will may mark an do var den die hat are et es son ara bak kim ne su con ser was war we i me us it she he as at on in de la le les el los las del al a the y e o u l d s
  van von und and of head chief hi hey now like about how who like ist sind pay deal hit works look find figure va da au ha yer on un c est esta mu may ok how ли в с со у я что как on`);
/** Words that may stand at the edge of a run without being a part of the name. */
const EDGE = wordSet("of the a an and or et und ve y e i и de du des la le les el los las del der die das den dem von vom to for from in on at by with s l d da");

/** Kinds of business written in another language than on the lists. */
const TRANSLATED: [RegExp, string][] = [
  [/(?<!\p{L})merkez bankası(?!\p{L})/giu, "Central Bank"],
  [/(?<!\p{L})(?:bankas[ıi]|bankası(?:na|nın|ndan)|banka|banque|banco|banca|банка?)(?!\p{L})/giu, "Bank"],
  [/(?<!\p{L})hava ?yollar[ıi](?!\p{L})/giu, "Airlines"],
  [/(?<!\p{L})(?:grubu|groupe|grupo|gruppe|группа)(?!\p{L})/giu, "Group"],
];
/** Words that say nothing about which company is meant, so that a listed name beside them is worth a look. */
const PLAIN_KIND = wordSet("bank banka bankası bankasi banque banco banca банк банка company firm firma firması şirketi şirket société entreprise empresa compañía unternehmen gesellschaft компания фирма corporation");

/** Words that tie a person or a thing to a company: "Mr Smith of Rosneft". */
const BELONGS = wordSet("of at from with by for bei von vom für de du chez del en из от в");
/** The name stands last in its part of the text, after a word that ties it to what comes before. */
function belongsTo(text: string, span: string): boolean {
  const at = text.lastIndexOf(span);
  const before = /(?:^|\s)(\p{L}+)\s+(\p{L}+)\s+["'“‘«(]*$/u.exec(text.slice(0, at));
  const after = text.slice(at + span.length).replace(/^["'”’»)]+/, "").trim();
  return at > 0 && before !== null && BELONGS.has(foldPlace(before[2]!)) && !/^\p{Lu}/u.test(after);
}

interface Frame {
  /** Runs of words between the words of the sentence. */
  names: string[];
  /** The text is a sentence or gives an office, and is not only a noun beside a name. */
  sure: boolean;
  /** Words that are neither known nor part of a name. */
  unread: number;
}
/** Signs of markup and code. No name has them, so they separate what stands between them. */
const CODE = /[<>{}=[\]\\^~|*_]+/g;
/** Text without its tags. What an attribute says is kept, because a name can stand there. */
const withoutTags = (s: string): string => s
  .replace(/<\/?[a-z!?][^<>]*>/gi, (tag) => ` ${[...tag.matchAll(/=\s*(?:"([^"]*)"|'([^']*)'|(\p{L}{3,})(?=[\s>]))/gu)].map((m) => ` ; ${m[1] ?? m[2] ?? m[3]} ; `).join("")} `)
  .replace(/&(?:amp|#38);/gi, "&").replace(/&(?:[a-z]{2,8}|#x?[\da-f]{1,6});/gi, " ");

/** Takes the words of a sentence away, in English, Turkish, French, Spanish, German and Russian. Null when there are none. */
function readFrame(text: string): Frame | null {
  const code = CODE.test(text);
  CODE.lastIndex = 0;
  const words = text.replace(CODE, " | ").split(/\s+/).filter(Boolean).slice(0, MAX_TEXT_WORDS).map((raw) => {
    // "Rosneft'ten", "Kadyrov's"
    const w = raw === "&" ? raw : raw.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}.]+$/gu, "").replace(/(?<=[\p{L}]{3})['’]\p{Ll}{1,5}$/u, "").replace(/(?<=\p{L}{4})\.$/u, "");
    const parts = w.split(/[-'’]/).map(foldPlace).filter(Boolean);
    const all = (set: Set<string>): boolean => set.has(foldPlace(w)) || (parts.length > 1 && parts.every((p) => set.has(p)));
    return {
      w, sentence: all(SENTENCE), beside: all(BESIDE), unsure: all(UNSURE), upper: /^[^\p{Ll}]*\p{Lu}/u.test(w), lower: /^\p{Ll}/u.test(w),
      opens: /^[("“«„'‘]/.test(raw), ends: /[,;:!?)"”»|]['’]?$/.test(raw) || /\p{L}{4,}\.$/u.test(raw) || !w,
    };
  });
  // Where capitals are used, a capitalised word inside the text belongs to a name.
  const cased = words.some((x) => x.upper) && words.some((x) => /\p{Ll}/u.test(x.w));
  const fits = (x: (typeof words)[number], i: number): boolean => !cased || !x.upper || i === 0 || words[i - 1]!.ends || (x.sentence && !x.unsure && words[0]!.sentence) ||
    (x.beside && !x.unsure && (!words[i - 1]!.upper || words[i - 1]!.sentence));
  // A capital at the start proves nothing: "Hello Fresh SE".
  const shown = words.filter((x, i) => x.sentence && !x.unsure && fits(x, i));
  const sure = code || shown.some((x) => !cased || !x.upper) || shown.length > 1 || (words.length > 2 && /\?\s*$/.test(text));
  const office = words.some((x) => OFFICE.has(foldPlace(x.w))) && words.every((x) => (OFFICE.has(foldPlace(x.w)) || !x.beside || x.unsure) && !isLegalFormOnly(x.w));
  const frames = words.map((x, i) => (x.sentence || x.beside) && fits(x, i) && (sure || !x.unsure || (x.beside && x.lower && cased && !isParticle(foldPlace(x.w)))));
  if (!code && !frames.includes(true)) return null;
  // "President Hotel Ltd" is one name.
  if (!sure && cased && !words.some((x, i) => frames[i] && x.lower) && words.some((x) => isLegalFormOnly(x.w))) return null;
  const names: string[] = [];
  let run: typeof words = [], unread = 0;
  const close = (): void => {
    const strange = (x: (typeof words)[number]): boolean => cased && x.lower && !isParticle(foldName(x.w));
    while (run.length && (EDGE.has(foldPlace(run[0]!.w)) && !run[0]!.upper || strange(run[0]!))) { if (strange(run[0]!)) unread++; run.shift(); }
    while (run.length && (EDGE.has(foldPlace(run.at(-1)!.w)) && !run.at(-1)!.upper || strange(run.at(-1)!))) { if (strange(run.at(-1)!)) unread++; run.pop(); }
    const name = tidy(run.map((x) => x.w).join(" "));
    if (/\p{L}/u.test(name) && !names.includes(name)) names.push(name);
    run = [];
  };
  words.forEach((x, i) => {
    if (x.opens) close();
    // Between two words of a name, "de" or "and" belongs to the name.
    const inside = run.length > 0 && EDGE.has(foldPlace(x.w)) && !x.ends && words[i + 1] !== undefined && !frames[i + 1] && (!cased || words[i + 1]!.upper) && !["from", "to", "for", "by", "with", "on", "at"].includes(foldPlace(x.w));
    if (frames[i] && !inside) close(); else if (x.w) run.push(x);
    if (x.ends) close();
  });
  close();
  return { names, sure: sure || (office && names.some((n) => n.includes(" "))), unread };
}

// ------------------------------------------------------------------- index

/** Consonants only: meets vowel slips, and Arabic script, which leaves short vowels out. */
const skeleton = (t: string): string =>
  t.replace(/sh/g, "S").replace(/ch/g, "C").replace(/zh/g, "Z").replace(/dj/g, "j").replace(/kh/g, "h").replace(/([gdt])h/g, "$1")
    .replace(/ph/g, "f").replace(/[qc]/g, "k").replace(/p/g, "b").replace(/x/g, "ks").replace(/[aeiouywv]/g, "")
    .replace(/(.)\1+/g, "$1").replace(/(?<=.)h$/, "");

let ROWS = [new Uint16Array(64), new Uint16Array(64), new Uint16Array(64)];
/** Edit distance with swaps of neighbours, or max + 1 when above max. */
function distance(a: string, b: string, max: number): number {
  const n = a.length, m = b.length;
  if (Math.abs(n - m) > max) return max + 1;
  if (m >= ROWS[0]!.length) ROWS = ROWS.map(() => new Uint16Array(2 * m + 2));
  let before = ROWS[0]!, prev = ROWS[1]!, row = ROWS[2]!;
  for (let j = 0; j <= m; j++) prev[j] = j;
  for (let i = 1; i <= n; i++) {
    row[0] = i;
    let low = i;
    const c = a.charCodeAt(i - 1), last = i > 1 ? a.charCodeAt(i - 2) : -1;
    for (let j = 1; j <= m; j++) {
      const d = b.charCodeAt(j - 1);
      let v = prev[j - 1]! + (c === d ? 0 : 1);
      if (prev[j]! + 1 < v) v = prev[j]! + 1;
      if (row[j - 1]! + 1 < v) v = row[j - 1]! + 1;
      if (j > 1 && last === d && c === b.charCodeAt(j - 2) && before[j - 2]! + 1 < v) v = before[j - 2]! + 1;
      row[j] = v;
      if (v < low) low = v;
    }
    if (low > max) return max + 1;
    const free = before;
    before = prev;
    prev = row;
    row = free;
  }
  return prev[m]!;
}

const bigrams = (k: string): string[] => {
  const s = `^${k}$`;
  return [...new Set(Array.from({ length: s.length - 1 }, (_, i) => s.slice(i, i + 2)))];
};

/** Ending of the reason that compareNames gives for a typo. */
const SMALL_CHANGE = "differ by a small spelling change";

const NO_PATRONYMIC = "Only a patronymic is missing, which is often left out";
/** Words that only companies carry. */
const COMPANY_WORDS = new Set(["group", "holding", "company", "corporation", "enterprises"].map(tokenKey));

/** Reason that compareNames gives for the same words in another order. */
const OTHER_ORDER = "Same words in a different order";

interface Hit { id: number; score: number; exact: boolean; reasons: string[]; held?: boolean }

/** Finds listed names by word, joined neighbours, consonants, letter pairs and initials. */
function buildIndex(texts: string[]) {
  const norms = texts.map(normalizeName);
  const weight: TokenWeight = makeTokenWeight(norms.map((n) => n.tokens.join(" ")));
  const keyOf = new Map<string, string>();
  const key = (t: string): string => {
    let k = keyOf.get(t);
    if (k === undefined) keyOf.set(t, (k = tokenKey(t)));
    return k;
  };
  const vocab: string[] = [];
  const postings: number[][] = [];
  const unitId = new Map<string, number>();
  const skeletons = new Map<string, Set<number>>();
  const grams = new Map<string, number[]>();
  const add = (unit: string, name: number): void => {
    let u = unitId.get(unit);
    if (u === undefined) {
      u = vocab.length;
      unitId.set(unit, u);
      vocab.push(unit);
      postings.push([]);
      if (unit[0] !== "=" && unit.length >= 4) for (const g of bigrams(unit)) { const p = grams.get(g); if (p) p.push(u); else grams.set(g, [u]); }
    }
    const p = postings[u]!;
    if (p[p.length - 1] !== name) p.push(name);
  };
  const weights = new Map<string, number>();
  const weigh = (t: string): number => {
    let w = weights.get(t);
    if (w === undefined) weights.set(t, (w = weight(t)));
    return w;
  };
  const initials = (tokens: string[]): string => tokens.map((t) => t[0]).join("");
  const seen = new Set<string>();
  const totals = Float32Array.from(norms, (n, id) => {
    let total = 0;
    n.tokens.forEach((t, i) => {
      const k = key(t);
      add(k, id);
      // Keys fold sounds together, so a typo can change a key a lot. The written form is indexed too.
      if (t !== k && t.length >= 5) add(t, id);
      total += weigh(t);
      if (!seen.has(t)) {
        seen.add(t);
        const s = skeleton(t);
        if (s.length >= 2) (skeletons.get(s) ?? skeletons.set(s, new Set()).get(s)!).add(unitId.get(k)!);
      }
      const next = n.tokens[i + 1];
      if (next && (n.tokens.length === 2 || t.length <= 4 || next.length <= 4)) add(key(t + next), id);
    });
    if (n.tokens.length >= 3 && n.tokens.length <= 9) add("=" + initials(n.tokens), id);
    return total || 1;
  });
  const byJoined = new Map<string, number[]>();
  norms.forEach((n, id) => {
    if (n.tokens.length < 1 || n.tokens.length > 5) return;
    const k = n.tokens.join("");
    const p = byJoined.get(k);
    if (p) p.push(id); else byJoined.set(k, [id]);
  });
  // The very same words. A name asked about exactly must be found, however many others are like it.
  const same = new Map<string, number | number[]>();
  norms.forEach((n, id) => {
    const p = same.get(n.folded);
    same.set(n.folded, p === undefined ? id : typeof p === "number" ? [p, id] : [...p, id]);
  });
  keyOf.clear();
  // Words used often on the lists, to read "Ocmpany" as "Company".
  const uses = new Map<string, number>();
  for (const f of same.keys()) for (const w of new Set(f.split(" "))) uses.set(w, (uses.get(w) ?? 0) + 1);
  const frequent = [...uses].filter(([w, n]) => n >= FREQUENT && w.length >= 5).sort((a, b) => b[1] - a[1]).map(([w]) => w);

  /** The query with unknown words that are one slip away from a frequent word put right, or null. */
  function respell(name: string): { name: string; reasons: string[] } | null {
    const reasons: string[] = [];
    const words = normalizeName(name).folded.split(" ").map((w) => {
      if (w.length < 5 || uses.has(w)) return w;
      const meant = frequent.find((f) => distance(w, f, 1) === 1);
      if (meant) reasons.push(`"${w}" was read as "${meant}", which is one small change away`);
      return meant ?? w;
    });
    return reasons.length ? { name: words.join(" "), reasons } : null;
  }

  // Emptied when full: keeping every name ready would outgrow a small host.
  const prepared = new Map<number, PreparedName>();
  const prepare = (id: number): PreparedName => {
    let p = prepared.get(id);
    if (!p) {
      if (prepared.size >= 5000) prepared.clear();
      prepared.set(id, (p = prepareName(norms[id]!, weight)));
    }
    return p;
  };

  const shared = new Uint16Array(vocab.length);
  /** Listed words like this one, with a rough likeness. */
  function similar(k: string, skel: string | null, out = new Map<number, number>()): Map<number, number> {
    const same = unitId.get(k);
    if (same !== undefined) out.set(same, 1);
    if (skel && skel.length >= 2) for (const u of skeletons.get(skel) ?? []) if (!out.has(u)) out.set(u, 0.8);
    if (k.length < 4) return out;
    const max = k.length <= 7 ? 1 : k.length <= 11 ? 2 : 3;
    const own = bigrams(k);
    const met: number[] = [];
    for (const g of own) for (const u of grams.get(g) ?? []) if (shared[u]!++ === 0) met.push(u);
    // One edit touches two letter pairs, a swap three.
    const need = Math.max(1, own.length - 3 * max);
    for (const u of met) {
      const n = shared[u]!;
      shared[u] = 0;
      if (n < need) continue;
      const v = vocab[u]!;
      if (Math.abs(v.length - k.length) > max) continue;
      const d = distance(k, v, max);
      if (d <= max && d > 0) out.set(u, Math.max(out.get(u) ?? 0, 1 - (1.1 * d) / Math.max(k.length, v.length)));
    }
    return out;
  }

  const nothing = new Map<number, number>();
  // One text is read in several ways, so its words come back. This search is most of the work.
  const liked = new Map<string, Map<number, number>>();
  const keep = (name: string, make: () => Map<number, number>): Map<number, number> => {
    let out = liked.get(name);
    if (!out) {
      if (liked.size >= 1000) liked.clear();
      liked.set(name, (out = make()));
    }
    return out;
  };
  const likeWord = (t: string, k: string, w: number): Map<number, number> => {
    // "the", "of", "al": far too many names, and no evidence.
    if (w < 0.1) return nothing;
    return keep(t, () => {
      const out = similar(k, skeleton(t));
      return t !== k && t.length >= 5 ? similar(t, null, out) : out;
    });
  };

  const sum = new Float32Array(texts.length);
  const mark = new Int32Array(texts.length);

  function search(name: string | NormalizedName): Hit[] {
    const hits = lookup(name);
    const other = respell(typeof name === "string" ? name : name.folded);
    if (!other) return hits;
    const best = new Map(hits.map((h) => [h.id, h]));
    for (const h of lookup(other.name)) {
      const score = h.score * 0.95;
      if (score > (best.get(h.id)?.score ?? 0)) {
        best.set(h.id, { id: h.id, score, exact: false, held: h.held === true, reasons: [...other.reasons, ...h.reasons.map((r) => r.replace("Same name", "Otherwise the same name"))] });
      }
    }
    return [...best.values()].sort((a, b) => b.score - a.score || a.id - b.id);
  }

  /** A name repeats a word at most once, and every word costs time. */
  function shorten(name: string | NormalizedName): NormalizedName {
    const n = typeof name === "string" ? normalizeName(name) : name;
    if (n.tokens.length <= 6) return n;
    const count = new Map<string, number>();
    const tokens = n.tokens.filter((t) => { const c = (count.get(t) ?? 0) + 1; count.set(t, c); return c <= 2 && count.size <= MAX_WORDS; });
    return tokens.length === n.tokens.length ? n : { ...n, tokens };
  }

  function lookup(name: string | NormalizedName): Hit[] {
    const q = prepareName(shorten(name), weight);
    const units = q.tokens.map((t, i) => ({ w: q.weights[i]!, token: t, hits: likeWord(t, q.keys[i]!, q.weights[i]!) }));
    const words = units.length;
    // "al-Zawahiri" and "Bin Laden" are one name each.
    const telling = q.tokens.filter((t) => t.length === 1 || (!isParticle(t) && !isTitle(t))).length;
    for (let i = 0; i + 1 < words; i++) {
      const join = q.tokens[i]! + q.tokens[i + 1]!;
      units.push({ w: q.weights[i]! + q.weights[i + 1]!, token: join, hits: keep(`${q.unvowelled ? "-" : "+"}${join}`, () => similar(tokenKey(join), q.unvowelled ? skeleton(join) : null)) });
    }
    for (const t of [...(words <= 3 ? q.tokens.filter((t) => t.length >= 3 && t.length <= 7) : []), ...(words >= 3 ? [initials(q.tokens)] : [])]) {
      const u = unitId.get(words >= 3 && t === initials(q.tokens) ? t : "=" + t);
      if (u !== undefined) units.push({ w: 1, token: t, hits: new Map([[u, 0.8]]) });
    }
    // Two listed words written as one: "Yongxinzhicheng". The index holds only short words joined to their neighbour.
    const together = q.tokens.flatMap((t, i) => {
      if (t.length < 8 || unitId.has(q.keys[i]!)) return [];
      const ids: number[] = [];
      for (let at = 3; at <= t.length - 3; at++) {
        const a = unitId.get(tokenKey(t.slice(0, at))), b = unitId.get(tokenKey(t.slice(at)));
        if (a === undefined || b === undefined) continue;
        const other = new Set(postings[b]!);
        for (const id of postings[a]!) if (other.has(id) && !ids.includes(id)) ids.push(id);
        if (ids.length > 50) break;
      }
      return ids.length ? [{ w: q.weights[i]!, ids }] : [];
    });
    const touched: number[] = [];
    units.forEach((unit, i) => {
      for (const [u, sim] of [...unit.hits].sort((a, b) => b[1] - a[1])) {
        for (const id of postings[u]!) {
          if (mark[id] === i + 1) continue;
          if (mark[id] === 0) touched.push(id);
          mark[id] = i + 1;
          sum[id]! += sim * unit.w;
        }
      }
    });
    together.forEach(({ w, ids }, i) => {
      for (const id of ids) {
        if (mark[id] === 0) touched.push(id);
        mark[id] = units.length + i + 1;
        sum[id]! += w;
      }
    });
    // Names that differ only in their spaces.
    const twins = same.get(q.folded) ?? [];
    const spaced = [...(byJoined.get(q.joined) ?? []), ...(typeof twins === "number" ? [twins] : twins)];
    if (spaced.length) {
      for (const id of spaced) {
        if (mark[id] === 0) touched.push(id);
        mark[id] = -1;
        sum[id] = q.total || 1;
      }
    }
    const mine = q.total || 1;
    const ranked = touched.map((id) => {
      const s = Math.min(sum[id]!, mine);
      const other = Math.min(1, s / totals[id]!);
      // The same words come first: hundreds of names can share them with other words added.
      return { id, rank: (mark[id] === -1 ? 9 : 0) + s / mine + (2 * s) / (mine + totals[id]!), most: Math.max(s / mine, other), least: Math.min(s / mine, other) };
      // Less overlap than this cannot reach a score worth showing.
    }).filter((r) => (r.most >= 0.5 && r.least >= 0.25) || mark[r.id] === -1);
    for (const id of touched) { sum[id] = 0; mark[id] = 0; }
    ranked.sort((a, b) => b.rank - a.rank || a.id - b.id);

    const hits: Hit[] = [];
    ranked.slice(0, words > 8 ? COMPARED / 2 : COMPARED).forEach(({ id }, place) => {
      const b = prepare(id);
      const c = compareNames(q, b, weight);
      if (q.folded === b.folded && !c.exact) {
        hits.push({ id, score: 1, exact: true, reasons: ["Same name"] });
        return;
      }
      let hit: Hit = { id, score: c.score, exact: c.exact, reasons: c.reasons, held: c.held === true };
      // compareNames wants short words to agree exactly, and compares sounds. A slip of one letter still deserves a look.
      // In Arabic script every written letter counts, so one that differs makes another word.
      if (c.score < POSSIBLE && place < 100 && !q.unvowelled) {
        const swaps: string[] = [];
        const tokens = q.tokens.map((t, i) => {
          const k = q.keys[i]!;
          if (t.length < 4 || b.keys.includes(k)) return t;
          const j = b.tokens.findIndex((o, x) => t.length >= 5 && o.length >= 5
            ? distance(t, o, 1) === 1
            : Math.min(k.length, b.keys[x]!.length) === 4 && b.keys[x]![0] === k[0] && distance(k, b.keys[x]!, 1) === 1);
          // One respelled word next to "trading" or nothing must be long to say anything.
          if (j < 0 || (t.length < 7 && q.tokens.every((_, x) => x === i || q.weights[x]! <= GENERIC_WEIGHT))) return t;
          swaps.push(`"${t}" and "${b.tokens[j]}" ${SMALL_CHANGE}`);
          return b.tokens[j]!;
        });
        if (swaps.length && (swaps.length < words || words === 1)) {
          const again = compareNames(tokens.join(" "), b, weight);
          const score = Math.min(again.score * 0.88, HELD);
          if (score > c.score) hit = { id, score, exact: false, reasons: [...swaps, ...again.reasons.filter((r) => !/^Same (?:name|words)/.test(r))] };
        }
      }
      if (hit.score >= (words === 1 || telling === 1 ? 0.3 : q.unvowelled ? 0.55 : 0.6) || (words === 2 && b.keys[0] === q.keys[0] && b.keys.at(-1) === q.keys[1])) hits.push(hit);
    });
    return hits.sort((a, b) => b.score - a.score || a.id - b.id);
  }

  /** Runs of words in a text that are listed names and say more than ordinary words do, longest first. */
  function listedInside(text: string): string[] {
    const words = text.split(/\s+/).slice(0, MAX_TEXT_WORDS);
    const used = new Set<number>();
    const out: string[] = [];
    for (let size = Math.min(words.length, 8); size >= 1; size--) {
      for (let i = 0; i + size <= words.length; i++) {
        if (words.slice(i, i + size).some((_, x) => used.has(i + x))) continue;
        const span = tidy(words.slice(i, i + size).join(" ").replace(/^["'“‘«({[]+|["'”’»)}\]?!.,;:]+$/g, "").replace(/['’]s$/, ""));
        // A sentence does not end inside a name.
        if (/[;?!]\s|\p{L}{4,}\.\s/u.test(span)) continue;
        const n = normalizeName(span);
        if (!same.has(n.folded)) continue;
        if (!n.tokens.some((t) => weight(t) > COMMON_WEIGHT && (n.tokens.length > 1 || (t.length >= 5 && /^\p{Lu}/u.test(span))))) continue;
        out.push(span);
        for (let x = i; x < i + size; x++) used.add(x);
      }
    }
    return out;
  }

  /**
   * Runs of words in a text that are much like a listed name of two or more words, best first. One pass over the text,
   * so that a long one costs no more than a long name.
   */
  function likeInside(words: string[]): string[] {
    const uses = new Map<string, number>();
    const tokens = words.slice(0, MAX_TEXT_WORDS).flatMap((w, at) => foldName(w).split(" ").filter(Boolean).map((t) => {
      const n = (uses.get(t) ?? 0) + 1;
      uses.set(t, n);
      // A word that comes back again and again, and a flood of words, cost time and name nobody.
      return { t, at, w: n > 2 || uses.size > 2 * MAX_WORDS ? 0 : weight(t) };
    }));
    const met = new Map<number, { from: number; last: number; sum: number; n: number; telling: boolean }>();
    const runs: { from: number; to: number; share: number }[] = [];
    const close = (id: number, m: { from: number; last: number; sum: number; n: number; telling: boolean }): void => {
      const share = m.sum / totals[id]!;
      if (m.n >= 2 && m.telling && share >= 0.6) runs.push({ from: tokens[m.from]!.at, to: tokens[m.last]!.at, share });
    };
    tokens.forEach(({ t, w }, i) => {
      if (w <= GENERIC_WEIGHT) return;
      const own = new Map<number, number>();
      for (const [u, sim] of likeWord(t, tokenKey(t), w)) if (sim === 1 || postings[u]!.length < 300) for (const id of postings[u]!) if (sim > (own.get(id) ?? 0)) own.set(id, sim);
      for (const [id, sim] of own) {
        const m = met.get(id);
        if (m && i - m.last <= 2) { m.last = i; m.sum += sim * w; m.n++; m.telling ||= w > COMMON_WEIGHT; continue; }
        if (m) close(id, m);
        met.set(id, { from: i, last: i, sum: sim * w, n: 1, telling: w > COMMON_WEIGHT });
      }
    });
    for (const [id, m] of met) close(id, m);
    runs.sort((a, b) => b.share - a.share || (b.to - b.from) - (a.to - a.from));
    return [...new Set(runs.slice(0, 200).map((r) => tidy(words.slice(r.from, r.to + 1).join(" "))))].slice(0, 6);
  }

  return { search, weight, listedInside, likeInside, isListed: (name: string): boolean => same.has(normalizeName(name).folded) };
}

// --------------------------------------------------------------- screening

interface Candidate {
  entry: ListEntry;
  matchedName: string;
  score: number;
  /** Highest score the rules allow. */
  cap: number;
  exact: boolean;
  /** The name was close, but a given detail speaks against it. */
  contradicted: boolean;
  /** Found through a name from known.ts, which is not on the list. */
  known?: boolean;
  /** The way the names agree allows no match without another detail. */
  held: boolean;
  reasons: string[];
}
/** What one name found. */
interface Look {
  q: Parsed;
  words: NormalizedName;
  all: Candidate[];
  /** Worth showing, best first. */
  found: Candidate[];
  score: number;
  verdict: Verdict;
}
interface Part {
  name: string;
  /** Cut at a comma or "and", which a single name can hold as well. */
  loose: boolean;
  mark: string;
}
interface Reading {
  /** The words to compare, when they are not those of the name itself. */
  as?: string | NormalizedName;
  /** Holds every hit at "possible", with this reason. */
  held?: string;
  /** Initials of a person, in the order given; then only persons are looked at. */
  initials?: string[];
}

/** One name or number of the query with its own answer. */
interface Item {
  answer: SanctionsAnswer;
  /** The answer in one sentence, for a query with several names. */
  line: string;
  screened: boolean;
  /** Reads as a company, so that ownership matters. */
  company?: boolean;
  /** What a "none" has to mention all the same. */
  aside?: string[];
}

/** Turkish firms write what they do as a part of their legal form: "San. ve Tic. Ltd. Şti." */
const TRADE_FORM = new Set(["san", "sanayi", "sanayii", "tic", "ticaret"]);

const OTHER_BIRTH = "Birth year differs";
const round = (x: number): number => Math.round(x * 1000) / 1000;
/** Text of the caller or of a list inside our sentence: short, and unable to end the quotation. */
const quoted = (s: string): string => `"${(s.length > 90 ? `${s.slice(0, 88).trimEnd()}…` : s).replace(/["“”]/g, "'")}"`;
/** The reasons that decide, within the length of a sentence or two; `matches` has them all. */
function brief(reasons: string[]): string {
  const weighty = (r: string): boolean => / differs: |agree|weak alias|not enough|common words|widely|one more word|more words|only a part|company form|points to|patronymic|second surname|ordinary words|second reading/i.test(r);
  const kept: string[] = [];
  let length = 0;
  const rest = reasons.slice(1).filter((r) => !r.startsWith("In only one") && !r.startsWith("Type agrees"));
  for (const r of [...reasons.slice(0, 1), ...rest.filter(weighty), ...rest.filter((r) => !weighty(r))]) {
    if (kept.length && length + r.length > 170) continue;
    kept.push(r);
    length += r.length;
  }
  return kept.join("; ");
}
const KIND_NAME: Record<EntryType, string> = { person: "person", entity: "company or organisation", vessel: "vessel", aircraft: "aircraft", other: "entry" };
const and = (l: string[]): string => (l.length < 2 ? l.join("") : `${l.slice(0, -1).join(", ")} and ${l.at(-1)}`);

export function createScreener(bundle: ListBundle, now: () => Date = () => new Date()): (q: SanctionsQuery) => SanctionsAnswer {
  const { lists, entries } = bundle;
  const metaOf = new Map(lists.map((l) => [l.id, l]));
  // One spelling can belong to many entries; it is indexed once.
  const refs = new Map<string, { entry: number; weak: boolean; known?: boolean }[]>();
  /** Entries of organisations, by the name that the table of known names refers to. */
  const organisations = new Map<string, Set<number>>();
  const wallets = new Map<string, ListEntry[]>();
  const imos = new Map<string, ListEntry[]>();
  /** Companies with a name of one word, legal form aside, by that word. */
  const oneWord = new Map<string, ListEntry[]>();
  entries.forEach((e, entry) => {
    const own = new Map<string, boolean>([[e.name, false]]);
    for (const n of e.imo ?? []) imos.set(n, [...(imos.get(n) ?? []), e]);
    for (const a of e.aliases) {
      if (isWallet(a.name)) {
        const k = walletKey(a.name);
        wallets.set(k, [...(wallets.get(k) ?? []), e]);
      } else own.set(a.name, a.quality === "weak" && (own.get(a.name) ?? true));
    }
    for (const [name, weak] of own) {
      if (e.type === "entity" && !weak && name.split(/\s+/).length <= 5) {
        const [word, more] = normalizeName(name).tokens;
        if (word && !more && !oneWord.get(word)?.includes(e)) oneWord.set(word, [...(oneWord.get(word) ?? []), e]);
      }
      const r = refs.get(name);
      if (r) r.push({ entry, weak }); else refs.set(name, [{ entry, weak }]);
      if (e.type === "entity" && !weak) {
        const key = foldName(name);
        organisations.set(key, (organisations.get(key) ?? new Set()).add(entry));
      }
    }
  });
  for (const { listed, names } of KNOWN_ORGANISATIONS) {
    const found = new Set(listed.flatMap((n) => [...organisations.get(foldName(n)) ?? []]));
    // An alias that the list does give comes first, and is not held.
    for (const name of names) for (const entry of found) {
      const r = refs.get(name);
      if (!r) refs.set(name, [{ entry, weak: false, known: true }]);
      else if (!r.some((x) => x.entry === entry)) r.push({ entry, weak: false, known: true });
    }
  }
  const texts = [...refs.keys()];
  const index = buildIndex(texts);

  const listNames = lists.map((l) => `${l.name} (data of ${l.data_date})`);
  const checked = `Lists checked: ${lists.map((l) => `${BRIEF[l.id]} (${l.data_date})`).join(", ")}.`;
  const listSources = (): Source[] => lists.map((l) => ({ name: l.name, url: l.page, data_date: l.data_date, retrieved_at: l.retrieved_at }));

  function onlyPatronymicMissing(asked: string[], listed: string): boolean {
    const own = asked.map(tokenKey);
    const rest = normalizeName(listed).tokens.filter((t) => !own.includes(tokenKey(t)));
    return own.length >= 2 && rest.length === 1 && normalizeName(listed).tokens.length === own.length + 1 &&
      /(?:[eoy]v|[iy]l)(?:y?i?ch|it?ch|itj|ic|yc|i?t?ch|na)$/.test(rest[0]!);
  }

  /**
   * Words of a listed person's name that the shorter name asked about leaves out, or null when it is not a short form.
   * The first name and the surname must be there: where the list writes it in capitals, its first word, otherwise the last word.
   */
  function leftOut(asked: string[], listed: string, unvowelled: boolean): string[] | null {
    const all = normalizeName(listed).tokens;
    const keys = all.map(tokenKey);
    // Arabic script gives consonants only, so its words are taken for the listed ones that have the same.
    const own = [...new Set(asked.map((t) => {
      const k = tokenKey(t);
      return !unvowelled || keys.includes(k) ? k : keys[all.findIndex((l) => skeleton(l).length > 1 && skeleton(l) === skeleton(t))] ?? k;
    }))];
    if (own.length < 2 || all.length <= own.length || !own.every((k) => keys.includes(k))) return null;
    const capitals = /\p{Ll}/u.test(listed) ? listed.match(/(?<![\p{L}\p{N}])\p{Lu}[\p{Lu}'’-]+(?![\p{L}\p{N}])/gu) : null;
    const surname = capitals ? normalizeName(capitals[0]!).tokens.map(tokenKey) : keys.slice(-1);
    const given = keys.find((_, i) => index.weight(all[i]!) > GENERIC_WEIGHT);
    if (!surname.every((k) => own.includes(k)) || !given || !own.includes(given)) return null;
    return all.filter((_, i) => !own.includes(keys[i]!) && index.weight(all[i]!) > GENERIC_WEIGHT);
  }

  /** One order of fields for every answer, with the result in front. */
  function answer(q: Parsed | null, a: { name: string; verdict: Verdict; score: number; summary: string; results?: NameResult[]; matches?: SanctionsMatch[]; aside?: string[] }): SanctionsAnswer {
    const old = staleLists(lists, now());
    const notes = q?.notes ?? [];
    const warnings: Warning[] = notes.map((message) => ({ param: message.startsWith("The countr") ? "country" : message.startsWith("The birth year") ? "birth_year" : "name", message }));
    for (const message of new Set(a.aside)) warnings.push({ param: "name", message });
    const late = old.length ? `Our copies date from ${lists.map((l) => l.retrieved_at).sort()[0]!.slice(0, 10)}, so later changes to the ${and(old.map((l) => BRIEF[l.id]))} can be missing.` : "";
    if (late) warnings.push({ param: "lists", message: late });
    return {
      name: a.name, verdict: a.verdict, matched: { match: true, possible: null, none: false }[a.verdict], match_score: a.score,
      summary: [a.summary, ...notes, late].filter(Boolean).join(" "),
      ...(a.results ? { results: a.results } : {}),
      matches: a.matches ?? [], lists: listNames, stale: old.length > 0, warnings, notice: NOTICE, sources: listSources(),
    };
  }

  /** The name was not screened, so the answer must not look like "none found". */
  function notCovered(q: Parsed, name: string, why: string): Item {
    const own: Parsed = { ...q, notes: q.notes.filter((n) => n !== why) };
    return {
      line: `${quoted(name)}: not screened. ${why}`, screened: false,
      answer: answer(own, { name, verdict: "possible", score: 0, summary: `Not screened, so undecided: ${why} This is not a "none found" result. ${checked}` }),
    };
  }

  function weighEvidence(c: Candidate, q: Parsed, asWords: NormalizedName): void {
    const { entry: e, reasons } = c;
    // "Iyad ag Ghali": what looks like a legal form can be a word of the listed name.
    const legalForms = e.type === "person" ? asWords.legalForms.filter((f) => !foldName(c.matchedName).split(" ").includes(f)) : asWords.legalForms;
    let agrees = 0, differs = 0;
    const hold = (reason: string): void => {
      c.cap = Math.min(c.cap, HELD);
      reasons.push(reason);
    };
    const listed = normalizeName(c.matchedName);
    // "al-Zawahiri" and "Bin Laden" are one name each, and "Sheikh" is none.
    // A single letter is an initial here.
    const core = asWords.tokens.filter((t) => t.length === 1 || (!isParticle(t) && !isTitle(t)));
    const asked = core.length ? core : asWords.tokens;
    const missing = e.type === "person" && !c.exact && asked.some((t) => index.weight(t) > COMMON_WEIGHT) ? leftOut(asked, c.matchedName, /\p{Script=Arabic}/u.test(asWords.original)) : null;
    // How common the missing word is says nothing about which bearer of the short name is meant.
    const patronymic = e.type === "person" && !c.exact && onlyPatronymicMissing(asked, c.matchedName);
    const short = missing !== null && missing.length > 0 && missing.length <= 2 && !patronymic;
    if (patronymic) {
      c.score = Math.max(c.score, PATRONYMIC);
      reasons.push(NO_PATRONYMIC);
    } else if (short && missing.length === 1) c.score = reasons.some((r) => r.startsWith("Agree in consonants only")) ? 0.74 : SHORT_FORM;
    if (e.type === "person" && asked.length === 1 && index.weight(asked[0]!) > COMMON_WEIGHT &&
      normalizeName(c.matchedName).tokens.some((t) => tokenKey(t) === tokenKey(asked[0]!))) {
      c.score = Math.max(c.score, 0.74); // a rare surname alone: worth a look, never more
    }
    const close = c.score >= 0.8;
    const approximate = e.birth_approx === true;
    if (q.birthYear !== null) {
      if (e.type !== "person") {
        reasons.push(`Birth year ${q.birthYear} was given, but the entry is not a person`);
        if (!q.type || q.type === "person") {
          c.score *= 0.9;
          c.cap = Math.min(c.cap, HELD);
        }
      }
      else if (!e.birth_years.length) reasons.push("The entry gives no birth year to compare");
      else {
        const best = e.birth_years.reduce((a, b) => (Math.abs(b - q.birthYear!) < Math.abs(a - q.birthYear!) ? b : a));
        const off = Math.abs(best - q.birthYear);
        if (approximate && off > 1 && off <= APPROXIMATE_YEARS) {
          agrees++;
          c.score += 0.02;
          reasons.push(`Birth year ${q.birthYear} agrees with an approximate date: about ${best}`);
        } else if (off <= 1) {
          agrees++;
          c.score += 0.05;
          reasons.push(off === 0 ? `Birth year ${best} agrees` : `Birth year ${best} is within one year of ${q.birthYear}`);
        } else {
          differs++;
          c.score *= 0.8;
          c.cap = Math.min(c.cap, HELD);
          reasons.push(`${OTHER_BIRTH}: ${q.birthYear} asked, ${and(e.birth_years.map(String))} listed${approximate ? " as approximate" : ""}`);
        }
      }
    }
    if (q.country) {
      if (!e.countries.length) reasons.push("The entry gives no country to compare");
      else if (e.countries.includes(q.country)) {
        agrees++;
        c.score += 0.03;
        reasons.push(`Country agrees: ${countryName(q.country)}`);
      } else {
        // People and companies have ties to more countries than a list records, so a rare full name still counts.
        const rare = c.exact && normalizeName(c.matchedName).tokens.filter((t) => index.weight(t) > COMMON_WEIGHT).length >= 3;
        differs++;
        c.score *= 0.93;
        if (!rare && !agrees) c.cap = Math.min(c.cap, HELD);
        reasons.push(`Country differs: ${countryName(q.country)} asked, ${and(e.countries.slice(0, 4).map(countryName))} listed`);
      }
    }
    if (q.type && q.type !== "other" && e.type !== "other") {
      if (q.type === e.type) reasons.push(`Type agrees: ${KIND_NAME[e.type]}`);
      else {
        differs++;
        c.score *= 0.78;
        c.cap = Math.min(c.cap, HELD);
        reasons.push(`Type differs: ${KIND_NAME[q.type]} asked, ${KIND_NAME[e.type]} listed`);
      }
    } else if (!q.type && legalForms.length && e.type === "person") {
      c.score *= 0.78;
      c.cap = Math.min(c.cap, HELD);
      reasons.push(`The name asked about has a company form (${legalForms.join(", ")}), but the entry is a person`);
    }

    const words = asked;
    const common = words.every((t) => index.weight(t) <= COMMON_WEIGHT);
    const respelled = reasons.some((r) => r.endsWith(SMALL_CHANGE));
    if (short) {
      if (agrees && !differs) {
        c.score = Math.max(c.score, PATRONYMIC);
        reasons.push("First name and surname agree, and so does another detail");
      } else if (!differs && missing.length === 1 && c.score >= SHORT_FORM && rarePair(asked, c.matchedName, missing[0]!)) {
        c.score = Math.max(c.score, PATRONYMIC);
        reasons.push("Only the second surname is missing, which is often left out, and the rest of the name is rare");
      } else hold(`The listed name has ${missing.length > 1 ? "more words" : "one more word"}, and no other detail supports it`);
    }
    if (e.type !== "person" && !agrees) {
      const group = asked.filter((t) => COMPANY_WORDS.has(tokenKey(t)) && !listed.tokens.some((l) => tokenKey(l) === tokenKey(t)));
      const forms = legalForms.filter((f) => !listed.legalForms.includes(f));
      const trade = asked.find((t) => index.weight(t) <= GENERIC_WEIGHT && index.weight(t) >= 0.1 && !listed.tokens.some((l) => tokenKey(l) === tokenKey(t)));
      if ((e.type === "vessel" || e.type === "aircraft") && !q.type && (group.length || forms.length || (trade && /\p{L}{3}/u.test(trade)))) {
        // "Nova Foods Ltd" shares one word with the ship NOVA and says that it is something else.
        if (!c.exact) c.score *= 0.85;
        hold(`"${group[0] ?? forms[0] ?? trade}" points to a company, but the entry is ${e.type === "vessel" ? "a vessel" : "an aircraft"}`);
      } else if (forms.length === legalForms.length && forms.length) {
        const telling = asked.filter((t) => index.weight(t) > COMMON_WEIGHT).length;
        if (!c.exact && telling <= 1) hold("Only one telling word agrees, the legal form does not, and no other detail supports it");
        else if (c.exact && q.country) hold(`The listed name has no "${forms[0]}", and the country asked for is not confirmed`);
      }
    }
    if (words.length === 1 && !c.exact && respelled && !listed.tokens.some((t) => distance(t, words[0]!, 1) <= 1)) c.score = Math.min(c.score, 0.74);
    // An initial tells people apart a little ("J. Smith"), companies not at all.
    if (e.type !== "person" && reasons.some((r) => r.endsWith("agree only as an initial"))) c.score *= 0.8;
    if (!c.exact && words.length === 1 && e.type === "person") {
      c.cap = Math.min(c.cap, HELD);
      // "Mr Hajji Nasir" and a man listed as "Hajji Nasir" have the same one name.
      if (common && listed.tokens.filter((t) => !isParticle(t) && !isTitle(t)).length > 1) c.score *= 0.8;
      reasons.push("A single name is not enough to match a person");
    } else if (!c.exact && !agrees && common) {
      c.cap = Math.min(c.cap, HELD);
      // Two common names that differ by a letter are mostly two different names.
      if (respelled || words.length === 1) c.score *= 0.75;
      reasons.push("The name is made of common words and no other detail supports it");
    } else if (e.type === "person" && !agrees && respelled && words.length === 2 && words.some((t) => index.weight(t) <= COMMON_WEIGHT)) {
      c.cap = Math.min(c.cap, HELD);
      reasons.push("The only distinctive word is spelled differently and no other detail supports it");
    } else if (c.exact && !agrees && common && e.type === "person") {
      reasons.push("The name is widely borne, so check the other details with care");
    }
    if (c.exact && !agrees && e.type === "person" && c.matchedName !== e.name) {
      // The EU file does not mark weak aliases, so a nickname such as "Leo" or "So" stands there as a full name.
      if (words.length === 1) {
        c.cap = Math.min(c.cap, HELD);
        reasons.push("The matching name is a single-word alias of a person, which alone is not enough");
      } else if (common && reasons.includes(OTHER_ORDER)) {
        c.cap = Math.min(c.cap, HELD);
        reasons.push("The name is made of common words in another order and no other detail supports it");
      }
    }
    // "Omar Al Shammari" shares only its surname with a man who is also called just "AL-SHAMMARI".
    if (e.type === "person" && !c.exact && !agrees && c.matchedName !== e.name && asked.length > 1 &&
      listed.tokens.filter((t) => !isParticle(t) && !isTitle(t)).length === 1) {
      c.score *= 0.8;
      reasons.push("The matching name is a single-word alias of a person, and the name asked about has more words");
    }
    if (c.held && !agrees) c.cap = Math.min(c.cap, HELD);
    if (e.type === "person" && otherFather(asWords, e)) {
      c.cap = Math.min(c.cap, HELD);
      if (!reasons.some((r) => /patronymic/i.test(r) && r !== NO_PATRONYMIC)) reasons.push("The patronymic differs from the listed one, which points to another person");
    }
    // "Jose Perez" for Jose Julian JIMENEZ PEREZ: however common, people write a name with its first and last word.
    if (e.type === "person" && c.score < POSSIBLE && !reasons.some((r) => r.startsWith(OTHER_BIRTH)) && firstAndLast(asked, listed)) {
      c.score = POSSIBLE;
      reasons.push("First name and surname agree, and the listed name has more words between them");
    }
    // "Olivia Smith" is not the ship OLIVIA.
    if ((e.type === "vessel" || e.type === "aircraft") && !q.type && !c.exact && listed.tokens.length === 1 && asked.length > 1 &&
      asked.filter((t) => index.weight(t) > GENERIC_WEIGHT && /^\p{L}{3,}$/u.test(t)).length > 1) c.score *= 0.9;
    // The very name is on the list: contradictions make it doubtful, not absent.
    if (c.exact) c.score = Math.max(c.score, POSSIBLE);
    c.contradicted = close && differs > 0;
    c.score = round(Math.min(c.score, c.cap, c.exact ? 1 : 0.99));
  }

  /** The alias that fits best may leave the patronymic out, so all full names of the entry are asked. One that agrees settles it. */
  function otherFather(asked: NormalizedName, e: ListEntry): boolean {
    const own = patronymicOf(asked);
    if (own === null) return false;
    const names = [e.name, ...e.aliases.filter((a) => a.quality === "strong").map((a) => a.name)].map((n) => normalizeName(n)).filter((n) => patronymicOf(n) !== null);
    return names.length > 0 && names.every((n) => patronymicsDiffer(asked, n));
  }

  /** The name asked about is the first and the last word of a longer listed name. */
  function firstAndLast(asked: string[], listed: NormalizedName): boolean {
    const all = listed.tokens.filter((t) => !isParticle(t) && !isTitle(t));
    return asked.length === 2 && all.length > 2 && asked.every((t) => t.length > 1) &&
      tokenKey(asked[0]!) === tokenKey(all[0]!) && tokenKey(asked[1]!) === tokenKey(all.at(-1)!);
  }

  /** "Nicolas Maduro" for "Nicolas MADURO MOROS": the surname in capitals goes on with the missing word, and few people have the rest. */
  function rarePair(asked: string[], listed: string, missing: string): boolean {
    const surnames = /\p{Ll}/u.test(listed) ? normalizeName((/(?<!\S)\p{Lu}[\p{Lu}'’-]+(?:\s+\p{Lu}[\p{Lu}'’-]+)+$/u.exec(listed) ?? [""])[0]!).tokens : [];
    // The surname has to be rare: "Pedro Sanchez" is borne by thousands whom no list names.
    return surnames.length >= 2 && surnames.at(-1) === missing && asked.every((t) => index.weight(t) > COMMON_WEIGHT) &&
      asked.some((t) => surnames.includes(t) && index.weight(t) >= RARE_WEIGHT);
  }

  /** Names of an entry as sorted sound keys, its main name first. */
  const nameKeys = new Map<ListEntry, Set<string>>();
  const keysOf = (e: ListEntry): Set<string> => {
    let keys = nameKeys.get(e);
    if (!keys) {
      keys = new Set();
      for (const n of [e.name, ...e.aliases.filter((a) => a.quality === "strong").map((a) => a.name)]) {
        const t = normalizeName(n).tokens;
        if (t.length >= 2 || e.type !== "person") keys.add(t.map(tokenKey).sort().join(" "));
      }
      if (nameKeys.size > 2000) nameKeys.clear();
      nameKeys.set(e, keys);
    }
    return keys;
  };
  /**
   * How well two entries on different lists agree on being one subject; 0 for not at all.
   * One shared alias is not enough: unrelated groups use the same alias.
   */
  function kinship(a: ListEntry, b: ListEntry): number {
    const k = sharedNames(a, b);
    if (!k) return 0;
    // Melli Bank plc and Bank Melli are two banks: word order, form and country tell which entries belong together.
    const inOrder = (x: ListEntry, y: ListEntry): boolean => {
      const n = normalizeName(x.name).tokens.map(tokenKey).join(" ");
      return [y.name, ...y.aliases.map((l) => l.name)].some((l) => normalizeName(l).tokens.map(tokenKey).join(" ") === n);
    };
    const [ca, cb] = [a.countries, b.countries];
    const place = !ca.length || !cb.length ? 0 : ca[0] === cb[0] ? 60 : ca.some((c) => cb.includes(c)) ? 0 : -80;
    const all = k + 50 * Number(inOrder(a, b)) + 50 * Number(inOrder(b, a)) + place;
    return Math.max(1, place < 0 ? all / 4 : all);
  }
  function sharedNames(a: ListEntry, b: ListEntry): number {
    if (a.list === b.list || a.type !== b.type) return 0;
    if (a.birth_years.length && b.birth_years.length && !a.birth_years.some((x) => b.birth_years.some((y) => Math.abs(x - y) <= 1))) return 0;
    const ka = keysOf(a), kb = keysOf(b);
    const shared = [...ka].filter((k) => kb.has(k)).length;
    const main = Number(kb.has([...ka][0] ?? "-")) + Number(ka.has([...kb][0] ?? "-"));
    return main || shared >= 2 ? 100 * main + shared : 0;
  }

  const listOrder = new Map(lists.map((l, i) => [l.id, i]));

  function look(q: Parsed, reading: Reading = {}): Look {
    const as = reading.as ?? q.name;
    const words = typeof as === "string" ? normalizeName(as) : as;
    // The best name of each entry.
    const byEntry = new Map<number, Candidate>();
    for (const hit of words.tokens.length ? index.search(words) : []) {
      for (const { entry, weak, known } of refs.get(texts[hit.id]!)!) {
        // Only the whole name counts here: a shared word of a translation says nothing.
        if (known && hit.score < MATCH) continue;
        if (reading.initials && (entries[entry]!.type !== "person" || !initialsFit(reading.initials, words.tokens, texts[hit.id]!))) continue;
        const c: Candidate = {
          entry: entries[entry]!, matchedName: texts[hit.id]!, score: hit.score, cap: weak ? HELD - 0.04 : 1,
          exact: hit.exact && !weak, contradicted: false, held: hit.held === true, reasons: [...hit.reasons],
        };
        if (known) {
          c.cap = HELD;
          c.exact = false;
          c.known = true;
          c.reasons = [`${quoted(c.matchedName)} is a known name of this organisation in another language, which the list does not give`];
        }
        if (weak) c.reasons.push("The matching name is a weak alias on the list, which alone is never a match");
        const old = byEntry.get(entry);
        if (!old || Math.min(c.score, c.cap) > Math.min(old.score, old.cap)) byEntry.set(entry, c);
      }
    }
    for (const c of byEntry.values()) {
      if (reading.held) {
        c.cap = Math.min(c.cap, HELD);
        c.exact = false;
        c.reasons.unshift(reading.held);
      }
      const { score, cap } = c, plain = [...c.reasons];
      weighEvidence(c, q, words);
      // Lists give one or two countries and often a rough birth year, so a differing detail makes a hit doubtful and never removes it.
      if (c.score < POSSIBLE && (q.country || q.birthYear !== null || q.type)) {
        const bare = { ...c, score, cap, reasons: [...plain] };
        weighEvidence(bare, { ...q, country: null, birthYear: null, type: null }, words);
        // A namesake born in another year is another person, as long as the name alone settles nothing. The answer still names the entry.
        const born = c.reasons.some((r) => r.startsWith(OTHER_BIRTH));
        if (bare.score >= MATCH || (bare.score >= POSSIBLE && !born)) c.score = POSSIBLE;
        else if (bare.score >= POSSIBLE) c.contradicted = true;
      }
      // The answer must not say that the list gives the translation.
      if (c.known) c.matchedName = c.entry.name;
    }
    const all = [...byEntry.values()];
    const inOrder = (c: Candidate): number => Number(!c.reasons.includes(OTHER_ORDER));
    const near = (c: Candidate): number => (q.country && c.entry.countries.includes(q.country) ? c.entry.countries.indexOf(q.country) : 99);
    const found = all.filter((c) => c.score >= POSSIBLE)
      .sort((a, b) => b.score - a.score || inOrder(b) - inOrder(a) || near(a) - near(b) || Number(b.matchedName === b.entry.name) - Number(a.matchedName === a.entry.name) ||
        listOrder.get(a.entry.list)! - listOrder.get(b.entry.list)! || a.entry.id.localeCompare(b.entry.id));
    const score = found[0]?.score ?? 0;
    return { q, words, all, found, score, verdict: !found.length ? "none" : score >= MATCH ? "match" : "possible" };
  }

  /** The better of two readings; the first on a tie. */
  const better = (a: Look, b: Look): Look => (b.score > a.score ? b : a);

  /** "Putin V.V.": legal forms look the same, so the letters are read as initials of a person as well. */
  function initialsOf(name: string): NormalizedName | null {
    const m = /^(?:(.*\S)[\s,]+)?(\p{L}\.\s?\p{L}\.?|\p{Lu}{2})(?:[\s,]+(\S.*))?$/u.exec(name);
    const rest = m && tidy(`${m[1] ?? ""} ${m[3] ?? ""}`);
    if (!m || !rest) return null;
    const letters = m[2]!.replace(/[^\p{L}]/gu, "");
    const own = foldName(rest).split(" ");
    if (own.length > 2 || own.some((t) => t.length < 3)) return null;
    // Without dots, "Nova AG" is a company.
    if (!m[2]!.includes(".") && (own.length > 1 || normalizeName(name).legalForms.length || !/\p{Ll}/u.test(rest))) return null;
    const tokens = [...own, ...[...letters].map((c) => foldName(c)[0]!)];
    return { original: name, folded: tokens.join(" "), tokens, legalForms: [] };
  }

  /** "Miller S.P." is not Sarah Ann Miller: every initial needs its word, as far as the list gives that many. */
  function initialsFit(initials: string[], asked: string[], listed: string): boolean {
    const rest = normalizeName(listed).tokens.filter((t) => !asked.some((a) => a.length > 1 && tokenKey(a) === tokenKey(t)));
    return rest.length > 0 && initials.slice(0, rest.length).every((c) => rest.some((t) => t[0] === c));
  }

  /** One name with its other readings. */
  function lookWell(q: Parsed): Look {
    let best = seen.get(q.name);
    // The same text is read in several ways, which often lead to the same name.
    if (best) return { ...best, q };
    best = lookAnew(q);
    seen.set(q.name, best);
    return best;
  }
  /** Names looked up for the query at hand. */
  let seen = new Map<string, Look>();
  function lookAnew(q: Parsed): Look {
    let best = look(q);
    if (best.verdict === "match") return best;
    // "Mr" is never on a list, but "Hajji" can be, so one title at a time goes.
    const titled = /^(\p{L}+)\.?\s+(\S.*)$/u.exec(q.name);
    if (titled && isTitle(foldName(titled[1]!)) && normalizeName(titled[2]!).tokens.some((t) => !isTitle(t) && !isParticle(t))) {
      best = better(best, look(q, { as: titled[2]! }));
      if (best.verdict === "match") return best;
    }
    // "M/V Vafa": the letters say that a ship is meant.
    const ship = /^(?:M[/.]?[VT]|[MSF]\/[VTSY]|M\.[VT]\.)\s+(\S.*)$/iu.exec(q.name);
    if (ship && (!q.type || q.type === "vessel")) {
      const l = look({ ...q, type: "vessel" }, { as: ship[1]! });
      const found = l.found.filter((c) => c.entry.type === "vessel");
      if (found.length) best = better(best, { ...l, q, found, score: found[0]!.score, verdict: found[0]!.score >= MATCH ? "match" : "possible" });
    }
    const initials = initialsOf(q.name);
    if (initials) best = better(best, look(q, { as: initials, initials: initials.tokens.filter((t) => t.length === 1) }));
    const sound = readBySound(q.name);
    if (sound) best = better(best, look(q, { as: sound, held: `Compared in a second reading, "${normalizeName(sound).folded}"` }));
    return best;
  }

  /** Splits a text that may hold several names. A part without a telling word belongs to its neighbour. */
  function splitNames(text: string): Part[] {
    const cells = text.split(/(\s*[;|]\s*|\s+\/\s+|\s*,\s*|\s+(?:and\/or|as well as|and|or|nor|und|oder|et|plus|versus|vs\.?|&|и|или|ve|veya)\s+)/iu);
    const out: Part[] = [];
    let join = "";
    for (let i = 0; i < cells.length; i += 2) {
      const mark = i ? cells[i - 1]! : "";
      const name = tidy(cells[i]!.replace(/^(?:and|or|&)\s+/i, ""));
      const last = out.at(-1);
      if (!name) { join = mark; continue; }
      const tells = (s: string): boolean => normalizeName(s).tokens.some((t) => index.weight(t) > GENERIC_WEIGHT && !/^\d+$/.test(t));
      const loose = !/[;|/]/.test(mark + join) && mark !== "";
      join = "";
      if (last && (!tells(name) || !tells(last.name))) last.name += `${mark}${name}`;
      else out.push({ name, loose, mark: mark.trim() });
    }
    if (out.length > 1) { out[0]!.loose = out[1]!.loose; out[0]!.mark = out[1]!.mark; }
    return out.filter((p, i) => out.findIndex((o) => o.name === p.name) === i);
  }

  /** Screens the parts one by one, or gives null when the text reads better as one name. */
  function lookAtParts(q: Parsed, whole: Look): Look[] | null {
    const parts = q.names.length > 1 ? q.names.map((name): Part => ({ name, loose: false, mark: "" })) : splitNames(q.name);
    if (parts.length < 2) return null;
    // "Smith, Victoria" is one person, not a ship.
    const onePerson = parts.length === 2 && parts.every((p) => {
      const n = normalizeName(p.name);
      return p.mark === "," && n.tokens.length === 1 && !n.legalForms.length;
    });
    const none = (l: Look): Look => ({ ...l, found: [], score: 0, verdict: "none" });
    const looks = parts.slice(0, MAX_NAMES).map(({ name, loose }) => {
      const own: Parsed = { ...q, name, notes: [], names: [] };
      const l = lookWell(own);
      const tokens = l.words.tokens;
      if (!loose || tokens.length > 1 || !l.found.length) return l;
      // One word between commas or "and" is mostly a piece of a longer name ("Rossi and Novak LLP"), so only a real match counts.
      if (l.verdict === "possible") {
        const note = "Single words in it are also names of listed persons; if several people are meant, ask for each by full name.";
        if (!q.notes.includes(note)) q.notes.push(note);
        return none(l);
      }
      const found = l.found.filter((c) => c.entry.type === "entity");
      const score = found[0]?.score ?? 0;
      if (score < MATCH) return none(l);
      return { ...l, found, score };
    });
    if (onePerson && looks.filter((l) => l.verdict === "match").length === 1) {
      const i = looks.findIndex((l) => l.verdict === "match");
      // Only a spelling of it is listed: far more likely the person.
      looks[i] = looks[i]!.found[0]!.exact ? look(looks[i]!.q, { held: "It is one of two words that may be surname and first name of one person" }) : none(looks[i]!);
    }
    if (parts.length > MAX_NAMES) q.skipped = parts.slice(MAX_NAMES).map((p) => p.name);
    if (q.names.length > 1 || !parts.every((p) => p.loose)) return looks;
    if (looks.some((l) => l.verdict === "match")) return looks;
    // "Rossi and Novak" can be one firm; full names on both sides are several people.
    return whole.verdict === "none" && (looks.some((l) => l.verdict !== "none") || looks.every((l) => l.words.tokens.length > 1 && !l.words.legalForms.length)) ? looks : null;
  }

  /** Capitalised words that may be a name in a text. */
  const runs = (text: string): string[] =>
    [...text.matchAll(/(?<![\p{L}\p{N}])\p{Lu}[\p{L}.'’-]+(?:\s+(?:(?:of|the|de|al|bin|el|van|von)\s+)?\p{Lu}[\p{L}.'’-]*){1,5}/gu)].map((m) => tidy(m[0])).slice(0, 4);

  /** True when a text around a name reads as a sentence or a record, and not as a longer name. */
  function isProse(text: string, name: string): boolean {
    const at = text.indexOf(name);
    if (at < 0) return true;
    const before = text.slice(0, at), after = text.slice(at + name.length);
    if (/[:=({"“\-–—.]\s*$/.test(before) || /^["”')}\]]*(?:[.:=(?!]|\s[-–—(]|["”]\s)/.test(after)) return true;
    const words = `${before} ${after}`.match(/(?<![\p{L}\p{N}])\p{Ll}{3,}(?![\p{L}\p{N}])/gu) ?? [];
    return /\p{Lu}/u.test(name) && words.some((w) => !/^(?:the|and|for|von|van|der|den|del|des|dos|bin|ibn|und)$/.test(w) && !isLegalFormOnly(w));
  }

  /** True when a capitalised word stands right beside the name: "Sirius Shipping". */
  function partOfLonger(text: string, name: string): boolean {
    const at = text.indexOf(name);
    return at >= 0 && (/\S\s+\p{Lu}[\p{L}\p{N}]*\s+$/u.test(text.slice(0, at)) || /^\s+\p{Lu}/u.test(text.slice(at + name.length)));
  }

  /** A listed name inside a longer text must not pass as "none found". */
  function lookInside(q: Parsed, text: string, question: boolean): Look[] {
    const spans = index.listedInside(text);
    const looks: Look[] = [];
    const add = (name: string, held: boolean, least: number): void => {
      const l = look({ ...q, name, notes: [], names: [] }, held ? { held: `The listed name is only a part of the text given` } : {});
      if (l.score >= least) looks.push(l);
    };
    for (const span of spans.slice(0, MAX_NAMES)) {
      const within = q.name.includes(span);
      const prose = isProse(within ? q.name : text, span);
      // "Sirius Group" is not "Sirius", but "Mahan Air W5" deserves a look.
      if (normalizeName(span).tokens.filter((t) => !isParticle(t) && !isTitle(t)).length < 2 && (!prose || partOfLonger(within ? q.name : text, span))) {
        // "Mr Smith of Rosneft" names the company he works for.
        if (belongsTo(text, span) && !parseCountry(span, true)) {
          const l = look({ ...q, name: span, notes: [], names: [] }, { held: "The listed name is only a part of the text given" });
          const found = l.found.filter((c) => c.entry.type === "entity" && c.score >= 0.8);
          if (found.length) looks.push({ ...l, found, score: found[0]!.score, verdict: "possible" });
        }
        continue;
      }
      add(span, !question || within, POSSIBLE);
    }
    if (!looks.length) {
      for (const run of runs(text)) if (run !== q.name && !spans.includes(run) && isProse(text, run) && !q.name.includes(run) !== !question) add(run, !question, question ? MATCH : 0.83);
    }
    return looks;
  }

  /** A listed name with only the kind of business, a legal form or a country added: "VTB Bankası", "Rosneft Türkiye". */
  function lookBeside(q: Parsed, name: string): Look | null {
    const held = "The text adds ordinary words to the listed name, so another party can be meant";
    let best: Look | null = null;
    const add = (text: string, single: boolean): void => {
      const l = look({ ...q, name: text }, { held });
      if (single) l.found = l.found.filter((c) => c.entry.type === "entity" && c.score >= 0.8);
      const score = l.found[0]?.score ?? 0;
      if (score >= POSSIBLE && score > (best?.score ?? 0)) best = { ...l, q: { ...q, name }, score, verdict: "possible" };
    };
    const translated = TRANSLATED.reduce((t, [re, to]) => t.replace(re, to), name);
    if (translated !== name) add(translated, false);
    let words = name.split(/\s+/);
    if (words.length > 10) return best;
    const plain = (w: string): boolean => PLAIN_KIND.has(foldPlace(w)) || isLegalFormOnly(w) || /^\p{P}*\d{5,}\p{P}*$/u.test(w) || (w.length >= 4 && parseCountry(w.replace(/[^\p{L}]+$/u, ""), true) !== null);
    while (words.length > 1) {
      if (plain(words.at(-1)!)) words = words.slice(0, -1);
      else if (words.length > 2 && parseCountry(words.slice(-2).join(" "), true)) words = words.slice(0, -2);
      else if (plain(words[0]!)) words = words.slice(1);
      else break;
    }
    const rest = words.join(" ");
    const tokens = normalizeName(rest).tokens.filter((t) => index.weight(t) > COMMON_WEIGHT);
    // A legal form alone was looked at with the name itself.
    if (rest !== name && normalizeName(rest).folded !== normalizeName(name).folded && tokens.length && rest.replace(/[^\p{L}\p{N}]/gu, "").length >= 3) add(rest, tokens.length < 2);
    return best;
  }

  /** A name that is only a part of a text which may be one longer name. One word of it counts for organisations only. */
  function lookHeld(q: Parsed): Look {
    const l = look(q, { held: "The listed name is only a part of the text given" });
    if (l.words.tokens.length > 1) return l;
    if (!l.words.tokens.some((t) => index.weight(t) > COMMON_WEIGHT)) return { ...l, found: [], score: 0, verdict: "none" };
    const found = l.found.filter((c) => c.entry.type === "entity" && c.score >= 0.8);
    return { ...l, found, score: found[0]?.score ?? 0, verdict: found.length ? "possible" : "none" };
  }

  const TOO_LONG = "The text has too many words to compare them all. Send only the name.";
  const single = (l: Look): Item[] => [l.verdict === "none" && (new Set(l.words.tokens).size > MAX_WORDS || (l.q.plain || l.q.name).split(/\s+/).length > MAX_TEXT_WORDS)
    ? notCovered(l.q, l.q.name, TOO_LONG)
    : l.verdict === "none" && unread(l.q.name)
    ? notCovered(l.q, l.q.name, "Names in this script are compared only with listed names in the same script, which few entries have, and none of those is similar. Repeat the check with the Latin spelling.")
    : render(l)];
  const several = (looks: Look[]): Item[] => looks.flatMap(single);

  const parse = (query: SanctionsQuery): Parsed =>
    parseQuery(query, index.isListed, (n) => imos.has(n) || wallets.has(walletKey(n)), index.listedInside);

  /**
   * "John Roe, 1950, Canada; Jane Roe, 1976": each name with the details that stand beside it, or null when no detail
   * belongs to one name alone. A detail behind the last name, as in "John Roe; Jane Roe; Canada", is meant for all.
   */
  function readRecords(text: string): string[] | null {
    const chunks = text.split(/[;|]/).map(tidy).filter(Boolean);
    if (chunks.length < 2 || index.isListed(text)) return null;
    const records: string[] = [];
    let own = false, pending = false;
    for (const chunk of chunks) {
      const p = parse({ name: chunk });
      const numbers = p.wallets.length + p.imos.length + p.broken.length > 0;
      const detail = !numbers && !index.isListed(chunk) && (!/\p{L}/u.test(p.name) || parseCountry(chunk, true) !== null || kindOf(chunk) !== null);
      if (detail && records.length) {
        records[records.length - 1] += `, ${chunk}`;
        pending = true;
        continue;
      }
      own ||= pending || p.country !== null || p.birthYear !== null || p.type !== null;
      records.push(chunk);
    }
    return own && records.length > 1 ? records : null;
  }

  /** Everything that one line of text asks about, as one item for each name or number. */
  function readItems(query: SanctionsQuery, raw: string, unclear?: Unclear): { q: Parsed; items: Item[] } {
    const q = parse(query);
    if (unclear?.birthYear) { q.birthYear = null; q.notes.push(SEVERAL_YEARS); }
    if (unclear?.country) { q.country = null; q.notes.push(SEVERAL_COUNTRIES); }
    seen = new Map();
    const items: Item[] = [
      ...q.wallets.map((w) => walletItem(q, w)), ...q.imos.map((n) => imoItem(q, n)),
      ...q.broken.map((b) => notCovered(q, b, `${quoted(b)} looks like a wallet address but is not a complete and valid one (${b.length} characters). Copy it again in full.`)),
    ];
    const names = readNames(q, raw, items.length > 0);
    return { q, items: [...items, ...names] };
  }

  /** @param beside - Numbers were found too, so what is left need not hold a name. */
  function readNames(q: Parsed, raw: string, beside: boolean): Item[] {
    const words = normalizeName(q.name);
    if (beside && (!/\p{L}{2}/u.test(q.name) || isLegalFormOnly(q.name))) return [];
    // "Is wallet 0x... sanctioned?" asks about nobody else.
    if (beside && readFrame(q.plain || q.name)?.names.length === 0) return [];
    if (!index.isListed(q.name)) {
      if (!words.tokens.length || !/\p{L}/u.test(q.name) || !/[\p{L}\p{N}]{2}/u.test(q.name.replace(/[^\p{L}\p{N}]/gu, ""))) {
        return [notCovered(q, q.name || raw, q.notes.find((n) => n.includes("not covered:")) ?? "The query holds no readable name.")];
      }
      if (isLegalFormOnly(q.name) || words.folded.split(" ").every((t) => isParticle(t) || TRADE_FORM.has(t) || isLegalFormOnly(t))) {
        return [notCovered(q, q.name, `${quoted(q.name)} is only a legal form. Add the name of the company.`)];
      }
    }
    const land = parseCountry(q.name, true);
    if (land && q.name.length > 3 && !DEMONYM.has(foldPlace(q.name)) && !ALSO_NAMES.has(land) && !index.isListed(q.name)) {
      return beside ? [] : [notCovered(q, q.name, `${quoted(q.name)} is the name of a country or territory. Sanctions against a whole place are not covered here.`)];
    }

    let best: Look = lookWell(q);
    if (q.asName) {
      // The country that was read there may be a first name, so it is no detail of this reading.
      const l = look({ ...q, name: q.asName, country: q.country === parseCountry(q.asName.split(", ")[1]!, true) ? null : q.country });
      if (l.verdict !== "none" && (l.score > best.score || (l.score === best.score && l.found[0]!.exact))) return single(l);
    }
    if (best.verdict === "match" && best.found[0]!.exact && q.names.length < 2) return single(best);
    let parts = lookAtParts(q, best);
    // A command or a description in front of the name.
    for (const name of q.readings.slice(0, 2)) {
      if (best.verdict === "match" || parts?.some((l) => l.verdict === "match")) break;
      const other: Parsed = { ...q, name };
      const l = lookWell(other);
      const p = lookAtParts(other, l);
      if (p?.some((x) => x.verdict !== "none")) parts = p;
      best = better(best, l);
    }

    // The words of the sentence taken away, whatever its order.
    const frame = readFrame(q.plain || q.name);
    const own = (name: string): Parsed => ({ ...q, name, names: [], readings: [] });
    const framed = !frame ? [] : frame.names.filter((n) => /[\p{L}\p{N}].*[\p{L}\p{N}]/u.test(n) && normalizeName(n).tokens.length && !parseCountry(n, true) && !kindOf(n) && n.split(" ").length <= 12).slice(0, MAX_NAMES)
      .map((n) => (frame.sure ? lookWell(own(n)) : lookHeld(own(n))));
    if (frame?.sure && !framed.length && best.verdict === "none" && !parts && frame.names.length < 2 && (q.plain || q.name).split(/\s+/).length >= 3) {
      return [notCovered(q, q.name, "No name was found in the text. Send the name of the person, company, ship or aircraft.")];
    }
    const hits = framed.filter((l) => l.verdict !== "none");
    const top = (looks: Look[] | null): number => Math.max(0, ...(looks ?? []).map((l) => l.score));
    if (parts && !(best.verdict === "match" && parts.every((l) => l.verdict !== "match")) && parts.some((l) => l.verdict !== "none") && top(parts) >= top(hits)) {
      return several(parts.map((l) => (l.verdict === "none" ? lookBeside(l.q, l.q.name) ?? l : l)));
    }
    if (best.verdict !== "match") {
      const question = looksLikeQuestion(raw);
      // Every word of the sentence was understood, so the name is whole: "Farouk" out of "Layla Farouk" says no more than the full name did.
      // A listed company named in full, as in "Mr Smith of Rosneft", still counts.
      const whole = frame?.sure && frame.unread === 0 ? framed.map((l) => ` ${normalizeName(l.q.name).folded} `).filter((n) => n.split(" ").length <= 6) : [];
      // Nor may a piece of the name join a word of the sentence: "Yılmaz, can" is not the listed Can YILMAZ.
      const fragment = (l: Look): boolean => {
        const own = normalizeName(l.q.name), part = ` ${own.folded} `;
        if (!whole.length || whole.includes(part)) return false;
        if (index.isListed(l.q.name) && (l.found[0]?.entry.type === "entity" || whole.some((n) => part.includes(n)))) return false;
        return whole.some((n) => own.tokens.some((t) => n.includes(` ${t} `)));
      };
      const inside = lookInside(q, raw, question).filter((l) => l.score > best.score && !fragment(l));
      if (hits.length && top(hits) > best.score && top(hits) >= top(inside)) return several(frame!.sure && framed.length > 1 && hits.length > 1 ? hits : [hits.sort((a, b) => b.score - a.score)[0]!]);
      if (inside.length > 1) return several(inside);
      if (inside.length) return single(inside[0]!);
      if (best.verdict === "none") {
        // Parts that still hold words of the sentence are no names.
        const split = parts && (!framed.length || !parts.some((l) => readFrame(l.q.name)?.sure)) ? parts : null;
        const texts = [...new Set(split ? split.map((l) => l.q.name) : frame?.sure && framed.length ? framed.map((l) => l.q.name) : [q.name])];
        const near = texts.map((t) => lookBeside(own(t), t));
        if (near.some(Boolean)) {
          return several(texts.map((t, i) => near[i] ?? lookWell(own(t))));
        }
        const text = (q.plain || q.name).split(/\s+/);
        // Lower-case words that are not known: a text in another language, or of another kind.
        const strange = text.filter((w) => /^\p{Ll}{2,}[.,;?!]?$/u.test(w) && !isParticle(foldName(w))).length;
        const mixed = /\p{Lu}/u.test(q.plain);
        const prose = frame?.sure || strange >= 4 || (!mixed && text.length >= 6);
        if (prose && text.length > 2) {
          const found = index.likeInside(text).map((t) => look(own(t), { held: "The listed name is only a part of the text given" })).filter((l) => l.score >= 0.8 && !fragment(l))
            .sort((a, b) => b.score - a.score);
          if (found.length) return single(found[0]!);
        }
        if (mixed && (frame?.sure ? frame.unread >= 3 : strange >= 4)) {
          return [notCovered(q, q.name, "The text around the name was not understood, and no listed name was seen in it. Send only the name.")];
        }
        if (frame?.sure && framed.length && !split) return several(framed.filter((l, i) => i === 0 || normalizeName(l.q.name).tokens.length > 1));
      }
    }
    return parts && best.verdict === "none" ? several(parts) : single(best);
  }

  return function screen(query: SanctionsQuery): SanctionsAnswer {
    if (typeof query?.name !== "string" || !query.name.trim()) throw new EmptyQueryError();
    const repaired = repairEncoding(query.name);
    if (repaired !== null) {
      const note = "The text arrived with broken letters or a wrong encoding; send it as UTF-8, encoded once.";
      if (!clean(repaired)) return notCovered(parseQuery({ name: "-" }, () => true, () => false, () => []), clean(query.name), note).answer;
      // One more repair at most: text that needs three is not worth guessing at.
      const a = screenLines({ ...query, name: repairEncoding(repaired) ?? repaired });
      const undecided = a.verdict === "none" || (query.name.includes("\ufffd") && a.verdict === "match");
      return {
        ...a,
        ...(a.results && { results: a.results.map((r) => (r.verdict === "none" ? { ...r, verdict: "possible" as const, matched: null, screened: false }
          : undecided && r.verdict === "match" ? { ...r, verdict: "possible" as const, matched: null, match_score: Math.min(r.match_score, HELD) } : r)) }),
        ...(undecided ? { verdict: "possible" as const, matched: null, match_score: Math.min(a.match_score, HELD) } : {}),
        summary: `${a.verdict === "none" ? `Not screened, so undecided: ${note} Read as ${quoted(a.name)}, it is like no listed name, but that is not a "none found" result. ${checked}` : `${undecided ? a.summary.replace(/^Match\b/, "Possible match only, undecided") : a.summary} ${note}`}`,
        warnings: [...(a.warnings ?? []), { param: "name", message: note }],
      };
    }
    return screenLines(query);
  };

  function screenLines(query: SanctionsQuery): SanctionsAnswer {
    // Every line of a pasted column is a name of its own.
    let lines = (/[<&]/.test(query.name) ? withoutTags(query.name) : query.name).split(/[\r\n\u2028\u2029\u000b\f]+/).map((l) => clean(closeUp(l))).filter(Boolean);
    // "1. Acme Ltd", "- Acme Ltd"
    if (lines.length > 1) lines = lines.map((l) => l.replace(/^(?:\d{1,3}[.)]|[-•*–—·])\s+(?=\S)/, ""));
    if (!lines.length) {
      const text = clean(query.name) || "?";
      return notCovered(parseQuery({ name: text }, () => true, () => false, () => []), text, "The query holds no readable name.").answer;
    }
    const each = (texts: string[]): SanctionsAnswer => {
      const read = texts.slice(0, MAX_NAMES).map((name) => readLine({ ...query, name }));
      read[0]!.q.skipped.push(...texts.slice(MAX_NAMES));
      return finish(read);
    };
    if (lines.some(looksLikeQuestion)) return lines.length < 2 ? finish([readLine({ ...query, name: lines[0]! })]) : each(lines);
    const text = lines.length < 2 ? lines[0]! : lines.map((l) => l.replace(/[;,|]+$/, "")).join("; ");
    const records = readRecords(text);
    if (records) return each(records);
    const listed = finish([readLine({ ...query, name: text })]);
    if (lines.length < 2) return listed;
    // "Ramzan", "Kadyrov": one name written on two lines.
    if (lines.length <= 3 && lines.every((l) => !/[\s,;]/.test(l))) {
      const one = finish([readItems({ ...query, name: lines.join(" ") }, lines.join(" "))]);
      if (one.verdict !== "none" && one.matches.length && one.match_score > listed.match_score) return one;
    }
    return listed;
  }

  /** One line. Details that differ from name to name are left out: the first ones would speak against the other names. */
  function readLine(query: SanctionsQuery): { q: Parsed; items: Item[] } {
    const read = readItems(query, query.name);
    if (read.items.length < 2) return read;
    const repeated = repeatedDetails(query.name);
    const unclear = { birthYear: repeated.birthYear && query.birth_year === undefined, country: repeated.country && !query.country?.trim() };
    return unclear.birthYear || unclear.country ? readItems(query, query.name, unclear) : read;
  }

  function finish(read: { q: Parsed; items: Item[] }[]): SanctionsAnswer {
    const items = read.flatMap((r) => r.items);
    /** A detail is shared only when every line has it. */
    const common = <K extends "birthYear" | "country" | "type">(k: K): Parsed[K] | null => (read.every((r) => r.q[k] === read[0]!.q[k]) ? read[0]!.q[k] : null);
    const q: Parsed = read.length === 1 ? read[0]!.q : { ...read[0]!.q, birthYear: common("birthYear"), country: common("country"), type: common("type"), notes: [...new Set(read.flatMap((r) => r.q.notes))], skipped: read.flatMap((r) => r.q.skipped) };
    return items.length === 1 && !q.skipped.length ? items[0]!.answer : renderSeveral(q, items);
  }

  /** Written only in a script that we can neither spell in Latin nor read by sound. */
  function unread(name: string): boolean {
    return UNROMANISED.test(name) && !ROMANISED.test(name) && readBySound(name) === null;
  }

  function listedAs(e: ListEntry, matched: string, reason: string): SanctionsMatch {
    return {
      list: e.list, entry_id: e.id, entry_name: e.name, matched_name: matched, type: e.type, score: 1, reasons: [reason],
      countries: e.countries, birth_years: e.birth_years, programs: e.programs, listed_on: e.listed_on, source: entrySource(metaOf.get(e.list)!, e.id),
    };
  }
  function holders(found: ListEntry[]): string {
    return and(found.slice(0, 4).map((e) => `${e.name} (${KIND_NAME[e.type]}; ${BRIEF[e.list]} entry ${e.id})`));
  }

  function walletItem(q: Parsed, address: string): Item {
    const found = wallets.get(walletKey(address)) ?? [];
    const summary = found.length
      ? `Match: the lists give the wallet address ${address} for ${holders(found)}. ${checked} The address was compared exactly; this does not show who controls it today.`
      : `None found: the wallet address ${address} is not given for any entry. ${checked} OFAC states addresses for some entries, the EU for a few, the UN for none. ` +
        "Only the exact address was compared. This does not show who controls it or whether it dealt with listed parties.";
    return {
      line: `${address}: ${found.length ? `matches the wallet address of ${holders(found)}` : "wallet address, none found"}.`, screened: true,
      answer: answer(q, { name: address, verdict: found.length ? "match" : "none", score: found.length ? 1 : 0, summary,
        matches: found.slice(0, MAX_MATCHES).map((e) => listedAs(e, address, "The list gives this exact wallet address for the entry")) }),
    };
  }

  function imoItem(q: Parsed, number: string): Item {
    const name = `IMO ${number}`;
    // The ship itself before the companies and owners that the number is given for.
    const found = [...(imos.get(number) ?? [])].sort((a, b) => Number(b.type === "vessel") - Number(a.type === "vessel"));
    if (!found.length && !imos.size) return notCovered(q, name, "IMO numbers are not covered: the lists in use hold none.");
    if (!found.length && !imoHolds(number)) return notCovered(q, name, `${name} is not a valid IMO number: it needs seven digits, the last of which is a check digit.`);
    const summary = found.length
      ? `Match: the lists give ${name} for ${holders(found)}. ${checked} An IMO number stays with a ship when its name or flag changes, so compare the other details with the linked entry.`
      : `None found: ${name} is not given for any entry. ${checked} Not every listed ship has its number there, so check the ship's name as well.`;
    return {
      line: `${name}: ${found.length ? `matches ${holders(found)}` : "none found"}.`, screened: true,
      answer: answer(q, { name, verdict: found.length ? "match" : "none", score: found.length ? 1 : 0, summary,
        matches: found.slice(0, MAX_MATCHES).map((e) => listedAs(e, number, `The list gives this IMO number for the ${KIND_NAME[e.type]}`)) }),
    };
  }

  /** One answer for several names, with one result for each. */
  function renderSeveral(q: Parsed, items: Item[]): SanctionsAnswer {
    const results: NameResult[] = items.map(({ answer: a, line, screened }) => ({
      name: a.name, verdict: a.verdict, matched: a.matched, match_score: a.match_score, screened, summary: line,
    }));
    for (const name of q.skipped) {
      results.push({ name, verdict: "possible", matched: null, match_score: 0, screened: false, summary: `${quoted(name)}: not screened, because only the first ${MAX_NAMES} names were.` });
    }
    const verdict: Verdict = results.some((r) => r.verdict === "match") ? "match" : results.some((r) => r.verdict === "possible") ? "possible" : "none";
    const found = items.filter((i) => i.answer.matches.length);
    const share = Math.max(1, Math.floor(MAX_MATCHES / Math.max(1, found.length)));
    const matches = found.flatMap(({ answer: a }) => a.matches.slice(0, share).map((m) => ({ ...m, query_name: a.name })))
      .sort((a, b) => b.score - a.score);
    const count = (f: (r: NameResult) => boolean): number => results.filter(f).length;
    const tally = [
      [count((r) => r.verdict === "match"), "match"], [count((r) => r.screened && r.verdict === "possible"), "possible"],
      [count((r) => r.verdict === "none"), "none found"], [count((r) => !r.screened), "not screened"],
    ].filter(([n]) => n).map(([n, what]) => `${n} ${what}`).join(", ");
    const head = { match: "Match", possible: "Undecided", none: "None found" }[verdict];
    // The names that need attention come first, and a long list of clean ones is only counted.
    const rank = (r: NameResult): number => (r.verdict === "match" ? 0 : r.screened && r.verdict === "possible" ? 1 : r.verdict === "possible" ? 2 : 3);
    const lines = results.map((r, i) => ({ r, i })).filter(({ i }) => i < items.length).sort((a, b) => rank(a.r) - rank(b.r) || a.i - b.i).map(({ r }) => r.summary);
    const skipped = q.skipped.length ? ` Only the first ${MAX_NAMES} names were screened; ask again for ${q.skipped.slice(0, 5).map(quoted).join(", ")}${q.skipped.length > 5 ? ` and ${q.skipped.length - 5} more` : ""}.` : "";
    const given = [q.birthYear !== null ? `born ${q.birthYear}` : "", q.country ? countryName(q.country) : "", q.type ? KIND_NAME[q.type] : ""].filter(Boolean);
    const shared = given.length ? ` The details given (${given.join(", ")}) were compared with every name.` : "";
    const company = items.some((i) => i.company && i.answer.verdict === "none") ? ` ${OWNERSHIP}` : "";
    return answer(q, {
      name: results.slice(0, items.length).map((r) => r.name).join("; "), verdict, score: matches[0]?.score ?? 0, results, matches, aside: items.flatMap((i) => i.aside ?? []),
      summary: `${head}: ${results.length} given, ${tally}. ${lines.join(" ")}${skipped}${shared} ${checked}${company} A name match is a candidate, not proof of identity: compare the details with the entry.`,
    });
  }

  /** Entries on different lists that are probably one subject, the closest pairs first. */
  function pairUp(found: Candidate[]): Candidate[][] {
    const homes = new Map<Candidate, Candidate[]>(found.map((c) => [c, [c]]));
    const head = found.slice(0, 60);
    const links: { a: Candidate; b: Candidate; k: number }[] = [];
    head.forEach((a, i) => { for (const b of head.slice(i + 1)) { const k = kinship(a.entry, b.entry); if (k) links.push({ a, b, k }); } });
    for (const { a, b } of links.sort((x, y) => y.k - x.k)) {
      const ha = homes.get(a)!, hb = homes.get(b)!;
      if (ha === hb || ha.some((x) => hb.some((y) => x.entry.list === y.entry.list))) continue;
      const both = found.filter((c) => ha.includes(c) || hb.includes(c));
      for (const c of both) homes.set(c, both);
    }
    const place = new Map(found.map((c, i) => [c, i]));
    const tie = (c: Candidate): string => `${c.score} ${c.reasons.includes(OTHER_ORDER)}`;
    // Between equals, the subject that more lists name comes first.
    return [...new Set(found.map((c) => homes.get(c)!))].sort((a, b) =>
      (tie(a[0]!) === tie(b[0]!) ? b.length - a.length : 0) || place.get(a[0]!)! - place.get(b[0]!)!);
  }

  function render(asked: Look): Item {
    const inside = asked.verdict === "none" ? companiesInside(asked.q, asked.words) : [];
    const { q, words, all: everything, found, verdict } = asked;
    const ruledOut = everything.filter((c) => c.score < POSSIBLE && c.contradicted).sort((a, b) => b.score - a.score);
    const subjects = pairUp(found);
    const isMatch = (s: Candidate[]): boolean => s[0]!.score >= MATCH;
    // Beside a match, weaker look-alikes are only counted.
    const exactFound = subjects[0]?.[0]!.exact === true;
    const respelled = (s: Candidate[]): boolean => s[0]!.score < 0.9 && s[0]!.reasons.some((r) => r.endsWith(SMALL_CHANGE));
    // Where a list holds the very name, its "X Investment" is another party, not a second match for "X". On a list
    // without it, the near name may be the same party. A person and an organisation are never the same.
    const exactOn = new Set(found.filter((c) => c.exact && c.score >= MATCH).map((c) => c.entry.list));
    const relative = (s: Candidate[]): boolean => s.every((c) => !c.exact && c.score < 0.93 && ((c.entry.type === "person") !== (found[0]!.entry.type === "person") ||
      (c.entry.type !== "person" && exactOn.has(c.entry.list))));
    const kept = verdict === "match" ? subjects.filter((s) => isMatch(s) && !(exactFound && (respelled(s) || relative(s)))) : subjects;
    const weaker = subjects.filter((s) => !kept.includes(s));
    // A counterpart below the match line is kept only where its list has nothing better to show.
    const all = kept.flat().filter((c) => c.score >= MATCH || verdict !== "match" || c.entry.type === "person" || !exactOn.has(c.entry.list));
    // Listed names that hold every word asked for and more: "Hizballah" in "Hizballah Military Wing".
    const askedKeys = words.tokens.filter((t) => index.weight(t) > COMMON_WEIGHT).map(tokenKey);
    const holding = !askedKeys.length ? [] : everything.filter((c) => {
      if (c.score >= POSSIBLE || c.contradicted) return false;
      const own = normalizeName(c.matchedName).tokens.map(tokenKey);
      return words.tokens.every((t) => own.includes(tokenKey(t)));
    }).sort((a, b) => b.score - a.score);
    const shown = all.slice(0, MAX_MATCHES);

    // An entry can score low only because it is listed under a longer name than its counterpart on another list.
    const kin = lists.flatMap((l) => {
      const top = subjects[0] ?? [];
      if (!top.length || found.some((c) => c.entry.list === l.id)) return [];
      return everything.filter((c) => c.entry.list === l.id && !c.contradicted && top.some((o) => kinship(o.entry, c.entry) > 0))
        .sort((a, b) => b.score - a.score).slice(0, 1);
    });

    const matches: SanctionsMatch[] = shown.map((c) => {
      const e = c.entry;
      const others = kept.find((s) => s.includes(c))!.filter((o) => o !== c && all.includes(o));
      const reasons = [...c.reasons];
      if (others.length) reasons.push(`Probably the same subject as ${and(others.map((o) => `${SHORT[o.entry.list]} entry ${o.entry.id}`))}`);
      return {
        list: e.list, entry_id: e.id, entry_name: e.name, matched_name: c.matchedName, type: e.type, score: c.score, reasons,
        countries: e.countries, birth_years: e.birth_years, programs: e.programs, listed_on: e.listed_on,
        source: entrySource(metaOf.get(e.list)!, e.id),
      };
    });

    const shownSubjects = kept.map((s) => s.filter((c) => all.includes(c)));
    const company = q.type === "entity" || (!q.type && (words.legalForms.length > 0 || words.tokens.some((t) => index.weight(t) <= GENERIC_WEIGHT && !isParticle(t) && !isTitle(t) && t.length > 1)));
    const name = quoted(q.name);
    const lead = shownSubjects[0]?.[0];
    const differs = lead ? unlike(lead) : "";
    // A "none" never hides what a reader would want to look at.
    const aside = verdict !== "none" ? [] : [
      ...inside.map(({ word, entries: e }) => `It contains the word ${quoted(word)}, which is also the name of a listed company (${e.slice(0, 2).map((x) => `${BRIEF[x.list]} entry ${x.id}`).join(", ")}${e.length > 2 ? ` and ${e.length - 2} more` : ""}); if they are connected, screen that name too.`),
      otherDetails(ruledOut).trim(),
    ].filter(Boolean);
    return {
      company, screened: true, aside,
      line: !lead ? `${[`${name}: none found.`, ...aside].join(" ")}`
        : `${name}: ${verdict === "match" ? "matches" : "possible match only, closest is"} ${lead.entry.name} (${KIND_NAME[lead.entry.type]}; ${and(shownSubjects[0]!.map((c) => `${BRIEF[c.entry.list]} entry ${c.entry.id}`))}; score ${lead.score})${differs ? `. ${differs}` : ""}.`,
      answer: answer(q, {
        name: q.name, verdict, score: matches[0]?.score ?? 0, matches,
        summary: [summarize(q, verdict, shownSubjects, all.length, weaker, ruledOut, holding, kin, company), ...aside.slice(0, inside.length)].join(" "), aside,
      }),
    };
  }

  /** The details that speak against an entry. */
  function cite(c: Candidate): string {
    return `${c.entry.name} (${BRIEF[c.entry.list]} entry ${c.entry.id})`;
  }
  /** The entries that only the details given rule out, or nothing. */
  function otherDetails(ruledOut: Candidate[]): string {
    if (!ruledOut.length) return "";
    const more = ruledOut.length > 2 ? `; and ${ruledOut.length - 2} more` : "";
    return ` A similar name has other details: ${ruledOut.slice(0, 2).map((c) => `${cite(c)}: ${unlike(c)}`).join("; ")}${more}.`;
  }

  /** Listed companies whose whole name is one word of the name asked about: "Rosneft" in "Rosneft Bakery Istanbul".
   *  They are mentioned and do not change the verdict: no word weight tells "Rosneft" from "Aurora", which many ordinary companies are called. */
  function companiesInside(q: Parsed, words: NormalizedName): { word: string; entries: ListEntry[] }[] {
    if (words.tokens.length < 2) return [];
    return words.tokens.filter((t, i) => t.length >= 4 && words.tokens.indexOf(t) === i && index.weight(t) > COMMON_WEIGHT && oneWord.has(t)).slice(0, 3).map((t) => ({
      // As it was written, when it can be found again.
      word: q.name.split(/[^\p{L}\p{M}\p{N}'’]+/u).find((w) => w && foldName(w) === t) ?? t,
      entries: oneWord.get(t)!,
    }));
  }
  function unlike(c: Candidate): string {
    return c.reasons.filter((r) => / differs: |company form/.test(r)).join("; ");
  }

  function summarize(q: Parsed, verdict: Verdict, subjects: Candidate[][], total: number, weaker: Candidate[][], ruledOut: Candidate[], holding: Candidate[], kin: Candidate[], company: boolean): string {
    const given = [
      q.birthYear !== null ? `born ${q.birthYear}` : "", q.country ? countryName(q.country) : "", q.type && q.type !== "other" ? KIND_NAME[q.type] : "",
    ].filter(Boolean);
    const asked = `${quoted(q.name)}${given.length ? ` (${given.join(", ")})` : ""}`;
    if (verdict === "none") {
      const against = otherDetails(ruledOut);
      const longer = holding.length ? ` Longer listed names contain it: ${holding.slice(0, 2).map(cite).join("; ")}${holding.length > 2 ? `; and ${holding.length - 2} more` : ""}.` : "";
      // Names in these scripts are not romanised, so a Latin-only listing would be missed.
      const scope = UNROMANISED.test(q.name) ? " It was compared in its own script and by sound only, so repeat the check with the Latin spelling."
        : !/\p{Script=Latin}/u.test(q.name) ? " Its Latin spelling was worked out letter by letter, so repeat the check with the usual one." : "";
      return `None found for ${asked}: no listed name is similar enough. ${checked}${against}${longer}${scope}${company ? ` ${OWNERSHIP}` : ""} Other lists and sectoral measures are not covered.`;
    }
    const top = subjects[0]!;
    const first = top[0]!;
    const e = first.entry;
    const about = [
      KIND_NAME[e.type], e.birth_years.length ? `born ${e.birth_approx ? "about " : ""}${e.birth_years.slice(0, 3).join(" or ")}` : "", and(e.countries.slice(0, 3).map(countryName)),
    ].filter(Boolean).join(", ");
    const alias = first.matchedName !== e.name ? `, listed also as ${quoted(first.matchedName)}` : "";
    const where = and(top.map(({ entry }) => `${BRIEF[entry.list]} (entry ${entry.id}${entry.programs.length ? `, ${entry.programs.slice(0, 1).join(", ")}` : ""})`));
    const hitLists = new Set([...subjects, ...weaker, kin, ruledOut].flat().map((c) => c.entry.list));
    const clear = lists.filter((l) => !hitLists.has(l.id) && !holding.some((c) => c.entry.list === l.id)).map((l) => BRIEF[l.id]);
    const parts = [
      `${verdict === "match" ? `Match: ${asked} matches a listed name,` : `Possible match only, undecided: the closest listed name to ${asked} is`} ${e.name} (${about}${alias}), on the ${where}. Score ${first.score}.`,
      `Why: ${brief(first.reasons)}.`,
    ];
    if (subjects.length > 1) {
      const next = subjects.slice(1, 3).map((s) => `${s[0]!.entry.name} (${and(s.map((c) => `${BRIEF[c.entry.list]} entry ${c.entry.id}`))})`);
      const left = subjects.length - 1 - next.length;
      parts.push(`Other ${verdict === "match" ? "matching" : "possible"} entries: ${next.join("; ")}${left ? `; and ${left} more` : ""}.`);
    }
    if (total > MAX_MATCHES) parts.push(`${total} entries were found and the best ${MAX_MATCHES} are shown; add a birth year or country.`);
    if (kin.length) parts.push(`Probably the same subject under a less similar name: ${kin.map(cite).join("; ")}.`);
    const aside = ruledOut.find((c) => !top.some((t) => t.entry.list === c.entry.list));
    if (aside) parts.push(`Similar name but other details: ${cite(aside)}: ${unlike(aside)}.`);
    parts.push(checked);
    if (clear.length) parts.push(`Nothing similar on the ${and(clear)}.`);
    parts.push("A name match is a candidate, not proof of identity: compare the details with the entry.");
    return parts.join(" ");
  }
}
