/**
 * HTTP interface as a plain Request -> Response function, so that it runs under
 * Node (src/serve.ts) or any host that speaks the Fetch API.
 * Inputs are never logged: they can be names of people.
 */
import { checkPartner } from "./check.ts";
import { FONTS } from "./fonts.ts";
import { openapi } from "./openapi.ts";
import { PAGE, PAGE_CSP } from "./page.ts";
import { PAGES, notFound } from "./pages.ts";
import { UpstreamError } from "./registry.ts";
import type { Site } from "./site.ts";
import type {
  EntryType, ListMeta, RegistryAnswer, RegistryQuery, SanctionsAnswer, SanctionsQuery, Warning,
} from "./types.ts";

export interface HandlerDeps {
  lookupCompany: (query: RegistryQuery) => Promise<RegistryAnswer>;
  screen: (query: SanctionsQuery) => SanctionsAnswer | Promise<SanctionsAnswer>;
  /** The lists that `screen` searches; shown by /health. */
  lists: ListMeta[];
  /** Receives a fixed event name and an error class name, never any input. */
  onError?: (event: string, errorName: string) => void;
  /** Work in progress; the defaults suit one small machine. */
  limits?: Partial<Limits>;
}
export interface Limits {
  /** Company lookups at the same time. They mostly wait for GLEIF. */
  lookups: number;
  /** Company lookups that may wait for a turn. */
  lookupsWaiting: number;
  /** Screenings that may wait. They run one at a time, because each one keeps the thread busy. */
  screeningsWaiting: number;
  /** Longest wait for a turn. */
  waitMs: number;
}
const LIMITS: Limits = { lookups: 8, lookupsWaiting: 60, screeningsWaiting: 200, waitMs: 30_000 };

export const MAX_NAME_LENGTH = 300;
export const MAX_PLACE_LENGTH = 100;
export const MAX_BODY_BYTES = 8 * 1024;
const MAX_QUERY_LENGTH = 8 * 1024;
const MIN_BIRTH_YEAR = 1800;
/** Turns of the event loop between two pieces of work. An idle turn costs microseconds. */
const TURNS = 10;
const BUSY_RETRY_S = 5;
const UPSTREAM_RETRY_S = 60;
/** Longest piece of an unused value or field name that is repeated to the caller. */
const MAX_ECHO = 60;
/** Unknown fields that are reported one by one. */
const MAX_UNKNOWN = 10;
const ENTRY_TYPES: readonly EntryType[] = ["person", "entity", "vessel", "aircraft", "other"];
/** Other words for the types, as callers write them. */
const TYPE_WORDS: [RegExp, EntryType][] = [
  [/^(?:individual|natural person|people|human|man|woman)s?$/, "person"],
  [/^(?:compan(?:y|ies)|organi[sz]ations?|business(?:es)?|corporations?|corporate|firms?|enterprises?|banks?|groups?|legal (?:person|entity)|entities)$/, "entity"],
  [/^(?:ships?|vessels|tankers?|boats?)$/, "vessel"],
  [/^(?:airplanes?|aeroplanes?|planes?|jets?|helicopters?)$/, "aircraft"],
];

interface ErrorDetails {
  param?: string;
  /** The route that fits the request better. */
  see?: string;
  retryAfter?: number;
}
class HttpError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: ErrorDetails;
  constructor(status: number, code: string, message: string, details: ErrorDetails = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}
const badRequest = (message: string, param?: string, see?: string) =>
  new HttpError(400, "bad_request", message, { ...(param && { param }), ...(see && { see }) });

// ------------------------------------------------------------------ fields
type Field = "company" | "jurisdiction" | "name" | "country" | "birth_year" | "type";
type Fields = Partial<Record<Field, readonly string[]>>;

/** The proper name of each field first, then other names. Case, spaces, "_" and "-" do not matter, so they are written without. */
const PLACE_NAMES = ["country", "jurisdiction", "countrycode", "nationality", "citizenship", "countryofregistration", "countryofincorporation"];
const COMPANY_NAMES = ["company", "companyname", "legalname", "lei", "registrationid", "registrationnumber"];
const SCREENED: Fields = {
  country: PLACE_NAMES,
  birth_year: ["birthyear", "yearofbirth", "dob", "dateofbirth", "birthdate", "born"],
  type: ["type", "entitytype"],
};
const FIELDS: Record<string, Fields> = {
  "/registry": { company: COMPANY_NAMES, jurisdiction: ["jurisdiction", ...PLACE_NAMES] },
  "/sanctions": { name: ["name", "fullname", "wallet", "walletaddress"], ...SCREENED },
  "/check": { company: [...COMPANY_NAMES, "name"], ...SCREENED },
};

