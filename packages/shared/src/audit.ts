import { bedLabel, ESCALATION_TARGET_LABEL, ROLE_LABEL, SEVERITY_LABEL, type Locale } from "./locale";
import type { AlertSeverity, AppRole } from "./schemas";

export type AuditEntry = {
  id: number;
  at: string;
  actor_id: string | null;
  ward_id: string | null;
  action: string;
  entity: string;
  entity_id: string;
  details: Record<string, unknown>;
};

/** A bed label from audit details. Older entries stored bed ids, which mean nothing to a reader. */
const rawBed = (v: unknown) =>
  typeof v === "string" && v && !/^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(v) ? v : null;

export function describeAudit(entry: AuditEntry, subject?: string, locale: Locale = "en"): string {
  const s = locale === "da" ? describeDa(entry, subject ?? "patient") : describeEn(entry, subject ?? "patient");
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function describeEn(entry: AuditEntry, subject: string): string {
  const d = entry.details;
  const bed = (v: unknown) => rawBed(v);
  const text = (v: unknown) => (v == null ? "none" : String(v).replace("_", " "));
  switch (entry.action) {
    case "alert.created":
      return `${text(d.severity)} alert raised for ${subject} (score ${d.score})`;
    case "alert.escalated":
      return `Alert for ${subject} escalated from ${text(d.from)} to ${text(d.to)} (score ${d.score})`;
    case "alert.unacknowledged":
      return `Alert for ${subject} not acknowledged after ${d.minutes_open} min: escalated to the ${
        ESCALATION_TARGET_LABEL.en[d.level === 2 ? 2 : 1]
      }`;
    case "alert.acknowledged":
      return `Alert for ${subject} acknowledged`;
    case "alert.resolved":
      return `Alert for ${subject} resolved`;
    case "patient.admitted":
      return `${subject} admitted${bed(d.bed) ? ` to ${bed(d.bed)}` : ""}`;
    case "patient.readmitted":
      return `${subject} readmitted${bed(d.bed) ? ` to ${bed(d.bed)}` : ""}`;
    case "patient.discharged":
      return `${subject} discharged${bed(d.bed) ? ` from ${bed(d.bed)}` : ""}`;
    case "patient.moved": {
      const route = bed(d.from_bed) && bed(d.to_bed) ? ` (${bed(d.from_bed)} → ${bed(d.to_bed)})` : "";
      return d.transfer ? `${subject} transferred in from another ward${route}` : `${subject} moved${route}`;
    }
    case "patient.transferred_out":
      return `${subject} transferred to another ward${bed(d.to_bed) ? ` (${bed(d.to_bed)})` : ""}`;
    case "vitals.recorded":
      return `Observations recorded for ${subject} (score ${d.score})`;
    case "patient.monitoring_changed":
      return `${subject} switched to ${d.to === "spot" ? "spot checks" : "continuous monitoring"}`;
    case "staff.access_changed":
      return `Staff access changed: role ${text(d.from_role)} → ${text(d.to_role)}`;
    default:
      return entry.action;
  }
}

function describeDa(entry: AuditEntry, subject: string): string {
  const d = entry.details;
  const bed = (v: unknown) => (rawBed(v) ? bedLabel(rawBed(v), "da") : null);
  const sev = (v: unknown) => SEVERITY_LABEL.da[v as AlertSeverity] ?? String(v ?? "ingen");
  const role = (v: unknown) => ROLE_LABEL.da[v as AppRole] ?? String(v ?? "ingen");
  switch (entry.action) {
    case "alert.created":
      return `${sev(d.severity)} alarm for ${subject} (score ${d.score})`;
    case "alert.escalated":
      return `Alarm for ${subject} skærpet fra ${sev(d.from)} til ${sev(d.to)} (score ${d.score})`;
    case "alert.unacknowledged":
      return `Alarm for ${subject} ikke kvitteret efter ${d.minutes_open} min: eskaleret til ${
        ESCALATION_TARGET_LABEL.da[d.level === 2 ? 2 : 1]
      }`;
    case "alert.acknowledged":
      return `Alarm for ${subject} kvitteret`;
    case "alert.resolved":
      return `Alarm for ${subject} afsluttet`;
    case "patient.admitted":
      return `${subject} indlagt${bed(d.bed) ? ` på ${bed(d.bed)}` : ""}`;
    case "patient.readmitted":
      return `${subject} genindlagt${bed(d.bed) ? ` på ${bed(d.bed)}` : ""}`;
    case "patient.discharged":
      return `${subject} udskrevet${bed(d.bed) ? ` fra ${bed(d.bed)}` : ""}`;
    case "patient.moved": {
      const route = bed(d.from_bed) && bed(d.to_bed) ? ` (${bed(d.from_bed)} → ${bed(d.to_bed)})` : "";
      return d.transfer ? `${subject} overflyttet fra et andet afsnit${route}` : `${subject} flyttet${route}`;
    }
    case "patient.transferred_out":
      return `${subject} overflyttet til et andet afsnit${bed(d.to_bed) ? ` (${bed(d.to_bed)})` : ""}`;
    case "vitals.recorded":
      return `Målinger registreret for ${subject} (score ${d.score})`;
    case "patient.monitoring_changed":
      return `${subject} skiftet til ${d.to === "spot" ? "manuelle målinger" : "kontinuerlig monitorering"}`;
    case "staff.access_changed":
      return `Personaleadgang ændret: rolle ${role(d.from_role)} → ${role(d.to_role)}`;
    default:
      return entry.action;
  }
}
