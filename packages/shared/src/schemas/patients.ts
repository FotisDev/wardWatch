import { z } from "zod";

export const monitoring = z.enum(["continuous", "spot"]);

export const admitPatient = z.object({
  bed_id: z.string().uuid(),
  display_name: z.string().trim().min(2, "Enter the patient's name").max(80),
  mrn: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9-]{3,20}$/, "MRN: 3–20 letters, digits or dashes"),
  monitoring: monitoring.default("spot"),
});
export type AdmitPatient = z.input<typeof admitPatient>;

export const movePatient = z.object({ patient_id: z.string().uuid(), bed_id: z.string().uuid() });
export type MovePatient = z.infer<typeof movePatient>;
