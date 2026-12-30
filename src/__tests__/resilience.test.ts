import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { WeatherCache } from "../cache.js";
import { getEventWeather, clearWeatherCaches, type FetchImpl } from "../index.js";
import { fetchJsonStatus, numOrNull, roundOrNull, setRetrySleep } from "../helpers.js";

const URL_ = "https://api.weather.gov/points/41.13,-73.72";

describe("WX-P1-1 — missing readings stay null, never fabricated as 0", () => {
  it("numOrNull and roundOrNull keep a real 0 and turn everything unusable into null", () => {
    expect(numOrNull(0)).toBe(0);
    expect(roundOrNull(0)).toBe(0);
    expect(roundOrNull(72.4)).toBe(72);
    for (const v of [null, undefined, NaN, Infinity]) {
      expect(numOrNull(v)).toBeNull();
      expect(roundOrNull(v)).toBeNull();
    }
  });
});

describe("WX-P1-5 / M6 — WeatherCache.get past its TTL", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("without stale-while-revalidate, a failed reload serves the last known good value", async () => {
    const cache = new WeatherCache<number>(1000, 10);
    expect(await cache.get("k", async () => 7, -1)).toBe(7);
    vi.advanceTimersByTime(1500);
    const out = await cache.get("k", async () => { throw new Error("down"); }, -1);
    expect(out).toBe(7); // stale served, not the empty answer
  });

  it("inside the TTL one load is shared", async () => {
    const cache = new WeatherCache<number>(1000, 10);
    const loader = vi.fn(async () => 7);
    await cache.get("k", loader, -1);
    vi.advanceTimersByTime(500);
    await cache.get("k", loader, -1);
    expect(loader).toHaveBeenCalledTimes(1);
  });
});

describe("WX-P2-21 — in-flight dedup (concurrent calls share one load)", () => {
  it("two concurrent misses on one key run a single load", async () => {
    const cache = new WeatherCache<number>(1000, 10);
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const loader = vi.fn(async () => {
      await gate;
      return 7;
    });
    const p1 = cache.get("k", loader, -1);
    const p2 = cache.get("k", loader, -1);
    release();
    expect(await Promise.all([p1, p2])).toEqual([7, 7]);
    expect(loader).toHaveBeenCalledTimes(1);
  });
});

describe("WX-P2-16/23 — timeout aborts, passes a signal, never hangs", () => {
  beforeEach(() => {
    clearWeatherCaches();
    setRetrySleep(async () => {});
  });
  afterEach(() => setRetrySleep(null));

  it("passes an AbortSignal to the injected fetchImpl", async () => {
    let seen: unknown;
    const impl: FetchImpl = async (_url, init) => {
      seen = init?.signal;
      return { ok: true, status: 200, json: async () => ({ a: 1 }) };
    };
    expect(await fetchJsonStatus(URL_, { fetchImpl: impl })).toEqual({ status: 200, body: { a: 1 } });
    expect(seen).toBeInstanceOf(AbortSignal);
  });

  it("an impl that never resolves and ignores the signal still times out, and the signal is aborted", async () => {
    let signal: AbortSignal | undefined;
    const impl: FetchImpl = (_url, init) => {
      signal = init?.signal;
      return new Promise(() => {});
    };
    await expect(fetchJsonStatus(URL_, { fetchImpl: impl, timeoutMs: 10 })).rejects.toThrow("timed out");
    expect(signal!.aborted).toBe(true);
  });

  it("WX-R2 — a STALLED BODY (headers OK, json() never resolves) settles to null with one onError", async () => {
    const onError = vi.fn();
    const impl: FetchImpl = async () => ({
      ok: true,
      status: 200,
      json: () => new Promise<unknown>(() => {}), // body never resolves
    });
    const start = Date.now();
    const out = await getEventWeather({ lat: 41.13, lon: -73.72 }, new Date(start + 7_200_000).toISOString(), {
      fetchImpl: impl,
      timeoutMs: 20,
      onError,
    });
    expect(out).toBeNull(); // settled to empty, did NOT hang
    expect(Date.now() - start).toBeLessThan(3000);
    expect(onError).toHaveBeenCalledTimes(1); // one signal after the retry
  });
});

