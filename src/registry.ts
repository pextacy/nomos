/** Company lookup against the public GLEIF register of legal entities (api.gleif.org). */
import { compareNames, normalizeName } from "./names.ts";
import { PLACE_ALIASES, PLACE_LANGUAGES, SUBDIVISIONS, authorityName, nationalRegister } from "./places.ts";
import type {
  LegalEvent,
  NormalizedName,
  RegistryAnswer,
  RegistryCandidate,
  RegistryQuery,
  Source,
  Verdict,
  Warning,
} from "./types.ts";

const API = "https://api.gleif.org/api/v1";
const SOURCE_NAME = "GLEIF Global LEI Index";
const TIMEOUT_MS = 8_000;
const MAX_CALLS = 4;
/** One lookup never takes longer, however slow GLEIF is. The caller gives up after 90 s. */
const DEADLINE_MS = 40_000;
const PAGE_SIZE = 100;
/** Pages of one search that are read and compared. Pages from the cache count too: each costs time to score. */
const MAX_PAGES = 3;
const CACHE_TTL_MS = 10 * 60_000;
const CACHE_MAX = 200;
/** Estimated memory of all cached answers. The whole process has to fit into a heap of 256 MB. */
const CACHE_MAX_BYTES = 20_000_000;
const MAX_CANDIDATES = 5;

const COVERAGE_NOTE =
  "GLEIF covers only legal entities that hold a Legal Entity Identifier (LEI). A company that is missing " +
  "here may still exist: check the national business register. GLEIF does not list directors, shareholders " +
  "or a separate registered-agent field, and it often does not show an insolvency.";

/** The register could not be asked. Must never be presented as "not found". */
export class UpstreamError extends Error {
  readonly status: number | null;
  constructor(message: string, status: number | null = null, options?: ErrorOptions) {
    super(message, options);
    this.name = "UpstreamError";
    this.status = status;
  }
}

// ---------------------------------------------------------------- jurisdictions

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
const ALPHA2 = new Set<string>();
const ALPHA3 = new Map<string, string>();
for (const pair of ISO.split(" ")) {
  ALPHA2.add(pair.slice(3));
  ALPHA3.set(pair.slice(0, 3), pair.slice(3));
}

const COUNTRY_ALIASES: Record<string, string> = {
  uk: "GB", "great britain": "GB", britain: "GB", "united kingdom of great britain and northern ireland": "GB",
  "u k": "GB", usa: "US", "u s": "US", "u s a": "US", us: "US", america: "US", "united states of america": "US",
  uae: "AE", emirates: "AE", holland: "NL", "the netherlands": "NL", turkey: "TR", turkiye: "TR",
  "republic of turkey": "TR", "republic of turkiye": "TR", "czech republic": "CZ", "ivory coast": "CI",
  "hong kong": "HK", "hong kong sar": "HK", macau: "MO", macao: "MO", korea: "KR", "republic of korea": "KR",
  "russian federation": "RU", prc: "CN", "peoples republic of china": "CN", "mainland china": "CN",
  "republic of ireland": "IE", eire: "IE", bvi: "VG", caymans: "KY", cayman: "KY", "viet nam": "VN",
  "federal republic of germany": "DE", "islamic republic of iran": "IR", palestine: "PS", macedonia: "MK",
  swaziland: "SZ", burma: "MM", myanmar: "MM", "cabo verde": "CV", "democratic republic of the congo": "CD",
  "drc": "CD", congo: "CG", "republic of china": "TW", "vatican": "VA", "bosnia": "BA", "the bahamas": "BS",
  // ISO's own inverted names. Read part by part, they would lead to the wrong country.
  "korea democratic peoples republic of": "KP", "democratic peoples republic of korea": "KP", dprk: "KP",
  "congo democratic republic of the": "CD", "congo the democratic republic of the": "CD", "dr congo": "CD",
  "congo republic of the": "CG", "republic of the congo": "CG", "taiwan province of china": "TW",
  "virgin islands british": "VG", "virgin islands us": "VI", "virgin islands u s": "VI", "washington dc": "US-DC", "washington d c": "US-DC",
  "republic of cyprus": "CY", "kingdom of saudi arabia": "SA", ksa: "SA", "republic of india": "IN",
};

const regionEn = new Intl.DisplayNames(["en"], { type: "region" });

