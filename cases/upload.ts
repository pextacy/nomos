/**
 * Prepares an upload to the evaluation pool. Without --send it only prints; it makes no request.
 * Usage: node cases/upload.ts [--intent <INTENT>] [--data <folder>] [--out <folder>] [--node <https url>] [--send]
 *
 * The private key is read from a hidden terminal prompt and from nowhere else.
 */
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline/promises";
import { parseArgs } from "node:util";
import type { Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { check } from "./check.ts";
import { DATA_DIR, INTENTS, LIMITS, OUT_DIR, die, sha256, toBody } from "./lib.ts";
import type { Intent } from "./lib.ts";

const USAGE = "Usage: node cases/upload.ts [--intent <INTENT>] [--data <folder>] [--out <folder>] [--node <https url>] [--send]";
/** Ethereum Sepolia, the test network. */
const CHAIN_ID = 11155111;

interface Upload {
  intent: Intent;
  rows: number;
  body: Buffer;
  hash: string;
}

function message(intent: Intent, bodyHash: string, nonce: string): string {
  return ["Telegraph eval-pool submission v1", `intent_id: ${intent}`, `body_sha256: ${bodyHash}`, `nonce: ${nonce}`, `chain_id: ${CHAIN_ID}`].join("\n");
}

/** Shows nothing while the key is typed or pasted. */
function askHidden(question: string): Promise<string> {
  const { stdin, stdout } = process;
  return new Promise((resolve, reject) => {
    let text = "";
    const finish = (error?: Error) => {
      stdin.off("data", onData);
      stdin.setRawMode(false);
      stdin.pause();
      stdout.write("\n");
      if (error) reject(error);
      else resolve(text.trim());
    };
    const onData = (chunk: string) => {
      // Terminals may wrap a paste in these markers.
      for (const ch of chunk.replace(/\x1b\[20[01]~/g, "")) {
        if (ch === "\r" || ch === "\n") return finish();
        if (ch === "\x03" || ch === "\x04") return finish(new Error("Cancelled."));
        if (ch === "\x7f" || ch === "\b") text = text.slice(0, -1);
        else text += ch;
      }
    };
    stdin.setRawMode(true);
    stdin.setEncoding("utf8");
    stdin.on("data", onData);
    stdin.resume();
    stdout.write(question);
  });
}

function prepare(intents: Intent[], data: string, out: string): Upload[] {
  const { cases, errors } = check(data);
  if (errors.length > 0) die(`The cases have ${errors.length} errors. Run cases/check.ts.`);
  const uploads: Upload[] = [];
  for (const intent of intents) {
    const expected = toBody(cases, intent);
    if (expected.rows === 0) {
      console.log(`${intent}: no cases`);
      continue;
    }
    const file = join(out, `${intent}.jsonl`);
    if (!existsSync(file)) die(`${file} is missing. Run cases/export.ts.`);
    const body = readFileSync(file);
    if (!body.equals(Buffer.from(expected.body))) die(`${file} does not match the cases. Run cases/export.ts again.`);
    if (body.length > LIMITS.bodyBytes) die(`${file} is over 32 MB.`);
    uploads.push({ intent, rows: expected.rows, body, hash: sha256(body) });
  }
  return uploads;
}

async function send(uploads: Upload[], node: URL): Promise<void> {
  if (!process.stdin.isTTY || !process.stdout.isTTY) die("--send needs a terminal, because the key is typed at a hidden prompt.");
  let key = await askHidden("Private key of the contributor (hidden): ");
  if (/^[0-9a-f]{64}$/i.test(key)) key = `0x${key}`;
  if (!/^0x[0-9a-f]{64}$/i.test(key)) die("That is not a 32-byte hex private key. Nothing was sent.");
  let account;
  try {
    account = privateKeyToAccount(key as Hex);
  } catch {
    die("The key was not accepted. Nothing was sent.");
  }
  key = "";

  console.log(`\nSigner ${account.address}\nNode   ${node.origin}`);
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await rl.question(`Uploads change the live pool. Type SEND to upload ${uploads.map((u) => `${u.rows} rows to ${u.intent}`).join(" and ")}: `);
  rl.close();
  if (answer.trim() !== "SEND") die("Nothing was sent.");

  for (const { intent, body, hash } of uploads) {
    const nonce = randomBytes(16).toString("hex");
    const signature = await account.signMessage({ message: message(intent, hash, nonce) });
    const url = new URL("/api/evalpool/submissions", node);
    url.searchParams.set("intent_id", intent);
    url.searchParams.set("submitter", account.address);
    try {
      const res = await fetch(url, {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(120_000),
        headers: {
          "Content-Type": "application/x-ndjson",
          "User-Agent": "nomos/0.1",
          "X-Evalpool-Signature": signature,
          "X-Evalpool-Nonce": nonce,
        },
        body: new Uint8Array(body),
      });
      console.log(`\n${intent}: HTTP ${res.status}\n${await res.text()}`);
      if (!res.ok) process.exitCode = 1;
    } catch (e) {
      // The request may have arrived even though the answer did not.
      console.error(`\n${intent}: no answer (${(e as Error).message}). Look at the pool before you try again:`);
      console.error(`${node.origin}/api/evalpool/submissions/mine?submitter=${account.address}&intent_id=${intent}`);
      process.exitCode = 1;
      return;
    }
  }
  console.log("\nHTTP 200 means the file was read, not that every row was admitted. See cases/README.md.");
}

async function main(): Promise<void> {
  let args;
  try {
    args = parseArgs({
      options: {
        intent: { type: "string" },
        data: { type: "string", default: DATA_DIR },
        out: { type: "string", default: OUT_DIR },
        node: { type: "string", default: "https://devnode.telegraphprotocol.com" },
        send: { type: "boolean", default: false },
      },
    }).values;
  } catch {
    // The message of parseArgs repeats the argument, which could be a key.
    die(`Unknown argument. The private key is never an argument.\n${USAGE}`);
  }
  const wanted = args.intent;
  if (wanted !== undefined && !INTENTS.includes(wanted as Intent)) die(`Unknown intent. Use one of: ${INTENTS.join(", ")}`);
  const node = URL.canParse(args.node) ? new URL(args.node) : null;
  if (node?.protocol !== "https:" || node.username || node.password) die("--node must be an https URL without credentials.");

  const uploads = prepare(wanted ? [wanted as Intent] : INTENTS, args.data, args.out);
  if (uploads.length === 0) die("There is nothing to upload.");
  for (const { intent, rows, body, hash } of uploads) {
    console.log(`\n${intent}\n  rows   ${rows}\n  bytes  ${body.length}\n  sha256 ${hash}`);
    if (!args.send) console.log(`  message to sign, between the lines:\n-----\n${message(intent, hash, randomBytes(16).toString("hex"))}\n-----`);
  }
  if (args.send) await send(uploads, node);
  else console.log("\nDry run: nothing was signed or sent. The nonce is an example; --send makes a new one for each upload.");
}
main().catch((e: unknown) => die((e as Error).message));
