/**
 * "Is this event near enough to bother surfacing weather?" — one pure,
 * testable predicate. Merged verbatim (behavior) from aster-sports
 * `isWithinForecastWindow`.
 *
 * True when `isoTime` is in [now, now + days]; false for past times, beyond
 * the window, or an invalid date. No IO. This only bounds WHEN we surface
 * weather UX; the forecast itself covers about seven days.
 */
export declare function isWithinForecastWindow(isoTime: string | number | Date, nowMs?: number, days?: number): boolean;
//# sourceMappingURL=forecastWindow.d.ts.map