const DESCRIPTION = `Nomos: is this company real, and is it on a list?

GET /check?company=&country=
  One business partner: the company register and the sanctions lists in one answer.
  outcome: hold (a listed name matches), review (something is open), no_findings.

GET /registry?company=&jurisdiction=
  Looks a company up in the public GLEIF register of legal entities.
  company: name, LEI or register number (required). jurisdiction: country (recommended).
  Only entities with an LEI are covered, so "not found" does not mean "does not exist".

GET /sanctions?name=&country=&birth_year=&type=
  Screens a name against the sanctions lists shown at /health.
  name is required. type: ${ENTRY_TYPES.join(", ")}.
  A name match is a candidate, not an identification.

All three also accept POST with the same fields as a JSON object, from a browser too.
A value or field that cannot be used is left out, and "warnings" and the summary say so.

GET /health
  The lists in use, with their dates and entry counts.

GET /openapi.json
  All fields, answers and errors, for programs.

Every answer carries its source and the date of the data. Not legal advice.
`;

const METHODS: Record<string, readonly string[]> = {
  "/": ["GET", "HEAD"],
  ...Object.fromEntries(Object.keys(PAGES).map((path) => [path, ["GET", "HEAD"]])),
  ...Object.fromEntries(Object.keys(FONTS).map((path) => [path, ["GET", "HEAD"]])),
  "/health": ["GET", "HEAD"],
  "/openapi.json": ["GET", "HEAD"],
  "/registry": ["GET", "HEAD", "POST"],
  "/sanctions": ["GET", "HEAD", "POST"],
  "/check": ["GET", "HEAD", "POST"],
};

export function createHandler(deps: HandlerDeps): (req: Request) => Promise<Response> {
  const startedAt = new Date().toISOString();
  const limits = { ...LIMITS, ...deps.limits };
  const lookups = lane(limits.lookups, limits.lookupsWaiting, limits.waitMs);
  const screenings = lane(1, limits.screeningsWaiting, limits.waitMs);

  async function route(req: Request, url: URL, path: string): Promise<Response> {
    const forPeople = wantsHtml(req);
    const answer = (body: unknown): Response => json(200, body, forPeople);
    const lookup = (q: RegistryQuery): Promise<RegistryAnswer> => lookups(() => deps.lookupCompany(q), req.signal);
    const screen = (q: SanctionsQuery): Promise<SanctionsAnswer> => screenings(() => deps.screen(q), req.signal);
    if (Object.hasOwn(PAGES, path)) return htmlResponse(200, PAGES[path]!(deps.lists));
    if (Object.hasOwn(FONTS, path)) return new Response(FONTS[path]!, { headers: { "content-type": "font/woff2", "cache-control": "public, max-age=604800" } });
    switch (path) {
      case "/":
        return forPeople
          ? htmlResponse(200, { html: PAGE, csp: PAGE_CSP })
          : new Response(DESCRIPTION, { headers: { "content-type": "text/plain; charset=utf-8" } });
      case "/health":
        return answer({
          status: "ok",
          started_at: startedAt,
          lists: deps.lists.map(({ id, name, data_date, retrieved_at, entries, page }) =>
            ({ id, name, data_date, retrieved_at, entries, page })),
          entries_total: deps.lists.reduce((sum, list) => sum + list.entries, 0),
          registry: { source: "GLEIF", mode: "live", note: "Queried per request; not probed by this check." },
        });
      case "/openapi.json":
        return answer(openapi);
      case "/registry": {
        const { read, warnings } = readFields(await readInput(req, url), path);
        const query: RegistryQuery = { company: read.required("company") };
        const jurisdiction = read.optional("jurisdiction");
        if (jurisdiction !== undefined) query.jurisdiction = jurisdiction;
        return answer(withWarnings(await lookup(query), warnings));
      }
      case "/sanctions": {
        const { read, warnings } = readFields(await readInput(req, url), path);
        const query: SanctionsQuery = { name: read.required("name", true), ...details(read, warnings) };
        return answer(withWarnings(await screen(query), warnings));
      }
      default: {
        const { read, warnings } = readFields(await readInput(req, url), path);
        const name = read.required("company", true);
        const rest = details(read, warnings);
        return answer(withWarnings(await checkPartner({ name, ...rest }, warnings, { lookup, screen }), warnings));
      }
    }
  }

  return async function handle(req: Request): Promise<Response> {
    let res: Response;
    try {
      const url = new URL(req.url);
      const path = url.pathname.toLowerCase().replace(/(?<=.)\/$/, "");
      const allowed = Object.hasOwn(METHODS, path) ? METHODS[path] : undefined;
      if (!allowed && wantsHtml(req)) res = htmlResponse(404, notFound);
      else if (!allowed) {
        throw new HttpError(404, "no_such_route", "There is no such address here. Use /check, /registry or /sanctions.", { see: "/" });
      } else if (req.method === "OPTIONS") {
        res = new Response(null, {
          status: 204,
          headers: {
            "access-control-allow-methods": allowed.join(", "),
            "access-control-allow-headers": "content-type",
            "access-control-max-age": "86400",
            allow: [...allowed, "OPTIONS"].join(", "),
          },
        });
      } else if (!allowed.includes(req.method)) {
        res = errorResponse(new HttpError(405, "method_not_allowed", `Use ${allowed.join(", ")}.`));
        res.headers.set("allow", [...allowed, "OPTIONS"].join(", "));
      } else {
        res = await route(req, url, path);
      }
    } catch (err) {
      res = failure(err, deps.onError);
    }
    if (req.method === "HEAD") res = new Response(null, res);
    // Everything here is public and needs no login, so any site may read it.
    res.headers.set("access-control-allow-origin", "*");
    res.headers.set("access-control-expose-headers", "retry-after");
    // Answers can hold names of people, so only the fonts may be kept.
    if (!res.headers.has("cache-control")) res.headers.set("cache-control", "no-store");
    res.headers.set("vary", "accept");
    res.headers.set("x-content-type-options", "nosniff");
    return res;
  };
}

