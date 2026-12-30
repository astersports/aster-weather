/**
 * Clear every in-memory cache and hold of the NWS and NOAA engine. It does not
 * touch a consumer's `store`, which keeps its last-good readings.
 */
import { clearPointCache } from "./nws/point.js";
import { clearStationsCache } from "./nws/observations.js";
import { clearGridCache } from "./nws/grid.js";
import { clearHourlyCache } from "./nws/hourly.js";
import { clearDailyCache } from "./nws/daily.js";
import { clearAlertsCache } from "./nws/alerts.js";
import { clearNowCache } from "./now.js";
import { clearRadarCache } from "./radar.js";
import { clearSunRefreshes } from "./astro.js";
/** Clear every in-memory cache and hold of the NWS and NOAA engine. It does not touch a consumer's `store`. */
export function clearWeatherCaches() {
    clearPointCache();
    clearStationsCache();
    clearGridCache();
    clearHourlyCache();
    clearDailyCache();
    clearNowCache();
    clearAlertsCache();
    clearRadarCache();
    clearSunRefreshes();
}
//# sourceMappingURL=clearAll.js.map