-- Escalate alerts nobody acknowledges in time.
-- Level 1: the ward's charge nurses (and admins). Level 2: the on-call team (admins).
-- The deadline depends on severity and runs from when the alert last became open.

create extension if not exists pg_cron with schema pg_catalog;

alter table public.alerts
  add column open_since       timestamptz not null default now(),
  add column escalation_level smallint not null default 0 check (escalation_level between 0 and 2),
  add column escalated_at     timestamptz;
update public.alerts set open_since = created_at;

-- Minutes allowed before an open alert escalates one level. Mirrored in packages/shared/src/escalation.ts.
create function public.ack_deadline_minutes(sev public.alert_severity)
returns int
language sql immutable set search_path = ''
as $$
  select case sev when 'critical' then 5 when 'high' then 15 when 'medium' then 30 else 60 end
$$;

-- When a higher score reopens an acknowledged alert, the clock and escalation start again.
create function public.alerts_track_open()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if new.status = 'open' and old.status <> 'open' then
    new.open_since       := now();
    new.escalation_level := 0;
    new.escalated_at     := null;
  end if;
  return new;
end $$;

create trigger alerts_track_open
  before update on public.alerts
  for each row execute function public.alerts_track_open();

-- Moves every overdue open alert up one level. Run by pg_cron; returns how many escalated.
create function public.escalate_unacknowledged_alerts()
returns int
language sql security definer set search_path = ''
as $$
  with escalated as (
    update public.alerts
       set escalation_level = escalation_level + 1,
           escalated_at     = now()
     where status = 'open'
       and escalation_level < 2
       and now() >= open_since
                    + make_interval(mins => public.ack_deadline_minutes(severity) * (escalation_level + 1))
    returning 1
  )
  select count(*)::int from escalated
$$;
revoke execute on function public.escalate_unacknowledged_alerts() from public, anon, authenticated;

-- Audit escalations next to the other alert events.
create or replace function public.audit_alerts()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    perform public.audit(new.ward_id, 'alert.created', 'alert', new.id::text,
      jsonb_build_object('patient_id', new.patient_id, 'severity', new.severity, 'score', new.score));
    return null;
  end if;

  if new.severity > old.severity then
    perform public.audit(new.ward_id, 'alert.escalated', 'alert', new.id::text,
      jsonb_build_object('patient_id', new.patient_id, 'from', old.severity, 'to', new.severity, 'score', new.score));
  end if;
  if new.escalation_level > old.escalation_level then
    perform public.audit(new.ward_id, 'alert.unacknowledged', 'alert', new.id::text,
      jsonb_build_object('patient_id', new.patient_id, 'severity', new.severity, 'level', new.escalation_level,
        'minutes_open', round(extract(epoch from now() - new.open_since) / 60)));
  end if;
  if new.status is distinct from old.status and new.status <> 'open' then
    perform public.audit(new.ward_id, 'alert.' || new.status, 'alert', new.id::text,
      jsonb_build_object('patient_id', new.patient_id, 'severity', new.severity));
  end if;
  return null;
end $$;

-- Tell the push function which escalation level it is notifying, so it can pick recipients.
create or replace function public.notify_alert_push()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_url    text;
  v_secret text;
begin
  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'project_url';
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'push_webhook_secret';
  if v_url is null or v_secret is null then
    return null;
  end if;

  perform net.http_post(
    url     := v_url || '/functions/v1/push-alert',
    body    := jsonb_build_object('alert_id', new.id, 'escalation_level', new.escalation_level),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-webhook-secret', v_secret)
  );
  return null;
exception when others then
  raise warning 'push-alert call failed: %', sqlerrm;
  return null;
end $$;

create trigger alerts_push_on_unacknowledged
  after update of escalation_level on public.alerts
  for each row when (new.escalation_level > old.escalation_level)
  execute function public.notify_alert_push();

select cron.schedule(
  'escalate-unacknowledged-alerts',
  '30 seconds',
  $$select public.escalate_unacknowledged_alerts()$$
);