const htmlResponse = (status: number, page: Site): Response =>
  new Response(page.html, { status, headers: { "content-type": "text/html; charset=utf-8", "content-security-policy": page.csp, "referrer-policy": "no-referrer" } });

const wantsHtml = (req: Request): boolean => /\btext\/html\b/i.test(req.headers.get("accept") ?? "");

const turn = (): Promise<void> =>
  new Promise((resolve) => { if (typeof setImmediate === "function") setImmediate(resolve); else setTimeout(resolve, 0); });
/** Lets waiting connections, such as a health check, be served before the next piece of work. */
async function breathe(): Promise<void> {
  // Node accepts one new connection a turn, so one turn would leave a health check behind a whole burst.
  for (let i = 0; i < TURNS; i++) await turn();
}

/** At most `width` tasks at a time; others wait in order, and are refused when too many or too long. */
function lane(width: number, maxWaiting: number, waitMs: number) {
  let active = 0;
  const waiting: (() => void)[] = [];
  const busy = (): HttpError =>
    new HttpError(503, "busy", `Too many requests are waiting. Try again in ${BUSY_RETRY_S} seconds.`, { retryAfter: BUSY_RETRY_S });

  return async function run<T>(work: () => T | Promise<T>, signal: AbortSignal): Promise<T> {
    if (signal.aborted) throw busy();
    if (active < width) active++;
    else {
      if (waiting.length >= maxWaiting) throw busy();
      await new Promise<void>((resolve, reject) => {
        const settle = (): void => { clearTimeout(timer); signal.removeEventListener("abort", leave); };
        const start = (): void => { settle(); resolve(); };
        // Also when the caller hangs up: abandoned requests must not fill the queue for the others.
        const leave = (): void => { settle(); waiting.splice(waiting.indexOf(start), 1); reject(busy()); };
        const timer = setTimeout(leave, waitMs);
        signal.addEventListener("abort", leave);
        waiting.push(start);
      });
    }
    try {
      await breathe();
      // Nobody is left to read the answer.
      if (signal.aborted) throw busy();
      return await work();
    } finally {
      const next = waiting.shift();
      if (next) next(); else active--;
    }
  };
}

