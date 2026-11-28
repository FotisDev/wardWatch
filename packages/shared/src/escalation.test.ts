import { describe, expect, it } from "vitest";
import { escalationState } from "./escalation";

const base = {
  status: "open" as const,
  severity: "critical" as const,
  open_since: "2026-11-28T12:00:00Z",
  escalation_level: 0,
};

describe("escalationState", () => {
  it("counts down to the charge nurse first", () => {
    const s = escalationState(base, new Date("2026-11-28T12:02:10Z"));
    expect(s.escalatedTo).toBeNull();
    expect(s.nextTarget).toBe("charge nurse");
    expect(s.nextAt?.toISOString()).toBe("2026-11-28T12:05:00.000Z");
    expect(s.minutesLeft).toBe(3);
  });

  it("then to the on-call team at twice the deadline", () => {
    const s = escalationState({ ...base, escalation_level: 1 }, new Date("2026-11-28T12:06:00Z"));
    expect(s.escalatedTo).toBe("charge nurse");
    expect(s.nextTarget).toBe("on-call team");
    expect(s.nextAt?.toISOString()).toBe("2026-11-28T12:10:00.000Z");
  });

  it("uses longer deadlines for less severe alerts", () => {
    expect(escalationState({ ...base, severity: "medium" }, new Date(base.open_since)).minutesLeft).toBe(30);
  });

  it("stops counting once acknowledged or at the top level", () => {
    expect(escalationState({ ...base, status: "acknowledged", escalation_level: 1 }, new Date()).nextAt).toBeNull();
    const top = escalationState({ ...base, escalation_level: 2 }, new Date());
    expect(top.nextAt).toBeNull();
    expect(top.escalatedTo).toBe("on-call team");
  });
});
