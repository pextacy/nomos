/** Shared by the tests. Every company, person and list entry here is invented. */
import type { ListBundle, ListEntry, ListId, ListMeta } from "../src/types.ts";

// ---------------------------------------------------------------- GLEIF

/** Adds the ISO 17442 check digits to a readable stem, so that an invented LEI is well formed. */
export function lei(stem: string): string {
  const base = stem.toUpperCase().padEnd(18, "0");
  const digits = [...`${base}00`].map((c) => parseInt(c, 36)).join("");
  return base + String(98n - (BigInt(digits) % 97n)).padStart(2, "0");
}

export interface Company {
  lei: string;
  name: string;
  jurisdiction?: string;
  status?: string;
  leiStatus?: string;
  number?: string;
  created?: string;
  category?: string;
  /** Country of the legal address, when it differs from the jurisdiction. */
  address?: string;
  otherNames?: { name: string; type: string }[];
  successor?: { lei: string; name: string };
  /** Heads a group: GLEIF links subsidiaries to it. */
  parent?: boolean;
  /** Legal events, as [type, status, effective date]. */
  events?: [string, string, string][];
  /** Code of the registration authority. */
  authority?: string;
  /** Day on which the LEI was first issued. */
  issued?: string;
  renewal?: string;
  city?: string;
}

export const PUBLISHED = "2026-12-20T08:00:00Z";

export function record(c: Company): object {
  const jurisdiction = c.jurisdiction ?? "GB";
  return {
    id: c.lei,
    attributes: {
      lei: c.lei,
      entity: {
        legalName: { name: c.name },
        otherNames: c.otherNames ?? [],
        legalAddress: { addressLines: ["1 Test Street"], city: c.city ?? "Testville", postalCode: "T1", country: c.address ?? jurisdiction.slice(0, 2) },
        headquartersAddress: { country: jurisdiction.slice(0, 2) },
        registeredAs: c.number ?? null,
        jurisdiction,
        category: c.category ?? "GENERAL",
        status: c.status ?? "ACTIVE",
        creationDate: c.created ?? null,
        successorEntities: c.successor ? [c.successor] : [],
        registeredAt: { id: c.authority ?? null, other: null },
        eventGroups: (c.events ?? []).map(([type, status, date]) => ({ groupType: "STANDALONE", events: [{ type, status, effectiveDate: `${date}T00:00:00Z` }] })),
      },
      registration: { status: c.leiStatus ?? "ISSUED", lastUpdateDate: "2024-05-01T23:30:00Z", nextRenewalDate: c.renewal ?? "2025-05-01T00:00:00Z", initialRegistrationDate: c.issued ?? null },
    },
    relationships: c.parent ? { "direct-children": {} } : {},
  };
}

export function page(data: object[], total = data.length): object {
  return { data, meta: { goldenCopy: { publishDate: PUBLISHED }, pagination: { total } } };
}
export const reply = (body: unknown, status = 200, headers: Record<string, string> = {}): Response =>
  new Response(JSON.stringify(body), { status, headers });

const words = (s: string): string[] => s.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);

export interface Gleif {
  fetch: typeof fetch;
  urls: URL[];
  headers: Headers[];
}
/** Any function as a fetch that keeps a record of its calls. It never touches the network. */
export function fakeFetch(answer: (url: URL, call: number) => Response | Promise<Response>): Gleif {
  const urls: URL[] = [];
  const headers: Headers[] = [];
  const fake = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = new URL(String(input));
    urls.push(url);
    headers.push(new Headers(init?.headers));
    return answer(url, urls.length);
  };
  return { fetch: fake as typeof fetch, urls, headers };
}

