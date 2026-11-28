import { z } from "zod";

export const consciousness = z.enum(["alert", "confusion", "voice", "pain", "unresponsive"]);
export type Consciousness = z.infer<typeof consciousness>;

export const vitalsInput = z.object({
  patient_id: z.string().uuid(),
  recorded_at: z.string().datetime().optional(),
  heart_rate: z.number().int().min(0).max(300),
  resp_rate: z.number().int().min(0).max(80),
  spo2: z.number().int().min(0).max(100),
  systolic_bp: z.number().int().min(0).max(300),
  temperature: z.number().min(25).max(45),
  on_oxygen: z.boolean().optional(),
  consciousness: consciousness.optional(),
  source: z.string().max(50).default("simulator"),
});
export type VitalsInput = z.infer<typeof vitalsInput>;

/** A nurse's spot check. Ranges are plausible bedside values, tighter than the table's sanity checks. */
export const manualVitals = z.object({
  patient_id: z.string().uuid(),
  heart_rate: z.number().int().min(20).max(250),
  resp_rate: z.number().int().min(2).max(70),
  spo2: z.number().int().min(50).max(100),
  systolic_bp: z.number().int().min(40).max(280),
  temperature: z.number().min(30).max(43),
  on_oxygen: z.boolean(),
  consciousness,
});
export type ManualVitals = z.infer<typeof manualVitals>;
