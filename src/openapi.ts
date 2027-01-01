/** The description that /openapi.json serves (OpenAPI 3.1). tests/f-service.test.ts holds real answers against it. */

type Schema = Record<string, unknown>;

const text = (description?: string): Schema => ({ type: "string", ...(description && { description }) });
const orNull = (type: string, description?: string): Schema => ({ type: [type, "null"], ...(description && { description }) });
const list = (items: Schema, description?: string): Schema => ({ type: "array", items, ...(description && { description }) });
const oneOf = (values: string[], description?: string): Schema => ({ type: "string", enum: values, ...(description && { description }) });
const ref = (name: string): Schema => ({ $ref: `#/components/schemas/${name}` });
/** Every property is always present, except the ones named as optional. */
const object = (properties: Record<string, Schema>, optional: string[] = [], description?: string): Schema => ({
  type: "object", ...(description && { description }), properties,
  required: Object.keys(properties).filter((k) => !optional.includes(k)), additionalProperties: false,
});

const TYPES = ["person", "entity", "vessel", "aircraft", "other"];
const LISTS = ["OFAC_SDN", "UN_SC", "EU_FSF"];
const VERDICT = "match, possible (undecided) or none. None is a statement about these sources only.";

const FIELDS = {
  company: { ...text("Company name with its legal form, in any alphabet, or an LEI, or a register number."), minLength: 1, maxLength: 300 },
  name: { ...text("Name of a person, company, vessel or aircraft, in any alphabet, or a wallet address. Up to eight, separated by semicolons or line breaks."), minLength: 1, maxLength: 300 },
  country: { ...text("English name or ISO 3166 code, for example Finland or FI. Everyday names in other languages work too."), maxLength: 100 },
  birth_year: { type: ["integer", "string"], description: "Year of birth of a person. The year is taken from a full date." },
  type: text(`What the name belongs to: ${TYPES.join(", ")}.`),
};

const SCHEMAS: Record<string, Schema> = {
  Warning: object({ param: text("Field that it is about, as the route calls it."), message: text() }, [], "Something in the request that was not used, or used differently."),
  Source: object({
    name: text(), url: text("Lets a reader check the entry or query."),
    data_date: orNull("string", "Publication date of the data, not of the request."), retrieved_at: text(),
  }),
  RegistryCandidate: object({
    legal_name: text(), lei: text(), registration_id: orNull("string"), jurisdiction: orNull("string"), entity_status: text(),
    score: { type: "number", minimum: 0, maximum: 1 }, reasons: list(text()), url: text("The record as data."),
    page: text("The record as a readable page."), in_jurisdiction: orNull("boolean", "false: registered outside the place asked for. null: no place was asked for."),
  }, ["page", "in_jurisdiction"]),
  LegalEvent: object({ type: text(), status: text(), effective_date: orNull("string") }),
  RegistryAnswer: object({
    verdict: oneOf(["match", "possible", "none"], VERDICT),
    summary: text("Answers the question on its own, with source and date."),
    legal_name: orNull("string"), registration_id: orNull("string"),
    active: orNull("boolean", "null when it is not known. A company that was not found is never false."),
    jurisdiction: orNull("string", "ISO 3166 code."), registered_address: orNull("string"), incorporated: orNull("string"),
    lei: orNull("string"), entity_status: orNull("string"), previous_names: list(text()),
    candidates: list(ref("RegistryCandidate")), reasons: list(text()), coverage_note: text(), source: ref("Source"),
    legal_events: list(ref("LegalEvent"), "Events on record, newest first."),
    latin_name: orNull("string", "Latin-letter name on the same record, when legal_name is in another alphabet."),
    lei_status: orNull("string", "State of the LEI itself, for example ISSUED or LAPSED. A lapsed LEI does not mean a dissolved company."),
    registered_at: orNull("string", "The register behind registration_id."), category: orNull("string"),
    candidates_total: { type: "integer", minimum: 0, description: "How many fit equally well; candidates holds the first few." },
    national_register: { oneOf: [object({ name: text(), url: text() }), { type: "null" }], description: "Register to ask when the answer is open." },
    warnings: list(ref("Warning")),
  }, ["legal_events", "latin_name", "lei_status", "registered_at", "category", "candidates_total", "national_register", "warnings"]),
  SanctionsMatch: object({
    list: oneOf(LISTS), entry_id: text(), entry_name: text(), matched_name: text(), type: oneOf(TYPES),
    score: { type: "number", minimum: 0, maximum: 1 }, reasons: list(text()), countries: list(text()), birth_years: list({ type: "integer" }),
    programs: list(text()), listed_on: orNull("string"), source: ref("Source"), query_name: text("Which of several names this entry belongs to."),
  }, ["query_name"]),
  NameResult: object({
    name: text(), verdict: oneOf(["match", "possible", "none"]), matched: orNull("boolean"), match_score: { type: "number", minimum: 0, maximum: 1 },
    screened: { type: "boolean", description: "false: the text could not be compared, so possible means not screened." }, summary: text(),
  }),
  SanctionsAnswer: object({
    name: text(), verdict: oneOf(["match", "possible", "none"], VERDICT), summary: text(),
    matched: orNull("boolean", "true: a listed name matches. false: none found. null: undecided."),
    match_score: { type: "number", minimum: 0, maximum: 1 }, matches: list(ref("SanctionsMatch")),
    lists: list(text(), "The lists that were searched, with their dates."), notice: text(), sources: list(ref("Source")),
    results: list(ref("NameResult"), "One item per name, when several were given."),
    stale: { type: "boolean", description: "true: a list is older than it should be for a decision." }, warnings: list(ref("Warning")),
  }, ["results", "stale", "warnings"]),
  CheckAnswer: object({
    name: text(),
    outcome: oneOf(["hold", "review", "no_findings"], "hold: a listed name matches. review: something is open. no_findings: on record, active, and nothing found in these sources. It is never a clearance."),
    summary: text(), next_steps: list(text()),
    registry: { oneOf: [ref("RegistryAnswer"), { type: "null" }], description: "null when the register could not be reached." },
    sanctions: ref("SanctionsAnswer"), warnings: list(ref("Warning")),
  }),
  Health: object({
    status: oneOf(["ok"]), started_at: text(),
    lists: list(object({ id: oneOf(LISTS), name: text(), data_date: text(), retrieved_at: text(), entries: { type: "integer" }, page: text() })),
    entries_total: { type: "integer" }, registry: object({ source: text(), mode: text(), note: text() }),
  }),
  Error: object({
    error: object({
      code: oneOf(["bad_request", "no_such_route", "method_not_allowed", "body_too_large", "query_too_long", "request_timeout", "headers_too_large", "busy", "upstream_unavailable", "upstream_refused", "internal_error"]),
      message: text(), param: text("The field at fault."), see: text("A route that fits the request better."),
      retryable: { type: "boolean", description: "true: the same request can succeed later." }, retry_after_seconds: { type: "integer" },
    }, ["param", "see", "retry_after_seconds"]),
  }),
};

