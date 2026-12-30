/**
 * "Is this event near enough to bother surfacing weather?" — one pure,
 * testable predicate. Merged verbatim (behavior) from aster-sports
 * `isWithinForecastWindow`.
 *
 * True when `isoTime` is in [now, now + days]; false for past times, beyond
 * the window, or an invalid date. No IO. This only bounds WHEN we surface
 * weather UX; the forecast itself covers about seven days.
 */

import { DEFAULT_FORECAST_WINDOW_DAYS } from "./types.js";

export function isWithinForecastWindow(
  isoTime: string | number | Date,
  nowMs: number = Date.now(),
  days: number = DEFAULT_FORECAST_WINDOW_DAYS,
): boolean {
  const t = new Date(isoTime).getTime();
  if (Number.isNaN(t)) return false;
  return t >= nowMs && t <= nowMs + days * 24 * 60 * 60 * 1000;
}
