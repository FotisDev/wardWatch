import { describe, expect, it } from "vitest";
import { addReading, axisDomain, trendRange, trimSeries, VITAL_SPECS, type RawReading, type SeriesPoint } from "./trends";

const reading = (at: string, over: Partial<RawReading> = {}): RawReading => ({
  recorded_at: at,
  heart_rate: 80,
  resp_rate: 16,
  spo2: 97,
  systolic_bp: 120,
  temperature: 36.8,
  score: 0,
  ...over,
});

describe("trendRange", () => {
  it("defaults to 6 hours", () => {
    expect(trendRange(undefined).hours).toBe(6);
    expect(trendRange("7").hours).toBe(6);
  });
  it("accepts the offered ranges", () => {
    expect(trendRange("1")).toEqual({ hours: 1, bucketSeconds: 30 });
    expect(trendRange(24).bucketSeconds).toBe(720);
  });
});

describe("addReading", () => {
  it("starts a new bucket aligned to the bucket size", () => {
    const s = addReading([], reading("2026-11-28T10:00:17Z"), 30);
    expect(s).toHaveLength(1);
    expect(s[0]!.bucket).toBe("2026-11-28T10:00:00.000Z");
    expect(s[0]!.readings).toBe(1);
  });

  it("averages readings in the same bucket and keeps the worst score", () => {
    let s: SeriesPoint[] = [];
    s = addReading(s, reading("2026-11-28T10:00:05Z", { heart_rate: 80, score: 1 }), 30);
    s = addReading(s, reading("2026-11-28T10:00:10Z", { heart_rate: 100, score: 5 }), 30);
    s = addReading(s, reading("2026-11-28T10:00:15Z", { heart_rate: 120, score: 2 }), 30);
    expect(s).toHaveLength(1);
    expect(s[0]!.heart_rate).toBe(100);
    expect(s[0]!.score).toBe(5);
    expect(s[0]!.readings).toBe(3);
  });

  it("opens the next bucket once time moves on", () => {
    let s = addReading([], reading("2026-11-28T10:00:05Z"), 30);
    s = addReading(s, reading("2026-11-28T10:00:35Z"), 30);
    expect(s.map((p) => p.bucket)).toEqual(["2026-11-28T10:00:00.000Z", "2026-11-28T10:00:30.000Z"]);
  });

  it("matches buckets returned by Postgres with a +00:00 suffix", () => {
    const fromDb: SeriesPoint = { ...reading("x"), bucket: "2026-11-28T10:00:00+00:00", readings: 2 } as never;
    const s = addReading([fromDb], reading("2026-11-28T10:00:20Z"), 30);
    expect(s).toHaveLength(1);
    expect(s[0]!.readings).toBe(3);
  });

  it("ignores readings older than the last bucket", () => {
    const s = addReading([], reading("2026-11-28T10:01:00Z"), 30);
    expect(addReading(s, reading("2026-11-28T10:00:00Z"), 30)).toBe(s);
  });
});

describe("trimSeries", () => {
  it("drops buckets before the window", () => {
    let s = addReading([], reading("2026-11-28T09:00:00Z"), 30);
    s = addReading(s, reading("2026-11-28T10:00:00Z"), 30);
    expect(trimSeries(s, new Date("2026-11-28T09:30:00Z"))).toHaveLength(1);
  });
});

describe("axisDomain", () => {
  const spo2 = VITAL_SPECS.find((v) => v.key === "spo2")!;
  it("uses the default range when data fits", () => {
    expect(axisDomain(spo2, [95, 98])).toEqual([85, 100]);
  });
  it("widens to fit outliers", () => {
    expect(axisDomain(spo2, [78, 98])).toEqual([78, 100]);
  });
});