describe("v0.8.0 Task 3 — getWithMeta: age-bounded stale readings", () => {
  const TTL = 1000;

  it("(a) a fresh entry is returned with stale:false and the loader runs once", async () => {
    const cache = new WeatherCache<number>(TTL);
    let runs = 0;
    const loader = async () => {
      runs += 1;
      return 1;
    };
    const first = await cache.getWithMeta("k", loader, -1, undefined, Infinity, () => 0);
    const second = await cache.getWithMeta("k", loader, -1, undefined, Infinity, () => 500);
    expect(first).toEqual({ data: 1, fetchedAt: 0, stale: false });
    expect(second).toEqual({ data: 1, fetchedAt: 0, stale: false });
    expect(runs).toBe(1);
  });

  it("(b) loader fails with an entry younger than maxStaleMs: that entry, stale:true, timestamp unchanged, onError once", async () => {
    const cache = new WeatherCache<number>(TTL);
    await cache.getWithMeta("k", async () => 1, -1, undefined, Infinity, () => 0);
    const onError = vi.fn();
    const meta = await cache.getWithMeta(
      "k",
      async () => {
        throw new Error("down");
      },
      -1,
      onError,
      5000,
      () => 2000, // expired by TTL, age 2000 <= 5000
    );
    expect(meta).toEqual({ data: 1, fetchedAt: 0, stale: true });
    expect(onError).toHaveBeenCalledTimes(1);
  });

  it("(c) loader fails with an entry older than maxStaleMs: empty, stale:false, the entry is dropped so the next call runs the loader", async () => {
    const cache = new WeatherCache<number>(TTL);
    await cache.getWithMeta("k", async () => 1, -1, undefined, Infinity, () => 0);
    const onError = vi.fn();
    const failed = await cache.getWithMeta(
      "k",
      async () => {
        throw new Error("down");
      },
      -1,
      onError,
      1000,
      () => 2000, // age 2000 > 1000
    );
    expect(failed).toEqual({ data: -1, fetchedAt: 2000, stale: false });
    expect(onError).toHaveBeenCalledTimes(1);

    let runs = 0;
    const next = await cache.getWithMeta(
      "k",
      async () => {
        runs += 1;
        return 9;
      },
      -1,
      undefined,
      1000,
      () => 2100,
    );
    expect(runs).toBe(1); // the old entry is gone, so the loader ran
    expect(next).toEqual({ data: 9, fetchedAt: 2100, stale: false });
  });

  it("(d) loader fails with no entry: empty, stale:false, onError once", async () => {
    const cache = new WeatherCache<number>(TTL);
    const onError = vi.fn();
    const meta = await cache.getWithMeta(
      "k",
      async () => {
        throw new Error("down");
      },
      -1,
      onError,
      Infinity,
      () => 300,
    );
    expect(meta).toEqual({ data: -1, fetchedAt: 300, stale: false });
    expect(onError).toHaveBeenCalledTimes(1);
  });

  it("(e) two concurrent calls on a cold key share one loader run", async () => {
    const cache = new WeatherCache<number>(TTL);
    let runs = 0;
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const loader = async () => {
      runs += 1;
      await gate;
      return 4;
    };
    const p1 = cache.getWithMeta("k", loader, -1, undefined, Infinity, () => 0);
    const p2 = cache.getWithMeta("k", loader, -1, undefined, Infinity, () => 0);
    release();
    const [a, b] = await Promise.all([p1, p2]);
    expect(runs).toBe(1);
    expect(a).toEqual(b);
    expect(a).toEqual({ data: 4, fetchedAt: 0, stale: false });
  });

  it("(f) an expired entry is not returned while the loader succeeds: the fresh value comes back", async () => {
    const cache = new WeatherCache<number>(TTL);
    await cache.getWithMeta("k", async () => 1, -1, undefined, Infinity, () => 0);
    let runs = 0;
    const meta = await cache.getWithMeta(
      "k",
      async () => {
        runs += 1;
        return 2;
      },
      -1,
      undefined,
      Infinity,
      () => 5000, // expired
    );
    expect(runs).toBe(1);
    expect(meta).toEqual({ data: 2, fetchedAt: 5000, stale: false });
  });
});

