-- Manual observations, and the two NEWS2 parameters a monitor can't measure:
-- level of consciousness (ACVPU) and whether the patient is on supplemental oxygen.
create type public.consciousness as enum ('alert', 'confusion', 'voice', 'pain', 'unresponsive');

alter table public.vitals
  add column consciousness public.consciousness not null default 'alert',
  add column on_oxygen     boolean not null default false,
  add column recorded_by   uuid references public.profiles (id) on delete set null;

-- Full NEWS2: the five vitals plus air/oxygen (oxygen scores 2) and consciousness (anything but alert scores 3).
-- SpO2 scale 2 (for patients with hypercapnic respiratory failure) is not modelled.
create function public.early_warning_score(
  rr int, spo2 int, sbp int, hr int, temp numeric, on_oxygen boolean, consciousness public.consciousness,
  out total int, out max_single int
)
language plpgsql immutable set search_path = ''
as $$
declare s int[];
begin
  s := array[
    case when rr <= 8 then 3 when rr <= 11 then 1 when rr <= 20 then 0 when rr <= 24 then 2 else 3 end,
    case when spo2 <= 91 then 3 when spo2 <= 93 then 2 when spo2 <= 95 then 1 else 0 end,
    case when on_oxygen then 2 else 0 end,
    case when sbp <= 90 then 3 when sbp <= 100 then 2 when sbp <= 110 then 1 when sbp <= 219 then 0 else 3 end,
    case when hr <= 40 then 3 when hr <= 50 then 1 when hr <= 90 then 0 when hr <= 110 then 1 when hr <= 130 then 2 else 3 end,
    case when consciousness = 'alert' then 0 else 3 end,
    case when temp <= 35.0 then 3 when temp <= 36.0 then 1 when temp <= 38.0 then 0 when temp <= 39.0 then 1 else 2 end
  ];
  select sum(x), max(x) into total, max_single from unnest(s) as x;
end $$;

-- Same as before, but scored with the full NEWS2.
create or replace function public.evaluate_vitals()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  ews      record;
  sev      public.alert_severity;
  v_ward   uuid;
  existing public.alerts;
begin
  select * into ews from public.early_warning_score(
    new.resp_rate, new.spo2, new.systolic_bp, new.heart_rate, new.temperature,
    new.on_oxygen, new.consciousness);
  new.score := ews.total;

  sev := case
    when ews.total >= 7 then 'critical'
    when ews.total >= 5 then 'high'
    when ews.max_single = 3 then 'medium'
    else null
  end;
  if sev is null then
    return new;
  end if;

  select ward_id into v_ward from public.patients where id = new.patient_id;
  select * into existing from public.alerts
    where patient_id = new.patient_id and status <> 'resolved';

  if existing.id is null then
    insert into public.alerts (patient_id, ward_id, severity, score, message)
    values (new.patient_id, v_ward, sev, ews.total,
            format('Early warning score %s (%s)', ews.total, sev));
  elsif sev > existing.severity then
    update public.alerts
       set severity = sev, score = ews.total, status = 'open',
           acknowledged_by = null, acknowledged_at = null,
           message = format('Escalated: early warning score %s (%s)', ews.total, sev)
     where id = existing.id;
  end if;
  return new;
end $$;

-- Ward staff record observations through this function, so the source and author are always set
-- by the database rather than trusted from the client.
create function public.record_vitals(
  p_patient_id    uuid,
  p_heart_rate    int,
  p_resp_rate     int,
  p_spo2          int,
  p_systolic_bp   int,
  p_temperature   numeric,
  p_on_oxygen     boolean,
  p_consciousness public.consciousness
)
returns public.vitals
language plpgsql security definer set search_path = ''
as $$
declare
  p public.patients;
  v public.vitals;
begin
  select * into p from public.patients where id = p_patient_id;
  if p.id is null or not public.can_access_ward(p.ward_id) then
    raise exception 'patient not found';
  end if;
  if p.discharged_at is not null then
    raise exception 'patient has been discharged';
  end if;

  insert into public.vitals (patient_id, heart_rate, resp_rate, spo2, systolic_bp, temperature,
                             on_oxygen, consciousness, source, recorded_by)
  values (p_patient_id, p_heart_rate, p_resp_rate, p_spo2, p_systolic_bp, p_temperature,
          p_on_oxygen, p_consciousness, 'manual', auth.uid())
  returning * into v;

  perform public.audit(p.ward_id, 'vitals.recorded', 'patient', p.id::text,
    jsonb_build_object('vitals_id', v.id, 'score', v.score));
  return v;
end $$;

revoke execute on function public.record_vitals(uuid, int, int, int, int, numeric, boolean, public.consciousness)
  from public, anon;
grant execute on function public.record_vitals(uuid, int, int, int, int, numeric, boolean, public.consciousness)
  to authenticated;