function json(status: number, body: unknown, indent = false): Response {
  return new Response(JSON.stringify(body, null, indent ? 2 : 0), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}

/** The body of every error, also of those that the server finds before a request reaches the handler. */
export function errorBody(code: string, message: string, details: ErrorDetails = {}, retryable = details.retryAfter !== undefined): object {
  const { param, see, retryAfter } = details;
  return {
    error: {
      code, message, ...(param && { param }), ...(see && { see }), retryable,
      ...(retryAfter !== undefined && { retry_after_seconds: retryAfter }),
    },
  };
}

function errorResponse(err: HttpError): Response {
  const res = json(err.status, errorBody(err.code, err.message, err.details));
  if (err.details.retryAfter !== undefined) res.headers.set("retry-after", String(err.details.retryAfter));
  return res;
}

function failure(err: unknown, onError: HandlerDeps["onError"]): Response {
  if (err instanceof HttpError) return errorResponse(err);
  if (err instanceof UpstreamError) {
    const { status } = err;
    // GLEIF understood the request and refused it, so the same request will be refused again.
    if (status !== null && status >= 400 && status < 500 && status !== 408 && status !== 429) {
      onError?.("upstream_refused", err.name);
      return errorResponse(new HttpError(502, "upstream_refused",
        "The company register refused this request, so the company was not looked up. " +
        "This says nothing about whether the company exists. Asking the same again will not help."));
    }
    onError?.("upstream_unavailable", err.name);
    return errorResponse(new HttpError(503, "upstream_unavailable",
      "The company register could not be reached or gave no usable answer. " +
      "This says nothing about whether the company exists. Try again later.", { retryAfter: UPSTREAM_RETRY_S }));
  }
  onError?.("internal_error", err instanceof Error ? err.name : typeof err);
  return errorResponse(new HttpError(500, "internal_error", "Something went wrong on our side. Asking again will probably not help."));
}

// ------------------------------------------------------------------- input
async function readInput(req: Request, url: URL): Promise<[string, unknown][]> {
  // Fields in the address of a POST count too: a country left there must not be dropped in silence.
  if (req.method === "POST") return [...parseBody(await readBody(req)), ...readQuery(url)];
  return readQuery(url);
}

function readQuery(url: URL): [string, unknown][] {
  if (url.search.length > MAX_QUERY_LENGTH) {
    throw new HttpError(414, "query_too_long", `The query string may be at most ${MAX_QUERY_LENGTH} characters.`);
  }
  // URLSearchParams would replace bytes that are not UTF-8, and a name with a hole in it finds nothing.
  try {
    decodeURIComponent(url.search.replace(/%(?![0-9a-f]{2})/gi, "%25"));
  } catch {
    throw badRequest("The query string is not valid UTF-8. Percent-encode the text as UTF-8, for example %C3%A1 for \u00e1.");
  }
  return [...url.searchParams];
}

async function readBody(req: Request): Promise<string> {
  const tooLarge = () =>
    new HttpError(413, "body_too_large", `The body may be at most ${MAX_BODY_BYTES} bytes.`);
  if (Number(req.headers.get("content-length")) > MAX_BODY_BYTES) throw tooLarge();
  if (!req.body) throw badRequest("Send a JSON object as the body.");
  const reader = req.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let size = 0;
  let text = "";
  for (;;) {
    let chunk;
    try {
      chunk = await reader.read();
    } catch {
      throw badRequest("The body could not be read.");
    }
    if (chunk.value) size += chunk.value.byteLength;
    if (size > MAX_BODY_BYTES) {
      reader.cancel().catch(() => {});
      throw tooLarge();
    }
    try {
      text += decoder.decode(chunk.value, { stream: !chunk.done });
    } catch {
      throw badRequest("The body is not valid UTF-8.");
    }
    if (chunk.done) return text;
  }
}

function parseBody(text: string): [string, unknown][] {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw badRequest("The body is not valid JSON.");
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw badRequest("The body must be a JSON object.");
  }
  return Object.entries(value);
}

