import type { Alert, AlertSeverity } from "./schemas";

/** Minutes an open alert may wait before escalating one level. Mirrors public.ack_deadline_minutes. */
export const ACK_DEADLINE_MINUTES: Record<AlertSeverity, number> = { critical: 5, high: 15, medium: 30, low: 60 };

export const ESCALATION_TARGET: Record<1 | 2, string> = { 1: "charge nurse", 2: "on-call team" };
export const MAX_ESCALATION = 2;

export type EscalationState = {
  level: number;
  /** Who the alert has been escalated to, if anyone. */
  escalatedTo: string | null;
  /** When the next escalation happens, while the alert is open and not yet at the top level. */
  nextAt: Date | null;
  /** Whole minutes until the next escalation; negative if the database job hasn't caught up yet. */
  minutesLeft: number | null;
  nextTarget: string | null;
};

export function escalationState(
  alert: Pick<Alert, "status" | "severity" | "open_since" | "escalation_level">,
  now: Date,
): EscalationState {
  const level = alert.escalation_level ?? 0;
  const escalatedTo = level > 0 ? ESCALATION_TARGET[Math.min(level, MAX_ESCALATION) as 1 | 2] : null;
  if (alert.status !== "open" || level >= MAX_ESCALATION) {
    return { level, escalatedTo, nextAt: null, minutesLeft: null, nextTarget: null };
  }
  const step = ACK_DEADLINE_MINUTES[alert.severity] * 60_000;
  const nextAt = new Date(new Date(alert.open_since).getTime() + step * (level + 1));
  return {
    level,
    escalatedTo,
    nextAt,
    minutesLeft: Math.ceil((nextAt.getTime() - now.getTime()) / 60_000),
    nextTarget: ESCALATION_TARGET[(level + 1) as 1 | 2],
  };
}