describe("B-003 — getWithMeta freshFor: a value can shorten its own freshness", () => {
  const TTL = 1000;

  it("reuses an entry inside the shorter freshFor time and reloads it after", async () => {
    const cache = new WeatherCache<number>(TTL);
    let runs = 0;
    const loader = async () => {
      runs += 1;
      return runs;
    };
    const freshFor = () => 200;
    const first = await cache.getWithMeta("k", loader, -1, undefined, Infinity, () => 0, freshFor);
    const inside = await cache.getWithMeta("k", loader, -1, undefined, Infinity, () => 199, freshFor);
    expect(inside).toEqual({ data: 1, fetchedAt: 0, stale: false });
    expect(runs).toBe(1);
    const after = await cache.getWithMeta("k", loader, -1, undefined, Infinity, () => 200, freshFor);
    expect(first.data).toBe(1);
    expect(after).toEqual({ data: 2, fetchedAt: 200, stale: false });
    expect(runs).toBe(2);
  });

  it("a freshFor longer than the cache's ttl does not outlive the ttl", async () => {
    const cache = new WeatherCache<number>(TTL);
    let runs = 0;
    const loader = async () => {
      runs += 1;
      return runs;
    };
    const freshFor = () => 10 * TTL;
    await cache.getWithMeta("k", loader, -1, undefined, Infinity, () => 0, freshFor);
    const expired = await cache.getWithMeta("k", loader, -1, undefined, Infinity, () => TTL, freshFor);
    expect(expired).toEqual({ data: 2, fetchedAt: TTL, stale: false });
    expect(runs).toBe(2);
  });

  it("without freshFor the cache's own ttl decides, as before", async () => {
    const cache = new WeatherCache<number>(TTL);
    let runs = 0;
    const loader = async () => {
      runs += 1;
      return runs;
    };
    await cache.getWithMeta("k", loader, -1, undefined, Infinity, () => 0);
    const inside = await cache.getWithMeta("k", loader, -1, undefined, Infinity, () => TTL - 1);
    expect(inside).toEqual({ data: 1, fetchedAt: 0, stale: false });
    expect(runs).toBe(1);
  });

  it("a failed reload past the shorter freshFor serves the entry as stale, with its original fetchedAt", async () => {
    const cache = new WeatherCache<number>(TTL);
    await cache.getWithMeta("k", async () => 7, -1, undefined, Infinity, () => 0, () => 200);
    const onError = vi.fn();
    const meta = await cache.getWithMeta(
      "k",
      async () => {
        throw new Error("down");
      },
      -1,
      onError,
      5000,
      () => 300,
      () => 200,
    );
    expect(meta).toEqual({ data: 7, fetchedAt: 0, stale: true });
    expect(onError).toHaveBeenCalledTimes(1);
  });
});

describe("the engine never throws: a freshFor that throws falls back to the cache's ttl", () => {
  const TTL = 1000;

  it("getWithMeta resolves, and the entry is fresh for the cache's own ttl", async () => {
    const cache = new WeatherCache<number>(TTL);
    let runs = 0;
    const loader = async () => {
      runs += 1;
      return runs;
    };
    const throwing = (): number => {
      throw new Error("boom");
    };
    const first = await cache.getWithMeta("k", loader, -1, undefined, Infinity, () => 0, throwing);
    expect(first).toEqual({ data: 1, fetchedAt: 0, stale: false });

    const inside = await cache.getWithMeta("k", loader, -1, undefined, Infinity, () => TTL - 1, throwing);
    expect(inside).toEqual({ data: 1, fetchedAt: 0, stale: false });
    expect(runs).toBe(1);

    const after = await cache.getWithMeta("k", loader, -1, undefined, Infinity, () => TTL, throwing);
    expect(after).toEqual({ data: 2, fetchedAt: TTL, stale: false });
    expect(runs).toBe(2);
  });
});

