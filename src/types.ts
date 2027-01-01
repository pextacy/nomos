/** Shared contract. Every module imports its shapes from here. */

export type Verdict = "match" | "possible" | "none";

/** Something in the request that was not used, or used differently, for programs to read. */
export interface Warning {
  param: string;
  message: string;
}

export interface Source {
  name: string;
  /** Link that lets a reader check the exact entry or query. */
  url: string;
  /** Publication date of the data, ISO 8601. Never the time of our own request. */
  data_date: string | null;
  /** When we fetched it, ISO 8601. */
  retrieved_at: string;
}

// ---------------------------------------------------------------- names.ts
export interface NormalizedName {
  original: string;
  /** Case and accents folded, transliterated to Latin, punctuation removed. */
  folded: string;
  /** Tokens without legal forms, in original order. */
  tokens: string[];
  /** Legal forms removed from the name, in a canonical spelling ("ltd", "gmbh"). */
  legalForms: string[];
}
export interface NameComparison {
  /** 0 to 1. */
  score: number;
  /** True when the token sets are equal after folding. */
  exact: boolean;
  /** Plain-English reasons, safe to show to a user. */
  reasons: string[];
  /** True when the kind of agreement never proves more than "possible", whatever else fits. `score` is already at most 0.84. */
  held?: boolean;
}
/** Weight of a token by rarity; higher is rarer. */
export type TokenWeight = (token: string) => number;

// ------------------------------------------------------------- registry.ts
export interface RegistryQuery {
  /** Company name, LEI, or a national register number. */
  company: string;
  /** Country name, ISO 3166-1 alpha-2/alpha-3 or ISO 3166-2 code, any case. */
  jurisdiction?: string;
}
export interface RegistryCandidate {
  legal_name: string;
  lei: string;
  registration_id: string | null;
  jurisdiction: string | null;
  entity_status: string;
  score: number;
  reasons: string[];
  url: string;
  /** Readable GLEIF page of the same record. */
  page?: string;
  /** false: registered outside the place asked for. null: no place was asked for. */
  in_jurisdiction?: boolean | null;
}
/** An event that the register records for the entity, such as a liquidation or a merger. */
export interface LegalEvent {
  /** As GLEIF writes it, for example "LIQUIDATION". */
  type: string;
  /** For example "IN_PROGRESS" or "COMPLETED". */
  status: string;
  effective_date: string | null;
}
/** The first six fields are exactly the live response schema of the intent. */
export interface RegistryAnswer {
  legal_name: string | null;
  registration_id: string | null;
  /** null when we do not know. A company we did not find is never `false`. */
  active: boolean | null;
  jurisdiction: string | null;
  registered_address: string | null;
  /** ISO date. null when the register does not carry it. */
  incorporated: string | null;
  verdict: Verdict;
  /** One short paragraph that answers the question on its own, with source and date. */
  summary: string;
  lei: string | null;
  /** Latin name on the same record, when legal_name is in another alphabet. */
  latin_name?: string | null;
  entity_status: string | null;
  /** GLEIF registration status of the LEI: ISSUED, LAPSED, RETIRED and others. */
  lei_status?: string | null;
  previous_names: string[];
  candidates: RegistryCandidate[];
  reasons: string[];
  coverage_note: string;
  source: Source;
  /** Events on record, newest first. */
  legal_events?: LegalEvent[];
  /** The register that issued registration_id, by name when we know it. */
  registered_at?: string | null;
  /** GLEIF category: GENERAL, BRANCH, FUND, SOLE_PROPRIETOR and others. */
  category?: string | null;
  /** How many candidates fit equally well; `candidates` holds only the first few. */
  candidates_total?: number;
  /** National register to ask when the answer is open. */
  national_register?: { name: string; url: string } | null;
  warnings?: Warning[];
}

// ------------------------------------------------------ lists/ and sanctions.ts
export type ListId = "OFAC_SDN" | "UN_SC" | "EU_FSF";
export type EntryType = "person" | "entity" | "vessel" | "aircraft" | "other";

