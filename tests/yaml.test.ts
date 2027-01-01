/** The two miner files against the rules on Telegraph's "YAML Configuration" page (8 Dec 2026) and the live intents (28 Dec 2026). */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { load } from "js-yaml";
import { MAX_NAME_LENGTH, MAX_PLACE_LENGTH, createHandler } from "../src/handler.ts";
import { lookupCompany } from "../src/registry.ts";
import { createScreener } from "../src/sanctions.ts";
import { bundle, gleif, lei } from "./helpers.ts";

const TOP = "version kind id slug protocol name description base_url input_schema output_schema intent_mapping polling cache_ttl_sec rate_limit_per_sec circuit_threshold circuit_cooldown_seconds docs limitations errors auth endpoints semantics on_chain".split(" ");
const ENDPOINT = "path external_path method description intents params endpoint_base_url content_type multipart_fields param_map".split(" ");
/** The page also names accepted_fields, but the node refused our list of them on 1 January 2027. */
const PARAM = ["name", "type", "intents", "description"];

interface Param { name: string; type: string; intents: string[]; description: string }
interface Miner {
  [key: string]: unknown;
  version: unknown; kind: string; slug: string; protocol: string; name: string; base_url: string;
  endpoints: { path: string; external_path: string; method: string; description: string; intents: string[]; params: Record<string, { required?: Param[]; optional?: Param[] }> }[];
  semantics: { signal_mapping: Record<string, string>; supported_intents: string[] };
  intent_mapping: Record<string, { endpoint: string; input: Record<string, { from: string; how?: string }>; output: Record<string, { path: string; unit?: string; how?: string }> }>;
  errors: Record<string, string>;
  limitations: { code: string; message: string; param?: string; property: string; value_num: number; operator?: string; window_seconds?: number }[];
}

const FILES = [
  {
    file: "nomos-registry.yaml", intent: "CORPORATE_REGISTRY_LOOKUP_GENERAL", query: "company=Pellworth%20Gardening&jurisdiction=GB", bad: "company=",
    inputs: ["company", "jurisdiction"], outputs: ["legal_name", "registration_id", "active", "jurisdiction", "registered_address", "incorporated"],
    limits: { company: MAX_NAME_LENGTH, jurisdiction: MAX_PLACE_LENGTH },
  },
  {
    file: "nomos-sanctions.yaml", intent: "SANCTIONS_SCREENING_MATCH_GENERAL", query: "name=Kvartzel", bad: "name=",
    inputs: ["name"], outputs: ["name", "matched", "matches", "lists", "match_score"],
    limits: { name: MAX_NAME_LENGTH, country: MAX_PLACE_LENGTH },
  },
];

const only = (value: object, allowed: string[]): void => assert.deepEqual(Object.keys(value).filter((k) => !allowed.includes(k)), []);

const lists = bundle();
const register = gleif([{ lei: lei("PELL"), name: "Pellworth Gardening", number: "01234567", created: "1998-03-04T00:00:00Z" }]);
const handle = createHandler({ lookupCompany: (q) => lookupCompany(q, { fetch: register.fetch }), screen: createScreener(lists), lists: lists.lists });

