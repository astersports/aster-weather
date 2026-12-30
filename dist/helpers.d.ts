/**
 * Internal helpers shared across the fetch modules.
 */
import { type FetchOptions, type WeatherCall } from "./types.js";
import type { CacheBehavior } from "./cache.js";
/**
 * Test hook: replace the retry backoff sleep (pass null to restore the real one).
 * Not exported from the package index.
 */
export declare function setRetrySleep(fn: ((ms: number) => Promise<void>) | null): void;
/**
 * The resilience profile every loader's cache runs with (v0.5.0): one retry
 * (M5) + stale-while-revalidate (M6). Shared so every loader stays identical.
 * The sleep reads the current {@link setRetrySleep} at call time.
 */
export declare const RESILIENT_CACHE: CacheBehavior;
/**
 * Call a consumer's error hook. A hook that throws, or returns a promise that
 * rejects, never reaches the engine (CLAUDE.md §3 rule 6).
 */
export declare function safeReport(hook: ((err: unknown) => unknown) | undefined, err: unknown): void;
/**
 * Bind a loader's `{ call, lat, lon }` context onto the consumer's `onError`
 * hook (M1). Returns `undefined` when no hook was supplied, so the cache stays
 * zero-overhead and the never-throw path is byte-for-byte unchanged for the
 * (default) no-hook case.
 */
export declare function bindOnError(opts: FetchOptions, call: WeatherCall, lat: number, lon: number): ((err: unknown) => void) | undefined;
/** Round to 3 decimals (~110 m) so nearby callers share a cache entry. */
export declare function coordKey(lat: number, lon: number): string;
/** Coordinate sanity check. Merged from astersports-web `isValidCoord`. */
export declare function isValidCoord(lat: number, lon: number): boolean;
/**
 * Map a raw reading to `number | null` — a missing/`null`/non-finite
 * value stays `null` ("unknown"), never a fabricated `0` (WX-P1-1). Use
 * {@link roundOrNull} for temps/wind, {@link numOrNull} for probabilities/amounts.
 */
export declare function numOrNull(v: number | null | undefined): number | null;
export declare function roundOrNull(v: number | null | undefined): number | null;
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
export declare function fetchJsonStatus(url: string, opts?: FetchOptions & {
    headers?: Record<string, string>;
}): Promise<{
    status: number;
    body: unknown;
}>;
//# sourceMappingURL=helpers.d.ts.map