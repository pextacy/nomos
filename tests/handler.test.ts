import assert from "node:assert/strict";
import { test } from "node:test";
import { MAX_BODY_BYTES, MAX_NAME_LENGTH, createHandler } from "../src/handler.ts";
import type { HandlerDeps } from "../src/handler.ts";
import { UpstreamError, lookupCompany } from "../src/registry.ts";
import { createScreener } from "../src/sanctions.ts";
import type { RegistryQuery, SanctionsQuery } from "../src/types.ts";
import { bundle, gleif, lei } from "./helpers.ts";

const lists = bundle();
const real = createScreener(lists);
const register = gleif([{ lei: lei("PELL"), name: "Pellworth Gardening Limited" }]);

function setup(over: Partial<HandlerDeps> = {}) {
  const companies: RegistryQuery[] = [];
  const names: SanctionsQuery[] = [];
  const errors: string[] = [];
  const handle = createHandler({
    lookupCompany: (q) => { companies.push(q); return lookupCompany(q, { fetch: register.fetch }); },
    screen: (q) => { names.push(q); return real(q); },
    lists: lists.lists,
    onError: (event, name) => errors.push(`${event} ${name}`),
    ...over,
  });
  const get = (path: string, init?: RequestInit) => handle(new Request(`http://localhost${path}`, init));
  const post = (path: string, body: BodyInit) => get(path, { method: "POST", body });
  return { get, post, companies, names, errors };
}
async function refused(res: Response, status: number, code: string, param?: string): Promise<void> {
  assert.equal(res.status, status);
  const { error } = (await res.json()) as { error: { code: string; message: string; param?: string } };
  assert.equal(error.code, code);
  assert.equal(error.param, param);
  assert.ok(error.message);
}

test("/registry answers with the fields of the live schema", async () => {
  const { get, companies } = setup();
  const res = await get("/registry?company=Pellworth%20Gardening%20Limited&jurisdiction=GB");
  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-type") ?? "", /^application\/json/);
  const body = (await res.json()) as object;
  // F78: the verdict and the summary come first, so the live fields are no longer the first six.
  for (const field of ["legal_name", "registration_id", "active", "jurisdiction", "registered_address", "incorporated"]) assert.ok(field in body, field);
  assert.deepEqual(companies, [{ company: "Pellworth Gardening Limited", jurisdiction: "GB" }]);
});

test("/sanctions answers with the fields of the live schema", async () => {
  const { get } = setup();
  const res = await get("/sanctions?name=Kvartzel");
  const body = (await res.json()) as { matched: boolean };
  for (const field of ["name", "matched", "matches", "lists", "match_score"]) assert.ok(field in body, field);
  assert.ok(Object.keys(body).slice(0, 5).includes("verdict") && Object.keys(body).slice(0, 5).includes("summary"));
  assert.equal(body.matched, true);
});

test("'not found' is an answer: HTTP 200", async () => {
  const { get } = setup();
  assert.equal((await get("/registry?company=Hollowbrook%20Quarries&jurisdiction=GB")).status, 200);
  assert.equal((await get("/sanctions?name=Hollowbrook%20Quarries")).status, 200);
});

test("an unavailable register is 503 and says nothing about the company", async () => {
  const { get, errors } = setup({ lookupCompany: () => Promise.reject(new UpstreamError("GLEIF secret detail")) });
  const res = await get("/registry?company=Pellworth");
  assert.equal(res.headers.get("retry-after"), "60");
  const text = await res.clone().text();
  assert.match(text, /says nothing about whether the company exists/);
  assert.doesNotMatch(text, /secret detail/);
  await refused(res, 503, "upstream_unavailable");
  assert.deepEqual(errors, ["upstream_unavailable UpstreamError"]);
});

test("a fault of our own is 500, and the log holds neither input nor message", async () => {
  const { get, errors } = setup({ screen: () => { throw new RangeError("about Dravik Morvenko"); } });
  const res = await get("/sanctions?name=Dravik%20Morvenko");
  assert.doesNotMatch(await res.clone().text(), /Morvenko/);
  await refused(res, 500, "internal_error");
  assert.deepEqual(errors, ["internal_error RangeError"]);
});

test("a missing or unusable name is 400 and names the parameter", async () => {
  const { get } = setup();
  await refused(await get("/registry"), 400, "bad_request", "company");
  await refused(await get("/sanctions?name=%20%0A"), 400, "bad_request", "name");
  await refused(await get("/sanctions?name=%F0%9F%9A%A2%3F"), 400, "bad_request", "name");
  await refused(await get(`/sanctions?name=${"a".repeat(MAX_NAME_LENGTH + 1)}`), 400, "bad_request", "name");
  assert.equal((await get(`/sanctions?name=${"a".repeat(MAX_NAME_LENGTH)}`)).status, 200);
});

