-- Vitals for one patient, averaged into fixed time buckets, for the patient trend charts.
-- The simulator writes every few seconds, so a day is far too many rows to ship raw.
-- Runs as the caller, so RLS on vitals still decides who can see what.
create function public.vitals_series(p_patient_id uuid, p_since timestamptz, p_bucket_seconds int)
returns table (
  bucket      timestamptz,
  heart_rate  numeric,
  resp_rate   numeric,
  spo2        numeric,
  systolic_bp numeric,
  temperature numeric,
  score       int,
  readings    int
)
language sql stable set search_path = ''
as $$
  select to_timestamp(floor(extract(epoch from v.recorded_at) / p_bucket_seconds) * p_bucket_seconds),
         round(avg(v.heart_rate), 1),
         round(avg(v.resp_rate), 1),
         round(avg(v.spo2), 1),
         round(avg(v.systolic_bp), 1),
         round(avg(v.temperature), 2),
         max(v.score),
         count(*)::int
  from public.vitals v
  where v.patient_id = p_patient_id and v.recorded_at >= p_since
  group by 1
  order by 1
$$;

revoke execute on function public.vitals_series(uuid, timestamptz, int) from public, anon;
grant  execute on function public.vitals_series(uuid, timestamptz, int) to authenticated;
