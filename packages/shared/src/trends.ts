export type VitalKey = "heart_rate" | "resp_rate" | "spo2" | "systolic_bp" | "temperature";

export type SeriesPoint = {
  bucket: string;
  heart_rate: number;
  resp_rate: number;
  spo2: number;
  systolic_bp: number;
  temperature: number;
  score: number | null;
  readings: number;
};

export type RawReading = {
  recorded_at: string;
  heart_rate: number;
  resp_rate: number;
  spo2: number;
  systolic_bp: number;
  temperature: number;
  score: number | null;
  on_oxygen?: boolean;
  consciousness?: "alert" | "confusion" | "voice" | "pain" | "unresponsive";
  source?: string;
};

/** Time windows offered on the patient page. Each one is split into about 120 buckets. */
export const TREND_RANGES = [
  { hours: 1, bucketSeconds: 30 },
  { hours: 6, bucketSeconds: 180 },
  { hours: 24, bucketSeconds: 720 },
] as const;

export function trendRange(hours: unknown) {
  return TREND_RANGES.find((r) => r.hours === Number(hours)) ?? TREND_RANGES[1];
}

export type VitalSpec = {
  key: VitalKey;
  label: string;
  unit: string;
  /** Values that score 0 in NEWS2: drawn as the shaded "normal" band. */
  normal: [number, number];
  /** Axis floor and ceiling, widened when the data goes past them. */
  domain: [number, number];
  decimals: number;
};

export const VITAL_SPECS: VitalSpec[] = [
  { key: "heart_rate", label: "Heart rate", unit: "bpm", normal: [51, 90], domain: [40, 140], decimals: 0 },
  { key: "resp_rate", label: "Respiratory rate", unit: "/min", normal: [12, 20], domain: [8, 30], decimals: 0 },
  { key: "spo2", label: "SpO₂", unit: "%", normal: [96, 100], domain: [85, 100], decimals: 0 },
  { key: "systolic_bp", label: "Systolic BP", unit: "mmHg", normal: [111, 219], domain: [80, 160], decimals: 0 },
  { key: "temperature", label: "Temperature", unit: "°C", normal: [36.1, 38], domain: [35, 40], decimals: 1 },
];

function bucketStart(iso: string, bucketSeconds: number) {
  const ms = bucketSeconds * 1000;
  return new Date(Math.floor(new Date(iso).getTime() / ms) * ms).toISOString();
}

/**
 * Folds one live reading into the series, the same way the vitals_series RPC does:
 * a running average per bucket and the worst score seen in it.
 */
export function addReading(series: SeriesPoint[], r: RawReading, bucketSeconds: number): SeriesPoint[] {
  const bucket = bucketStart(r.recorded_at, bucketSeconds);
  const last = series.at(-1);
  if (last && new Date(last.bucket).getTime() === new Date(bucket).getTime()) {
    const n = last.readings;
    const avg = (key: keyof RawReading & keyof SeriesPoint) =>
      (Number(last[key]) * n + Number(r[key])) / (n + 1);
    const merged: SeriesPoint = {
      ...last,
      heart_rate: avg("heart_rate"),
      resp_rate: avg("resp_rate"),
      spo2: avg("spo2"),
      systolic_bp: avg("systolic_bp"),
      temperature: avg("temperature"),
      score: r.score == null ? last.score : Math.max(last.score ?? 0, r.score),
      readings: n + 1,
    };
    return [...series.slice(0, -1), merged];
  }
  if (last && new Date(bucket) < new Date(last.bucket)) return series;
  return [
    ...series,
    {
      bucket,
      heart_rate: r.heart_rate,
      resp_rate: r.resp_rate,
      spo2: r.spo2,
      systolic_bp: r.systolic_bp,
      temperature: Number(r.temperature),
      score: r.score,
      readings: 1,
    },
  ];
}

/** Drops buckets that have slid out of the window. */
export function trimSeries(series: SeriesPoint[], since: Date): SeriesPoint[] {
  const t = since.getTime();
  return series.filter((p) => new Date(p.bucket).getTime() >= t);
}

/** Axis bounds: the spec's default range, widened to fit the data. */
export function axisDomain(spec: VitalSpec, values: number[]): [number, number] {
  const lo = Math.min(spec.domain[0], ...values);
  const hi = Math.max(spec.domain[1], ...values);
  return [lo, hi];
}
