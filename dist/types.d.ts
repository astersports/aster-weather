/**
 * @aster/weather — shared types & constants
 *
 * Framework-agnostic. No React, no app constants.
 */
/** Default timeout for each request (ms). */
export declare const FETCH_TIMEOUT_MS = 5000;
/**
 * Loader resilience (v0.5.0, M5). One retry with a fixed backoff before a fetch
 * falls through to stale-or-empty — absorbs a single transient blip instead of
 * serving stale for the whole TTL window. Each attempt keeps its own
 * {@link FETCH_TIMEOUT_MS} budget; a retry-then-fail emits exactly one
 * `onError` signal (paired with M1), never one per attempt.
 */
export declare const FETCH_RETRY_COUNT = 1;
export declare const FETCH_RETRY_BACKOFF_MS = 500;
/** Skip an event match when the nearest forecast hour is further than this. */
export declare const MAX_FORECAST_HOUR_GAP_MS: number;
/**
 * Default "surface weather UX for an upcoming event" window in days.
 * Merged from aster-sports `WEATHER_FORECAST_WINDOW_DAYS`. Consumers may
 * override per call.
 */
export declare const DEFAULT_FORECAST_WINDOW_DAYS = 10;
/**
 * Sustained-wind and gust thresholds (mph) for the severe-weather flag.
 * Gusts (typically 1.5–2× sustained) are what actually cancel outdoor
 * events, so they carry their own threshold (WX-P2-4).
 */
export declare const SEVERE_WIND_MPH = 40;
export declare const SEVERE_GUST_MPH = 45;
/**
 * The closed set of SVG-icon keys the WMO map emits and the icon dispatcher
 * routes. Typing every `icon` field with this union turns a future key
 * rename into a compile error at the consumer instead of a silent
 * fall-through to the default icon (WX-P2-15).
 */
export type WeatherIconKey = "clear" | "mostly-clear" | "partly-cloudy" | "overcast" | "fog" | "drizzle" | "light-rain" | "rain" | "freezing-rain" | "heavy-rain" | "light-snow" | "snow" | "heavy-snow" | "thunderstorm";
/** A weather anchor coordinate. */
export interface Coords {
    lat: number;
    lon: number;
}
/**
 * Injectable fetch — defaults to global `fetch`. Consumers with an SSRF
 * boundary (e.g. astersports-web `safeFetch`) pass their own. Merged from
 * the aster-sports resolver pattern (AP #27: pure with injected IO).
 *
 * v0.2.0: the optional `init` carries an `AbortSignal` so the engine can
 * abort a timed-out injected fetch (WX-P2-16) — the extra param is optional,
 * so existing single-arg implementations remain assignable.
 */
export type FetchImpl = (url: string, init?: {
    signal?: AbortSignal;
    headers?: Record<string, string>;
}) => Promise<{
    ok: boolean;
    status: number;
    json: () => Promise<unknown>;
}>;
/** Which loader an {@link WeatherErrorContext} came from. */
export type WeatherCall = "getPoint" | "getHourly" | "getGrid" | "getDaily" | "getNow" | "getAlerts" | "getRadarRain" | "getStations" | "getLatestObservation";
/**
 * Context passed to {@link FetchOptions.onError} so a consumer can tag the
 * failure by call + venue when routing it into its own tracker.
 */
export interface WeatherErrorContext {
    /** The loader that failed. */
    call: WeatherCall;
    lat: number;
    lon: number;
}
export interface FetchOptions {
    /** Injected fetch (SSRF boundary / test stub). Defaults to global fetch. */
    fetchImpl?: FetchImpl;
    /** Per-call timeout override (ms). */
    timeoutMs?: number;
    /**
     * Observability hook (v0.5.0, M1). Invoked ONCE per fetch that ultimately
     * fails — after retries are exhausted, immediately before the engine falls
     * back to stale-or-empty. The engine still never throws; an omitted hook is
     * zero behavior change. This is the single channel that lets a consumer route
     * a weather outage into Sentry/PostHog instead of it vanishing into
     * `[]`/`null`/stale. A background stale-while-revalidate refresh that fails
     * also fires it (the refresh is exactly the silent failure this surfaces).
     */
    onError?: (err: unknown, ctx: WeatherErrorContext) => void;
}
//# sourceMappingURL=types.d.ts.map