/** A small register that reads filters as GLEIF does: words in any order, commas as "or", 100 rows a page. */
export function gleif(companies: Company[]): Gleif {
  return fakeFetch((url) => {
    const get = (k: string): string | null => url.searchParams.get(`filter[${k}]`);
    if (url.pathname.endsWith("/fuzzycompletions")) {
      return reply({ data: companies.map((c) => ({ attributes: { value: c.name } })) });
    }
    const terms = get("entity.names")?.split(",").map(words);
    const numbers = get("entity.registeredAs")?.split(",");
    const place = get("entity.jurisdiction");
    const country = get("entity.legalAddress.country");
    const rows = companies.filter((c) => {
      const names = [c.name, ...(c.otherNames ?? []).map((o) => o.name)].map(words);
      const where = c.jurisdiction ?? "GB";
      return (get("lei") === null || get("lei") === c.lei) &&
        (!terms || terms.some((t) => names.some((n) => t.every((w) => n.includes(w))))) &&
        (!numbers || (c.number !== undefined && numbers.includes(c.number))) &&
        (!place || where.split("-").includes(place)) &&
        (!country || (c.address ?? where.slice(0, 2)) === country);
    });
    const size = Number(url.searchParams.get("page[size]"));
    const from = (Number(url.searchParams.get("page[number]") ?? 1) - 1) * size;
    return reply(page(rows.slice(from, from + size).map(record), rows.length));
  });
}

// ---------------------------------------------------------------- sanctions lists

const meta = (id: ListId, name: string, data_date: string, entries: number): ListMeta => ({
  id, name, page: `https://lists.example/${id}`, download: `https://lists.example/${id}.xml`, data_date,
  retrieved_at: "2026-12-28T00:00:00.000Z", sha256: "0".repeat(64), entries,
});

type Draft = Pick<ListEntry, "list" | "id" | "type" | "name"> & Partial<ListEntry>;
const strong = (...names: string[]): ListEntry["aliases"] => names.map((name) => ({ name, quality: "strong" }));

export const WALLET = "0xAbCdEf0123456789aBcDeF0123456789AbCdEf01";

const DRAFTS: Draft[] = [
  {
    list: "OFAC_SDN", id: "9001", type: "person", name: "Dravik Olegovich MORVENKO", countries: ["RU"], birth_years: [1961],
    programs: ["TEST-A"], aliases: [...strong("Dravik MORVENKO"), { name: "Zubrilo", quality: "weak" }],
  },
  {
    list: "EU_FSF", id: "7001", type: "person", name: "Dravik Olegovich MORVENKO", countries: ["RU"], birth_years: [1961],
    programs: ["TST"], aliases: strong("Дравик Олегович МОРВЕНКО"), listed_on: "2022-03-01",
  },
  {
    list: "OFAC_SDN", id: "9002", type: "entity", name: "KVARTZEL TRADING COMPANY", countries: ["IR"], programs: ["TEST-B"],
    aliases: strong("KVARTZEL", WALLET),
  },
  { list: "UN_SC", id: "TEe.001", type: "entity", name: "Brothers of Tamzirah", countries: ["YE"], programs: ["Test"], aliases: strong("Tamzirah Front") },
  { list: "OFAC_SDN", id: "9003", type: "vessel", name: "ZELPHINE", countries: ["PA"], programs: ["TEST-B"] },
  { list: "OFAC_SDN", id: "9004", type: "person", name: "Quorlan Ibekwe TASSINGER", countries: ["KE"], birth_years: [1970], programs: ["TEST-C"] },
  { list: "EU_FSF", id: "7002", type: "entity", name: "Ozmarin Bank", countries: ["BY"], programs: ["TST"], aliases: [{ name: "Vostrel Lumenka", quality: "weak" }] },
];

export function bundle(): ListBundle {
  const entries = DRAFTS.map((d): ListEntry => ({ aliases: [], countries: [], birth_years: [], programs: [], listed_on: null, ...d }));
  const count = (id: ListId): number => entries.filter((e) => e.list === id).length;
  return {
    lists: [
      meta("OFAC_SDN", "Test OFAC list", "2026-12-18", count("OFAC_SDN")),
      meta("UN_SC", "Test UN list", "2026-12-27", count("UN_SC")),
      meta("EU_FSF", "Test EU list", "2026-12-16", count("EU_FSF")),
    ],
    entries,
  };
}