const DOUBLE_QUOTES = /["\u201c\u201d\u201e\u201f\u00ab\u00bb\uff02\u2033\u2036]/g;

/**
 * Text as it may be shown again. The summary puts the caller's words between double quotes, so
 * double quotes, control characters and direction marks inside them could make them look like ours.
 * What is compared stays the same: a mark between two letters still separates them.
 */
export function cleanText(raw: string, keepLines = false): string {
  return raw
    .replace(/\p{Cs}/gu, "\ufffd")
    .replace(/[\r\n\v\f\u0085\u2028\u2029]+/g, keepLines ? "\n" : " ")
    .replace(/[\t\0]/g, " ")
    .replace(/(?!\n)\p{Cc}|[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu, "")
    // Hebrew writes this mark inside abbreviations and has a letter of its own for it.
    .replace(/(?<=\p{Script=Hebrew})["\u201c\u201d](?=\p{Script=Hebrew})/gu, "\u05f4")
    .replace(DOUBLE_QUOTES, (_, at: number, all: string) =>
      /[\p{L}\p{M}\p{N}]$/u.test(all.slice(Math.max(0, at - 2), at)) && /^[\p{L}\p{N}]/u.test(all.slice(at + 1, at + 3)) ? " '" : "'")
    .replace(/[^\S\n]+/g, " ")
    .replace(/ ?\n[ \n]*/g, "\n")
    .trim();
}
const echo = (text: string): string => {
  const t = cleanText(text);
  return t.length > MAX_ECHO ? `${[...t].slice(0, MAX_ECHO).join("")}...` : t;
};

/** A company question quoted as 'is "X" registered?' keeps its marks: only X is read from it and repeated. */
const QUOTED_QUESTION = /^[^"]*(?:^|[\s(:])"[^"]{2,}"(?=[\s,.;:?)])[^"]*\?\s*$/;

interface Reader {
  required: (field: "company" | "name", keepLines?: boolean) => string;
  optional: (field: Field) => string | undefined;
}

/** Sorts the input into the fields of the route. What cannot be used becomes a warning, except the one required field. */
function readFields(entries: [string, unknown][], path: string): { read: Reader; warnings: Warning[] } {
  const fields = FIELDS[path]!;
  const warnings: Warning[] = [];
  const given = new Map<Field, { key: string; value: unknown; proper: boolean }[]>();
  const unknown: string[] = [];
  for (const [key, value] of entries) {
    if (value === undefined || value === null || (typeof value === "string" && value.trim() === "")) continue;
    const plain = key.toLowerCase().replace(/[\s_-]|\[\]$/g, "");
    const field = (Object.keys(fields) as Field[]).find((f) => fields[f]!.includes(plain));
    if (!field) unknown.push(key);
    else given.set(field, [...(given.get(field) ?? []), { key, value, proper: plain === fields[field]![0] }]);
  }
  for (const key of unknown.slice(0, MAX_UNKNOWN)) {
    warnings.push({ param: echo(key), message: `"${echo(key)}" is not a field of ${path} and was not used.` });
  }
  if (unknown.length > MAX_UNKNOWN) {
    warnings.push({ param: "", message: `${unknown.length - MAX_UNKNOWN} more unknown fields were not used.` });
  }

  /** The one value of a field; undefined when it is absent. Its proper name goes before its other names. */
  function one(field: Field): { value: unknown; clash: boolean } | undefined {
    const all = given.get(field);
    if (!all) return undefined;
    const proper = all.filter((v) => v.proper);
    const used = proper.length ? proper : all;
    const value = used[0]!.value;
    for (const v of proper.length ? all : []) {
      if (!v.proper && v.value !== value) warnings.push({ param: echo(v.key), message: `"${echo(v.key)}" says something else than "${field}" and was not used.` });
    }
    return { value, clash: used.some((v) => v.value !== value) };
  }
  /** Text sent through one encoding too many still shows its %20. */
  function decoded(field: Field, text: string): string {
    if (!/%[0-9a-f]{2}/i.test(text)) return text;
    try {
      const plain = decodeURIComponent(text);
      warnings.push({ param: field, message: `The ${field.replace("_", " ")} was percent-encoded twice, so it was decoded once more.` });
      return plain;
    } catch {
      return text;
    }
  }

  const read: Reader = {
    required(field, keepLines = false) {
      const found = one(field);
      if (!found) {
        const other = field === "name" ? "company" : "name";
        const elsewhere = entries.find(([k]) => FIELDS[field === "name" ? "/registry" : "/sanctions"]![other]!.includes(k.toLowerCase().replace(/[\s_-]/g, "")));
        if (path !== "/check" && elsewhere) {
          throw badRequest(field === "name"
            ? `name is required. You sent "${echo(elsewhere[0])}": to look a company up, use /registry; to screen it, send it as name; for both, use /check.`
            : `company is required. You sent "${echo(elsewhere[0])}": to screen a name, use /sanctions; to look a company up, send it as company.`,
          field, field === "name" ? "/registry" : "/sanctions");
        }
        throw badRequest(`${field} is required.`, field);
      }
      // Two values are ambiguous; picking one could screen the wrong name.
      if (found.clash) throw badRequest(`${field} was given more than once, with different values.`, field);
      // A register number may arrive as a JSON number.
      const raw = typeof found.value === "number" && Number.isSafeInteger(found.value) ? String(found.value) : found.value;
      if (typeof raw !== "string") throw badRequest(`${field} must be a string.`, field);
      const text = decoded(field, raw);
      if (text.length > MAX_NAME_LENGTH) throw badRequest(`${field} may be at most ${MAX_NAME_LENGTH} characters.`, field);
      if (!/[\p{L}\p{N}]/u.test(text)) throw badRequest(`${field} must contain at least one letter or digit.`, field);
      if (path === "/registry" && QUOTED_QUESTION.test(text)) return cleanText(text.replace(/\ue000/g, " ").replace(/"/g, "\ue000")).replace(/\ue000/g, '"');
      return cleanText(text, keepLines);
    },
    optional(field) {
      const found = one(field);
      if (!found) return undefined;
      const words = field.replace("_", " ");
      const drop = (message: string): undefined => { warnings.push({ param: field, message }); };
      if (found.clash) return drop(`The ${words} was given more than once, with different values, and was not used.`);
      if (typeof found.value !== "string" && typeof found.value !== "number") return drop(`The ${words} given could not be read and was not used.`);
      const text = cleanText(decoded(field, String(found.value)));
      if (text.length > MAX_PLACE_LENGTH) return drop(`The ${words} given is longer than ${MAX_PLACE_LENGTH} characters and was not used.`);
      // "NA" is the code of Namibia; only elsewhere does it mean "not available".
      if (/^na$/i.test(text) && field !== "country" && field !== "jurisdiction") return undefined;
      return /^(?:|null|none|undefined|unknown|n\/a|-)$/i.test(text) ? undefined : text;
    },
  };
  return { read, warnings };
}

/**
 * Only the name is required. The network counts a 4xx as unanswered, so an optional value
 * that makes no sense is left out and reported instead of refusing the whole question.
 */
function details(read: Reader, warnings: Warning[]): Omit<SanctionsQuery, "name"> {
  const query: Omit<SanctionsQuery, "name"> = {};
  const country = read.optional("country");
  if (country !== undefined) query.country = country;

  const birth = read.optional("birth_year");
  if (birth !== undefined) {
    const year = birthYear(birth);
    if (year !== null) query.birth_year = year;
    else warnings.push({ param: "birth_year", message: `The birth year "${echo(birth)}" is not a year from ${MIN_BIRTH_YEAR} to today and was not used.` });
  }

  const type = read.optional("type")?.toLowerCase();
  if (type !== undefined) {
    const known = ENTRY_TYPES.find((t) => t === type) ?? TYPE_WORDS.find(([re]) => re.test(type))?.[1];
    if (known) query.type = known;
    else warnings.push({ param: "type", message: `The type "${echo(type)}" is not one of ${ENTRY_TYPES.join(", ")} and was not used.` });
  }
  return query;
}

/** Adds our warnings behind those of the lookup, and briefly to the summary. The order of the fields stays as it is. */
function withWarnings<T extends { summary: string; warnings?: Warning[] }>(answer: T, warnings: Warning[]): T {
  if (!warnings.length) return answer;
  const more = warnings.length - 3;
  const brief = warnings.slice(0, 3).map((w) => w.message).join(" ") + (more > 0 ? ` ${more} more in "warnings".` : "");
  return { ...answer, summary: `${answer.summary} ${brief}`, warnings: [...(answer.warnings ?? []), ...warnings] };
}

/** The year of "1952", "1952.0", "1952-10-07", "07/10/1952" or "7 Oct 1952"; null when there is not exactly one. */
function birthYear(text: string): number | null {
  const years = new Set((text.replace(/^(\d{4})\.0+$/, "$1").match(/(?<!\d)\d{4}(?!\d)/g) ?? []).map(Number));
  const [year] = years;
  return years.size === 1 && year! >= MIN_BIRTH_YEAR && year! <= new Date().getUTCFullYear() ? year! : null;
}
