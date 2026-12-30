/**
 * Internal helpers shared across the fetch modules.
 */

import {
  FETCH_TIMEOUT_MS,
  FETCH_RETRY_COUNT,
  FETCH_RETRY_BACKOFF_MS,
  type FetchImpl,
  type FetchOptions,
  type WeatherCall,
} from "./types.js";
import type { CacheBehavior } from "./cache.js";

const realRetrySleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

/** The retry backoff sleep. Replaced only by the test hook {@link setRetrySleep}. */
let retrySleep: (ms: number) => Promise<void> = realRetrySleep;

/**
 * Test hook: replace the retry backoff sleep (pass null to restore the real one).
 * Not exported from the package index.
 */
export function setRetrySleep(fn: ((ms: number) => Promise<void>) | null): void {
  retrySleep = fn ?? realRetrySleep;
}

/**
 * The resilience profile every loader's cache runs with (v0.5.0): one retry
 * (M5) + stale-while-revalidate (M6). Shared so every loader stays identical.
 * The sleep reads the current {@link setRetrySleep} at call time.
 */
export const RESILIENT_CACHE: CacheBehavior = {
  retries: FETCH_RETRY_COUNT,
  retryBackoffMs: FETCH_RETRY_BACKOFF_MS,
  swr: true,
  sleep: (ms: number) => retrySleep(ms),
};

/**
 * Call a consumer's error hook. A hook that throws, or returns a promise that
 * rejects, never reaches the engine (CLAUDE.md §3 rule 6).
 */
export function safeReport(
  hook: ((err: unknown) => unknown) | undefined,
  err: unknown,
): void {
  if (!hook) return;
  try {
    const result = hook(err);
    if (
      typeof result === "object" &&
      result !== null &&
      typeof (result as PromiseLike<unknown>).then === "function"
    ) {
      (result as PromiseLike<unknown>).then(undefined, () => {});
    }
  } catch {
    // The consumer's hook failed; the engine's answer is unchanged.
  }
}

/**
 * Bind a loader's `{ call, lat, lon }` context onto the consumer's `onError`
 * hook (M1). Returns `undefined` when no hook was supplied, so the cache stays
 * zero-overhead and the never-throw path is byte-for-byte unchanged for the
 * (default) no-hook case.
 */
export function bindOnError(
  opts: FetchOptions,
  call: WeatherCall,
  lat: number,
  lon: number,
): ((err: unknown) => void) | undefined {
  const hook = opts.onError;
  return hook ? (err: unknown) => hook(err, { call, lat, lon }) : undefined;
}

/** Round to 3 decimals (~110 m) so nearby callers share a cache entry. */
export function coordKey(lat: number, lon: number): string {
  return `${lat.toFixed(3)},${lon.toFixed(3)}`;
}

/** Coordinate sanity check. Merged from astersports-web `isValidCoord`. */
export function isValidCoord(lat: number, lon: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    lat >= -90 &&
    lat <= 90 &&
    lon >= -180 &&
    lon <= 180
  );
}

/**
 * Map a raw reading to `number | null` — a missing/`null`/non-finite
 * value stays `null` ("unknown"), never a fabricated `0` (WX-P1-1). Use
 * {@link roundOrNull} for temps/wind, {@link numOrNull} for probabilities/amounts.
 */
export function numOrNull(v: number | null | undefined): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}
export function roundOrNull(v: number | null | undefined): number | null {
  const n = numOrNull(v);
  return n === null ? null : Math.round(n);
}

/**
 * Fetch a URL and return its HTTP status with its parsed JSON body, under ONE
 * abort/timeout deadline that spans BOTH the headers read and the body read
 * (WX-P2-16, WX-R2). A server that sends headers and then stalls the body would
 * otherwise hang the loader, and every caller sharing it through the cache's
 * in-flight dedup. A well-behaved impl aborts and frees its socket; an impl that
 * ignores the signal still can't hang the caller, because the race rejects.
 *
 * A non-2xx response does NOT throw: it returns `{ status, body: null }` so the
 * caller can tell a 404 from a 500. Throws on timeout, on a network failure and
 * on a JSON parse failure of a 2xx body. `headers` is passed to the fetch impl
 * only when given. Internal, un-exported.
 */
export async function fetchJsonStatus(
  url: string,
  opts: FetchOptions & { headers?: Record<string, string> } = {},
): Promise<{ status: number; body: unknown }> {
  const timeoutMs = opts.timeoutMs ?? FETCH_TIMEOUT_MS;
  const controller = new AbortController();
  let timeoutId: ReturnType<typeof setTimeout>;
  const timeout = new Promise<never>((_, reject) => {
    timeoutId = setTimeout(() => {
      controller.abort(); // free a well-behaved impl's socket (headers OR body)
      reject(new Error(`fetch timed out after ${timeoutMs}ms`));
    }, timeoutMs);
  });

  const fetchAndParse = async (): Promise<{ status: number; body: unknown }> => {
    const impl: FetchImpl | undefined =
      opts.fetchImpl ??
      (typeof fetch !== "undefined"
        ? (fetch as unknown as FetchImpl)
        : undefined);
    if (!impl) throw new Error("No fetch implementation available");
    const init = opts.headers
      ? { signal: controller.signal, headers: opts.headers }
      : { signal: controller.signal };
    const res = await impl(url, init);
    if (!res.ok) return { status: res.status, body: null };
    // The body read is INSIDE the race: a stalled body can't outlive the deadline.
    return { status: res.status, body: await res.json() };
  };

  try {
    return await Promise.race([fetchAndParse(), timeout]);
  } finally {
    clearTimeout(timeoutId!);
  }
}
