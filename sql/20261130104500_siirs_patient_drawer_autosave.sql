-- ==============================================================================
-- Migration: SIIRS Patient Detail Drawer Autosave & Data Persistence
-- RSUD Dr. M. Soewandhie Surabaya
-- Supports full autosave from patientDetailDrawer (Identitas, Admisi, Klinis, Biaya)
-- ==============================================================================

-- 1. Tambahkan kolom pendukung di tabel siirs_beds jika belum ada
alter table if exists public.siirs_beds
  add column if not exists diagnosis text,
  add column if not exists dpjp text,
  add column if not exists patient_details jsonb default '{}'::jsonb;

-- 2. Index untuk pencarian cepat berdasarkan diagnosa, DPJP, dan bed
create index if not exists idx_siirs_beds_diagnosis on public.siirs_beds (diagnosis);
create index if not exists idx_siirs_beds_dpjp on public.siirs_beds (dpjp);
create index if not exists idx_siirs_beds_ward_bed on public.siirs_beds (ward_id, bed_number);

-- 3. Stored Procedure Autosave Terpadu: siirs_save_bed_patient_details
create or replace function public.siirs_save_bed_patient_details(
  p_ward_id text,
  p_bed_number text,
  p_ward_name text default null,
  p_class_type text default null,
  p_status text default null,
  p_patient_data jsonb default '{}'::jsonb,
  p_actor_username text default 'system',
  p_actor_role text default 'nurse_ward'
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_bed record;
  v_status text;
  v_norm text;
  v_name text;
  v_gender text;
  v_diag text;
  v_dpjp text;
  v_ward_name text;
  v_class_type text;
begin
  -- Normalisasi parameter input
  p_ward_id := lower(trim(p_ward_id));
  p_bed_number := trim(p_bed_number);

  if p_ward_id is null or p_ward_id = '' or p_bed_number is null or p_bed_number = '' then
    return jsonb_build_object('success', false, 'message', 'Parameter ward_id dan bed_number wajib diisi.');
  end if;

  -- Ekstrak data pasien dari payload jsonb
  v_norm := nullif(trim(coalesce(p_patient_data->>'norm', p_patient_data->>'patient_mrn', '')), '');
  v_name := nullif(trim(coalesce(p_patient_data->>'name', p_patient_data->>'patient_name', '')), '');
  v_diag := nullif(trim(coalesce(p_patient_data->>'diag', p_patient_data->>'diagnosis', '')), '');
  v_dpjp := nullif(trim(coalesce(p_patient_data->>'dpjp', '')), '');
  
  -- Gender: L / P
  if coalesce(p_patient_data->>'jk', p_patient_data->>'gender', '') in ('L', 'Laki-laki', 'Laki - Laki') then
    v_gender := 'L';
  elsif coalesce(p_patient_data->>'jk', p_patient_data->>'gender', '') in ('P', 'Perempuan') then
    v_gender := 'P';
  else
    v_gender := null;
  end if;

  -- Status bed
  v_status := lower(trim(coalesce(p_status, p_patient_data->>'status', 'available')));
  if v_status in ('tersedia', 'available', 'kosong') then
    v_status := 'available';
  elsif v_status in ('terisi', 'occupied') then
    v_status := 'occupied';
  elsif v_status in ('inden igd', 'inden', 'reserved') then
    v_status := 'reserved';
  elsif v_status in ('rencana pp', 'cleaning', 'pulang') then
    v_status := 'cleaning';
  else
    v_status := 'available';
  end if;

  -- Jika pasien diisi namun status masih available, otomatis jadikan occupied
  if v_name is not null and v_name != '' and v_status = 'available' then
    v_status := 'occupied';
  end if;

  -- Nama bangsal dan tipe kelas default jika tidak disediakan
  v_ward_name := coalesce(p_ward_name, initcap(p_ward_id));
  v_class_type := coalesce(p_class_type, p_patient_data->>'bedClass', 'Kelas 1');

  -- Upsert ke siirs_beds
  insert into public.siirs_beds (
    ward_id,
    ward_name,
    class_type,
    bed_number,
    status,
    patient_mrn,
    patient_name,
    patient_gender,
    diagnosis,
    dpjp,
    notes,
    patient_details,
    updated_by,
    updated_at
  )
  values (
    p_ward_id,
    v_ward_name,
    v_class_type,
    p_bed_number,
    v_status,
    v_norm,
    v_name,
    v_gender,
    v_diag,
    v_dpjp,
    nullif(trim(coalesce(p_patient_data->>'terapi', p_patient_data->>'billingNotes', '')), ''),
    p_patient_data,
    p_actor_username,
    now()
  )
  on conflict (ward_id, bed_number) do update
  set
    status = v_status,
    patient_mrn = v_norm,
    patient_name = v_name,
    patient_gender = v_gender,
    diagnosis = v_diag,
    dpjp = v_dpjp,
    patient_details = coalesce(public.siirs_beds.patient_details, '{}'::jsonb) || p_patient_data,
    updated_by = p_actor_username,
    updated_at = now()
  returning * into v_bed;

  -- Catat ke audit log
  insert into public.siirs_audit_logs (
    action,
    bed_id,
    actor_username,
    actor_role,
    details
  )
  values (
    'PATIENT_DRAWER_AUTOSAVE',
    v_bed.id,
    p_actor_username,
    p_actor_role,
    jsonb_build_object(
      'bed_number', p_bed_number,
      'ward_id', p_ward_id,
      'status', v_status,
      'norm', v_norm,
      'name', v_name,
      'saved_at', now()
    )
  );

  return jsonb_build_object(
    'success', true,
    'bed_id', v_bed.id,
    'bed_number', v_bed.bed_number,
    'status', v_bed.status,
    'data', row_to_json(v_bed)
  );
end;
$$;

-- Berikan hak eksekusi ke anon, authenticated, dan service_role
grant execute on function public.siirs_save_bed_patient_details(
  text, text, text, text, text, jsonb, text, text
) to anon, authenticated, service_role;

-- 4. Function untuk membaca semua bed dengan data lengkap pasien di suatu bangsal
create or replace function public.siirs_get_ward_beds_detail(p_ward_id text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_result jsonb;
begin
  select coalesce(jsonb_agg(row_to_json(b)), '[]'::jsonb)
  into v_result
  from public.siirs_beds b
  where lower(b.ward_id) = lower(trim(p_ward_id))
  order by b.bed_number asc;

  return v_result;
end;
$$;

grant execute on function public.siirs_get_ward_beds_detail(text) to anon, authenticated, service_role;