test("two values for one parameter are refused, not guessed", async () => {
  const { get } = setup();
  await refused(await get("/sanctions?name=Pellworth&name=Kvartzel"), 400, "bad_request", "name");
});

test("unusable optional values do not cost the answer", async () => {
  // Finding: these were refused with a 400, which the network counts as unanswered.
  const { get, names } = setup();
  for (const extra of ["birth_year=abc", "birth_year=1700", "birth_year=9999", "type=spaceship", `country=${"x".repeat(200)}`]) {
    const res = await get(`/sanctions?name=Kvartzel&${extra}`);
    assert.equal(res.status, 200, extra);
    assert.match(((await res.json()) as { summary: string }).summary, /not used/, extra);
  }
  for (const q of names) assert.deepEqual(q, { name: "Kvartzel" });
});

test("empty optional values are left out without a remark", async () => {
  const { get, names } = setup();
  const res = await get("/sanctions?name=Kvartzel&birth_year=null&type=&country=unknown");
  assert.doesNotMatch(((await res.json()) as { summary: string }).summary, /not used/);
  assert.deepEqual(names, [{ name: "Kvartzel" }]);
});

test("optional values are read in the forms that callers send", async () => {
  const { get, names } = setup();
  const forms = [
    ["birth_year=1961-05-03", { birth_year: 1961 }], ["birth_year=1961.0", { birth_year: 1961 }], ["birth_year=7%20Oct%201961", { birth_year: 1961 }],
    ["type=individual", { type: "person" }], ["type=Company", { type: "entity" }], ["type=ship", { type: "vessel" }], ["type=jet", { type: "aircraft" }],
  ] as const;
  for (const [query, expected] of forms) {
    await get(`/sanctions?name=Morvenko&${query}`);
    assert.deepEqual(names.at(-1), { name: "Morvenko", ...expected }, query);
  }
});

test("POST takes the same fields as JSON", async () => {
  const { post, names } = setup();
  const res = await post("/sanctions", JSON.stringify({ name: "Kvartzel", birth_year: 1961, country: null }));
  assert.equal(res.status, 200);
  assert.deepEqual(names, [{ name: "Kvartzel", birth_year: 1961 }]);
});

test("bad bodies are refused", async () => {
  const { post, get } = setup();
  for (const body of ["", "{", "[]", "null", '"Kvartzel"']) await refused(await post("/sanctions", body), 400, "bad_request");
  await refused(await post("/sanctions", new Uint8Array([0x22, 0xff, 0x22])), 400, "bad_request");
  await refused(await post("/sanctions", '{"name":["Kvartzel"]}'), 400, "bad_request", "name");
  await refused(await post("/sanctions", '{"__proto__":{"name":"Kvartzel"}}'), 400, "bad_request", "name");
  await refused(await post("/sanctions", JSON.stringify({ name: "a", pad: "x".repeat(MAX_BODY_BYTES) })), 413, "body_too_large");
  await refused(await get(`/sanctions?name=a&pad=${"x".repeat(9000)}`), 414, "query_too_long");
});

test("unknown routes and methods", async () => {
  const { get } = setup();
  for (const path of ["/nothing", "/constructor", "/registry/x"]) await refused(await get(path), 404, "no_such_route");
  const res = await get("/registry?company=x", { method: "DELETE" });
  assert.equal(res.headers.get("allow"), "GET, HEAD, POST, OPTIONS");
  await refused(res, 405, "method_not_allowed");
  assert.equal((await get("/health/")).status, 200);
});

test("HEAD has no body, OPTIONS answers a preflight", async () => {
  const { get } = setup();
  const head = await get("/sanctions?name=Kvartzel", { method: "HEAD" });
  assert.equal(head.status, 200);
  assert.equal(await head.text(), "");
  assert.equal((await get("/sanctions", { method: "OPTIONS" })).status, 204);
});

test("answers are never cached, since they can hold names of people", async () => {
  const { get } = setup();
  for (const path of ["/sanctions?name=Kvartzel", "/sanctions", "/nothing"]) {
    const res = await get(path);
    assert.equal(res.headers.get("cache-control"), "no-store");
    assert.equal(res.headers.get("x-content-type-options"), "nosniff");
  }
});

test("/health shows the lists with their dates, / explains the routes", async () => {
  const { get } = setup();
  const health = (await (await get("/health")).json()) as { status: string; lists: { id: string; data_date: string }[]; entries_total: number };
  assert.equal(health.status, "ok");
  assert.deepEqual(health.lists.map((l) => l.id), ["OFAC_SDN", "UN_SC", "EU_FSF"]);
  assert.ok(health.lists.every((l) => l.data_date));
  assert.equal(health.entries_total, lists.entries.length);
  const text = await (await get("/")).text();
  assert.match(text, /\/registry/);
  assert.match(text, /not an identification/);
});