export interface ListEntry {
  list: ListId;
  /** Identifier used by the list itself (SDN uid, UN reference number, EU logicalId). */
  id: string;
  type: EntryType;
  name: string;
  aliases: { name: string; quality: "strong" | "weak" }[];
  /** ISO 3166-1 alpha-2, upper case. */
  countries: string[];
  birth_years: number[];
  /** True when the list marks a birth date as approximate ("circa"). */
  birth_approx?: boolean;
  /** IMO numbers that the list gives the entry, seven digits: of the ship for a vessel, of the owner or manager for a company. */
  imo?: string[];
  programs: string[];
  /** Date listed, ISO, when the list says so. */
  listed_on: string | null;
}
export interface ListMeta {
  id: ListId;
  name: string;
  /** Public landing page of the list. */
  page: string;
  /** URL the data was downloaded from. */
  download: string;
  /** Publication date stated by the publisher. */
  data_date: string;
  retrieved_at: string;
  sha256: string;
  entries: number;
}
/** Shape of lists/data/lists.json */
export interface ListBundle {
  lists: ListMeta[];
  entries: ListEntry[];
}
export interface SanctionsQuery {
  name: string;
  country?: string;
  birth_year?: number;
  type?: EntryType;
}
export interface SanctionsMatch {
  list: ListId;
  entry_id: string;
  entry_name: string;
  matched_name: string;
  type: EntryType;
  score: number;
  reasons: string[];
  countries: string[];
  birth_years: number[];
  programs: string[];
  listed_on: string | null;
  source: Source;
  /** Which of several names or addresses in the query this entry belongs to. */
  query_name?: string;
}
/** The answer for one of several names in a query. */
export interface NameResult {
  name: string;
  verdict: Verdict;
  matched: boolean | null;
  match_score: number;
  /** False when the text could not be compared, so that `possible` means "not screened". */
  screened: boolean;
  summary: string;
}
/** The first five fields are exactly the live response schema of the intent. */
export interface SanctionsAnswer {
  name: string;
  /** true: a listed name matches. false: none found. null: only possible candidates, undecided. */
  matched: boolean | null;
  matches: SanctionsMatch[];
  /** Display names of all lists checked, with their dates. */
  lists: string[];
  match_score: number;
  verdict: Verdict;
  summary: string;
  /** Says that a name match is a candidate and not an identification. */
  notice: string;
  sources: Source[];
  /** One item per name or address, when the query holds several. */
  results?: NameResult[];
  /** True when a list is older than it should be for a decision. */
  stale?: boolean;
  warnings?: Warning[];
}
/** /check: both lookups for one business partner. */
export interface CheckAnswer {
  name: string;
  /** "hold": a listed name matches. "review": something is open. "no_findings": on record, active, and nothing found on these lists. Never a clearance. */
  outcome: "hold" | "review" | "no_findings";
  summary: string;
  next_steps: string[];
  /** null when the register could not be reached; the reason is in `warnings`. */
  registry: RegistryAnswer | null;
  sanctions: SanctionsAnswer;
  warnings: Warning[];
}

// ------------------------------------------------------------------ cases/
export interface Case {
  /** kebab-case, unique, prefixed by its file name. */
  id: string;
  intent: "CORPORATE_REGISTRY_LOOKUP_GENERAL" | "SANCTIONS_SCREENING_MATCH_GENERAL";
  category: string;
  /** Full natural-language question, holding everything a provider needs. */
  prompt: string;
  params: Record<string, string | number>;
  expected: {
    verdict: Verdict;
    /** Verdicts that are also acceptable, for honestly ambiguous cases. */
    also_ok?: Verdict[];
    /** LEI, or "<ListId>:<entry id>", that must be among the top candidates. */
    must_include?: string[];
    /** The same kind of id, which must not be returned as a match. */
    must_exclude?: string[];
    active?: boolean | null;
  };
  /** Reference answer. The key facts come in the first 700 characters. */
  truth: string;
  /** A sample good answer, worded differently from `truth`. */
  chosen: string;
  /** A plausible but wrong answer, of the kind weak providers give. */
  rejected: string;
  /** Primary-source links that prove the expected answer. */
  proof_urls: string[];
  /** Date of the data the case relies on, ISO. */
  data_date: string;
  why_hard: string;
}
