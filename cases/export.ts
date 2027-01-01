/** Writes one JSON Lines file per intent. Usage: node cases/export.ts [--data <folder>] [--out <folder>] */
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { check } from "./check.ts";
import { DATA_DIR, INTENTS, OUT_DIR, die, sha256, toBody } from "./lib.ts";

let args;
try {
  args = parseArgs({ options: { data: { type: "string", default: DATA_DIR }, out: { type: "string", default: OUT_DIR } } }).values;
} catch (e) {
  die(`${(e as Error).message}\nUsage: node cases/export.ts [--data <folder>] [--out <folder>]`);
}
const { cases, errors } = check(args.data);
if (errors.length > 0) {
  for (const e of errors) console.error(`ERROR    ${e}`);
  die(`Nothing written: ${errors.length} errors. Run cases/check.ts.`);
}
mkdirSync(args.out, { recursive: true });
for (const intent of INTENTS) {
  const file = join(args.out, `${intent}.jsonl`);
  const { rows, body } = toBody(cases, intent);
  if (rows === 0) {
    // An old file must not survive and be uploaded by mistake.
    rmSync(file, { force: true });
    console.log(`${intent}: no cases, no file`);
    continue;
  }
  writeFileSync(file, body);
  console.log(`${intent}: ${rows} rows, ${Buffer.byteLength(body)} bytes, sha256 ${sha256(body)}\n  ${file}`);
}
