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
const bed = (v: unknown) =>
  typeof v === "string" && v && !/^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(v) ? v : null;

const text = (v: unknown) => (v == null ? "none" : String(v).replace("_", " "));

export function describeAudit(entry: AuditEntry, subject = "patient"): string {
  const s = describe(entry, subject);
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function describe(entry: AuditEntry, subject: string): string {
  const d = entry.details;
  switch (entry.action) {
    case "alert.created":
      return `${text(d.severity)} alert raised for ${subject} (score ${d.score})`;
    case "alert.escalated":
      return `Alert for ${subject} escalated from ${text(d.from)} to ${text(d.to)} (score ${d.score})`;
    case "alert.unacknowledged":
      return `Alert for ${subject} not acknowledged after ${d.minutes_open} min: escalated to the ${
        d.level === 2 ? "on-call team" : "charge nurse"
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
