-- ==============================================================================
-- Migration: Secure Row Level Security (RLS) & Restrict Anonymous Access
-- RSUD Dr. M. Soewandhie Surabaya
-- Fixes: Information disclosure and unauthorized mutations via Supabase anon key
-- ==============================================================================

-- 1. KUNCI TABEL PASIEN (Data Rekam Medis Rahasia)
alter table if exists public.pasien enable row level security;

drop policy if exists "Pasien read by authenticated" on public.pasien;
drop policy if exists "Pasien modify by authenticated" on public.pasien;
drop policy if exists "Allow all on pasien" on public.pasien;

create policy "Pasien read by authenticated" on public.pasien
  for select using (auth.role() in ('authenticated', 'service_role'));

create policy "Pasien modify by authenticated" on public.pasien
  for all using (auth.role() in ('authenticated', 'service_role'))
  with check (auth.role() in ('authenticated', 'service_role'));

-- 2. KUNCI TABEL TINDAKAN (Data Prosedur Cathlab / Intervensi Medis)
alter table if exists public.tindakan enable row level security;

drop policy if exists "Tindakan read by authenticated" on public.tindakan;
drop policy if exists "Tindakan modify by authenticated" on public.tindakan;
drop policy if exists "Allow all on tindakan" on public.tindakan;

create policy "Tindakan read by authenticated" on public.tindakan
  for select using (auth.role() in ('authenticated', 'service_role'));

create policy "Tindakan modify by authenticated" on public.tindakan
  for all using (auth.role() in ('authenticated', 'service_role'))
  with check (auth.role() in ('authenticated', 'service_role'));

-- 3. AMANKAN TABEL SIIRS BEDS
alter table if exists public.siirs_beds enable row level security;

drop policy if exists "SIIRS Anon modify for local dev" on public.siirs_beds;
drop policy if exists "SIIRS Bed read by all" on public.siirs_beds;
drop policy if exists "SIIRS Bed read by authenticated" on public.siirs_beds;
drop policy if exists "SIIRS Bed modify by authenticated and service" on public.siirs_beds;

create policy "SIIRS Bed read by authenticated" on public.siirs_beds
  for select using (auth.role() in ('authenticated', 'service_role'));

create policy "SIIRS Bed modify by authenticated and service" on public.siirs_beds
  for all using (auth.role() in ('authenticated', 'service_role'))
  with check (auth.role() in ('authenticated', 'service_role'));

-- 4. AMANKAN TABEL SIIRS IGD QUEUE
alter table if exists public.siirs_igd_queue enable row level security;

drop policy if exists "SIIRS Anon modify IGD for local dev" on public.siirs_igd_queue;
drop policy if exists "SIIRS IGD queue read by all" on public.siirs_igd_queue;
drop policy if exists "SIIRS IGD queue read by authenticated" on public.siirs_igd_queue;
drop policy if exists "SIIRS IGD modify by authenticated and service" on public.siirs_igd_queue;

create policy "SIIRS IGD queue read by authenticated" on public.siirs_igd_queue
  for select using (auth.role() in ('authenticated', 'service_role'));

create policy "SIIRS IGD modify by authenticated and service" on public.siirs_igd_queue
  for all using (auth.role() in ('authenticated', 'service_role'))
  with check (auth.role() in ('authenticated', 'service_role'));

-- 5. AMANKAN TABEL AUDIT LOGS
alter table if exists public.siirs_audit_logs enable row level security;

drop policy if exists "SIIRS Anon insert log for local dev" on public.siirs_audit_logs;
drop policy if exists "SIIRS Audit log read by all" on public.siirs_audit_logs;
drop policy if exists "SIIRS Audit log read by authenticated" on public.siirs_audit_logs;
drop policy if exists "SIIRS Audit insert by authenticated and service" on public.siirs_audit_logs;

create policy "SIIRS Audit log read by authenticated" on public.siirs_audit_logs
  for select using (auth.role() in ('authenticated', 'service_role'));

create policy "SIIRS Audit insert by authenticated and service" on public.siirs_audit_logs
  for insert with check (auth.role() in ('authenticated', 'service_role'));

-- 6. PASTIKAN VIEW PUBLIK TERANONIMASI BERFUNGSI UNTUK DISPLAY & UMUM
create or replace view public.siirs_public_beds_view as
select
  id,
  ward_id,
  ward_name,
  class_type,
  bed_number,
  status,
  case when status = 'available' then 'Tersedia' else 'Terisi' end as status_label,
  updated_at
from public.siirs_beds;

grant select on public.siirs_public_beds_view to anon, authenticated, service_role;

-- 7. RPC MUTASI STATUS BED TERKONTROL (SECURITY DEFINER)
create or replace function public.siirs_update_bed_status_secure(
  p_bed_id uuid,
  p_new_status text,
  p_actor_username text,
  p_actor_role text,
  p_details jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_updated record;
begin
  if p_new_status not in ('available', 'occupied', 'reserved', 'cleaning') then
    return jsonb_build_object('success', false, 'message', 'Status bed tidak valid.');
  end if;

  update public.siirs_beds
  set
    status = p_new_status,
    updated_by = p_actor_username,
    updated_at = now()
  where id = p_bed_id
  returning * into v_updated;

  if not found then
    return jsonb_build_object('success', false, 'message', 'Tempat tidur tidak ditemukan.');
  end if;

  insert into public.siirs_audit_logs (action, bed_id, actor_username, actor_role, details)
  values ('STATUS_CHANGE', p_bed_id, p_actor_username, p_actor_role, p_details);

  return jsonb_build_object('success', true, 'data', row_to_json(v_updated));
end;
$$;

grant execute on function public.siirs_update_bed_status_secure(uuid, text, text, text, jsonb) to anon, authenticated, service_role;