for (const { file, intent, query, bad, inputs, outputs, limits } of FILES) {
  const text = readFileSync(new URL(`../deploy/${file}`, import.meta.url), "utf8");
  const y = load(text) as Miner;
  const params = y.endpoints.flatMap((e) => Object.values(e.params).flatMap((g) => [...(g.required ?? []), ...(g.optional ?? [])]));

  test(`${file}: only known keys, and the required ones`, () => {
    only(y, TOP);
    assert.equal(y.version, "1");
    assert.equal(y.kind, "miner");
    assert.match(y.slug, /^[a-z0-9]+(-[a-z0-9]+)*$/);
    assert.match(y.slug, /[a-z]/);
    assert.ok(["bittensor", "generic"].includes(y.protocol));
    assert.ok(y.name);
    assert.match(y.base_url, /^https:\/\//);
    // The page calls the two schemas optional; the node refused a file without them.
    for (const k of ["input_schema", "output_schema"]) assert.equal((y[k] as { type?: string } | undefined)?.type, "object", k);
    const asked = (y.input_schema as { properties: object; required: string[] });
    assert.deepEqual(Object.keys(asked.properties).sort(), params.map((p) => p.name).sort());
    only(y.semantics, ["signal_mapping", "supported_intents"]);
    only(y.semantics.signal_mapping, ["confidence_field", "label_field", "reason_field"]);
    only(y.errors, ["message_path", "code_path", "status_path", "success_values"]);
  });

  test(`${file}: serves the live intent, on an endpoint that is described`, () => {
    assert.deepEqual(y.semantics.supported_intents, [intent]);
    assert.ok(y.endpoints.length > 0);
    for (const e of y.endpoints) {
      only(e, ENDPOINT);
      assert.ok(e.description.length > 20);
      assert.ok(["GET", "POST", "PUT", "PATCH", "DELETE"].includes(e.method));
      assert.deepEqual(e.intents, [intent]);
      only(e.params, ["body", "query", "path", "header", "multipart"]);
      for (const g of Object.values(e.params)) only(g, ["required", "optional"]);
    }
    assert.ok(params.length > 0);
    for (const p of params) {
      only(p, PARAM);
      assert.ok(["string", "integer", "number", "boolean", "array", "object"].includes(p.type));
      assert.ok(p.description);
      for (const i of p.intents) assert.ok(i === "*" || i === intent);
    }
  });

  test(`${file}: the mapping fits the live request and response`, () => {
    assert.deepEqual(Object.keys(y.intent_mapping), [intent]);
    const m = y.intent_mapping[intent]!;
    only(m, ["endpoint", "vars", "input", "output"]);
    assert.ok(y.endpoints.some((e) => e.path === m.endpoint));
    assert.deepEqual(Object.values(m.input).map((i) => i.from), inputs);
    for (const [name, i] of Object.entries(m.input)) {
      only(i, ["from", "value", "add_hours_from", "default_hours", "time_format", "how"]);
      assert.ok(params.some((p) => p.name === name), name);
    }
    assert.deepEqual(Object.keys(m.output), outputs);
    for (const o of Object.values(m.output)) only(o, ["path", "unit", "reduce", "formula", "how"]);
  });

  test(`${file}: limits are the ones that the service enforces`, () => {
    for (const l of y.limitations) {
      only(l, ["code", "message", "param", "property", "value_bytes", "value_num", "operator", "window_seconds"]);
      assert.match(l.code, /^[A-Z]+(_[A-Z]+)*$/);
      assert.ok(l.message);
      assert.ok(["size_bytes", "value", "length", "count", "rate"].includes(l.property));
    }
    const lengths = y.limitations.filter((l) => l.property === "length");
    assert.deepEqual(Object.fromEntries(lengths.map((l) => [l.param, l.value_num])), limits);
  });

  test(`${file}: paths exist in a real answer and in a real error`, async () => {
    const endpoint = y.endpoints[0]!;
    const res = await handle(new Request(`http://localhost${endpoint.external_path}?${query}`, { method: endpoint.method }));
    assert.equal(res.status, 200);
    const body = (await res.json()) as Record<string, unknown>;
    const read = (value: unknown, path: string): unknown =>
      path.split(".").reduce<unknown>((v, k) => {
        const each = k.endsWith("[]");
        const next = (v as Record<string, unknown> | undefined)?.[each ? k.slice(0, -2) : k];
        return each ? (next as unknown[])[0] : next;
      }, value);
    const mapped = Object.values(y.intent_mapping[intent]!.output).map((o) => o.path);
    for (const path of [...mapped, ...Object.values(y.semantics.signal_mapping)]) {
      assert.ok(read(body, path) !== undefined && read(body, path) !== null, path);
    }
    const refused = await handle(new Request(`http://localhost${endpoint.external_path}?${bad}`));
    assert.equal(refused.status, 400);
    const error: unknown = await refused.json();
    for (const path of Object.values(y.errors)) assert.equal(typeof read(error, path), "string", path);
  });

  test(`${file}: holds no secret and no claim to be the first`, () => {
    assert.equal(y.auth, undefined);
    assert.doesNotMatch(text, /api[_-]?key|private[_ ]key|bearer|password/i);
    assert.doesNotMatch(text, /\bthe (?:first|only) (?:one|miner|service)\b/i);
  });
}
