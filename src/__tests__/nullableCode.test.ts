import { describe, it, expect } from "vitest";
import { getWeatherInfo, weatherInfoOrNull } from "../index.js";

describe("nullable weather code: pure helpers", () => {
  it("weatherInfoOrNull returns null for missing or non-WMO codes, and the entry otherwise", () => {
    expect(weatherInfoOrNull(null)).toBeNull();
    expect(weatherInfoOrNull(undefined)).toBeNull();
    expect(weatherInfoOrNull(4)).toBeNull();
    expect(weatherInfoOrNull(3)).toEqual({
      description: "Overcast",
      icon: "overcast",
    });
    // Legacy helper is unchanged: unknown code still maps to "Unknown".
    expect(getWeatherInfo(4)).toEqual({
      description: "Unknown",
      icon: "partly-cloudy",
    });
  });
});