describe("peek — read the cache with no loader, no wait (B-015 held path)", () => {
  const TTL = 1000;

  it("an absent key is null", () => {
    const cache = new WeatherCache<number>(TTL);
    expect(cache.peek("k", Infinity, () => 0)).toBeNull();
  });

  it("a fresh entry is returned with stale:false and its original fetchedAt", async () => {
    const cache = new WeatherCache<number>(TTL);
    await cache.getWithMeta("k", async () => 7, -1, undefined, Infinity, () => 100);
    expect(cache.peek("k", Infinity, () => 500)).toEqual({ data: 7, fetchedAt: 100, stale: false });
  });

  it("past the ttl but inside maxStaleMs: stale:true with the original fetchedAt", async () => {
    const cache = new WeatherCache<number>(TTL);
    await cache.getWithMeta("k", async () => 7, -1, undefined, Infinity, () => 100);
    expect(cache.peek("k", 5000, () => 100 + TTL)).toEqual({ data: 7, fetchedAt: 100, stale: true });
  });

  it("older than maxStaleMs is null, and the entry is kept (a later peek with a larger bound still finds it)", async () => {
    const cache = new WeatherCache<number>(TTL);
    await cache.getWithMeta("k", async () => 7, -1, undefined, Infinity, () => 0);
    expect(cache.peek("k", 100, () => 2000)).toBeNull();
    expect(cache.peek("k", 5000, () => 2000)).toEqual({ data: 7, fetchedAt: 0, stale: true });
  });

  it("an entry aged exactly maxStaleMs is stale:true with its original fetchedAt; one millisecond older is null", async () => {
    const cache = new WeatherCache<number>(TTL);
    await cache.getWithMeta("k", async () => 7, -1, undefined, Infinity, () => 100);
    // Age is exactly maxStaleMs (5000): still inside the bound.
    expect(cache.peek("k", 5000, () => 5100)).toEqual({ data: 7, fetchedAt: 100, stale: true });
    // One millisecond older: outside the bound, so null.
    expect(cache.peek("k", 5000, () => 5101)).toBeNull();
  });

  it("a freshFor shorter than the ttl makes the entry stale sooner", async () => {
    const cache = new WeatherCache<number>(TTL);
    const freshFor = () => 200;
    await cache.getWithMeta("k", async () => 7, -1, undefined, Infinity, () => 0, freshFor);
    expect(cache.peek("k", 5000, () => 199, freshFor)).toEqual({ data: 7, fetchedAt: 0, stale: false });
    expect(cache.peek("k", 5000, () => 200, freshFor)).toEqual({ data: 7, fetchedAt: 0, stale: true });
    // Without freshFor the ttl decides again.
    expect(cache.peek("k", 5000, () => 200)).toEqual({ data: 7, fetchedAt: 0, stale: false });
  });

  it("a freshFor that throws falls back to the cache's ttl and does not throw", async () => {
    const cache = new WeatherCache<number>(TTL);
    await cache.getWithMeta("k", async () => 7, -1, undefined, Infinity, () => 0);
    const throwing = (): number => {
      throw new Error("boom");
    };
    expect(cache.peek("k", 5000, () => TTL - 1, throwing)).toEqual({ data: 7, fetchedAt: 0, stale: false });
    expect(cache.peek("k", 5000, () => TTL, throwing)).toEqual({ data: 7, fetchedAt: 0, stale: true });
  });

  it("never waits and never retries: a recording sleep on a retrying cache is never called", async () => {
    const sleeps: number[] = [];
    const cache = new WeatherCache<number>(TTL, 200, {
      retries: 2,
      retryBackoffMs: 500,
      sleep: async (ms) => {
        sleeps.push(ms);
      },
    });
    await cache.getWithMeta("k", async () => 7, -1, undefined, Infinity, () => 0);
    expect(cache.peek("k", 5000, () => 2 * TTL)).toEqual({ data: 7, fetchedAt: 0, stale: true });
    expect(cache.peek("missing", 5000, () => 0)).toBeNull();
    expect(sleeps).toEqual([]);
  });

  it("does not change the LRU order: a peeked key is still the least recently used", async () => {
    const cache = new WeatherCache<number>(TTL, 2);
    await cache.getWithMeta("a", async () => 1, -1, undefined, Infinity, () => 0);
    await cache.getWithMeta("b", async () => 2, -1, undefined, Infinity, () => 0);
    expect(cache.peek("a", Infinity, () => 0)).toEqual({ data: 1, fetchedAt: 0, stale: false });
    await cache.getWithMeta("c", async () => 3, -1, undefined, Infinity, () => 0);
    // "a" was peeked, not touched, so it is evicted, not "b".
    expect(cache.peek("a", Infinity, () => 0)).toBeNull();
    expect(cache.peek("b", Infinity, () => 0)).toEqual({ data: 2, fetchedAt: 0, stale: false });
  });
});

