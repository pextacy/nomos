/** The real server as a process. Only routes that make no outside request are called. */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { request } from "node:http";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const path = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const skip = existsSync(path("../lists/data/lists.json")) ? false : "run npm run lists first";

test("the server answers over HTTP, logs no input and stops cleanly", { skip, timeout: 180_000 }, async (t) => {
  const child = spawn(process.execPath, [path("../src/serve.ts")], { env: { ...process.env, PORT: "0" }, stdio: ["ignore", "pipe", "pipe"] });
  t.after(() => child.kill("SIGKILL"));
  let log = "";
  const port = await new Promise<string>((resolve, reject) => {
    child.on("exit", () => reject(new Error(`server stopped: ${log}`)));
    for (const stream of [child.stdout, child.stderr]) {
      stream.on("data", (d: Buffer) => {
        log += d;
        const m = /listening on port (\d+)/.exec(log);
        if (m) resolve(m[1]!);
      });
    }
  });
  const base = `http://127.0.0.1:${port}`;

  const health = await fetch(`${base}/health`);
  assert.equal(health.status, 200);
  const res = await fetch(`${base}/sanctions?name=Pellworth%20Gardening%20Supplies`);
  assert.equal(res.status, 200);
  assert.equal(((await res.json()) as { matched: boolean }).matched, false);
  const posted = await fetch(`${base}/sanctions`, { method: "POST", body: JSON.stringify({ name: "Pellworth Gardening Supplies" }) });
  assert.equal(posted.status, 200);
  assert.equal((await fetch(`${base}/sanctions`)).status, 400);
  assert.equal((await fetch(`${base}/sanctions`, { method: "POST", body: "x".repeat(100_000) })).status, 413);
  assert.equal((await fetch(`${base}/health`, { method: "HEAD" })).status, 200);

  // A path that is no valid URL must not take the server down.
  const odd = await new Promise<number | undefined>((resolve, reject) => {
    request({ host: "127.0.0.1", port, path: "//:99999" }, (r) => { r.resume(); resolve(r.statusCode); }).on("error", reject).end();
  });
  assert.ok(odd === 400 || odd === 404);
  assert.equal((await fetch(`${base}/health`)).status, 200);

  child.removeAllListeners("exit");
  const code = new Promise<number | null>((resolve) => { child.on("exit", resolve); });
  child.kill("SIGTERM");
  assert.equal(await code, 0);
  assert.doesNotMatch(log, /Pellworth/);
});

test("a bad PORT is refused", { timeout: 30_000 }, async () => {
  const child = spawn(process.execPath, [path("../src/serve.ts")], { env: { ...process.env, PORT: "80a" }, stdio: "ignore" });
  assert.equal(await new Promise((resolve) => { child.on("exit", resolve); }), 1);
});
