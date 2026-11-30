-- Fix order by inside jsonb_agg for siirs_get_ward_beds_detail
create or replace function public.siirs_get_ward_beds_detail(p_ward_id text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_result jsonb;
begin
  select coalesce(jsonb_agg(row_to_json(t) order by t.bed_number asc), '[]'::jsonb)
  into v_result
  from (
    select *
    from public.siirs_beds
    where lower(ward_id) = lower(trim(p_ward_id))
  ) t;

  return v_result;
end;
$$;

grant execute on function public.siirs_get_ward_beds_detail(text) to anon, authenticated, service_role;