describe("B-017: a clock that stepped back", () => {
  const TTL = 1000;
  const HOUR = 3600_000;
  const T = 10 * HOUR;

  async function seeded(): Promise<WeatherCache<number>> {
    const cache = new WeatherCache<number>(TTL);
    await cache.getWithMeta("k", async () => 7, -1, undefined, Infinity, () => T);
    return cache;
  }

  it("control: inside the ttl after the fetch, the entry is fresh and nothing loads", async () => {
    const cache = await seeded();
    let calls = 0;
    const r = await cache.getWithMeta("k", async () => (++calls, 8), -1, undefined, Infinity, () => T + TTL / 2);
    expect(calls).toBe(0);
    expect(r).toEqual({ data: 7, fetchedAt: T, stale: false });
  });

  it("getWithMeta with the clock an hour before the fetch calls the loader again", async () => {
    const cache = await seeded();
    let calls = 0;
    const r = await cache.getWithMeta("k", async () => (++calls, 8), -1, undefined, Infinity, () => T - HOUR);
    expect(calls).toBe(1);
    expect(r.data).toBe(8);
  });

  it("if that load fails, the cached value comes back stale:true with its original fetchedAt", async () => {
    const cache = await seeded();
    const r = await cache.getWithMeta(
      "k",
      async () => {
        throw new Error("down");
      },
      -1,
      undefined,
      Infinity,
      () => T - HOUR,
    );
    expect(r).toEqual({ data: 7, fetchedAt: T, stale: true });
  });

  it("peek with the clock an hour before the fetch is stale:true, never fresh", async () => {
    const cache = await seeded();
    expect(cache.peek("k", Infinity, () => T - HOUR)).toEqual({ data: 7, fetchedAt: T, stale: true });
  });

  // Paired with the control below: that one proves get() honours the injected clock; this one proves a fetch time ahead of it is not fresh.
  it("get with the injected clock an hour before the fetch calls the loader", async () => {
    const cache = await seeded();
    let calls = 0;
    await cache.get("k", async () => (++calls, 8), -1, undefined, () => T - HOUR);
    expect(calls).toBe(1);
  });

  it("control: get inside the ttl serves the cache with no load", async () => {
    const cache = await seeded();
    let calls = 0;
    const v = await cache.get("k", async () => (++calls, 8), -1, undefined, () => T + TTL / 2);
    expect(calls).toBe(0);
    expect(v).toBe(7);
  });
});
