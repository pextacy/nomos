/**
 * Runs a copy of lists/build.ts on small invented lists. The real script refuses lists that are far too short,
 * so each good fixture is filled up with generated entries. Nothing is downloaded: all three files are there.
 */
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import type { TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { loadBundle } from "../src/sanctions.ts";
import type { ListBundle, ListEntry, ListMeta } from "../src/types.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const TODAY = new Date().toISOString().slice(0, 10);
const [Y, M, D] = TODAY.split("-") as [string, string, string];
const times = (n: number, make: (i: number) => string): string => Array.from({ length: n }, (_, i) => make(i)).join("");

const ofacFiller = (i: number): string =>
  `<sdnEntry><uid>${100000 + i}</uid><lastName>FILLER${i}</lastName><sdnType>Entity</sdnType><akaList><aka><category>strong</category><lastName>FILL ${i}</lastName></aka></akaList><addressList><address><country>Iran</country></address></addressList></sdnEntry>`;
const OFAC_ENTRIES = `
<sdnEntry><uid>0071</uid><firstName>Dravik</firstName><lastName>MORVENKO &amp; Co</lastName><sdnType>Individual</sdnType>
  <programList><program>TEST-A</program><program>TEST-A</program></programList>
  <akaList><aka><category>strong</category><firstName>Dravic</firstName><lastName>MORVENKO</lastName></aka>
    <aka><category>weak</category><lastName>Zubrilo</lastName></aka></akaList>
  <nationalityList><nationality><country>Russia</country></nationality></nationalityList>
  <dateOfBirthList><dateOfBirthItem><dateOfBirth>circa 1961</dateOfBirth></dateOfBirthItem><dateOfBirthItem><dateOfBirth>1970 to 1972</dateOfBirth></dateOfBirthItem></dateOfBirthList>
  <placeOfBirthList><placeOfBirthItem><placeOfBirth>Limassol, Cyprus</placeOfBirth></placeOfBirthItem></placeOfBirthList></sdnEntry>
<sdnEntry><uid>72</uid><lastName>ZELPHINE</lastName><sdnType>Vessel</sdnType><vesselInfo><vesselFlag>Panama</vesselFlag></vesselInfo>
  <idList><id><idType>Vessel Registration Identification</idType><idNumber>IMO 7654321</idNumber></id><id><idType>MMSI</idType><idNumber>422000001</idNumber></id></idList></sdnEntry>
<sdnEntry><uid>74</uid><lastName>ZELPHINE SHIPPING</lastName><sdnType>Entity</sdnType><idList><id><idType>Identification Number</idType><idNumber>IMO 5554443</idNumber></id>
  <id><idType>Company Number</idType><idNumber>1112223</idNumber></id></idList></sdnEntry>
<sdnEntry><uid>73</uid><lastName>EP-TST</lastName><sdnType>Aircraft</sdnType>
  <idList><id><idType>Previous Aircraft Tail Number</idType><idNumber>EP-OLD</idNumber></id>
  <id><idType>Digital Currency Address - XBT</idType><idNumber>1TestWa11etAddress</idNumber></id></idList></sdnEntry>`;
const ofac = (filler = 14_000, more: { count?: number; date?: string } = {}): string =>
  `<sdnList><publshInformation><Publish_Date>${more.date ?? `${M}/${D}/${Y}`}</Publish_Date><Record_Count>${more.count ?? filler + 4}</Record_Count></publshInformation>${OFAC_ENTRIES}${times(filler, ofacFiller)}</sdnList>`;

const UN = `<CONSOLIDATED_LIST dateGenerated="${TODAY}T00:00:00Z"><INDIVIDUALS>
<INDIVIDUAL><REFERENCE_NUMBER>TEi.001</REFERENCE_NUMBER><FIRST_NAME>Quorlan</FIRST_NAME><SECOND_NAME>na</SECOND_NAME><THIRD_NAME>Tassinger</THIRD_NAME>
  <NAME_ORIGINAL_SCRIPT>كورلان تاسينجر</NAME_ORIGINAL_SCRIPT><UN_LIST_TYPE>GB</UN_LIST_TYPE><LISTED_ON>2014-05-06</LISTED_ON>
  <NATIONALITY><VALUE>Democratic People's Republic of Korea</VALUE></NATIONALITY>
  <INDIVIDUAL_ALIAS><QUALITY>Good</QUALITY><ALIAS_NAME>Korlan Tasinger</ALIAS_NAME></INDIVIDUAL_ALIAS>
  <INDIVIDUAL_ALIAS><QUALITY>Low</QUALITY><ALIAS_NAME>Tass</ALIAS_NAME></INDIVIDUAL_ALIAS>
  <INDIVIDUAL_DATE_OF_BIRTH><TYPE_OF_DATE>BETWEEN</TYPE_OF_DATE><FROM_YEAR>1968</FROM_YEAR><TO_YEAR>1970</TO_YEAR></INDIVIDUAL_DATE_OF_BIRTH></INDIVIDUAL>
<INDIVIDUAL><REFERENCE_NUMBER>TEi.003</REFERENCE_NUMBER><FIRST_NAME>Belvor</FIRST_NAME><SECOND_NAME>Ostrande</SECOND_NAME>
  <INDIVIDUAL_DATE_OF_BIRTH><TYPE_OF_DATE>APPROXIMATELY</TYPE_OF_DATE><YEAR>1966</YEAR></INDIVIDUAL_DATE_OF_BIRTH></INDIVIDUAL>
</INDIVIDUALS><ENTITIES>
<ENTITY><REFERENCE_NUMBER>TEe.002</REFERENCE_NUMBER><FIRST_NAME>TAMZIRAH STAR</FIRST_NAME><COMMENTS1>IMO: 1234567. Listed under resolution 2146 (2014).</COMMENTS1></ENTITY>
<ENTITY><REFERENCE_NUMBER>TEe.004</REFERENCE_NUMBER><FIRST_NAME>Tamzirah Shipping</FIRST_NAME><COMMENTS1>Owner of the tanker OLD BELL. IMO number: 5571322.</COMMENTS1></ENTITY>
<ENTITY><REFERENCE_NUMBER>TEe.005</REFERENCE_NUMBER><FIRST_NAME>Tamzirah Fleet</FIRST_NAME><COMMENTS1>Manager of the following vessels with IMO Number: (a) OLD BELL 8606173, (b) NEW BELL 9187629.</COMMENTS1></ENTITY>
${times(720, (i) => `<ENTITY><REFERENCE_NUMBER>F${i}</REFERENCE_NUMBER><FIRST_NAME>Filler ${i}</FIRST_NAME><ENTITY_ALIAS><QUALITY>a.k.a.</QUALITY><ALIAS_NAME>Fill ${i}</ALIAS_NAME></ENTITY_ALIAS><ENTITY_ADDRESS><COUNTRY>Yemen</COUNTRY></ENTITY_ADDRESS></ENTITY>`)}
</ENTITIES></CONSOLIDATED_LIST>`;

const EU = `<export generationDate="${TODAY}T10:00:00.000+01:00">
<sanctionEntity logicalId="501" designationDate="2022-03-01"><subjectType code="person"/><regulation programme="TST"/>
  <nameAlias wholeName="Дравик МОРВЕНКО" firstName="" lastName="" nameLanguage="RU" strong="true"/>
  <nameAlias wholeName="Dravik MORVENKO" firstName="Dravik" lastName="MORVENKO" nameLanguage="EN" strong="true"/>
  <nameAlias wholeName="Zubrilo" nameLanguage="" strong="false"/>
  <nameAlias wholeName="Dravko" nameLanguage="" strong="true"><remark>low quality alias</remark></nameAlias>
  <citizenship countryIso2Code="RU"/><citizenship countryIso2Code="00"/>
  <birthdate birthdate="1961-02-03" year="1961" calendarType="GREGORIAN" countryIso2Code="BY"/></sanctionEntity>
<sanctionEntity logicalId="502"><subjectType code="person"/><nameAlias wholeName="Belvor OSTRANDE" firstName="Belvor" lastName="OSTRANDE" strong="true"/>
  <birthdate circa="true" year="1966" calendarType="GREGORIAN" countryIso2Code="BY"/></sanctionEntity>
<sanctionEntity logicalId="503"><subjectType code="enterprise"/><nameAlias wholeName="Ozmarin Shipping" strong="true"/>
  <identification identificationTypeCode="imo" number="0011359" countryIso2Code="00"/><identification identificationTypeCode="regnumber" number="7654321" countryIso2Code="BY"/></sanctionEntity>
${times(5500, (i) => `<sanctionEntity logicalId="${1000 + i}"><subjectType code="enterprise"/><nameAlias wholeName="Filler ${i}" strong="true"/><nameAlias wholeName="Fill ${i}" strong="true"/><address countryIso2Code="BY"/></sanctionEntity>`)}
</export>`;

let dir = "";
before(() => {
  dir = mkdtempSync(join(tmpdir(), "nomos-lists-"));
  mkdirSync(join(dir, "lists/raw"), { recursive: true });
  copyFileSync(join(root, "lists/build.ts"), join(dir, "lists/build.ts"));
  writeFileSync(join(dir, "package.json"), '{"type":"module"}');
  symlinkSync(join(root, "node_modules"), join(dir, "node_modules"), "dir");
});
after(() => rmSync(dir, { recursive: true, force: true }));

const RAW = { ofac: "ofac-sdn.xml", un: "un-consolidated.xml", eu: "eu-consolidated.xml" };
const SAVED = "2026-01-02T03:04:05.000Z";
/** Puts a raw file in place as a download leaves it, with the note of its time beside it. */
function saveRaw(file: string, body: string): void {
  writeFileSync(join(dir, "lists/raw", file), body);
  const note = { url: `https://lists.example/${file}`, retrieved_at: SAVED, sha256: createHash("sha256").update(body).digest("hex") };
  writeFileSync(join(dir, "lists/raw", `${file}.meta.json`), JSON.stringify(note));
}

function build(files: { ofac?: string; un?: string; eu?: string } = {}): { status: number | null; output: string; bundle: ListBundle | null } {
  rmSync(join(dir, "lists/data"), { recursive: true, force: true });
  saveRaw(RAW.ofac, files.ofac ?? ofac());
  saveRaw(RAW.un, files.un ?? UN);
  saveRaw(RAW.eu, files.eu ?? EU);
  const run = spawnSync(process.execPath, ["lists/build.ts", "--cached"], { cwd: dir, encoding: "utf8", timeout: 60_000 });
  const out = join(dir, "lists/data/lists.json");
  return { status: run.status, output: run.stdout + run.stderr, bundle: existsSync(out) ? (JSON.parse(readFileSync(out, "utf8")) as ListBundle) : null };
}

test("the three formats are read into one shape", () => {
  const { status, output, bundle } = build();
  assert.equal(status, 0, output);
  assert.ok(bundle);
  const entry = (list: string, id: string): ListEntry => bundle.entries.find((e) => e.list === list && e.id === id) ?? assert.fail(`${list} ${id}`);
  const alias = (e: ListEntry, name: string) => e.aliases.find((a) => a.name === name)?.quality;

  const person = entry("OFAC_SDN", "0071"); // the id stays text
  assert.equal(person.name, "Dravik MORVENKO & Co");
  assert.equal(person.type, "person");
  assert.equal(alias(person, "Dravic MORVENKO"), "strong");
  assert.equal(alias(person, "Zubrilo"), "weak");
  assert.deepEqual(person.countries, ["RU", "CY"]);
  assert.deepEqual(person.birth_years, [1961, 1970, 1971, 1972]);
  assert.deepEqual(person.programs, ["TEST-A"]);

  assert.equal(entry("OFAC_SDN", "72").type, "vessel");
  assert.deepEqual(entry("OFAC_SDN", "72").countries, ["PA"]);
  const plane = entry("OFAC_SDN", "73");
  assert.equal(plane.type, "aircraft");
  assert.equal(alias(plane, "EP-OLD"), "weak");
  assert.equal(alias(plane, "1TestWa11etAddress"), "strong");

  const un = entry("UN_SC", "TEi.001");
  assert.equal(un.name, "Quorlan Tassinger");
  assert.equal(alias(un, "كورلان تاسينجر"), "strong");
  assert.equal(alias(un, "Tass"), "weak");
  assert.deepEqual(un.countries, ["KP"]);
  assert.deepEqual(un.birth_years, [1968, 1969, 1970]);
  assert.deepEqual(un.programs, ["Guinea-Bissau"]);
  assert.equal(un.listed_on, "2014-05-06");
  assert.equal(entry("UN_SC", "TEe.002").type, "vessel");

  const eu = entry("EU_FSF", "501");
  assert.equal(eu.name, "Dravik MORVENKO"); // the Latin spelling leads
  assert.equal(alias(eu, "Дравик МОРВЕНКО"), "strong");
  assert.equal(alias(eu, "Zubrilo"), "weak");
  assert.equal(alias(eu, "Dravko"), "weak");
  assert.deepEqual(eu.countries, ["RU", "BY"]);
  assert.deepEqual(eu.birth_years, [1961]);

  for (const l of bundle.lists) {
    assert.equal(l.data_date, TODAY); // the publisher's date
    assert.equal(l.entries, bundle.entries.filter((e) => e.list === l.id).length);
    assert.match(l.sha256, /^[0-9a-f]{64}$/);
  }
  assert.deepEqual(JSON.parse(readFileSync(join(dir, "lists/data/manifest.json"), "utf8")), bundle.lists);
  assert.equal(loadBundle(join(dir, "lists/data/lists.json")).entries.length, bundle.entries.length);
});

test("F22 the build keeps which birth dates are approximate", () => {
  const { bundle, output } = build();
  const entry = (id: string): ListEntry => bundle?.entries.find((e) => e.id === id) ?? assert.fail(output);
  assert.equal(entry("0071").birth_approx, true); // "circa 1961"
  assert.equal(entry("TEi.003").birth_approx, true); // APPROXIMATELY
  assert.equal(entry("502").birth_approx, true); // circa="true"
  // An exact date, a range and an entry without a date are not approximate.
  for (const id of ["501", "TEi.001", "73"]) assert.equal(entry(id).birth_approx, undefined, id);
});

test("F41 the build keeps the IMO numbers of ships and of companies, and nothing else", () => {
  const { bundle, output } = build();
  const imo = (id: string) => (bundle?.entries.find((e) => e.id === id) ?? assert.fail(output)).imo;
  assert.deepEqual(imo("72"), ["7654321"]); // the MMSI is another kind of number
  assert.deepEqual(imo("TEe.002"), ["1234567"]);
  assert.deepEqual(imo("74"), ["5554443"]); // the company number without "IMO" is not one
  assert.deepEqual(imo("TEe.004"), ["5571322"]);
  assert.deepEqual(imo("503"), ["0011359"]); // leading zeros stay
  assert.equal(imo("TEe.005"), undefined); // ships it only manages
});

test("F81 the download time comes from the note beside the file, never from the file system", () => {
  const { bundle, output } = build();
  assert.deepEqual(bundle?.lists.map((l) => l.retrieved_at), [SAVED, SAVED, SAVED], output);
  const again = () => spawnSync(process.execPath, ["lists/build.ts", "--cached"], { cwd: dir, encoding: "utf8", timeout: 60_000 });
  utimesSync(join(dir, "lists/raw", RAW.un), new Date(), new Date());
  assert.equal(again().status, 0);
  assert.equal((JSON.parse(readFileSync(join(dir, "lists/data/manifest.json"), "utf8")) as ListMeta[])[1]?.retrieved_at, SAVED);
  // A file that is not the one of the note has no known time.
  writeFileSync(join(dir, "lists/raw", RAW.un), `${UN}\n`);
  const run = again();
  assert.equal(run.status, 1);
  assert.match(run.stderr, /download time of un-consolidated\.xml is not known/);
});

/** Refreshes from a small server on this machine. `reply` may fail some calls. */
async function refresh(t: TestContext, reply: (file: string, call: number) => string | null) {
  const calls = new Map<string, number>();
  const server = createServer((req, res) => {
    const file = (req.url ?? "/").slice(1);
    calls.set(file, (calls.get(file) ?? 0) + 1);
    const body = reply(file, calls.get(file)!);
    res.writeHead(body === null ? 503 : 200);
    res.end(body ?? "busy");
  });
  await new Promise<void>((resolve) => { server.listen(0, "127.0.0.1", resolve); });
  t.after(() => server.close());
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const child = spawn(process.execPath, ["lists/build.ts", "--refresh", "--mirror", url, "--pause", "1"], { cwd: dir, stdio: ["ignore", "pipe", "pipe"] });
  let output = "";
  child.stdout.on("data", (d: Buffer) => { output += d; });
  child.stderr.on("data", (d: Buffer) => { output += d; });
  const status = await new Promise<number | null>((resolve) => { child.on("close", resolve); });
  return { status, output, calls };
}
const served = (files: { ofac?: string; un?: string; eu?: string } = {}) => (file: string): string =>
  file === RAW.ofac ? (files.ofac ?? ofac()) : file === RAW.un ? (files.un ?? UN) : (files.eu ?? EU);
const inUse = (): string => readFileSync(join(dir, "lists/data/lists.json"), "utf8");

test("F81 refresh says what changed, tries again after a failure, and then replaces the data", async (t) => {
  build();
  const newer = UN.replace("<ENTITY><REFERENCE_NUMBER>F0<", "<ENTITY><REFERENCE_NUMBER>NEW.1<").replace("Quorlan", "Quorlane");
  const answer = served({ un: newer });
  const started = Date.now();
  const { status, output, calls } = await refresh(t, (file, call) => (file === RAW.un && call < 3 ? null : answer(file)));
  assert.equal(status, 0, output);
  assert.equal(calls.get(RAW.un), 3);
  assert.match(output, /UN_SC: new file, .*1 added, 1 removed, 1 changed/);
  assert.match(output, /\+ NEW\.1 /);
  assert.match(output, /- F0 /);
  assert.match(output, /~ TEi\.001 Quorlane Tassinger: name/);
  assert.match(output, /OFAC_SDN: same file, .*0 added, 0 removed, 0 changed/);
  const { lists, entries } = JSON.parse(inUse()) as ListBundle;
  assert.ok(entries.some((e) => e.id === "NEW.1"));
  assert.ok(lists.every((l) => Date.parse(l.retrieved_at) >= started));
  assert.ok(readFileSync(join(dir, "lists/raw", RAW.un), "utf8").includes("NEW.1"));
  assert.ok(!existsSync(join(dir, "lists/raw/new")));
});

const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
const kept: [string, (file: string) => string | null, RegExp][] = [
  ["a publisher that stays away", (file) => (file === RAW.eu ? null : served()(file)), /attempt 4 of 4 failed[\s\S]*EU_FSF: download failed/],
  ["a list older than ours", served({ un: UN.replace(TODAY, yesterday) }), /older than ours/],
  ["a list that lost many entries", served({ ofac: ofac(14_000).replace("</sdnList>", "").replaceAll("<uid>1", "<uid>2") + "</sdnList>" }), /entries are gone/],
  ["a page that is not the list", (file) => (file === RAW.un ? "<html>Sign in</html>" : served()(file)), /does not end with/],
];
for (const [what, reply, reason] of kept) {
  test(`F81 refresh keeps the old data after ${what}`, async (t) => {
    build();
    const before = [inUse(), readFileSync(join(dir, "lists/raw", RAW.un), "utf8")];
    const { status, output } = await refresh(t, reply);
    assert.equal(status, 1);
    assert.match(output, reason);
    assert.deepEqual([inUse(), readFileSync(join(dir, "lists/raw", RAW.un), "utf8")], before);
    assert.ok(!existsSync(join(dir, "lists/raw/new")));
  });
}

const small = ofac(0);
const refused: [string, Parameters<typeof build>[0], RegExp][] = [
  ["a file that was cut short", { ofac: small.slice(0, -30) }, /cut short/],
  ["a list with far too few entries", { ofac: small }, /only 4 entries/],
  ["a record count that differs from the file's own", { ofac: ofac(0, { count: 9 }) }, /states 9 records, we read 4/],
  ["a list without a date", { ofac: ofac(0, { date: "soon" }) }, /no usable publication date/],
  ["a date in the future", { ofac: ofac(0, { date: "01/01/2999" }) }, /in the future/],
  ["an id used twice", { eu: EU.replace('logicalId="1001"', 'logicalId="1000"') }, /duplicate entry ids/],
];
for (const [what, files, reason] of refused) {
  test(`${what} stops the build and nothing is written`, () => {
    const { status, output, bundle } = build(files);
    assert.equal(status, 1);
    assert.match(output, reason);
    assert.match(output, /No list data was written/);
    assert.equal(bundle, null);
  });
}

const packed = join(root, "lists/data/lists.json");
test("the packed lists agree with their manifest", { skip: existsSync(packed) ? false : "run npm run lists first" }, () => {
  const { lists, entries } = loadBundle(packed);
  assert.deepEqual(lists.map((l) => l.id), ["OFAC_SDN", "UN_SC", "EU_FSF"]);
  assert.deepEqual(JSON.parse(readFileSync(join(root, "lists/data/manifest.json"), "utf8")) as ListMeta[], lists);
  for (const l of lists) {
    assert.equal(l.entries, entries.filter((e) => e.list === l.id).length);
    assert.match(l.data_date, /^\d{4}-\d\d-\d\d$/);
  }
});