const answer = (description: string, name: string): Schema => ({ description, content: { "application/json": { schema: ref(name) } } });
const RETRY = { "Retry-After": { description: "Seconds to wait.", schema: { type: "integer" } } };
const ERRORS = {
  400: answer("The required field is missing or unusable, or the encoding is broken.", "Error"),
  405: answer("Wrong method; Allow lists the right ones.", "Error"),
  413: answer("The body is larger than 8 KB.", "Error"),
  414: answer("The query string is longer than 8 KB.", "Error"),
  500: answer("A fault on our side.", "Error"),
  502: answer("GLEIF refused the request (upstream_refused). Not on /sanctions and /check.", "Error"),
  503: { ...answer("Too many requests are waiting (busy), or GLEIF could not be reached (upstream_unavailable, not on /sanctions and /check).", "Error"), headers: RETRY },
};

function route(id: string, summary: string, description: string, schema: string, required: "company" | "name", optional: Record<string, Schema>): Schema {
  const properties: Record<string, Schema> = { [required]: FIELDS[required], ...optional };
  const responses = { 200: answer("An answer. Not found is an answer too.", schema), ...ERRORS };
  const about = `${description} Field names may be in any case. Optional values that cannot be used are left out and reported in warnings.`;
  return {
    get: {
      operationId: id, summary, description: about, responses,
      parameters: Object.entries(properties).map(([name, s]) => ({ name, in: "query", required: name === required, schema: s })),
    },
    post: {
      operationId: `${id}Post`, summary, description: `${about} Keeps the name out of the address and its logs.`, responses,
      requestBody: { required: true, content: { "application/json": { schema: { type: "object", properties, required: [required] } } } },
    },
  };
}
const { country, birth_year, type } = FIELDS;

export const openapi = {
  openapi: "3.1.0",
  info: {
    title: "Nomos", version: "1.0.0",
    description: "Is this company real, and is it on a list? Reads the public GLEIF register and the OFAC SDN, UN and EU sanctions lists. A name match is a candidate, not proof of identity. Not legal advice.",
  },
  servers: [{ url: "/" }],
  paths: {
    "/check": route("check", "Check a business partner", "Company register and sanctions lists in one call. When the legal name on record differs from the name asked, both are screened. Up to four former names on record are screened too; a listed one, or more than four of them, makes the outcome review.", "CheckAnswer", "company", { country, birth_year, type }),
    "/registry": route("lookUpCompany", "Look a company up", "Public GLEIF register. Covers only entities with an LEI. A lookup can take up to 40 seconds when GLEIF is slow.", "RegistryAnswer", "company", { jurisdiction: country }),
    "/sanctions": route("screenName", "Screen a name", "OFAC SDN, UN Security Council and EU consolidated lists.", "SanctionsAnswer", "name", { country, birth_year, type }),
    "/health": { get: { operationId: "health", summary: "Lists in use, with their dates", responses: { 200: answer("The service is up.", "Health") } } },
    "/openapi.json": { get: { operationId: "openapi", summary: "This description", responses: { 200: { description: "OpenAPI 3.1.", content: { "application/json": { schema: { type: "object" } } } } } } },
    "/": { get: { operationId: "home", summary: "A page for people, or plain text for programs", responses: { 200: { description: "HTML when Accept asks for text/html.", content: { "text/html": { schema: { type: "string" } }, "text/plain": { schema: { type: "string" } } } } } } },
  },
  components: { schemas: SCHEMAS },
};
