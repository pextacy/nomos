/** Runs the handler on Node's own HTTP server. PORT sets the port (default 8787). */
import { createServer, STATUS_CODES, type IncomingMessage, type ServerResponse } from "node:http";
import type { Duplex } from "node:stream";
import { setFlagsFromString } from "node:v8";
import { createHandler, errorBody, MAX_BODY_BYTES } from "./handler.ts";
import { lookupCompany } from "./registry.ts";
import { createScreener, loadBundle } from "./sanctions.ts";

const SHUTDOWN_MS = 10_000;

function readPort(): number {
  const raw = process.env.PORT || "8787";
  const port = Number(raw);
  if (!/^\d+$/.test(raw) || port > 65_535) {
    console.error("PORT must be a number from 0 to 65535.");
    process.exit(1);
  }
  return port;
}

/** Reads one byte past the limit at most, so that the handler can refuse the body itself. */
async function readBody(req: IncomingMessage): Promise<Uint8Array<ArrayBuffer>> {
  const chunks: Buffer[] = [];
  let size = 0;
  await new Promise<void>((resolve, reject) => {
    req.on("data", (chunk: Buffer) => {
      if (size > MAX_BODY_BYTES) return; // already refused: discard the rest
      chunks.push(chunk);
      size += chunk.length;
      if (size > MAX_BODY_BYTES) resolve();
    });
    req.on("end", resolve);
    req.on("error", reject);
    req.on("close", () => reject(new Error("closed")));
  });
  return Uint8Array.from(Buffer.concat(chunks).subarray(0, MAX_BODY_BYTES + 1));
}

async function toRequest(req: IncomingMessage, signal: AbortSignal): Promise<Request> {
  const method = req.method ?? "GET";
  // The host is irrelevant to routing, so the client's Host header is not used.
  const target = req.url ?? "/";
  // HTTP allows the full address in the request line too, as proxies send it.
  const url = new URL(/^https?:\/\//i.test(target) ? target : `http://localhost${target}`);
  const headers = new Headers();
  for (const name of ["content-type", "accept"] as const) {
    const value = req.headers[name];
    if (value) headers.set(name, value);
  }
  if (method !== "POST") return new Request(url, { method, headers, signal });
  return new Request(url, { method, headers, signal, body: await readBody(req) });
}

// A small young generation keeps peak memory near 360 MB instead of 500 MB. Set before the lists are indexed.
setFlagsFromString("--max-semi-space-size=4");
setFlagsFromString("--semi-space-growth-factor=1");

// Read before the lists, whose indexing takes seconds, so that a bad setting stops the start at once.
const port = readPort();
const bundle = loadBundle();
const handle = createHandler({
  lookupCompany,
  screen: createScreener(bundle),
  lists: bundle.lists,
  onError: (event, errorName) => console.error(`${event} ${errorName}`),
});

let stopping = false;

async function respond(req: IncomingMessage, res: ServerResponse): Promise<void> {
  // A caller that hangs up while waiting gives its turn to the next one.
  const gone = new AbortController();
  res.on("close", () => gone.abort());
  let request: Request;
  try {
    request = await toRequest(req, gone.signal);
  } catch {
    if (!res.destroyed) {
      res.writeHead(400, { "content-type": "application/json; charset=utf-8", connection: "close" });
      res.end(JSON.stringify(errorBody("bad_request", "The request could not be read.")));
    }
    return;
  }
  const response = await handle(request);
  const body = Buffer.from(await response.arrayBuffer());
  const headers: Record<string, string> = Object.fromEntries(response.headers);
  if (stopping || response.status === 413) headers.connection = "close";
  if (response.status !== 204 && req.method !== "HEAD") headers["content-length"] = String(body.length);
  res.writeHead(response.status, headers);
  res.end(body);
}

const server = createServer(
  // Kept open longer than common load balancers do, which otherwise reuse a connection that we just closed.
  { requestTimeout: 15_000, headersTimeout: 10_000, keepAliveTimeout: 65_000, maxHeaderSize: 16 * 1024 },
  (req, res) => {
    respond(req, res).catch((err: unknown) => {
      console.error(`respond_failed ${err instanceof Error ? err.name : "unknown"}`);
      res.destroy();
    });
  },
);

/** Node answers a malformed request with an empty body; ours says what is wrong. */
server.on("clientError", (err: NodeJS.ErrnoException, socket: Duplex) => {
  if (!socket.writable || err.code === "ECONNRESET") return void socket.destroy();
  const [status, code, message] =
    err.code === "HPE_HEADER_OVERFLOW" ? [431, "headers_too_large", "The address and headers may be at most 16 KB together."] as const
    : err.code === "ERR_HTTP_REQUEST_TIMEOUT" ? [408, "request_timeout", "The request did not arrive in time."] as const
    : [400, "bad_request", "This is not a valid HTTP request. In an address, percent-encode spaces and letters outside a-z; with curl, use -G --data-urlencode."] as const;
  const body = JSON.stringify(errorBody(code, message, {}, status === 408));
  socket.end(`HTTP/1.1 ${status} ${STATUS_CODES[status]}\r\ncontent-type: application/json; charset=utf-8\r\ncontent-length: ${Buffer.byteLength(body)}\r\n` +
    `access-control-allow-origin: *\r\ncache-control: no-store\r\nx-content-type-options: nosniff\r\nconnection: close\r\n\r\n${body}`);
});

function stop(): void {
  if (stopping) return;
  stopping = true;
  // Requests in progress finish; idle connections close at once.
  server.close(() => process.exit(0));
  server.closeIdleConnections();
  setTimeout(() => {
    console.error("shutdown_timeout");
    process.exit(1);
  }, SHUTDOWN_MS).unref();
}
process.on("SIGTERM", stop);
process.on("SIGINT", stop);

server.on("error", (err: NodeJS.ErrnoException) => {
  console.error(`Server error: ${err.code ?? err.name}`);
  process.exit(1);
});
server.listen(port, () => {
  const address = server.address();
  const bound = typeof address === "object" && address ? address.port : "?";
  console.log(`nomos listening on port ${bound}, ${bundle.entries.length} list entries loaded`);
});