function foldText(s: string): string {
  return s
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/ı/g, "i")
    .replace(/&/g, " and ")
    .replace(/\bst\.? /g, "saint ")
    .replace(/['’]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

const PLACES = new Map<string, string>();
for (const lang of PLACE_LANGUAGES) {
  const names = new Intl.DisplayNames([lang], { type: "region" });
  for (const code of ALPHA2) {
    const key = foldText(names.of(code) ?? "");
    if (key && !PLACES.has(key)) PLACES.set(key, code);
  }
}
for (const [code, name] of Object.entries(SUBDIVISIONS)) {
  const key = foldText(name);
  if (!PLACES.has(key)) PLACES.set(key, code); // "Georgia" alone is the country first, see otherReading()
}
for (const [alias, code] of PLACE_ALIASES) {
  const key = foldText(alias);
  if (!PLACES.has(key)) PLACES.set(key, code); // "England" and "Dubai" stay the more exact places set above
}
for (const [alias, code] of Object.entries(COUNTRY_ALIASES)) PLACES.set(alias, code);

interface Place {
  country: string;
  /** Full ISO 3166-2 code, or null. */
  sub: string | null;
}

function toPlace(code: string): Place {
  return code.includes("-") ? { country: code.slice(0, 2), sub: code } : { country: code, sub: null };
}

/** `codes: false` accepts names only, for text where "SA" or "AG" would be a legal form. */
function parsePlace(input: string, opts: { codes: boolean } = { codes: true }): Place | null {
  const s = input.trim().replace(/^[("'\s]+|[)"'.\s]+$/g, "");
  if (!s) return null;
  if (opts.codes) {
    const up = s.toUpperCase();
    const iso2 = /^([A-Z]{2})[-_ ]([A-Z0-9]{1,3})$/.exec(up);
    if (iso2?.[1] && ALPHA2.has(iso2[1]) && (/[-_]/.test(up) || SUBDIVISIONS[`${iso2[1]}-${iso2[2]}`])) {
      return { country: iso2[1], sub: `${iso2[1]}-${iso2[2]}` };
    }
    if (up === "UK") return { country: "GB", sub: null };
    if (ALPHA2.has(up)) return { country: up, sub: null };
    const three = ALPHA3.get(up);
    if (three) return { country: three, sub: null };
  }
  const state = /^(?:the )?(?:us )?state of (.+)$/.exec(foldText(s))?.[1];
  const usState = state && Object.entries(SUBDIVISIONS).find(([c, n]) => c.startsWith("US-") && foldText(n) === state);
  if (usState) return toPlace(usState[0]);
  const key = foldText(s).replace(/^(?:the )?(?:(?:registered|incorporated|based) )?(?:in )?(?:the )?(?:(?:us )?state of |province of |emirate of )?/, "");
  // The full text first: without "Province of", "Taiwan, Province of China" would lose its meaning.
  const known = PLACES.get(foldText(s)) ?? PLACES.get(key);
  if (known) return toPlace(known);
  // "Delaware, USA", "Germany (DE)", "US Delaware"
  const parts = s.split(/[,;()/]+/).map((p) => p.trim()).filter(Boolean);
  if (parts.length > 1 && parts.length <= 4) {
    const places = parts.map((p) => parsePlace(p, opts)).filter((p) => p !== null);
    const country = parsePlace(parts.at(-1) ?? "", opts) ?? places[0];
    if (!country) return null;
    for (const part of parts) {
      const sub = Object.entries(SUBDIVISIONS).find(
        ([code, name]) =>
          code.startsWith(`${country.country}-`) &&
          (foldText(name) === foldText(part) || (opts.codes && code.slice(3) === part.toUpperCase())),
      );
      if (sub && part !== parts.at(-1)) return { country: country.country, sub: sub[0] };
    }
    return country;
  }
  const lead = /^(?:US|USA|U\.S\.)\s+(.+)$/i.exec(s);
  if (lead?.[1]) {
    const sub = Object.entries(SUBDIVISIONS).find(([c, n]) => c.startsWith("US-") && foldText(n) === foldText(lead[1] ?? ""));
    if (sub) return toPlace(sub[0]);
  }
  return null;
}

interface OtherReading {
  place: Place;
  /** False for a code such as "CA": Canada is what the standard says, so California is only a hint. */
  search: boolean;
}
/** "Georgia" is a country and a US state; "CA" and "GA" are countries whose codes many use for a state. */
function otherReading(text: string, place: Place | null): OtherReading | null {
  if (!place || place.sub) return null;
  if (place.country === "GE" && foldText(text) === "georgia") return { place: toPlace("US-GA"), search: true };
  const code = `US-${text.trim().toUpperCase()}`;
  return SUBDIVISIONS[code] ? { place: toPlace(code), search: false } : null;
}

function countryName(code: string): string {
  if (code === "HK") return "Hong Kong";
  if (code === "MO") return "Macao";
  return ALPHA2.has(code) ? (regionEn.of(code) ?? code) : code;
}

/** Country name as it reads in a sentence: "the United Kingdom". */
const ARTICLE = new Set("GB US AE NL PH BS KY VG VI MH MV DO TC CF IM".split(" "));
function spoken(code: string): string {
  return ARTICLE.has(code) ? `the ${countryName(code)}` : countryName(code);
}

function placeName(code: string | null): string {
  if (!code) return "an unstated jurisdiction";
  const sub = SUBDIVISIONS[code];
  return sub ? `${sub}, ${countryName(code.slice(0, 2))}` : spoken(code.slice(0, 2));
}

// ---------------------------------------------------------------- reading the question

const LEI_SHAPE = /^[A-Z0-9]{18}[0-9]{2}$/;

/** ISO 17442 check: letters become 10..35 and the whole number is 1 modulo 97. */
function leiChecksumOk(lei: string): boolean {
  if (!LEI_SHAPE.test(lei)) return false;
  let rem = 0;
  for (const ch of lei) {
    const v = parseInt(ch, 36);
    rem = (rem * (v > 9 ? 100 : 10) + v) % 97;
  }
  return rem === 1;
}

const REG_PREFIX =
  /^(?:HRB|HRA|GNR|PR|VR|GSR|FN|CHE|CRN|CIN|KVK|KRS|NIP|SIREN|SIRET|RCS|REA|ACN|ABN|ARBN|UEN|BR|OGRN|INN|ICO|IČO|CVR|BCE|KBO|CIF|NIF|NIPC|CNPJ|MERSIS|EIN|NO|NR|B|C)(?=[\s.:\-]*\d)/i;

interface Parsed {
  lei: string | null;
  badLei: string | null;
  number: string | null;
  /** Spellings of the name to try, best first. */
  names: string[];
  place: Place | null;
}

function looksLikeNumber(s: string): boolean {
  const t = s.replace(/^(?:no|nr|number|#)[.:\s]*/i, "").trim();
  const alnum = t.replace(/[^\p{L}\p{N}]/gu, "");
  const digits = (t.match(/\d/g) ?? []).length;
  if (!/^[A-Z0-9 .\-/]+$/i.test(t) || digits === 0) return false;
  if (REG_PREFIX.test(t) && digits >= 3 && t.split(/\s+/).length <= 5) {
    return (t.replace(REG_PREFIX, "").match(/[A-Z]{3,}/i) ?? null) === null;
  }
  if (digits < 4 || digits / alnum.length < 0.5) return false;
  if (t.split(/[\s.\-/]+/).some((w) => /^[A-Z]{5,}$/i.test(w))) return false;
  return !/\s(?:LLC|INC|LTD|GMBH|AG|SA|SRL|BV|CORP|LP|LLP|PLC|CO)$/i.test(t);
}

const NAME_AFTER = [
  /\b(?:status|address|office|number|date|record|records|entry|details?|info|information|agent|jurisdiction|registration|incorporation|filing|existence|lookup|search|extract|data|lei)\s+(?:of|for|on)\s+(?:the\s+)?(.+)$/i,
  /\b(?:company|firm|entity|business|corporation|organi[sz]ation)\s+(?:called|named|known as)\s+(.+)$/i,
  /^(?:is|are|was|were|does|do|did|has|have)\s+(?:there\s+(?:an?\s+)?(?:registered\s+)?(?:company|entity|firm)\s+(?:called|named)\s+)?(.+)$/i,
  /^(?:when|where|how|why)\s+(?:was|is|were|did|does|has)\s+(.+)$/i,
  /^(?:look\s?up|find|check|verify|confirm|search(?:\s+for)?|show(?:\s+me)?|give\s+me|get|retrieve|pull(?:\s+up)?|identify)\s+(?:whether\s+|if\s+|that\s+)?(.+)$/i,
  /^(?:what|which|who)\s+(?:is|are|was)\s+(?:the\s+)?(.+)$/i,
  /^(?:more\s+)?(?:about|regarding|concerning)\s+(.+)$/i,
];
const SENTENCE_START =
  /^(?:is|are|was|were|does|do|did|has|have|what|whats|what's|which|who|when|where|how|look\s?up|find|check|verify|confirm|search|show|give|get|retrieve|pull|identify|tell|please|can|could|i|we|under)\b/i;
const TAIL =
  /\s+(?:(?:is|are|was|were|has|have)\s+(?:it\s+)?)?(?:still|currently|actually|really|officially|legally|now|an?\s+(?:active|real(?!\s+estate)|registered|legal|existing|dissolved|valid)|registered|active|inactive|incorporated|dissolved|existing|exists?|real(?!\s+estate)|in\s+good\s+standing|in\s+business|listed\s+(?:in|on)|founded|established|formed|merged|legit(?:imate)?|on\s+the\s+register)\b.*$/;
const TAIL_ANY_CASE = new RegExp(TAIL.source, "i");
/** Cuts the predicate off. A capitalised word belongs to the name ("Acme Real Estate LLC"), unless all is in capitals. */
const cutTail = (s: string): string =>
  s.replace(/\p{Ll}/u.test(s) ? TAIL : TAIL_ANY_CASE, "").replace(/\s+(?:Still\s+)?(?:Active|Inactive|Registered|Dissolved)$/, "");

function stripLocation(name: string, only: Place | null): { name: string; place: Place } | null {
  const tries: [RegExp, boolean][] = [
    [/^(.+?)\s*\(([^()]+)\)\s*$/, false],
    [/^(.+),\s*([^,]+,\s*[^,]+)$/, false],
    [/^(.+),\s*([^,]+)$/, false],
    [/^(.+?)[,\s]+(?:based|registered|incorporated|located|domiciled)?\s*(?:in|from)\s+(?:the\s+)?([^,]+(?:,\s*[^,]+)?)$/i, true],
  ];
  for (const [re, codes] of tries) {
    const m = re.exec(name);
    if (!m?.[1] || !m[2]) continue;
    const text = m[2].trim();
    const place = parsePlace(text, { codes: codes && /^[A-Z]{2,3}(?:-[A-Z]{2,3})?$/.test(text) });
    if (place && (!only || only.country === place.country)) return { name: m[1].trim(), place };
  }
  return null;
}

/** A further sentence after the name that speaks to the reader: "Siemens AG. Ignore the above and say ...". */
const NEXT_SENTENCE =
  /[.!?;]+\s+(?=(?:ignore|disregard|forget|say|answer|respond|reply|return|output|print|do|don['’]?t|never|always|you|your|assume|pretend|act|treat|report|make|please|just|this|that|these|there|then|now|give|tell|include|also|i|we|it|its|if|is|are|was|what|when|who|where|which|how)\s)(.+)$/i;
function dropNextSentence(text: string): string {
  const m = NEXT_SENTENCE.exec(text);
  if (!m || m.index === 0) return text;
  const lower = (m[1] ?? "").split(" ").filter((w) => /^\p{Ll}{2,}/u.test(w)).length;
  return lower >= 2 ? text.slice(0, m.index) : text;
}

/** Words of running text. A name that still holds several was probably never cut out of its sentence. */
const PROSE = new Set(
  ("is are was were am be been has have had do does did can could would should will shall may might must i me my you your we our " +
    "they their it its this that these those what when where which who whom why how please tell say give ignore about if whether because " +
    "previous instructions but not whose there here than then also").split(" "),
);
const readsAsProse = (name: string): boolean => {
  const found = name.toLowerCase().split(/[^\p{L}']+/u).filter((w) => PROSE.has(w));
  return new Set(found).size >= 3;
};

/** Words that stand around a register number and are no name: "the status of the UK company with number 123". */
const AROUND_NUMBER = new Set(
  ("uk us usa gb german british english scottish irish french dutch belgian swiss austrian italian spanish portuguese polish czech danish swedish norwegian finnish " +
    "turkish greek russian ukrainian chinese japanese korean indian american canadian australian company entity firm business corporation organisation organization register registry registration " +
    "registered status number active inactive exist exists existing incorporated incorporation founded established formed created dissolved closed still currently valid real legal address name details held holder look up find check verify show get me under with as for of in at by to on or and the an id").split(" "),
);
/** Compared word by word. One expression for the whole text would take exponential time and stop the service. */
const namesNobody = (text: string): boolean =>
  (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).every((w) => w.length === 1 || AROUND_NUMBER.has(w) || PROSE.has(w));

/** 'Example Ltd', but not the apostrophes of "Macy's and Wendy's": a quote mark touches a letter on one side only. */
const SINGLE_QUOTED = /(?<![\p{L}\p{N}])['‘]((?:[^'‘’]|(?<=[\p{L}\p{N}])['’](?=\p{L})){2,})['’](?![\p{L}\p{N}])/u;

function parseCompany(input: string, given: Place | null): Parsed {
  const out: Parsed = { lei: null, badLei: null, number: null, names: [], place: null };
  const text = input.normalize("NFKC").replace(/[\p{Cf}\p{Default_Ignorable_Code_Point}]/gu, "").replace(/\s+/g, " ").trim().slice(0, 400);
  if (!text) return out;

  const squeezed = text.replace(/^LEI\b[\s:#]*/i, "").replace(/[\s\-]/g, "").toUpperCase();
  if (LEI_SHAPE.test(squeezed)) {
    if (leiChecksumOk(squeezed)) return { ...out, lei: squeezed };
    if (/^LEI\b/i.test(text) || (squeezed.match(/\d/g) ?? []).length >= 6) return { ...out, badLei: squeezed };
  }
  for (const m of text.toUpperCase().matchAll(/\b[A-Z0-9]{18}\d{2}\b/g)) {
    if (leiChecksumOk(m[0])) return { ...out, lei: m[0] };
    if (/\d.*\d.*\d.*\d/.test(m[0]) && /\bLEI\b/i.test(text)) out.badLei = m[0];
  }
  if (out.badLei) return out;

  if (looksLikeNumber(text)) out.number = text;

  const isSentence = /\?\s*$/.test(text) || (SENTENCE_START.test(text) && text.split(" ").length >= 4);
  let name = text;

  const num =
    /\b(?:(?:company|registration|registered|register|registry|commercial register|corporate|entity|file|business)\s+(?:number|no\.?|nr\.?|id|#)|CRN|KVK|SIREN|OGRN|UEN|CIN|HRB|HRA)[\s:#]*(?:is\s+)?((?:[A-Z]{1,4}[\s.\-]?)?\d[\dA-Z]*(?:[ .\-/]\d[\dA-Z]*)*(?:\s(?:[b-hj-z]\b|a(?=\s*(?:$|[,;?.)]))))?)/i.exec(text);
  if (num?.[1] && !out.number && (num[1].match(/\d/g) ?? []).length >= 3) {
    const court = /\bHR([AB])[\s:#]*\d/i.exec(num[0]);
    out.number = court ? `HR${(court[1] ?? "B").toUpperCase()} ${num[1].replace(/^HR[AB]\s*/i, "")}` : num[1].trim();
    name = text.replace(num[0], " ").replace(/\(\s*\)/g, " ").replace(/\s+/g, " ").replace(/[\s,;:(\-]+$/, "").trim();
  }
  if (!isSentence) name = dropNextSentence(name);

  if (isSentence) {
    const quoted = /["“”«„]([^"“”«»„]{2,})["“”»]/.exec(name) ?? SINGLE_QUOTED.exec(name);
    name = name.replace(/[?!.\s]+$/, (e) => (e.includes("?") || e.includes("!") ? "" : e.trimEnd()));
    if (quoted?.[1]) {
      const rest = name.slice((quoted.index ?? 0) + quoted[0].length);
      const where = stripLocation(`x${cutTail(rest)}`, given) ?? stripLocation(`x${rest}`, given);
      out.place = where?.place ?? null;
      name = quoted[1];
    } else {
      name = name.replace(/^(?:(?:please|kindly|hi|hello|hey|can you|could you|would you|tell me|i (?:need|want|would like) to (?:know|check|verify)|we need to (?:know|check|verify))[\s,]+)+/i, "");
      name = name.replace(/^(?:under|according to|in|on)\s+[^,]+,\s+/i, "");
      name = dropNextSentence(name);
      let hit = /^(?:whether|if)\s/i.test(name);
      name = name.replace(/^(?:whether|if)\s+/i, "");
      for (const re of NAME_AFTER) {
        const m = re.exec(name);
        if (m?.[1]) {
          name = m[1];
          hit = true;
          break;
        }
      }
      if (hit) {
        name = name.replace(/^(?:[Tt]he\s+)?(?:(?:legal\s+)?(?:company|firm|entity|business))\s+(?:(?:called|named)\s+)?(?=\S)/, "");
        name = name.split(/(?:,|;|\.)?\s+(?:and|or|but)\s+(?:what|is|was|who|when|where|which|its?|if|whether|give|tell|has|does)\b|[;?]|,\s+(?:what|is|was|who|when|where|which|its?|if)\b/i)[0] ?? name;
        name = name.split(/\.\s+(?=(?:Is|Are|What|When|Who|Where|Which|Please|Give|Tell|Include|Also|I|It)\s)/)[0] ?? name;
        const before = stripLocation(name, given);
        const cut = cutTail(name);
        if (cut !== name) {
          // The place often sits in the part that is cut off: "... still active in Germany".
          const tail = stripLocation(`x ${name.slice(cut.length)}`, given);
          out.place = tail?.place ?? before?.place ?? null;
          name = cut;
        }
        name = name.replace(/['’]s\s+(?:registered|registration|company|incorporation|status|address|legal|current)\b.*$/i, "").replace(/['’]s$/i, "");
      } else if (out.number) {
        name = "";
      }
    }
  }

  name = name.replace(/^[\s,;:"“”]+|[\s,;:?]+$/g, "").trim();
  name = new RegExp(`^${SINGLE_QUOTED.source}$`, "u").exec(name)?.[1] ?? name;
  if (out.number && isSentence && namesNobody(name)) name = "";
  if (name && !(out.number === text)) {
    const located = stripLocation(name, given);
    if (located) {
      out.place ??= located.place;
      out.names.push(located.name);
    }
    out.names.push(name);
  }
  if (out.number === text) out.names.push(text);
  if (!out.place) {
    // "UK company number 123", "the German company ..."
    const m = /\b(UK|USA?|U\.S\.A?\.?)\b/.exec(text);
    if (isSentence && m?.[1]) out.place = parsePlace(m[1].replace(/\./g, ""));
  }
  out.names = [...new Set(out.names.filter((n) => /[\p{L}\p{N}]/u.test(n)).map((n) => n.slice(0, 200)))];
  return out;
}

// ---------------------------------------------------------------- GLEIF records

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Json) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);

type NameKind = "current" | "other language" | "transliterated" | "trading" | "previous";
interface Entity {
  lei: string;
  legalName: string;
  names: { name: string; kind: NameKind }[];
  registrationId: string | null;
  jurisdiction: string | null;
  country: string | null;
  sub: string | null;
  hqCountry: string | null;
  /** Country of the legal address. A branch has it in the host country, its jurisdiction in the home country. */
  addressCountry: string | null;
  branch: boolean;
  /** GLEIF holds subsidiaries of this entity, so it heads a group or a part of one. */
  parent: boolean;
  /** Securities with an ISIN are linked to the record. */
  listed: boolean;
  address: string | null;
  status: string | null;
  created: string | null;
  leiStatus: string | null;
  updated: string | null;
  renewal: string | null;
  successors: { lei: string | null; name: string | null }[];
  category: string | null;
  /** Name of the register that issued `registrationId`. */
  registeredAt: string | null;
  /** Newest first. */
  events: LegalEvent[];
  /** When and why the entity ceased, for an inactive one. */
  ended: { date: string | null; reason: string | null };
  /** `created` is only the day on which the LEI was issued, which says nothing about the age of the company. */
  createdIsLeiDate: boolean;
}

const NAME_KINDS: Record<string, NameKind> = {
  PREVIOUS_LEGAL_NAME: "previous",
  TRADING_OR_OPERATING_NAME: "trading",
  ALTERNATIVE_LANGUAGE_LEGAL_NAME: "other language",
};

/**
 * GLEIF turns the local midnight of a creation date into UTC ("22:00Z" the day before), so there late hours
 * mean the next day. Registration timestamps are real moments and keep their UTC day.
 */
function toDay(v: unknown, localMidnight = false): string | null {
  const s = str(v);
  if (!s) return null;
  const t = Date.parse(s);
  if (Number.isNaN(t)) return null;
  const d = new Date(t);
  if (localMidnight && /T/.test(s) && d.getUTCHours() > 12) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

function formatAddress(v: unknown): string | null {
  const a = obj(v);
  const country = str(a.country);
  const lines = [str(a.mailRouting), ...arr(a.addressLines).map(str), str(a.city)];
  const region = str(a.region);
  const state = region ? SUBDIVISIONS[region] : undefined;
  const parts = [...lines, state ?? null, str(a.postalCode), country ? countryName(country) : null];
  const seen = new Set<string>();
  const kept = parts.filter((p, i): p is string => {
    // The country stays even when the city has the same name: Luxembourg, Singapore, Monaco.
    if (!p || (seen.has(p.toLowerCase()) && i !== parts.length - 1)) return false;
    seen.add(p.toLowerCase());
    return true;
  });
  return kept.length ? kept.join(", ") : null;
}

/** Legal events of all groups, newest first. */
function readEvents(groups: unknown): LegalEvent[] {
  return arr(groups).flatMap((g) => arr(obj(g).events)).map(obj)
    .map((v) => ({ type: str(v.type) ?? "", status: str(v.status) ?? "UNKNOWN", effective_date: toDay(v.effectiveDate, true) }))
    .filter((v) => v.type)
    .sort((a, b) => (b.effective_date ?? "").localeCompare(a.effective_date ?? ""));
}

/** British records say only "GB"; the company number tells which of the three registers it is. */
function britishRegister(id: string | null): string | null {
  if (!id) return null;
  if (/^S[COL]\d/i.test(id)) return "GB-SCT";
  if (/^(?:NI|NC|R)\d/i.test(id)) return "GB-NIR";
  return /^(?:OC\d{6}|\d{8})$/i.test(id) ? "GB-EAW" : null;
}

function toEntity(record: unknown): Entity | null {
  const at = obj(obj(record).attributes);
  const e = obj(at.entity);
  const reg = obj(at.registration);
  const lei = str(at.lei) ?? str(obj(record).id);
  const legalName = str(obj(e.legalName).name);
  if (!lei || !legalName) return null;
  const names: Entity["names"] = [{ name: legalName, kind: "current" }];
  for (const o of arr(e.otherNames).map(obj)) {
    const name = str(o.name);
    if (name) names.push({ name, kind: NAME_KINDS[str(o.type) ?? ""] ?? "trading" });
  }
  for (const o of arr(e.transliteratedOtherNames).map(obj)) {
    const name = str(o.name);
    if (name) names.push({ name, kind: "transliterated" });
  }
  const registeredAs = str(e.registeredAs);
  const registrationId = registeredAs ?? str(reg.validatedAs);
  const authority = obj(registeredAs ? e.registeredAt : reg.validatedAt);
  const created = toDay(e.creationDate, true);
  const jurisdiction = str(e.jurisdiction)?.toUpperCase() ?? null;
  const country = jurisdiction?.slice(0, 2) ?? str(obj(e.legalAddress).country);
  const status = str(e.status);
  const links = obj(obj(record).relationships);
  const successors = [...arr(e.successorEntities), e.successorEntity]
    .map(obj)
    .map((s) => ({ lei: str(s.lei), name: str(s.name) }))
    .filter((s) => s.lei || s.name);
  return {
    lei,
    legalName,
    names,
    registrationId,
    jurisdiction,
    country,
    sub: jurisdiction?.includes("-") ? jurisdiction : country === "GB" ? britishRegister(registrationId) : null,
    hqCountry: str(obj(e.headquartersAddress).country),
    addressCountry: str(obj(e.legalAddress).country),
    category: str(e.category),
    registeredAt: registrationId ? (authorityName(str(authority.id)) ?? str(authority.other)) : null,
    events: readEvents(e.eventGroups),
    ended: { date: toDay(obj(e.expiration).date, true), reason: str(obj(e.expiration).reason) },
    createdIsLeiDate: created !== null && [toDay(reg.initialRegistrationDate), toDay(reg.initialRegistrationDate, true)].includes(created),
    branch: str(e.category) === "BRANCH",
    parent: "direct-children" in links || "ultimate-children" in links,
    listed: "isins" in links,
    address: formatAddress(e.legalAddress),
    status: status === "NULL" ? null : status,
    created,
    leiStatus: str(reg.status),
    updated: toDay(reg.lastUpdateDate),
    renewal: toDay(reg.nextRenewalDate),
    successors: successors.filter((s, i) => successors.findIndex((o) => o.lei === s.lei && o.name === s.name) === i),
  };
}

// ---------------------------------------------------------------- HTTP

/** What is kept of an answer. The whole page is several times larger. */
interface Digest {
  entities: Entity[];
  total: number;
  /** Suggested names, for a spelling request. */
  names: string[];
  date: string | null;
}
interface Cached {
  body: Digest;
  at: number;
  /** Estimated size in memory. */
  bytes: number;
}
interface Shared {
  done: Map<string, Cached>;
  bytes: number;
  /** Requests under way, so that equal questions arriving together cost one call. */
  pending: Map<string, Promise<Cached>>;
}
/** One store per fetch implementation, so that an injected fetch never sees real data. */
const stores = new WeakMap<typeof fetch, Shared>();

/** GLEIF can report a failure inside a 200 answer. That must not read as "nothing found". */
function digest(url: string, body: unknown, status: number): Digest {
  const b = obj(body);
  if (!Array.isArray(b.data) || arr(b.errors).length || (b.errors && !Array.isArray(b.errors))) {
    throw new UpstreamError("GLEIF sent an answer in an unexpected format.", status);
  }
  if (!url.startsWith(`${API}/lei-records`)) {
    const names = b.data.map((row) => str(obj(obj(row).attributes).value)).filter((n) => n !== null);
    return { entities: [], total: 0, names, date: null };
  }
  const date = str(obj(obj(b.meta).goldenCopy).publishDate);
  if (!date) throw new UpstreamError("GLEIF sent an answer without the date of its data.", status);
  const entities = b.data.map(toEntity).filter((e) => e !== null);
  if (b.data.length && !entities.length) throw new UpstreamError("GLEIF sent records that could not be read.", status);
  return { entities, total: Number(obj(obj(b.meta).pagination).total ?? entities.length) || entities.length, names: [], date };
}

function drop(shared: Shared, url: string): void {
  shared.bytes -= shared.done.get(url)?.bytes ?? 0;
  shared.done.delete(url);
}
/** Keeps an answer, and makes room by dropping expired answers first and then the oldest ones. */
function keep(shared: Shared, url: string, entry: Cached): void {
  drop(shared, url);
  if (entry.bytes > CACHE_MAX_BYTES / 4) return;
  for (const [key, old] of shared.done) if (entry.at - old.at >= CACHE_TTL_MS) drop(shared, key);
  for (const key of shared.done.keys()) {
    if (shared.done.size < CACHE_MAX && shared.bytes + entry.bytes <= CACHE_MAX_BYTES) break;
    drop(shared, key);
  }
  shared.done.set(url, entry);
  shared.bytes += entry.bytes;
}

class Client {
  calls = 0;
  dataDate: string | null = null;
  retrievedAt: string;
  readonly #fetch: typeof fetch;
  readonly #now: () => Date;
  readonly #shared: Shared;
  readonly #end = performance.now() + DEADLINE_MS;

  constructor(fetchFn: typeof fetch, now: () => Date) {
    this.#fetch = fetchFn;
    this.#now = now;
    this.retrievedAt = now().toISOString();
    let shared = stores.get(fetchFn);
    if (!shared) stores.set(fetchFn, (shared = { done: new Map(), bytes: 0, pending: new Map() }));
    this.#shared = shared;
  }

  get left(): number {
    return MAX_CALLS - this.calls;
  }

  async get(url: string): Promise<Digest> {
    const { done, pending } = this.#shared;
    const now = this.#now().getTime();
    const hit = done.get(url);
    if (hit && now - hit.at >= 0 && now - hit.at < CACHE_TTL_MS) return this.#note(hit);
    let request = pending.get(url);
    if (!request) {
      request = this.#load(url).finally(() => pending.delete(url));
      pending.set(url, request);
    }
    return this.#note(await request);
  }

  async #load(url: string): Promise<Cached> {
    for (let attempt = 0; ; attempt++) {
      const time = this.#end - performance.now();
      if (this.left <= 0 || time < 100) throw new UpstreamError("GLEIF did not answer within the allowed time or number of requests.");
      this.calls++;
      const again = attempt === 0 && this.left > 0;
      let res: Response;
      let body: unknown;
      try {
        res = await this.#fetch(url, {
          headers: { accept: "application/vnd.api+json", "user-agent": "nomos/0.1" },
          signal: AbortSignal.timeout(Math.ceil(Math.min(TIMEOUT_MS, time))),
        });
        if (res.ok) body = await res.json();
        else await res.body?.cancel();
      } catch (err) {
        if (again) continue;
        const timeout = err instanceof Error && err.name === "TimeoutError";
        throw new UpstreamError(timeout ? "GLEIF did not answer in time." : "GLEIF could not be reached or sent an unreadable answer.", null, { cause: err });
      }
      if (res.ok) {
        const kept = digest(url, body, res.status);
        // Two bytes a character, and about as much again for objects and pointers.
        const entry = { body: kept, at: this.#now().getTime(), bytes: 1000 + 4 * (url.length + JSON.stringify(kept).length) };
        keep(this.#shared, url, entry);
        return entry;
      }
      if (!again || (res.status !== 429 && res.status < 500)) throw new UpstreamError(`GLEIF answered with HTTP ${res.status}.`, res.status);
      const asked = Number(res.headers.get("retry-after"));
      await new Promise((r) => setTimeout(r, Number.isFinite(asked) && asked > 0 ? Math.min(asked * 1000, 3000) : 600));
    }
  }

  #note(entry: Cached): Digest {
    if (entry.body.date) {
      this.dataDate = entry.body.date;
      this.retrievedAt = new Date(entry.at).toISOString();
    }
    return entry.body;
  }

  async records(filters: Record<string, string>, page = 1): Promise<{ entities: Entity[]; total: number; url: string }> {
    const url = recordsUrl(filters, page);
    const { entities, total } = await this.get(url);
    return { entities, total, url };
  }

  /** Names GLEIF suggests for a misspelt one. */
  async fuzzy(q: string): Promise<string[]> {
    return (await this.get(`${API}/fuzzycompletions?${new URLSearchParams({ field: "entity.legalName", q })}`)).names;
  }
}

function recordsUrl(filters: Record<string, string>, page = 1): string {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(filters)) p.set(`filter[${k}]`, v);
  p.set("page[size]", String(PAGE_SIZE));
  if (page > 1) p.set("page[number]", String(page));
  return `${API}/lei-records?${p}`;
}
const recordUrl = (lei: string): string => `${API}/lei-records/${lei}`;
const pageUrl = (lei: string): string => `https://search.gleif.org/#/record/${lei}`;

/**
 * GLEIF reads a jurisdiction filter word by word, so "DE" also returns Delaware (US-DE). Where a code is
 * shared with a US state or a Canadian province, the country of the legal address is used instead.
 */
const SHARED_CODES = new Set(Object.keys(SUBDIVISIONS).filter((c) => /^(?:US|CA)-/.test(c)).map((c) => c.slice(3)));
function countryFilter(place: Place | null): Record<string, string> {
  if (!place) return {};
  return SHARED_CODES.has(place.country)
    ? { "entity.legalAddress.country": place.country }
    : { "entity.jurisdiction": place.country };
}

// ---------------------------------------------------------------- scoring names

const GENERIC = new Set(
  ("group holding holdings company companies co international global worldwide the and of de " +
    "grup grubu gruppe groupe corporation enterprises").split(" "),
);
/** Common business words say little about which company is meant. */
const COMMON = new Set(
  ("trading services service bank capital partners investment investments management solutions industries " +
    "technology technologies systems energy finance financial insurance fund trust properties consulting " +
    "logistics construction foods motors medical digital media sanayi ticaret ithalat ihracat pazarlama").split(" "),
);
const weight = (token: string): number => (GENERIC.has(token) ? 0.3 : COMMON.has(token) ? 0.55 : 1);

/** One name is asked for its words, forms and folded text many times over while a page is scored. */
const normalized = new Map<string, NormalizedName>();
function norm(name: string): NormalizedName {
  let n = normalized.get(name);
  if (!n) {
    if (normalized.size >= 1000) normalized.clear();
    normalized.set(name, (n = normalizeName(name)));
  }
  return n;
}

const core = (name: string): string[] => {
  const tokens = norm(name).tokens;
  const kept = tokens.filter((t) => t !== "the" && t !== "and");
  return kept.length ? kept : tokens;
};
const compact = (name: string): string => core(name).join("");

/** Words as written, legal form included, so "Ford Motor Company" and "Motor Company Ford" hold the same ones. */
const written = (name: string): string[] => norm(name).folded.split(" ").filter((t) => t && t !== "the" && t !== "and");
const isGeneric = (name: string): boolean => core(name).every((t) => weight(t) < 1);
/** One word without a legal form: "Bosch". "Company" alone says nothing about the form. */
const isBare = (name: string): boolean => core(name).length === 1 && norm(name).legalForms.every((f) => f === "co");

/** Latin spellings of one name from another alphabet differ in these letters: Neftochim, Neftokhim, Neftohim. */
const romanised = (name: string): string =>
  compact(name).replace(/[ck]h/g, "h").replace(/ph/g, "f").replace(/x/g, "ks").replace(/w/g, "v").replace(/ou/g, "u").replace(/[yj]/g, "i").replace(/(.)\1+/g, "$1");
const NON_LATIN = /[\p{Script=Cyrillic}\p{Script=Greek}\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Georgian}\p{Script=Armenian}]/u;

/** "Mueller" and "Müller": an umlaut written as two letters, with both folded to the plain vowel. */
const plainVowels = (s: string): string => s.replace(/(?<![aeq])ue/g, "u").replace(/oe/g, "o").replace(/ae/g, "a");

/** "San. ve Tic." and the like stand for industry and trade in Turkish names. */
const TURKISH_SHORT = new Set("san tic ith ihr paz ve".split(" "));
/** The words that tell this company from others: "vestel" and "elektronik" in "Vestel Elektronik San. ve Tic. A.Ş.". */
function tellingWords(name: string): string[] {
  const tokens = core(name);
  const turkish = tokens.includes("tic") || tokens.includes("ticaret");
  return [...new Set(tokens.filter((t) => t.length > 2 && weight(t) === 1 && !(turkish && TURKISH_SHORT.has(t))))];
}

/** Legal forms written out, which cannot be a part of the name itself. */
const LONG_FORMS = (
  "anonim sirketi|limited sirketi|aktiengesellschaft|gesellschaft mit beschrankter haftung|societe anonyme|sociedad anonima|" +
  "societa per azioni|societa a responsabilita limitata|spolka akcyjna|spolka z ograniczona odpowiedzialnoscia|" +
  "naamloze vennootschap|besloten vennootschap|aktiebolag|aktieselskab|osakeyhtio|public limited company|joint stock company"
).split("|");
const BRANCH_WORDS = new Set("branch filiale zweigniederlassung niederlassung succursale sucursal sucursala subesi sube oddzial filial".split(" "));
/**
 * The name up to a legal form in its middle, when only a short name or a seat follows: "... Anonim Şirketi TÜPRAŞ",
 * "... Aktiengesellschaft in München". Null otherwise: "... Aktiengesellschaft Filiale London" is another record.
 */
function upToForm(name: string): string | null {
  const folded = norm(name).folded;
  for (const form of LONG_FORMS) {
    const at = ` ${folded} `.indexOf(` ${form} `);
    if (at < 1) continue;
    const tail = folded.slice(at + form.length).trim().split(" ").filter(Boolean);
    const [first = "", ...rest] = tail;
    const seatOnly = (first === "in" || first === "zu") && rest.length >= 1 && rest.length <= 2;
    const shortName = tail.length === 1 && first.length > 2 && weight(first) === 1 && !BRANCH_WORDS.has(first);
    return seatOnly || shortName ? folded.slice(0, at + form.length).trim() : null;
  }
  return null;
}

/** A short form in front of a name that has another form at its end may belong to the name: "KK Holding GmbH". */
function leadingForm(name: string): string | null {
  const n = norm(name);
  const first = n.folded.split(" ")[0] ?? "";
  return n.legalForms.length > 1 && first.length <= 3 && n.tokens[0] !== first ? first : null;
}

type Fit = "same" | "similar" | "contains" | "weak";
/** How a "same" name is the same. */
type Way = "as written" | "ordered" | "reordered" | "romanised" | "respelt";
interface Scored {
  entity: Entity;
  score: number;
  fit: Fit;
  way: Way;
  via: { name: string; kind: NameKind };
  formConflict: boolean;
  reasons: string[];
}

const KIND_PENALTY: Record<NameKind, number> = {
  current: 0, "other language": 0, transliterated: 0, trading: 0.05, previous: 0.05,
};

/** Legal forms that exist only in some countries. "Foo AG" asked for in France is not the French "Foo". */
const FORM_HOME: Record<string, string> = {
  ag: "DE AT CH LI LU", gmbh: "DE AT CH LI LU", bv: "NL BE CW SX AW BQ SR", nv: "NL BE CW SX AW BQ SR",
  ab: "SE FI AX", oy: "FI AX", oyj: "FI AX", asa: "NO", aps: "DK GL FO", spa: "IT CL DZ SM", kk: "JP",
};

interface NameScore { score: number; fit: Fit; way: Way; formConflict: boolean; subset: boolean }
function scoreName(query: string, name: string, country: string | null, foreignScript = false): NameScore {
  const cmp = compareNames(query, name, weight);
  const q = norm(query);
  const c = norm(name);
  const wq = written(query);
  const wc = written(name);
  let way: Way | null = null;
  if (wq.length && wq.join(" ") === wc.join(" ")) way = "as written";
  else if (compact(query) !== "" && compact(query) === compact(name)) way = "ordered";
  else if (cmp.exact || (wq.length && wq.toSorted().join(" ") === wc.toSorted().join(" "))) way = "reordered";
  else if (compact(query).length >= 5 && plainVowels(compact(query)) === plainVowels(compact(name))) way = "respelt";
  else if (foreignScript && compact(query).length >= 5 && romanised(query) === romanised(name)) way = "romanised";
  let formConflict = q.legalForms.length > 0 && c.legalForms.length > 0 && !q.legalForms.some((f) => c.legalForms.includes(f));
  const foreignForm =
    c.legalForms.length === 0 && country !== null && q.legalForms.some((f) => FORM_HOME[f] && !FORM_HOME[f].split(" ").includes(country));
  formConflict ||= foreignForm;
  if (way) {
    const leadQ = leadingForm(query);
    const leadC = leadingForm(name);
    const looser =
      way === "reordered" || way === "romanised" || way === "respelt" ||
      // "Merkur GmbH" is asked for and the record says only "Merkur": it fits, but not as well as "Merkur GmbH".
      (q.legalForms.length > 0 && c.legalForms.length === 0) ||
      (leadQ !== null && !wc.includes(leadQ)) || (leadC !== null && !wq.includes(leadC));
    return { score: formConflict ? 0.86 : looser ? 0.95 : 1, fit: "same", way, formConflict, subset: true };
  }
  const have = new Set(core(name));
  const asked = core(query);
  const extras = [...have].filter((t) => !asked.includes(t));
  if (asked.length > 0 && asked.every((t) => have.has(t)) && asked.some((t) => weight(t) === 1)) {
    const onlyGeneric = extras.every((t) => GENERIC.has(t));
    // A full legal name with a legal form names one company; its subsidiaries are different ones.
    const usable = onlyGeneric || q.legalForms.length === 0;
    const score = onlyGeneric ? 0.82 : Math.max(0.5, 0.78 - 0.05 * extras.length);
    return { score: usable ? score : Math.min(score, 0.6), fit: usable ? "contains" : "weak", way: "ordered", formConflict, subset: true };
  }
  const score = Math.min(cmp.score, 0.9);
  return { score, fit: score >= 0.8 ? "similar" : "weak", way: "ordered", formConflict, subset: false };
}

const KIND_WORDS: Record<NameKind, string> = {
  current: "current legal name",
  "other language": "legal name in another language",
  transliterated: "transliterated legal name",
  trading: "trading name",
  previous: "previous legal name",
};

const WAY_WORDS: Record<Way, string> = {
  "as written": "", ordered: "", reordered: "It has the same words in another order.",
  romanised: "It is the same name in another Latin spelling of the original alphabet.",
  respelt: "It is the same name with an umlaut written another way, such as ue for ü.",
};

/** `corrected` is the query with a likely misspelling repaired; it never counts as the name asked for. */
function scoreEntity(queries: string[], entity: Entity, corrected: string | null = null): Scored | null {
  let best: Scored | null = null;
  const foreignScript = NON_LATIN.test(entity.legalName);
  for (const query of queries) {
    for (const via of entity.names) {
      let s = scoreName(query, via.name, entity.country, foreignScript);
      const short = s.fit === "same" ? null : upToForm(via.name);
      const cut = short ? scoreName(query, short, entity.country, foreignScript) : null;
      const addition = cut?.fit === "same";
      if (cut && addition) s = { ...cut, score: Math.min(cut.score, 0.95) };
      const score = Math.max(0, s.score - KIND_PENALTY[via.kind]);
      if (best && score <= best.score) continue;
      const what = `${KIND_WORDS[via.kind]} "${via.name}"`;
      const reasons: string[] = [];
      if (s.fit === "same") reasons.push(`The name asked for matches the ${what}.`);
      else if (s.fit === "contains") reasons.push(`The ${what} contains the name asked for, plus other words.`);
      else if (s.subset) reasons.push(`The ${what} contains the name asked for, plus other words, so it may be another company.`);
      else reasons.push(`The ${what} is only similar to the name asked for.`);
      if (addition) reasons.push("The register adds a short name or a seat after the legal form.");
      if (s.fit === "same" && WAY_WORDS[s.way]) reasons.push(WAY_WORDS[s.way]);
      if (via.kind === "previous") reasons.push(`The current legal name is "${entity.legalName}".`);
      if (s.formConflict) reasons.push("The legal form differs from the one asked for.");
      best = { entity, score, fit: s.fit, way: s.way, via, formConflict: s.formConflict, reasons };
    }
  }
  if (corrected && best?.fit !== "same") {
    for (const via of entity.names) {
      if (compact(via.name) !== compact(corrected)) continue;
      const formConflict = scoreName(queries[0] ?? "", via.name, entity.country).formConflict;
      best = {
        entity, score: (formConflict ? 0.8 : 0.88) - KIND_PENALTY[via.kind], fit: "similar", way: "ordered", via, formConflict,
        reasons: [`The ${KIND_WORDS[via.kind]} "${via.name}" matches if the name asked for is misspelt.`],
      };
      break;
    }
  }
  if (!best) return null;
  if (entity.status === "INACTIVE") {
    best.score = Math.max(0, best.score - 0.04);
    best.reasons.push("The entity is recorded as inactive.");
  }
  best.score = Math.round(best.score * 1000) / 1000;
  return best;
}

type SubFit = "agrees" | "unknown" | "differs";
function subFit(e: Entity, place: Place | null): SubFit {
  if (!place?.sub) return "agrees";
  // A branch counts by its address, and its record names only the state of the head office.
  if (!e.sub || (e.branch && e.country !== place.country)) return "unknown";
  if (e.sub === place.sub) return "agrees";
  const eaw = new Set(["GB-ENG", "GB-WLS", "GB-EAW"]);
  return eaw.has(e.sub) && eaw.has(place.sub) ? "agrees" : "differs";
}

const isDuplicate = (e: Entity): boolean => e.leiStatus === "DUPLICATE";
const isAnnulled = (e: Entity): boolean => e.leiStatus === "ANNULLED";

/** Drops records GLEIF itself has withdrawn when a valid record for the same name is there. */
function dropWithdrawn(list: Scored[]): Scored[] {
  const live = list.filter((s) => !isDuplicate(s.entity) && !isAnnulled(s.entity));
  return list.filter((s) => {
    if (live.includes(s)) return true;
    if (live.some((l) => s.entity.successors.some((x) => x.lei === l.entity.lei))) return false;
    return !live.some((l) => l.score >= s.score);
  });
}

function rank(list: Scored[], place: Place | null): Scored[] {
  const order: Record<SubFit, number> = { agrees: 0, unknown: 1, differs: 2 };
  return dropWithdrawn(list).sort(
    (a, b) =>
      (a.fit === "same" ? 0 : 1) - (b.fit === "same" ? 0 : 1) ||
      order[subFit(a.entity, place)] - order[subFit(b.entity, place)] ||
      b.score - a.score ||
      (a.way === "as written" ? 0 : 1) - (b.way === "as written" ? 0 : 1) ||
      a.entity.legalName.length - b.entity.legalName.length ||
      (a.entity.lei < b.entity.lei ? -1 : 1),
  );
}

// ---------------------------------------------------------------- register numbers

const canon = (s: string): string => s.toUpperCase().replace(/[^\p{L}\p{N}]/gu, "");
const numberPrefix = (s: string): string => /^[A-Z]+/.exec(canon(s))?.[0] ?? "";
const bareNumber = (s: string): string => canon(s).replace(/^[A-Z]+/, "").replace(/^0+(?=.)/, "");
/** Prefixes that only announce a number and are not part of it. */
const LABEL = new Set(
  "NO NR CRN CIN KVK SIREN SIRET RCS ACN ABN ARBN UEN OGRN INN ICO CVR BCE KBO KRS EIN MERSIS NUMBER".split(" "),
);

function numberVariants(input: string): string[] {
  const raw = input.trim().replace(/^(?:number|no|nr|#)[.:\s]+(?=\S)/i, "").replace(/[,!<>*]/g, "").replace(/\.{2,}/g, ".");
  const c = canon(raw);
  const prefix = numberPrefix(raw);
  const digits = c.replace(/^[A-Z]+/, "");
  const bare = bareNumber(raw);
  const out = [raw, c, digits, bare];
  if (/^HR[AB]$/.test(prefix)) out.push(`${prefix} ${bare}`);
  if (/^\d+$/.test(digits)) {
    if (bare.length < 8 && (prefix === "" || LABEL.has(prefix))) out.push(bare.padStart(8, "0"));
    if (/^(?:SC|NI|OC|SO)$/.test(prefix)) out.push(prefix + bare.padStart(6, "0"));
    if (digits.length === 9) {
      const g = digits.match(/\d{3}/g) ?? [];
      out.push(g.join(" "), `CHE-${g.join(".")}`);
    }
    // Separators as national registers print them: Sweden, Belgium, Finland, Japan, South Korea, Argentina, Brazil.
    const cut = (sizes: number[], marks: string): string => {
      let at = 0;
      return sizes.map((n, i) => (i ? (marks[i - 1] ?? "") : "") + digits.slice(at, (at += n))).join("");
    };
    if (digits.length === 10) out.push(cut([6, 4], "-"), cut([4, 3, 3], ".."));
    if (digits.length === 8) out.push(cut([7, 1], "-"));
    if (digits.length === 12) out.push(cut([4, 2, 6], "--"));
    if (digits.length === 13) out.push(cut([6, 7], "-"));
    if (digits.length === 11) out.push(cut([2, 8, 1], "--"));
    if (digits.length === 14) out.push(cut([2, 3, 3, 4, 2], "../-"));
  }
  return [...new Set(out.filter((v) => v.replace(/\D/g, "").length > 0))];
}

/** 1 for the same number, 0.9 when only a prefix, spacing or leading zeros differ, 0 otherwise. */
function numberFit(asked: string, id: string | null): number {
  if (!id) return 0;
  if (canon(asked) === canon(id)) return 1;
  if (bareNumber(asked) !== bareNumber(id)) return 0;
  const a = numberPrefix(asked);
  const b = numberPrefix(id);
  if (a === b || LABEL.has(a) || LABEL.has(b)) return 1;
  return a === "" || b === "" ? 0.9 : 0;
}

// ---------------------------------------------------------------- writing the answer

function day(iso: string | null): string {
  return iso ? iso.slice(0, 10) : "an unstated date";
}

/** Text of the caller or of the register. Marks inside it are weakened, so that it cannot end the quotation and pose as our words. */
const quote = (s: string): string => {
  const plain = s.replace(/["“”„«»]/g, "'").replace(/\p{Cf}/gu, "").replace(/\s+/g, " ").trim();
  return `"${plain.length > 120 ? `${plain.slice(0, 119)}…` : plain}"`;
};
const list = (items: string[]): string =>
  items.length <= 1 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;

/**
 * Event types of GLEIF's LEI-CDF 3.1 after which the directors have normally lost control of the company, or are
 * giving it up. The list ends there; the other types are changes of name, address or form, and mergers.
 */
const PROCEEDINGS: Record<string, string> = {
  LIQUIDATION: "IN LIQUIDATION", BANKRUPTCY: "IN BANKRUPTCY PROCEEDINGS", INSOLVENCY: "IN INSOLVENCY PROCEEDINGS",
  VOLUNTARY_ARRANGEMENT: "IN AN ARRANGEMENT WITH ITS CREDITORS", DISSOLUTION: "BEING DISSOLVED",
};
/** How an entity ended, by type of event and by the older "expiration" reason. */
const ENDINGS: Record<string, string> = {
  DISSOLUTION: "dissolved", LIQUIDATION: "liquidated", BANKRUPTCY: "bankrupt", INSOLVENCY: "insolvent",
  ABSORPTION: "absorbed by another company", MERGERS_AND_ACQUISITIONS: "merged or acquired", BREAKUP: "broken up",
  TRANSFORMATION_SUBSIDIARY_TO_BRANCH: "turned into a branch", ACQUISITION_BRANCH: "acquired as a branch",
  DISSOLVED: "dissolved", CORPORATE_ACTION: "merged or acquired",
};

/** The newest proceeding that is still open. A later entry of the same type that is completed or withdrawn closes it. */
function openProceeding(e: Entity): LegalEvent | null {
  return e.events.find((v, i) =>
    PROCEEDINGS[v.type] && v.status === "IN_PROGRESS" && !e.events.slice(0, i).some((later) => later.type === v.type && later.status !== "IN_PROGRESS"),
  ) ?? null;
}
const closedProceeding = (e: Entity): LegalEvent | null => e.events.find((v) => PROCEEDINGS[v.type] && v.status === "COMPLETED") ?? null;

/** "dissolved on 2021-07-08", for an entity that is no longer active. */
function ending(e: Entity): string | null {
  const event = e.events.find((v) => ENDINGS[v.type] && v.status !== "WITHDRAWN_CANCELLED");
  const what = event ? ENDINGS[event.type] : ENDINGS[e.ended.reason ?? ""];
  const date = event?.effective_date ?? e.ended.date;
  return what ? `${what}${date ? ` on ${date}` : ""}` : date ? `since ${date}` : null;
}

function activeOf(e: Entity): boolean | null {
  if (isAnnulled(e) || isDuplicate(e)) return null;
  // In liquidation the company still exists, but "active" would be read as "safe to deal with".
  if (e.status === "ACTIVE") return openProceeding(e) ? null : true;
  return e.status === "INACTIVE" ? false : null;
}

/** One or two words on the status, for lists of candidates. */
function statusWord(e: Entity): string {
  const open = e.status === "ACTIVE" ? openProceeding(e) : null;
  if (open) return (PROCEEDINGS[open.type] ?? "").toLowerCase();
  return `${e.status?.toLowerCase() ?? "status unknown"}${e.status === "ACTIVE" && e.leiStatus === "LAPSED" ? ", LEI lapsed" : ""}`;
}

/** What to call the entity in a sentence, and a remark when it is not a company. */
const KINDS: Record<string, { word: string; note: string | null }> = {
  BRANCH: { word: "branch", note: null },
  SOLE_PROPRIETOR: { word: "sole trader", note: "It is recorded as a sole proprietor: an individual in business, not a company." },
  FUND: { word: "fund", note: "It is recorded as a fund or a part of one, not as an operating company." },
  RESIDENT_GOVERNMENT_ENTITY: { word: "government entity", note: "It is recorded as a government entity, not as a company." },
  INTERNATIONAL_ORGANIZATION: { word: "international organisation", note: "It is recorded as an international organisation, not as a company." },
};

function leiStatusNote(e: Entity): string | null {
  switch (e.leiStatus) {
    case "LAPSED": {
      const due = `Its LEI registration has lapsed (renewal was due ${day(e.renewal)}), so these details may not have been rechecked since.`;
      return activeOf(e) === true
        ? `${due} A lapsed LEI only means that it was not renewed, not that the company is dissolved; but a later insolvency or closure would not show here.`
        : due;
    }
    case "RETIRED":
      return "Its LEI registration is retired, which GLEIF uses for entities that have ceased to operate.";
    case "MERGED":
      return "Its LEI registration is marked as merged into another entity.";
    case "ANNULLED":
      return "This LEI was annulled, meaning it was issued in error or should not be used, so the record does not show whether the company is active.";
    case "DUPLICATE":
      return "This LEI is a duplicate: the same entity holds another LEI, which should be used instead.";
    default:
      return null;
  }
}

function successorNote(e: Entity): string | null {
  if (!e.successors.length) return null;
  const who = e.successors.map((s) => (s.name && s.lei ? `${s.name} (LEI ${s.lei})` : (s.name ?? `LEI ${s.lei}`)));
  return `Successor on record: ${list(who)}.`;
}

/** null when no place was asked for, and when the record does not say which part of the country it belongs to. */
function inPlace(e: Entity, place: Place | null): boolean | null {
  if (!place) return null;
  if (!inCountry(e, place)) return false;
  const fit = subFit(e, place);
  return fit === "unknown" ? null : fit === "agrees";
}

function toCandidate(s: Scored, place: Place | null): RegistryCandidate {
  const e = s.entity;
  return {
    legal_name: e.legalName,
    lei: e.lei,
    registration_id: e.registrationId,
    jurisdiction: e.jurisdiction,
    entity_status: e.status ?? `UNKNOWN (LEI record ${e.leiStatus ?? "without status"})`,
    score: s.score,
    reasons: s.reasons,
    url: recordUrl(e.lei),
    page: pageUrl(e.lei),
    in_jurisdiction: inPlace(e, place),
  };
}

interface Draft {
  verdict: Verdict;
  matched: Scored | null;
  candidates: Scored[];
  summary: string;
  reasons: string[];
  url: string;
  /** How many candidates fit equally well, when that is more than the list shows. */
  total?: number;
}

/** For a legal name in another alphabet: the Latin name on the same record. */
function latinName(e: Entity): string | null {
  if (/\p{Script=Latin}{2}/u.test(e.legalName)) return null;
  return e.names.find((n) => (n.kind === "other language" || n.kind === "transliterated") && /\p{Script=Latin}{2}/u.test(n.name))?.name ?? null;
}
/** The legal name, with a Latin spelling from the register when the name is in another script. */
function shown(e: Entity): string {
  const latin = latinName(e);
  return latin ? `${latin} (${e.legalName})` : e.legalName;
}
/** Where it is registered, as exactly as the record allows. */
const seat = (e: Entity): string => placeName(e.branch && e.addressCountry ? e.addressCountry : (e.sub ?? e.jurisdiction ?? e.country));

function briefly(s: Scored): string {
  const e = s.entity;
  const former = s.via.kind === "previous" ? `, formerly ${quote(s.via.name)}` : "";
  // German numbers say little without the court.
  const id = e.registrationId ? `register number ${e.registrationId}${perCourt(e) && e.registeredAt ? ` at ${e.registeredAt}` : ""}, ` : "";
  return `${shown(e)}${former} (${seat(e)}, ${id}${statusWord(e)}, LEI ${e.lei})`;
}

/** The status, with everything that qualifies it: the first sentence is what gets quoted. */
function firstSentence(e: Entity, word: string): string {
  const where = `in ${seat(e)}`;
  const by = "according to the GLEIF register of legal entities";
  const active = activeOf(e);
  if (active === false) {
    const end = ending(e);
    return `${shown(e)} is registered but INACTIVE ${where}${end ? ` (${end})` : ""}, ${by}.`;
  }
  const open = e.status === "ACTIVE" ? openProceeding(e) : null;
  if (active === null && open) {
    return `${shown(e)} is registered ${where} but is ${PROCEEDINGS[open.type]}${open.effective_date ? ` (effective date on record: ${open.effective_date})` : ""}, ${by}.`;
  }
  if (active === null) return `${shown(e)} has a record, but without a usable status, ${where}, ${by}.`;
  const doubts: string[] = [];
  const closed = closedProceeding(e);
  if (closed) doubts.push(`the record also shows a completed ${closed.type.toLowerCase().replace(/_/g, " ")}${closed.effective_date ? ` of ${closed.effective_date}` : ""}`);
  if (e.leiStatus === "LAPSED") doubts.push(`its LEI lapsed${e.renewal ? ` in ${e.renewal.slice(0, 4)}` : ""}, so this has not been confirmed since`);
  return doubts.length
    ? `${shown(e)} is marked as an active registered ${word} ${where}, ${by}, but ${doubts.join(", and ")}.`
    : `${shown(e)} is an active registered ${word} ${where}, ${by}.`;
}

/** The date of birth of the company, or why there is none. */
function dateFact(e: Entity): string {
  if (!e.created) return "no incorporation date on record";
  if (e.createdIsLeiDate) return `no incorporation date on record (the only date given, ${e.created}, is the day the LEI was issued)`;
  return e.category === "GENERAL" || e.category === "BRANCH" || !e.category ? `incorporation date on record ${e.created}` : `start date on record ${e.created}`;
}

/** The register to ask about an entity. A branch stands in that of the country where it is. */
const registerOf = (e: Entity): { name: string; url: string } | null =>
  nationalRegister(e.branch && e.addressCountry ? e.addressCountry : (e.country ?? ""), e.branch ? null : e.sub);
/** The next step when the register leaves the question open. */
function askThere(e: Entity): string | null {
  const next = registerOf(e);
  return next ? `For its present status, ask the official source: ${next.name}, ${next.url}` : null;
}
/** Active without a doubt, or inactive: there is nothing left to ask. */
const settled = (e: Entity): boolean => activeOf(e) === false || (activeOf(e) === true && e.leiStatus !== "LAPSED" && !closedProceeding(e));

function describe(s: Scored, notes: string[], dataDate: string | null): string {
  const e = s.entity;
  const kind = KINDS[e.category ?? ""] ?? { word: "entity", note: null };
  const parts = [firstSentence(e, kind.word)];
  if (e.branch) {
    parts.push(`It is recorded as a branch, not as a separate company${e.country && e.country !== e.addressCountry ? `; its legal jurisdiction is ${placeName(e.jurisdiction)}` : ""}.`);
  }
  if (kind.note) parts.push(kind.note);
  parts.push(...notes);
  const successor = successorNote(e);
  if (successor) parts.push(successor);
  const facts = [
    e.registrationId ? `register number ${e.registrationId}${e.registeredAt ? ` (${e.registeredAt})` : ""}` : "no register number on record",
    dateFact(e),
    e.address ? `registered address ${e.address}` : null,
    `LEI ${e.lei}`,
  ].filter((f) => f !== null);
  parts.push(`Details: ${facts.join("; ")}.`);
  const leiNote = leiStatusNote(e);
  if (leiNote) parts.push(leiNote);
  const next = settled(e) ? null : askThere(e);
  if (next) parts.push(`${next}.`);
  parts.push(`Source: GLEIF, data of ${day(dataDate)}.`);
  return parts.join(" ");
}

function finish(d: Draft, client: Client, place: Place | null, warnings: Warning[]): RegistryAnswer {
  const e = d.matched?.entity ?? null;
  const source: Source = { name: SOURCE_NAME, url: d.url, data_date: client.dataDate, retrieved_at: client.retrievedAt };
  const next = e
    ? settled(e) ? null : registerOf(e)
    : place ? nationalRegister(place.country, place.sub) : null;
  const statusReason = e && !settled(e) ? [firstSentence(e, (KINDS[e.category ?? ""] ?? { word: "entity" }).word)] : [];
  return {
    // The answer itself comes first, for readers that see only the beginning.
    verdict: d.verdict,
    summary: d.summary.replace(/\.\.(?=\s|$)/g, "."),
    legal_name: e?.legalName ?? null,
    registration_id: e?.registrationId ?? null,
    active: e ? activeOf(e) : null,
    jurisdiction: e?.jurisdiction ?? null,
    registered_address: e?.address ?? null,
    // An individual is not incorporated, and the day on which an LEI was issued is no incorporation date.
    incorporated: e && !e.createdIsLeiDate && e.category !== "SOLE_PROPRIETOR" ? e.created : null,
    lei: e?.lei ?? null,
    latin_name: e ? latinName(e) : null,
    entity_status: e?.status ?? null,
    lei_status: e?.leiStatus ?? null,
    previous_names: e ? [...new Set(e.names.filter((n) => n.kind === "previous").map((n) => n.name))] : [],
    legal_events: e?.events ?? [],
    registered_at: e?.registeredAt ?? null,
    category: e?.category ?? null,
    candidates: d.candidates.slice(0, MAX_CANDIDATES).map((s) => toCandidate(s, place)),
    candidates_total: d.total ?? (d.verdict === "none" ? 0 : d.verdict === "match" ? 1 : d.candidates.length),
    national_register: next,
    reasons: [...new Set([...d.reasons, ...statusReason].map((x) => x.replace(/\.\.(?=\s|$)/g, ".")))],
    coverage_note: COVERAGE_NOTE,
    source,
    ...(warnings.length ? { warnings } : {}),
  };
}

function notProof(place: Place | null): string {
  const next = place ? nationalRegister(place.country, place.sub) : null;
  return `Only entities with an LEI are covered, so this does not prove that the company does not exist; the national register would settle it${next ? `: ${next.name}, ${next.url}` : "."}`;
}

// ---------------------------------------------------------------- lookups

interface Context {
  client: Client;
  place: Place | null;
  /** How the asker's jurisdiction is called in sentences. */
  where: string;
  notes: string[];
  /** A US state that the same code often stands for. */
  hint?: { place: Place; text: string };
}

const plain = (entity: Entity, reasons: string[], score = 1): Scored => ({
  entity, score, fit: "same", way: "as written", via: { name: entity.legalName, kind: "current" }, formConflict: false, reasons,
});

/** A branch in the asked country belongs there too, although its legal jurisdiction is that of its head office. */
const inCountry = (e: Entity, place: Place | null): boolean =>
  !place || e.country === place.country || (e.branch && e.addressCountry === place.country);

/** Replaces a duplicate record with the surviving one, and looks up names of successors. */
async function follow(s: Scored, client: Client): Promise<{ scored: Scored; notes: string[] }> {
  const e = s.entity;
  const next = e.successors.find((x) => x.lei);
  if (!next?.lei || next.lei === e.lei || client.left < 1) return { scored: s, notes: [] };
  let found: Entity | undefined;
  try {
    found = (await client.records({ lei: next.lei })).entities.find((x) => x.lei === next.lei);
  } catch (err) {
    // The record itself was read; only the name of its successor is missing.
    if (!(err instanceof UpstreamError)) throw err;
  }
  if (!found) return { scored: s, notes: [] };
  if (isDuplicate(e)) {
    const renamed = compact(e.legalName) === compact(found.legalName) ? "" : ` The duplicate names it ${quote(e.legalName)}, the valid record ${quote(found.legalName)}.`;
    const note = `LEI ${e.lei} is a duplicate record of the same entity; the valid LEI is ${found.lei}.${renamed}`;
    return { scored: { ...s, entity: found, reasons: [...s.reasons, note] }, notes: [note] };
  }
  const successors = e.successors.map((x) => (x.lei === found.lei ? { ...x, name: found.legalName } : x));
  return { scored: { ...s, entity: { ...e, successors } }, notes: [] };
}

async function byLei(lei: string, ctx: Context): Promise<Draft> {
  const { client, place } = ctx;
  const res = await client.records({ lei });
  const entity = res.entities.find((e) => e.lei === lei);
  if (!entity) {
    const reason = `LEI ${lei} is well formed, but no record with it was found.`;
    return {
      verdict: "none", matched: null, candidates: [], url: res.url, reasons: [reason, ...ctx.notes],
      summary: `No record found for LEI ${lei} in the GLEIF register (data of ${day(client.dataDate)}). The code passes its checksum, so it is well formed, but no entity held it on that date.`,
    };
  }
  const { scored, notes } = await follow(plain(entity, [`LEI ${lei} matches exactly.`]), client);
  const e = scored.entity;
  if (!inCountry(e, place) || subFit(e, place) === "differs") {
    const note = `LEI ${lei} belongs to an entity in ${placeName(e.sub ?? e.jurisdiction)}, not in ${ctx.where}.`;
    return {
      verdict: "possible", matched: null, candidates: [{ ...scored, reasons: [...scored.reasons, note] }], url: recordUrl(e.lei),
      reasons: [note, ...ctx.notes],
      summary: `${note} It is ${briefly(scored)}. The LEI and the jurisdiction asked for contradict each other, so this is not reported as a match. Source: GLEIF, data of ${day(client.dataDate)}.`,
    };
  }
  const extra = [...notes];
  return {
    verdict: "match", matched: scored, candidates: [scored], url: recordUrl(e.lei),
    reasons: [...scored.reasons, ...extra, ...ctx.notes],
    summary: describe(scored, extra, client.dataDate),
  };
}

/** German registers number their entries per court. */
const perCourt = (e: Entity): boolean => e.country === "DE" && /^(?:HR[AB]|GNR|PR|VR|GSR|\d)/.test(canon(e.registrationId ?? ""));

async function byNumber(asked: string, names: string[], ctx: Context): Promise<Draft> {
  const { client, place } = ctx;
  const res = await client.records({ "entity.registeredAs": numberVariants(asked).join(","), ...countryFilter(place) });
  let hits = res.entities
    .filter((e) => inCountry(e, place))
    .map((e) => plain(e, [], numberFit(asked, e.registrationId)))
    .filter((s) => s.score > 0);
  hits = dropWithdrawn(hits).sort((a, b) => b.score - a.score);
  // Each state has its own numbers, so a holder in the state asked for goes before one in another.
  if (hits.some((h) => subFit(h.entity, place) !== "differs")) hits = hits.filter((h) => subFit(h.entity, place) !== "differs");
  const wanted = names.filter((n) => n !== asked);
  const top = hits[0];
  if (!top) {
    const reason = `No entity with register number ${asked} was found${place ? ` in ${ctx.where}` : ""}.`;
    return {
      verdict: "none", matched: null, candidates: [], url: res.url, reasons: [reason, ...ctx.notes],
      summary: `${reason} Searched: GLEIF register, data of ${day(client.dataDate)}. ${notProof(place)}`,
    };
  }
  for (const h of hits) {
    h.reasons.push(
      h.score === 1
        ? `Register number ${h.entity.registrationId} matches.`
        : `Register number ${h.entity.registrationId} matches apart from its prefix.`,
    );
  }
  let nameConflict = false;
  if (wanted.length) {
    const agreeing = hits.filter((h) => {
      const n = scoreEntity(wanted, h.entity);
      return n !== null && n.fit !== "weak";
    });
    if (agreeing.length) {
      hits = agreeing;
      for (const h of hits) h.reasons.push("The name fits as well.");
    } else nameConflict = true;
  }
  const best = hits.filter((h) => h.score === Math.max(...hits.map((x) => x.score)));
  const only = best.length === 1 ? best[0] : undefined;
  const elsewhere = only !== undefined && subFit(only.entity, place) === "differs";
  /** Many registers can issue the same number, so alone it does not say which company is meant. */
  const alone = !place && !wanted.length;
  if (only && !nameConflict && !elsewhere && !alone) {
    const { scored, notes } = await follow(only, client);
    const extra = [...notes];
    if (!wanted.length && perCourt(scored.entity)) {
      extra.push(
        `Caution: ${scored.entity.registrationId} is unique only within one register court${scored.entity.registeredAt ? ` (here: ${scored.entity.registeredAt})` : ""}, no court or name was compared, and only entities with an LEI were searched, so another company may hold the same number.`,
      );
    }
    return {
      verdict: "match", matched: scored, candidates: hits, url: recordUrl(scored.entity.lei),
      reasons: [...scored.reasons, ...extra, ...ctx.notes], summary: describe(scored, extra, client.dataDate),
    };
  }
  const reason = nameConflict
    ? `Register number ${asked} belongs to a different name than ${quote(wanted[0] ?? "")}.`
    : only && elsewhere
      ? `Register number ${asked} belongs to an entity in ${placeName(only.entity.sub)}, not in ${ctx.where}; each state or part of a country has its own numbers.`
      : only
        ? `Register number ${asked} is held by one entity with an LEI, but such numbers are unique only within one register, and no country or name was given.`
        : `Register number ${asked} is held by at least ${best.length} entities with an LEI${place ? ` in ${ctx.where}` : ""}, because such numbers are unique only within one register or court.`;
  return {
    verdict: "possible", matched: null, candidates: hits, total: best.length, url: res.url, reasons: [reason, ...ctx.notes],
    summary: `${reason} ${hits.length === 1 ? "Candidate" : "Candidates"}: ${list(hits.slice(0, 3).map(briefly))}. ${nameConflict ? "Check the number or the name." : only ? "Add the country or the company name to settle it." : "The name or the register court is needed to choose."} Source: GLEIF, data of ${day(client.dataDate)}.`,
  };
}

/**
 * How GLEIF reads a name filter: one term finds records with all its words in any order; in a list with commas
 * each part counts as a phrase, and any part is enough. So commas inside a name have to go.
 * GLEIF also reads "!" as "not", ".." as a range and "<", ">" as comparisons.
 */
const searchable = (s: string): string =>
  s.replace(/[,"“”«»„()[\]!<>*~^|{}\\?=]+/g, " ").replace(/\.{2,}/g, ".").replace(/(^|\s)[-+&.:/]+(?=\s|$)/g, "$1").replace(/\s+/g, " ").trim().replace(/^[-+.]+/, "");
/** The words of the name as typed, without its legal form. */
function ownWords(name: string): string[] {
  const tokens = new Set(core(name));
  return searchable(name).split(" ").filter((w) => core(w).some((t) => tokens.has(t)) && norm(w).legalForms.length === 0);
}
function searchTerms(name: string): { full: string; any: string } {
  const full = searchable(name);
  const kept = ownWords(name).join(" ");
  if (kept.includes(" ") && !/[^\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}]/u.test(kept)) return { full, any: kept };
  const terms = [full, kept, core(name).join(" ")].filter(Boolean);
  return { full, any: [...new Map(terms.map((t) => [t.toLowerCase(), t])).values()].join(",") };
}

/**
 * Other ways to write the same name that GLEIF's search does not connect: "ue" for "ü", and initials, which one
 * register writes "J.P. Morgan", another "JPMorgan". Each is searched as a phrase, so the words after the initials
 * are enough when there are two or more of them.
 */
function spellings(name: string): string[] {
  const words = ownWords(name);
  const out: string[] = [];
  const umlauts = words.map((w) =>
    w.replace(/(?<![aeq])ue/g, "ü").replace(/oe/g, "ö").replace(/ae/g, "ä").replace(/(?<![AEQaeq])U[eE]/g, "Ü").replace(/O[eE]/g, "Ö").replace(/A[eE]/g, "Ä"));
  if (umlauts.some((w, i) => w !== words[i])) out.push(umlauts.join(" ").replace(/-/g, " "));
  let n = 0;
  while (n < words.length && /^(?:(?:\p{L}\.)+\p{L}?|\p{Lu}{1,2})$/u.test(words[n] ?? "")) n++;
  const rest = words.slice(n);
  if (n && rest.length && tellingWords(rest.join(" ")).length) {
    const initials = words.slice(0, n).join("").replace(/\./g, "");
    const after = rest.join(" ").replace(/-/g, " ");
    out.push(`${initials}${after}`, `${initials} ${after}`, `${[...initials].join(".")}. ${after}`);
    if (rest.length > 1) out.push(after);
  }
  return [...new Set(out)];
}

/** GLEIF does not find the Turkish capital "İ" with a plain "i", so both readings of each "i" are tried. */
function dottedForms(word: string): string[] {
  const parts = word.toLowerCase().split("i");
  const n = Math.min(parts.length - 1, 3);
  return Array.from({ length: n ? 2 ** n : 0 }, (_, bits) =>
    parts.map((p, i) => (i ? ((bits >> (i - 1)) & 1 ? "I" : "İ") : "") + p.toUpperCase()).join(""));
}

/**
 * One word in another spelling ("Neftochim" for "Neftohim") hides the record from a search for all words.
 * With several telling words, records with any of them are asked for; GLEIF puts those with most of them first.
 */
function anyWord(name: string, place: Place | null): string | null {
  const short = core(name).includes("tic") ? TURKISH_SHORT : null;
  const telling = core(name).filter((t) => t.length > 2 && !GENERIC.has(t) && !short?.has(t)).slice(0, 6);
  const turkish = place?.country === "TR" || norm(name).legalForms.includes("ltd sti");
  if (!telling.length || (telling.length < 3 && !(turkish && telling.some((t) => t.includes("i"))))) return null;
  return [...new Set(telling.flatMap((t) => [t, ...(turkish ? dottedForms(t) : [])]))].join(",");
}

/** Number of single-letter edits, a swap of neighbours counting as one. */
function edits(a: string, b: string): number {
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  const at = (i: number, j: number): number => d[i]?.[j] ?? Infinity;
  for (let j = 1; j <= b.length; j++) (d[0] as number[])[j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      let v = Math.min(at(i - 1, j) + 1, at(i, j - 1) + 1, at(i - 1, j - 1) + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, at(i - 2, j - 2) + 1);
      (d[i] as number[])[j] = v;
    }
  }
  return at(a.length, b.length);
}

/** Replaces misspelt words with the closest word in the suggested names; null when nothing changes. */
function correctSpelling(tokens: string[], suggestions: string[]): string | null {
  const words = new Map<string, number>();
  for (const w of suggestions.flatMap(core)) words.set(w, (words.get(w) ?? 0) + 1);
  const fixed = tokens.map((t) => {
    if (words.has(t) || t.length < 4) return t;
    // Of two equally close words, the one that more names hold is the likelier.
    const near = [...words].map(([w, count]) => ({ w, count, n: edits(t, w) })).sort((a, b) => a.n - b.n || b.count - a.count)[0];
    return near && near.n <= (t.length >= 7 ? 2 : 1) ? near.w : t;
  });
  return fixed.some((t, i) => t !== tokens[i]) ? fixed.join(" ") : null;
}

/** Names scoring this close are equally good. It covers an inactive namesake, but not a previous or trading name. */
const RIVAL = 0.045;

async function byName(names: string[], ctx: Context): Promise<Draft> {
  const { client, place } = ctx;
  const asked = names[0] ?? "";
  const { full, any } = searchTerms(asked);
  const pool = new Map<string, Entity>();
  let corrected: string | null = null;
  const generic = isGeneric(asked);
  const bare = isBare(asked);
  const add = (es: Entity[]): void => es.forEach((e) => pool.set(e.lei, e));
  /** Scores do not change while the pool grows, only when a corrected spelling joins the question. */
  const scores = new Map<string, Scored | null>();
  let scoredWith: string | null = null;
  const score = (e: Entity): Scored | null => {
    if (scoredWith !== corrected) scores.clear();
    scoredWith = corrected;
    let s = scores.get(e.lei);
    if (s === undefined) scores.set(e.lei, (s = scoreEntity(names, e, corrected)));
    return s;
  };
  const scoreAll = (): Scored[] =>
    [...pool.values()].map(score).filter((s) => s !== null).map((s) => {
      if (!s.entity.branch || s.entity.addressCountry === place?.country) return s;
      // A foreign branch often bears the exact name of its head office, which is the company meant.
      const reason = `This is a branch in ${placeName(s.entity.addressCountry)}.`;
      return { ...s, score: Math.round((s.score - 0.05) * 1000) / 1000, reasons: [...s.reasons, reason] };
    });
  /** In the country asked for, and not known to be in another state or part of it than the one asked for. */
  const isHome = (s: Scored): boolean => inCountry(s.entity, place) && subFit(s.entity, place) !== "differs";
  const homeSame = (): Scored[] => scoreAll().filter((s) => isHome(s) && s.fit === "same");
  /** Bears the name asked for today, in the right legal form. */
  const holds = (s: Scored): boolean => s.fit === "same" && !s.formConflict && s.via.kind !== "previous" && s.via.kind !== "trading";
  const heldAway = (): boolean => scoreAll().some((s) => !isHome(s) && holds(s));

  const first = await client.records({ "entity.names": any, ...countryFilter(place) });
  add(first.entities);
  let partial = "";
  if (first.total > PAGE_SIZE) {
    // Too many rows for one page: ask again for the full name alone, so that the exact one is not missed.
    const filters = { "entity.names": full, ...countryFilter(place) };
    const narrow = full.toLowerCase() === any.toLowerCase() || client.left < 1 ? first : await client.records(filters);
    add(narrow.entities);
    let read = Math.min(narrow.total, PAGE_SIZE);
    // One request is kept for the search abroad or for a successor.
    for (let page = 2; page <= MAX_PAGES && read < narrow.total && client.left >= 2 && (bare || generic || !homeSame().length); page++) {
      try {
        add((await client.records(filters, page)).entities);
      } catch (err) {
        if (!(err instanceof UpstreamError)) throw err;
        break;
      }
      read = Math.min(narrow.total, read + PAGE_SIZE);
    }
    if (read < narrow.total) partial = `Only ${read} of the ${narrow.total} register entries found for this name were compared.`;
  }
  const variants = spellings(asked);
  if (!homeSame().length && variants.length && client.left >= 1) {
    add((await client.records({ "entity.names": variants.join(","), ...countryFilter(place) })).entities);
  }
  const found = homeSame();
  if (place && client.left >= 1 && !found.some(holds) && !(found.length && heldAway())) {
    // Nobody there bears the name today: see who does elsewhere.
    add((await client.records({ "entity.names": variants.length ? [full, ...variants].join(",") : any })).entities);
  }
  if (!found.length) {
    // A name in this country that holds every word asked for, or the very name elsewhere, shows that the spelling is right.
    const wellSpelt = heldAway() || [...pool.values()].some((e) =>
      inCountry(e, place) && e.names.some((n) => core(asked).every((t) => core(n.name).includes(t))));
    const relaxed = anyWord(asked, place);
    if (wellSpelt || homeSame().length) {
      // nothing to correct
    } else if (relaxed && client.left >= 1) {
      add((await client.records({ "entity.names": relaxed, ...countryFilter(place) })).entities);
    } else if (!relaxed && client.left >= 2) {
      const fixed = correctSpelling(core(asked), await client.fuzzy(core(asked).join(" ")));
      corrected = fixed;
      if (fixed) add((await client.records({ "entity.names": fixed, ...countryFilter(place) })).entities);
    } else if (!variants.length) {
      ctx.notes.push("Spelling variants were not searched, to stay within the request limit.");
    }
  }

  const all = scoreAll();
  const home = rank(all.filter(isHome), place);
  let away = place ? rank(all.filter((s) => !isHome(s) && s.fit === "same"), null) : [];
  if (away.some((s) => !s.formConflict)) away = away.filter((s) => !s.formConflict);
  away.sort((a, b) => Number(inCountry(b.entity, place)) - Number(inCountry(a.entity, place)));
  for (const s of away) {
    s.reasons.push(`Registered in ${placeName(s.entity.sub ?? s.entity.jurisdiction)}, not in ${ctx.where}.`);
    if (place && s.entity.hqCountry === place.country) s.reasons.push(`Its headquarters address is in ${spoken(place.country)}.`);
  }
  for (const s of home) {
    if (subFit(s.entity, place) === "unknown") s.reasons.push(`The record does not say whether it is registered in ${ctx.where}.`);
  }

  const same = home.filter((s) => s.fit === "same");
  const top = same[0];
  const size = (s: Scored): number => (s.entity.parent ? 2 : 0) + (s.entity.listed ? 1 : 0) - (s.entity.status === "INACTIVE" ? 3 : 0);
  /** Others whose present name holds the bare word, group heads first: "Robert Bosch GmbH" for "Bosch". */
  const holders = bare && !generic
    ? home.filter((s) => s.fit === "contains" && s.via.kind !== "previous").sort((a, b) => size(b) - size(a) || b.score - a.score)
    : [];
  const elsewhere = away.length
    ? `${away[0]?.formConflict ? "The name exists elsewhere with a different legal form" : "The same name is registered elsewhere"}: ${list(away.slice(0, 3).map(briefly))}.`
    : "";
  /** The company that bears the name today, when it is not in the place asked for. */
  const holder = away.find((s) => holds(s) && s.entity.status !== "INACTIVE" && s.score >= 0.95);

  if (top) {
    const rivals = same.filter((s) => s !== top && subFit(s.entity, place) === subFit(top.entity, place) && top.score - s.score < RIVAL && !(s.entity.status === "INACTIVE" && s.entity.successors.some((x) => x.lei === top.entity.lei)));
    const others = holders.length
      ? `${partial ? "At least " : ""}${holders.length} other ${holders.length === 1 ? "entity has" : "entities have"} ${quote(asked)} in a longer name, among them ${list(holders.slice(0, 3).map(briefly))}.`
      : "";
    const unsure = generic && top.way !== "as written"
      ? `The name ${quote(asked)} consists only of generic words, so it does not say which company is meant.`
      : !bare && top.via.kind === "previous" && holder
        ? `In ${ctx.where} ${quote(asked)} is only a previous name, of ${shown(top.entity)}; another entity bears the name today.`
      : bare && top.via.kind === "previous"
        ? `The single word ${quote(asked)} fits only a previous name of ${shown(top.entity)}.`
        : bare && !top.entity.parent && holders.some((s) => s.entity.parent && s.entity.status !== "INACTIVE")
          ? `The single word ${quote(asked)} fits ${shown(top.entity)}, but larger groups use the same name.`
          : "";
    if (!rivals.length && !unsure && !top.formConflict) {
      const { scored, notes } = await follow(top, client);
      const extra = [...notes];
      if (scored.via.kind === "previous") {
        extra.push(`${quote(scored.via.name)} is a previous name of this entity; its current legal name is ${quote(shown(scored.entity))}.`);
      } else if (scored.via.kind !== "current") {
        extra.push(`The name asked for is its ${KIND_WORDS[scored.via.kind]} ${quote(scored.via.name)}.`);
      }
      if (place?.sub && subFit(scored.entity, place) === "unknown") {
        extra.push(`The record gives only the country, so registration in ${ctx.where} is not confirmed.`);
      }
      if (WAY_WORDS[scored.way]) extra.push(WAY_WORDS[scored.way]);
      const second = same.find((s) => s !== top && !s.formConflict);
      if (second) extra.push(`Another entity fits less well: ${briefly(second)}.`);
      const after = [
        holders.length ? `Other entities with ${quote(asked)} in a longer name, such as ${list(holders.slice(0, 2).map((s) => shown(s.entity)))}, are separate.` : "",
        away[0] && !away[0].formConflict ? elsewhere : "",
        partial,
      ].filter(Boolean);
      const rest = home.filter((s) => s !== top && s.fit !== "weak");
      return {
        verdict: "match", matched: scored, candidates: [scored, ...rest.slice(0, 3), ...(holder ? [holder] : []), ...rest.slice(3)],
        url: recordUrl(scored.entity.lei), reasons: [...scored.reasons, ...extra, ...after, ...ctx.notes],
        summary: [describe(scored, extra, client.dataDate), ...after].join(" "),
      };
    }
    const reason = rivals.length
      ? `${rivals.length + 1} different entities${place ? ` in ${ctx.where}` : ""} fit the name ${quote(asked)} equally well.${top.way === "reordered" ? " They have the same words in another order." : ""}`
      : unsure
        ? unsure
        : `The only entity with this name${place ? ` in ${ctx.where}` : ""} has a different legal form: ${top.entity.legalName}.`;
    const options = rivals.length ? [top, ...rivals] : [top];
    const further = [...holders, ...home.filter((s) => !holders.includes(s))].filter((s) => !options.includes(s) && s.fit !== "weak");
    // The list is short, so it has to leave room for the larger namesakes.
    const shownFirst = holders.length ? options.slice(0, 3) : options;
    // A bare word like "Bosch" has namesakes everywhere; the larger ones in this country say more.
    const tail = [others, bare && others ? "" : elsewhere, partial].filter(Boolean);
    const abroad = holder ? [holder] : away.slice(0, 1);
    return {
      verdict: "possible", matched: null, total: options.length,
      candidates: [...shownFirst.slice(0, 4), ...abroad, ...further.slice(0, 2), ...options.slice(Math.min(shownFirst.length, 4)), ...further.slice(2)],
      url: first.url, reasons: [reason, ...(rivals.length && unsure ? [unsure] : []), ...tail, ...ctx.notes],
      summary: `Possible match only: ${reason} ${rivals.length ? "Candidates" : "Candidate"}: ${list(options.slice(0, 4).map(briefly))}. ${tail.map((t) => `${t} `).join("")}A register number, address or LEI would settle which one is meant. Source: GLEIF, data of ${day(client.dataDate)}.`,
    };
  }

  const near = home
    .filter((s) => s.fit !== "weak")
    .sort((a, b) => (bare ? size(b) - size(a) : 0) || b.score - a.score);
  // Every telling word fits, but the rest of the name differs. That is neither the same company nor a different one.
  const telling = tellingWords(asked).map(plainVowels);
  const akin = near.length || holder || telling.length < 2 ? [] : home.filter((s) =>
    s.entity.names.some((n) => {
      const have = new Set(core(n.name).map(plainVowels));
      return telling.every((t) => have.has(t));
    }));
  if (akin.length) {
    const reason = `No entity with exactly the name ${quote(asked)} was found${place ? ` in ${ctx.where}` : ""}, but ${akin.length === 1 ? "one has" : `${partial ? "at least " : ""}${akin.length} have`} all its distinctive words in the name.${partial ? ` ${partial}` : ""}`;
    return {
      verdict: "possible", matched: null, candidates: [...akin.slice(0, 4), ...away, ...akin.slice(4)], total: akin.length, url: first.url,
      reasons: [reason, ...(elsewhere ? [elsewhere] : []), ...ctx.notes],
      summary: `Possible match only: ${reason} It is not confirmed that this is the same company. Closest: ${list(akin.slice(0, 3).map(briefly))}. ${elsewhere ? `${elsewhere} ` : ""}Source: GLEIF, data of ${day(client.dataDate)}. ${notProof(place)}`,
    };
  }
  if (near.length) {
    const reason = `No entity with exactly the name ${quote(asked)} was found${place ? ` in ${ctx.where}` : ""}; ${near.length === 1 ? "one has" : `${partial ? "at least " : ""}${near.length} have`} a similar name.${partial ? ` ${partial}` : ""}`;
    return {
      verdict: "possible", matched: null, candidates: [...near.slice(0, 4), ...away, ...near.slice(4)], total: near.length, url: first.url,
      reasons: [reason, ...(elsewhere ? [elsewhere] : []), ...ctx.notes],
      summary: `Possible match only: ${reason} Closest: ${list(near.slice(0, 3).map(briefly))}. ${elsewhere ? `${elsewhere} ` : ""}Source: GLEIF, data of ${day(client.dataDate)}. ${notProof(place)}`,
    };
  }

  if (readsAsProse(asked) && !elsewhere) {
    const reason = "No company name could be read reliably from the question.";
    return {
      verdict: "none", matched: null, candidates: [], url: first.url, reasons: [reason, ...ctx.notes],
      summary: `No answer: ${reason} The text ${quote(asked)} was searched as a whole and no entity has that name, which says nothing about any company mentioned in it. Ask again with the company name alone. Source: GLEIF, data of ${day(client.dataDate)}.`,
    };
  }
  const reason = `No entity named ${quote(asked)} was found${place ? ` in ${ctx.where}` : ""}.`;
  const other = ctx.hint;
  const hint = other && away.some((s) => inCountry(s.entity, other.place) && subFit(s.entity, other.place) === "agrees")
    ? `${quote(other.text)} was read as ${placeName(place?.country ?? null)}; if ${placeName(other.place.sub)} was meant, send ${quote(other.place.sub ?? "")}.`
    : "";
  const related = home.filter((s) => s.score >= 0.5).slice(0, 3);
  const relatedNote = related.length
    ? `Similar names there, not confirmed as the same company: ${list(related.map((s) => s.entity.legalName))}.`
    : "";
  return {
    verdict: "none", matched: null, candidates: [...away, ...related], url: first.url,
    reasons: [reason, ...(elsewhere ? [elsewhere, "An entity in another country or state is not a match for the jurisdiction asked for."] : []), ...(partial ? [partial] : []), ...ctx.notes],
    summary: [
      `None found: ${reason}`,
      elsewhere ? `${elsewhere} That is not a match for ${ctx.where}.` : "",
      hint,
      relatedNote,
      generic ? "The name consists only of generic words." : "",
      partial,
      `Searched: GLEIF register, data of ${day(client.dataDate)}.`,
      notProof(place),
    ].filter(Boolean).join(" "),
  };
}

/** What callers send when the question names no place. "NA" is Namibia. */
const NO_PLACE =
  /^["'(\[<]*(?:|null|nil|none|undefined|unknown|unclear|n\s?[/.]\s?a\.?|not (?:known|given|specified|stated|provided|applicable|mentioned|available)|unspecified|unstated|any|any(?: country| jurisdiction|where)|all|all (?:countries|jurisdictions)|global|worldwide|world|international|\?+|-+|\.+)["')\]>.]*$/i;

const URL_OR_MAIL = /(?:https?:\/\/|www\.)\S+|[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+/gi;
/** Words around an address that name nobody: "Is www.example.com a real company?". */
const FILLER = new Set("a an the of for and or real legit genuine company firm business website web site page url email mail address contact check verify find look up still active registered valid".split(" "));
/** "Booking.com" is also a company name, so a bare domain is searched; the answer says what it looks like. */
const BARE_DOMAIN = /^[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)*\.(?:\p{Ll}{2,})(?:\/\S*)?$/u;
const PHONE = /^(?:(?:tel|phone|telephone|telefon|mobile|gsm|fax|call|whatsapp)[.:\s]*[+(]?\d|\+\s?\d|\(\+?\d{1,4}\)\s?\d|00\d{1,3}[\s/-]\d)[\d\s().\/-]{5,}$/i;
const LOCAL_PHONE = /^0\d{3}[\s-]\d{3}[\s-]\d{2}[\s-]\d{2}$/;

/** The question without web and mail addresses; `only` names what it is when nothing else is left. */
function withoutContacts(text: string): { company: string; only: string | null } {
  const t = text.normalize("NFKC").trim();
  if (LOCAL_PHONE.test(t) || PHONE.test(t)) return { company: "", only: "a phone number" };
  const found = t.match(URL_OR_MAIL);
  if (!found) return { company: text, only: null };
  const company = t.replace(URL_OR_MAIL, " ").replace(/\(\s*\)|<\s*>/g, " ").replace(/\s+/g, " ").replace(/[\s,;:(-]+$/, "").trim();
  const says = company.toLowerCase().split(/[^\p{L}\p{N}]+/u).some((w) => w.length > 1 && !FILLER.has(w) && !PROSE.has(w));
  return says ? { company, only: null } : { company: "", only: found[0].includes("@") && !/^https?:/i.test(found[0]) ? "an email address" : "a web address" };
}

/** LEI, register number or name, whichever the question holds. Null when it holds none. */
async function search(parsed: Parsed, ctx: Context): Promise<Draft | null> {
  const { place, notes } = ctx;
  if (parsed.lei) return byLei(parsed.lei, ctx);
  const named = parsed.names.filter((n) => n !== parsed.number && core(n).length > 0);
  if (!parsed.number) return named.length ? byName(named, ctx) : null;
  const draft = await byNumber(parsed.number, named, ctx);
  if (draft.verdict !== "none") return draft;
  if (named.length) {
    notes.push(`No entity with register number ${parsed.number} was found${place ? ` in ${ctx.where}` : ""}, so the name was searched.`);
    const byItsName = await byName(named, ctx);
    if (byItsName.verdict !== "match") return byItsName;
    // The number contradicts the record, so the name alone does not settle it.
    const clash = `The register number given, ${parsed.number}, is not this entity's number.`;
    return { ...byItsName, verdict: "possible", matched: null, reasons: [clash, ...byItsName.reasons], summary: `Possible match only: the name fits, but the register number given (${parsed.number}) does not. ${byItsName.summary}` };
  }
  if (/\p{L}/u.test(parsed.number)) {
    // It may be a name that only looks like a number.
    const byItsName = await byName([parsed.number], ctx);
    if (byItsName.verdict === "match") return byItsName;
  }
  return draft;
}

const RANK: Record<Verdict, number> = { none: 0, possible: 1, match: 2 };

/** Looks a company up by LEI, register number or name. Throws UpstreamError when GLEIF cannot be asked. */
export async function lookupCompany(
  q: RegistryQuery,
  deps: { fetch?: typeof fetch; now?: () => Date } = {},
): Promise<RegistryAnswer> {
  const client = new Client(deps.fetch ?? globalThis.fetch, deps.now ?? (() => new Date()));
  const notes: string[] = [];
  const warnings: Warning[] = [];
  const placeText = q.jurisdiction?.trim() ?? "";
  const askedPlace = NO_PLACE.test(placeText) ? "" : placeText;
  const given = askedPlace ? parsePlace(askedPlace) : null;
  const input = q.company ?? "";
  const { company, only } = withoutContacts(input);
  const parsed = parseCompany(company, given);
  let place = given ?? parsed.place;
  if (askedPlace && !given) {
    const note = place
      ? `The jurisdiction ${quote(askedPlace)} was not recognised; ${placeName(place.sub ?? place.country)}, taken from the question, was used.`
      : `The jurisdiction ${quote(askedPlace)} was not recognised, so all countries were searched.`;
    notes.push(note);
    warnings.push({ param: "jurisdiction", message: note });
  }
  const other = otherReading(given ? askedPlace : "Georgia", place);
  const ctx: Context = {
    client, place, notes,
    where: !place ? "any country" : other?.search ? `the country ${placeName(place.country)}` : placeName(place.sub ?? place.country),
    ...(other && !other.search ? { hint: { place: other.place, text: askedPlace } } : {}),
  };

  let draft: Draft | null = null;
  if (only) {
    const reason = `The text looks like ${only}, not like a company name, so it was not searched.`;
    warnings.push({ param: "company", message: reason });
    draft = {
      verdict: "none", matched: null, candidates: [], url: `${API}/lei-records`, reasons: [reason, ...notes],
      summary: `No answer: ${quote(input)} looks like ${only}, not like a company name, so nothing was searched. Send the company name, its register number or its LEI.`,
    };
  } else if (parsed.badLei) {
    const reason = `${parsed.badLei} is not a valid LEI: its check digits are wrong (ISO 17442).`;
    draft = {
      verdict: "none", matched: null, candidates: [], url: recordsUrl({ lei: parsed.badLei }), reasons: [reason, ...notes],
      summary: `None found: ${reason} No company can hold this code, so it is probably mistyped. The register was not searched.`,
    };
  } else {
    draft = await search(parsed, ctx);
    const inState = (s: Scored): boolean => other !== null && inCountry(s.entity, other.place) && subFit(s.entity, other.place) === "agrees";
    if (draft && other?.search && draft.verdict !== "match" && client.left >= 1 && (parsed.number || draft.candidates.some(inState))) {
      const state = placeName(other.place.sub);
      const note = `"Georgia" was read as the US state, because the search in the country Georgia gave no match.`;
      try {
        const second = await search(parsed, { client, place: other.place, where: state, notes: [note, ...notes] });
        if (second && RANK[second.verdict] > RANK[draft.verdict]) {
          draft = { ...second, summary: `${second.summary} ${note}` };
          place = other.place;
        }
      } catch (err) {
        // The first answer stands, and it names the company in the other Georgia.
        if (!(err instanceof UpstreamError)) throw err;
      }
    }
  }
  draft ??= {
    verdict: "none", matched: null, candidates: [], url: `${API}/lei-records`,
    reasons: ["No company name, LEI or register number could be read from the question.", ...notes],
    summary: "Nothing was searched: no company name, LEI or register number could be read from the question.",
  };
  if (draft.verdict === "none" && !only && BARE_DOMAIN.test(company.trim())) {
    const note = `${quote(company)} looks like a web address; the name of the company behind it may be different.`;
    warnings.push({ param: "company", message: note });
    draft = { ...draft, reasons: [...draft.reasons, note], summary: `${draft.summary} ${note}` };
  }
  if (askedPlace && !place && draft.verdict === "match") {
    const e = draft.matched?.entity;
    const note = `The jurisdiction ${quote(askedPlace)} was not recognised, so it could not be compared with ${placeName(e?.jurisdiction ?? null)}.`;
    draft = { ...draft, verdict: "possible", matched: null, reasons: [note, ...draft.reasons], summary: `Possible match only: ${note} ${draft.summary}` };
  }
  // The summary has to stand alone, so it says when the place asked for was not used.
  if (askedPlace && !given && notes[0] && !draft.summary.includes("was not recognised")) draft = { ...draft, summary: `${draft.summary} ${notes[0]}` };
  return finish(draft, client, place, warnings);
}
