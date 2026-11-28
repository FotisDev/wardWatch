import { createClient } from "npm:@supabase/supabase-js@2.50.0";
import webpush from "npm:web-push@3.6.7";

const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});

webpush.setVapidDetails(
  Deno.env.get("VAPID_SUBJECT") ?? "mailto:admin@example.com",
  Deno.env.get("VAPID_PUBLIC_KEY")!,
  Deno.env.get("VAPID_PRIVATE_KEY")!,
);

Deno.serve(async (req) => {
  if (req.headers.get("x-webhook-secret") !== Deno.env.get("PUSH_WEBHOOK_SECRET")) {
    return new Response("unauthorized", { status: 401 });
  }

  const { alert_id, escalation_level = 0 } = await req.json();
  const { data: alert, error } = await supabase
    .from("alerts")
    .select("id, ward_id, severity, score, status, open_since, patient:patients(bed:beds(label))")
    .eq("id", alert_id)
    .single();
  if (error || !alert) return new Response("alert not found", { status: 404 });
  if (alert.status === "resolved") return Response.json({ sent: 0 });
  // An escalation that lost the race with an acknowledgement shouldn't page anyone.
  if (escalation_level > 0 && alert.status !== "open") return Response.json({ sent: 0 });

  // New alerts go to the ward and admins. Escalations go up the chain:
  // level 1 to the ward's charge nurses (and admins), level 2 to the on-call team (admins).
  const recipients =
    escalation_level >= 2
      ? "role.eq.admin"
      : escalation_level === 1
        ? `and(ward_id.eq.${alert.ward_id},role.eq.charge_nurse),role.eq.admin`
        : `ward_id.eq.${alert.ward_id},role.eq.admin`;
  const { data: staff } = await supabase.from("profiles").select("id").or(recipients);
  const { data: devices } = await supabase
    .from("device_tokens")
    .select("id, subscription")
    .eq("platform", "web")
    .in("user_id", (staff ?? []).map((s) => s.id));

  // Bed and score only: lock screens are visible to anyone nearby, so no patient names.
  const bed = (alert.patient as { bed: { label: string } | null } | null)?.bed?.label ?? "Unknown bed";
  const minutesOpen = Math.round((Date.now() - new Date(alert.open_since).getTime()) / 60_000);
  const payload = JSON.stringify({
    title:
      escalation_level > 0
        ? `NOT ACKNOWLEDGED · ${bed}`
        : `${alert.severity.toUpperCase()} · ${bed}`,
    body:
      escalation_level > 0
        ? `${alert.severity} alert, EWS ${alert.score}, open ${minutesOpen} min`
        : `Early warning score ${alert.score}`,
    // A separate tag so the escalation shows even if the first notification is still on screen.
    tag: escalation_level > 0 ? `${alert.id}-esc${escalation_level}` : alert.id,
    severity: alert.severity,
    url: "/",
  });

  let sent = 0;
  const expired: string[] = [];
  await Promise.all(
    (devices ?? []).map(async (d) => {
      try {
        await webpush.sendNotification(d.subscription, payload, { TTL: 300, urgency: "high" });
        sent++;
      } catch (e) {
        const status = (e as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) expired.push(d.id);
        else console.error("push failed", status, (e as Error).message);
      }
    }),
  );
  if (expired.length) await supabase.from("device_tokens").delete().in("id", expired);

  return Response.json({ sent, expired: expired.length });
});
