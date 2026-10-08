// Bun entrypoint for the relay container: env, file store, one JSON log line per request.
import { createFileStore } from './store.ts';
import { handle } from './handler.ts';

const MIN_KEY_LENGTH = 32;
const key = process.env.SHOTPOCKET_API_KEY ?? '';
if (key.length < MIN_KEY_LENGTH) {
  console.error(`SHOTPOCKET_API_KEY is missing or shorter than ${MIN_KEY_LENGTH} characters`);
  process.exit(1);
}

const dataDir = process.env.SHOTPOCKET_DATA_DIR ?? '/data';
const port = Number(process.env.PORT ?? 8787);
const store = createFileStore(dataDir);

// G2 (C3 review): `copy` is a clone taken before handle() reads the body, and it is parsed only after a 200, so an
// unauthenticated or oversized PUT is never buffered or parsed here and its fromDevice never reaches the log.
async function fromDeviceOf(copy: { text(): Promise<string> } | null, status: number): Promise<string | undefined> {
  if (copy === null || status !== 200) return undefined;
  try {
    const parsed = JSON.parse(await copy.text());
    return typeof parsed?.fromDevice === 'string' ? parsed.fromDevice.slice(0, 64) : undefined;
  } catch {
    return undefined;
  }
}

Bun.serve({
  port,
  hostname: '0.0.0.0', // inside the container; compose publishes it on 127.0.0.1 only
  maxRequestBodySize: 1024 * 1024, // above the 512 KiB handler limit so the handler's 413 is the one clients see
  async fetch(request) {
    const started = performance.now();
    const { pathname } = new URL(request.url);
    const eventId = /^\/v1\/events\/([^/]+)\/state$/.exec(pathname)?.[1];
    const copy = request.method === 'PUT' ? request.clone() : null;
    const response = await handle(request, store, key);
    const fromDevice = await fromDeviceOf(copy, response.status);
    console.log(
      JSON.stringify({
        method: request.method,
        path: pathname,
        eventId,
        status: response.status,
        fromDevice,
        ms: Math.round(performance.now() - started),
      }),
    );
    if (response.status >= 500) console.error(`500 on ${request.method} ${pathname}: ${await response.clone().text()}`);
    return response;
  },
});

console.log(`shotpocket relay listening on :${port}, data in ${dataDir}`);
