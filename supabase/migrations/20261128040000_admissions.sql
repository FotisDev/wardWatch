-- Admit, transfer and discharge patients. Each is one RPC so the bed, ward, alerts and audit trail
-- change together, and the role check lives in one place.

create function public.can_manage_ward(p_ward_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select public.can_access_ward(p_ward_id) and public.current_user_role() in ('charge_nurse', 'admin')
$$;

-- Returns the bed if it is in a ward the caller manages and nobody is in it.
create function public.free_bed(p_bed_id uuid)
returns public.beds
language plpgsql stable security definer set search_path = ''
as $$
declare b public.beds;
begin
  select * into b from public.beds where id = p_bed_id;
  if b.id is null or not public.can_manage_ward(b.ward_id) then
    raise exception 'bed not found or not yours to manage';
  end if;
  if exists (select 1 from public.patients where bed_id = b.id and discharged_at is null) then
    raise exception '% is occupied', b.label;
  end if;
  return b;
end $$;

create function public.admit_patient(
  p_bed_id       uuid,
  p_display_name text,
  p_mrn          text,
  p_monitoring   text default 'spot'
)
returns public.patients
language plpgsql security definer set search_path = ''
as $$
declare
  b public.beds;
  p public.patients;
begin
  b := public.free_bed(p_bed_id);
  if coalesce(trim(p_display_name), '') = '' or coalesce(trim(p_mrn), '') = '' then
    raise exception 'name and MRN are required';
  end if;

  select * into p from public.patients where mrn = trim(p_mrn);
  if p.id is not null and p.discharged_at is null then
    raise exception 'MRN % is already admitted', trim(p_mrn);
  end if;

  if p.id is not null then
    -- Readmission: reopen the existing record so the history stays with the patient.
    update public.patients
       set ward_id = b.ward_id, bed_id = b.id, display_name = trim(p_display_name),
           monitoring = p_monitoring, admitted_at = now(), discharged_at = null
     where id = p.id
    returning * into p;
  else
    insert into public.patients (ward_id, bed_id, display_name, mrn, monitoring)
    values (b.ward_id, b.id, trim(p_display_name), trim(p_mrn), p_monitoring)
    returning * into p;
  end if;
  return p;
end $$;

create function public.move_patient(p_patient_id uuid, p_bed_id uuid)
returns public.patients
language plpgsql security definer set search_path = ''
as $$
declare
  b public.beds;
  p public.patients;
begin
  select * into p from public.patients where id = p_patient_id;
  if p.id is null or p.discharged_at is not null or not public.can_manage_ward(p.ward_id) then
    raise exception 'patient not found';
  end if;
  b := public.free_bed(p_bed_id);

  update public.patients set ward_id = b.ward_id, bed_id = b.id where id = p.id returning * into p;
  -- Open alerts follow the patient to the new ward's board.
  update public.alerts set ward_id = b.ward_id where patient_id = p.id and status <> 'resolved';
  return p;
end $$;

create function public.discharge_patient(p_patient_id uuid)
returns public.patients
language plpgsql security definer set search_path = ''
as $$
declare p public.patients;
begin
  select * into p from public.patients where id = p_patient_id;
  if p.id is null or p.discharged_at is not null or not public.can_manage_ward(p.ward_id) then
    raise exception 'patient not found';
  end if;

  update public.alerts
     set status = 'resolved', resolved_at = now(),
         acknowledged_by = coalesce(acknowledged_by, auth.uid()),
         acknowledged_at = coalesce(acknowledged_at, now())
   where patient_id = p.id and status <> 'resolved';
  update public.patients set discharged_at = now(), bed_id = null where id = p.id returning * into p;
  return p;
end $$;

revoke execute on function public.admit_patient(uuid, text, text, text) from public, anon;
revoke execute on function public.move_patient(uuid, uuid) from public, anon;
revoke execute on function public.discharge_patient(uuid) from public, anon;
revoke execute on function public.free_bed(uuid) from public, anon;
grant execute on function public.admit_patient(uuid, text, text, text) to authenticated;
grant execute on function public.move_patient(uuid, uuid) to authenticated;
grant execute on function public.discharge_patient(uuid) to authenticated;

-- Readable audit details: bed labels and ward ids, so the log still makes sense after beds change hands.
create or replace function public.audit_patients()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  from_bed text;
  to_bed   text;
begin
  select label into to_bed from public.beds where id = new.bed_id;
  if tg_op = 'INSERT' then
    perform public.audit(new.ward_id, 'patient.admitted', 'patient', new.id::text,
      jsonb_build_object('bed', to_bed));
    return null;
  end if;

  select label into from_bed from public.beds where id = old.bed_id;
  if new.discharged_at is not null and old.discharged_at is null then
    perform public.audit(new.ward_id, 'patient.discharged', 'patient', new.id::text,
      jsonb_build_object('bed', from_bed));
  elsif new.discharged_at is null and old.discharged_at is not null then
    perform public.audit(new.ward_id, 'patient.readmitted', 'patient', new.id::text,
      jsonb_build_object('bed', to_bed));
  elsif new.bed_id is distinct from old.bed_id or new.ward_id is distinct from old.ward_id then
    perform public.audit(new.ward_id, 'patient.moved', 'patient', new.id::text,
      jsonb_build_object('from_ward', old.ward_id, 'from_bed', from_bed, 'to_bed', to_bed,
                         'transfer', new.ward_id is distinct from old.ward_id));
    if new.ward_id is distinct from old.ward_id then
      -- Also record it on the ward the patient left.
      perform public.audit(old.ward_id, 'patient.transferred_out', 'patient', new.id::text,
        jsonb_build_object('to_ward', new.ward_id, 'from_bed', from_bed, 'to_bed', to_bed));
    end if;
  elsif new.monitoring is distinct from old.monitoring then
    perform public.audit(new.ward_id, 'patient.monitoring_changed', 'patient', new.id::text,
      jsonb_build_object('from', old.monitoring, 'to', new.monitoring));
  end if;
  return null;
end $$;

-- Boards refresh when someone is admitted, moved or discharged.
alter publication supabase_realtime add table public.patients;
