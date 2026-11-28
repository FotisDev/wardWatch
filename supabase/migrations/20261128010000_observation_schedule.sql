-- How a patient's vitals are taken. 'continuous' means a bedside monitor streams readings;
-- 'spot' means a nurse measures by hand on the NEWS2 schedule, so readings can fall overdue.
alter table public.patients
  add column monitoring text not null default 'continuous'
  check (monitoring in ('continuous', 'spot'));

-- Demo data: half of each ward is on spot checks, so the schedule has something to show.
update public.patients set monitoring = 'spot'
 where mrn in ('MRN-1003', 'MRN-1004', 'MRN-2003', 'MRN-2004');

-- Log monitoring changes alongside the other patient events.
create or replace function public.audit_patients()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    perform public.audit(new.ward_id, 'patient.admitted', 'patient', new.id::text,
      jsonb_build_object('bed_id', new.bed_id));
  elsif new.discharged_at is not null and old.discharged_at is null then
    perform public.audit(new.ward_id, 'patient.discharged', 'patient', new.id::text, '{}');
  elsif new.bed_id is distinct from old.bed_id or new.ward_id is distinct from old.ward_id then
    perform public.audit(new.ward_id, 'patient.moved', 'patient', new.id::text,
      jsonb_build_object('from_ward', old.ward_id, 'from_bed', old.bed_id, 'to_bed', new.bed_id));
  elsif new.monitoring is distinct from old.monitoring then
    perform public.audit(new.ward_id, 'patient.monitoring_changed', 'patient', new.id::text,
      jsonb_build_object('from', old.monitoring, 'to', new.monitoring));
  end if;
  return null;
end $$;
