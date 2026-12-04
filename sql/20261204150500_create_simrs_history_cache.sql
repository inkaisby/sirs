-- ==============================================================================
-- Migration: SIMRS Patient History & Visit Detail Cache (Write-Through + Offline)
-- RSUD Dr. M. Soewandhie Surabaya
--
-- Tujuan:
--   1. Menyimpan snapshot hasil tarik SIMRS per No. RM & detail kunjungan agar
--      tetap tersedia saat SIIRS diakses dari luar jaringan RS (gateway offline).
--   2. Pembaruan otomatis berbasis content_hash (SHA-256): hanya menulis ulang
--      JSONB jika ada data baru/berubah dari SIMRS.
--   3. Menyediakan RPC pemantauan kapasitas database & pruning cache berkala.
--
-- Catatan Keamanan (UU PDP No. 27/2022 & Permenkes RME):
--   - RLS aktif di kedua tabel; akses langsung role `anon` diblokir total.
--   - Default GRANT RPC hanya untuk `authenticated` dan `service_role`.
--   - Jangan pernah membuka akses tabel ini untuk tampilan publik (public_display).
-- ==============================================================================

create extension if not exists pgcrypto;
create extension if not exists pg_trgm;

-- ------------------------------------------------------------------------------
-- 1. Tabel Cache Profil & Ringkasan Riwayat Pasien (per No. RM)
-- ------------------------------------------------------------------------------
create table if not exists public.simrs_patient_history_cache (
  norm text primary key,
  id_simrs text,
  nik text,
  nama text not null default '',
  tgl_lahir text,
  jenkel text,
  alamat_lengkap text,
  jenis_pasien text,
  cara_bayar text,
  dpjp_terakhir text,
  ruang_terakhir text,
  aktif text,
  -- Simpan payload yang sudah dinormalisasi (tanpa field `raw` SIMRS agar hemat ruang)
  profile_data jsonb not null default '{}'::jsonb,
  history_data jsonb not null default '{}'::jsonb,
  counts jsonb not null default '{}'::jsonb,
  source text not null default 'SIMRS',
  content_hash text not null,
  simrs_synced_at timestamptz not null default now(),
  last_accessed_at timestamptz not null default now(),
  synced_by text not null default 'system',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_simrs_patient_cache_nik
  on public.simrs_patient_history_cache (nik)
  where nik is not null and nik <> '';

create index if not exists idx_simrs_patient_cache_nama_lower
  on public.simrs_patient_history_cache (lower(nama) text_pattern_ops);

create index if not exists idx_simrs_patient_cache_synced_at
  on public.simrs_patient_history_cache (simrs_synced_at desc);

create index if not exists idx_simrs_patient_cache_last_accessed
  on public.simrs_patient_history_cache (last_accessed_at desc);

-- Index trigram opsional untuk mempercepat pencarian substring nama saat offline
do $$
begin
  if exists (select 1 from pg_opclass where opcname = 'gin_trgm_ops') then
    execute 'create index if not exists idx_simrs_patient_cache_nama_trgm on public.simrs_patient_history_cache using gin (nama gin_trgm_ops)';
  end if;
exception when others then
  raise notice 'Lewati index gin_trgm_ops: %', sqlerrm;
end;
$$;

-- ------------------------------------------------------------------------------
-- 2. Tabel Cache Detail Kunjungan (Modal Diagnosa, Terapi, SOAP, Lab, dll.)
-- ------------------------------------------------------------------------------
create table if not exists public.simrs_visit_detail_cache (
  pendaftaran_id text not null,
  visit_type text not null check (visit_type in ('ri', 'rj', 'igd', 'pm')),
  norm text not null references public.simrs_patient_history_cache(norm) on delete cascade,
  kamarpasien_id text not null default '',
  tgl_kunjungan text,
  unit_ruang text,
  dokter text,
  detail_data jsonb not null default '{}'::jsonb,
  counts jsonb not null default '{}'::jsonb,
  content_hash text not null,
  simrs_synced_at timestamptz not null default now(),
  last_accessed_at timestamptz not null default now(),
  synced_by text not null default 'system',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (pendaftaran_id, visit_type)
);

create index if not exists idx_simrs_visit_cache_norm
  on public.simrs_visit_detail_cache (norm, simrs_synced_at desc);

create index if not exists idx_simrs_visit_cache_last_accessed
  on public.simrs_visit_detail_cache (last_accessed_at desc);

-- ------------------------------------------------------------------------------
-- 3. Row Level Security (RLS)
-- ------------------------------------------------------------------------------
alter table public.simrs_patient_history_cache enable row level security;
alter table public.simrs_visit_detail_cache enable row level security;

drop policy if exists "SIMRS patient cache read by authenticated" on public.simrs_patient_history_cache;
drop policy if exists "SIMRS patient cache modify by authenticated" on public.simrs_patient_history_cache;

create policy "SIMRS patient cache read by authenticated"
  on public.simrs_patient_history_cache
  for select
  using (auth.role() in ('authenticated', 'service_role'));

create policy "SIMRS patient cache modify by authenticated"
  on public.simrs_patient_history_cache
  for all
  using (auth.role() in ('authenticated', 'service_role'))
  with check (auth.role() in ('authenticated', 'service_role'));

drop policy if exists "SIMRS visit cache read by authenticated" on public.simrs_visit_detail_cache;
drop policy if exists "SIMRS visit cache modify by authenticated" on public.simrs_visit_detail_cache;

create policy "SIMRS visit cache read by authenticated"
  on public.simrs_visit_detail_cache
  for select
  using (auth.role() in ('authenticated', 'service_role'));

create policy "SIMRS visit cache modify by authenticated"
  on public.simrs_visit_detail_cache
  for all
  using (auth.role() in ('authenticated', 'service_role'))
  with check (auth.role() in ('authenticated', 'service_role'));

-- ------------------------------------------------------------------------------
-- 4. RPC Upsert Pasien (Diff-Aware via SHA-256 content_hash)
-- ------------------------------------------------------------------------------
create or replace function public.siirs_upsert_simrs_patient_cache(
  p_norm text,
  p_profile_data jsonb default '{}'::jsonb,
  p_history_data jsonb default '{}'::jsonb,
  p_source text default 'SIMRS',
  p_synced_by text default 'system'
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_norm text;
  v_profile jsonb;
  v_history jsonb;
  v_counts jsonb;
  v_hash text;
  v_existing_hash text;
  v_action text;
begin
  v_norm := regexp_replace(coalesce(p_norm, ''), '[^0-9A-Za-z]', '', 'g');
  if v_norm = '' then
    return jsonb_build_object('success', false, 'message', 'Nomor RM tidak valid.');
  end if;

  -- Buang properti mentah jika masih terbawa dari payload klien
  v_profile := coalesce(p_profile_data, '{}'::jsonb) - 'raw' - 'raw_profile' - 'history';
  v_history := coalesce(p_history_data, '{}'::jsonb) - 'raw';

  v_counts := jsonb_build_object(
    'rawat_inap', case when jsonb_typeof(v_history->'rawat_inap') = 'array' then jsonb_array_length(v_history->'rawat_inap') else 0 end,
    'rawat_jalan', case when jsonb_typeof(v_history->'rawat_jalan') = 'array' then jsonb_array_length(v_history->'rawat_jalan') else 0 end,
    'igd', case when jsonb_typeof(v_history->'igd') = 'array' then jsonb_array_length(v_history->'igd') else 0 end,
    'penunjang_medis', case when jsonb_typeof(v_history->'penunjang_medis') = 'array' then jsonb_array_length(v_history->'penunjang_medis') else 0 end,
    'rujukan', case when jsonb_typeof(v_history->'rujukan') = 'array' then jsonb_array_length(v_history->'rujukan') else 0 end
  );

  v_hash := encode(digest(convert_to(v_profile::text || '|' || v_history::text, 'UTF8'), 'sha256'), 'hex');

  select content_hash into v_existing_hash
  from public.simrs_patient_history_cache
  where norm = v_norm;

  -- Hindari tulis ulang JSONB jika payload SIMRS identik untuk mengurangi bloat WAL
  if found and v_existing_hash = v_hash then
    update public.simrs_patient_history_cache
    set
      simrs_synced_at = now(),
      last_accessed_at = now(),
      synced_by = coalesce(nullif(trim(p_synced_by), ''), synced_by)
    where norm = v_norm;

    return jsonb_build_object(
      'success', true,
      'action', 'unchanged',
      'norm', v_norm,
      'content_hash', v_hash,
      'simrs_synced_at', now()
    );
  end if;

  v_action := case when found then 'updated' else 'inserted' end;

  insert into public.simrs_patient_history_cache (
    norm,
    id_simrs,
    nik,
    nama,
    tgl_lahir,
    jenkel,
    alamat_lengkap,
    jenis_pasien,
    cara_bayar,
    dpjp_terakhir,
    ruang_terakhir,
    aktif,
    profile_data,
    history_data,
    counts,
    source,
    content_hash,
    simrs_synced_at,
    last_accessed_at,
    synced_by,
    updated_at
  )
  values (
    v_norm,
    nullif(trim(coalesce(v_profile->>'id_simrs', '')), ''),
    nullif(trim(coalesce(v_profile->>'nik', '')), ''),
    coalesce(nullif(trim(coalesce(v_profile->>'nama', v_profile->>'name', '')), ''), '-'),
    nullif(trim(coalesce(v_profile->>'tgl_lhr', v_profile->>'tglLahir', '')), ''),
    nullif(trim(coalesce(v_profile->>'jenkel', v_profile->>'jk', '')), ''),
    nullif(trim(coalesce(v_profile->>'alamat_lengkap', v_profile->>'alamat', '')), ''),
    nullif(trim(coalesce(v_profile->>'jenis_pasien', '')), ''),
    nullif(trim(coalesce(v_profile->>'cara_bayar', v_profile->>'pembiayaan', '')), ''),
    nullif(trim(coalesce(v_profile->>'dpjp', '')), ''),
    nullif(trim(coalesce(v_profile->>'ruang_terakhir', '')), ''),
    nullif(trim(coalesce(v_profile->>'aktif', '')), ''),
    v_profile,
    v_history,
    v_counts,
    coalesce(nullif(trim(p_source), ''), 'SIMRS'),
    v_hash,
    now(),
    now(),
    coalesce(nullif(trim(p_synced_by), ''), 'system'),
    now()
  )
  on conflict (norm) do update set
    id_simrs = excluded.id_simrs,
    nik = excluded.nik,
    nama = excluded.nama,
    tgl_lahir = excluded.tgl_lahir,
    jenkel = excluded.jenkel,
    alamat_lengkap = excluded.alamat_lengkap,
    jenis_pasien = excluded.jenis_pasien,
    cara_bayar = excluded.cara_bayar,
    dpjp_terakhir = excluded.dpjp_terakhir,
    ruang_terakhir = excluded.ruang_terakhir,
    aktif = excluded.aktif,
    profile_data = excluded.profile_data,
    history_data = excluded.history_data,
    counts = excluded.counts,
    source = excluded.source,
    content_hash = excluded.content_hash,
    simrs_synced_at = now(),
    last_accessed_at = now(),
    synced_by = excluded.synced_by,
    updated_at = now();

  return jsonb_build_object(
    'success', true,
    'action', v_action,
    'norm', v_norm,
    'content_hash', v_hash,
    'counts', v_counts,
    'simrs_synced_at', now()
  );
end;
$$;

-- ------------------------------------------------------------------------------
-- 5. RPC Upsert Detail Kunjungan (Diff-Aware via SHA-256 content_hash)
-- ------------------------------------------------------------------------------
create or replace function public.siirs_upsert_simrs_visit_detail_cache(
  p_pendaftaran_id text,
  p_visit_type text,
  p_norm text,
  p_detail_data jsonb default '{}'::jsonb,
  p_kamarpasien_id text default '',
  p_tgl_kunjungan text default null,
  p_unit_ruang text default null,
  p_dokter text default null,
  p_synced_by text default 'system'
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_pid text;
  v_type text;
  v_norm text;
  v_detail jsonb;
  v_counts jsonb;
  v_hash text;
  v_existing_hash text;
  v_action text;
begin
  v_pid := trim(coalesce(p_pendaftaran_id, ''));
  v_type := lower(trim(coalesce(p_visit_type, '')));
  v_norm := regexp_replace(coalesce(p_norm, ''), '[^0-9A-Za-z]', '', 'g');

  if v_pid = '' or v_norm = '' then
    return jsonb_build_object('success', false, 'message', 'pendaftaran_id dan norm wajib diisi.');
  end if;

  if v_type not in ('ri', 'rj', 'igd', 'pm') then
    return jsonb_build_object('success', false, 'message', 'visit_type harus salah satu dari: ri, rj, igd, pm.');
  end if;

  -- Pastikan baris induk pasien tersedia sebelum menyimpan detail kunjungan
  insert into public.simrs_patient_history_cache (norm, nama, content_hash, synced_by)
  values (v_norm, '-', 'placeholder', coalesce(nullif(trim(p_synced_by), ''), 'system'))
  on conflict (norm) do nothing;

  v_detail := coalesce(p_detail_data, '{}'::jsonb) - 'raw';
  v_counts := coalesce(v_detail->'counts', '{}'::jsonb);
  v_hash := encode(digest(convert_to(v_detail::text, 'UTF8'), 'sha256'), 'hex');

  select content_hash into v_existing_hash
  from public.simrs_visit_detail_cache
  where pendaftaran_id = v_pid and visit_type = v_type;

  if found and v_existing_hash = v_hash then
    update public.simrs_visit_detail_cache
    set
      simrs_synced_at = now(),
      last_accessed_at = now(),
      synced_by = coalesce(nullif(trim(p_synced_by), ''), synced_by)
    where pendaftaran_id = v_pid and visit_type = v_type;

    return jsonb_build_object(
      'success', true,
      'action', 'unchanged',
      'pendaftaran_id', v_pid,
      'visit_type', v_type,
      'content_hash', v_hash,
      'simrs_synced_at', now()
    );
  end if;

  v_action := case when found then 'updated' else 'inserted' end;

  insert into public.simrs_visit_detail_cache (
    pendaftaran_id,
    visit_type,
    norm,
    kamarpasien_id,
    tgl_kunjungan,
    unit_ruang,
    dokter,
    detail_data,
    counts,
    content_hash,
    simrs_synced_at,
    last_accessed_at,
    synced_by,
    updated_at
  )
  values (
    v_pid,
    v_type,
    v_norm,
    coalesce(trim(p_kamarpasien_id), ''),
    nullif(trim(coalesce(p_tgl_kunjungan, '')), ''),
    nullif(trim(coalesce(p_unit_ruang, '')), ''),
    nullif(trim(coalesce(p_dokter, '')), ''),
    v_detail,
    v_counts,
    v_hash,
    now(),
    now(),
    coalesce(nullif(trim(p_synced_by), ''), 'system'),
    now()
  )
  on conflict (pendaftaran_id, visit_type) do update set
    norm = excluded.norm,
    kamarpasien_id = excluded.kamarpasien_id,
    tgl_kunjungan = coalesce(excluded.tgl_kunjungan, public.simrs_visit_detail_cache.tgl_kunjungan),
    unit_ruang = coalesce(excluded.unit_ruang, public.simrs_visit_detail_cache.unit_ruang),
    dokter = coalesce(excluded.dokter, public.simrs_visit_detail_cache.dokter),
    detail_data = excluded.detail_data,
    counts = excluded.counts,
    content_hash = excluded.content_hash,
    simrs_synced_at = now(),
    last_accessed_at = now(),
    synced_by = excluded.synced_by,
    updated_at = now();

  return jsonb_build_object(
    'success', true,
    'action', v_action,
    'pendaftaran_id', v_pid,
    'visit_type', v_type,
    'content_hash', v_hash,
    'simrs_synced_at', now()
  );
end;
$$;

-- ------------------------------------------------------------------------------
-- 6. RPC Baca & Cari Cache Saat Gateway SIMRS Offline
-- ------------------------------------------------------------------------------
create or replace function public.siirs_get_simrs_patient_cache(p_norm text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_norm text;
  v_row public.simrs_patient_history_cache%rowtype;
begin
  v_norm := regexp_replace(coalesce(p_norm, ''), '[^0-9A-Za-z]', '', 'g');
  if v_norm = '' then
    return jsonb_build_object('found', false, 'message', 'Nomor RM tidak valid.');
  end if;

  select * into v_row
  from public.simrs_patient_history_cache
  where norm = v_norm;

  if not found then
    return jsonb_build_object('found', false, 'norm', v_norm);
  end if;

  update public.simrs_patient_history_cache
  set last_accessed_at = now()
  where norm = v_norm;

  return jsonb_build_object(
    'found', true,
    'norm', v_row.norm,
    'source', 'SUPABASE_CACHE',
    'original_source', v_row.source,
    'simrs_synced_at', v_row.simrs_synced_at,
    'updated_at', v_row.updated_at,
    'counts', v_row.counts,
    'data', v_row.profile_data || jsonb_build_object('history', v_row.history_data)
  );
end;
$$;

create or replace function public.siirs_search_simrs_patient_cache(
  p_query text,
  p_limit integer default 25
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_q text;
  v_digits text;
  v_limit integer;
  v_rows jsonb;
  v_total integer;
begin
  v_q := trim(coalesce(p_query, ''));
  if length(v_q) < 2 then
    return jsonb_build_object('ok', true, 'total', 0, 'source', 'SUPABASE_CACHE', 'data', '[]'::jsonb);
  end if;

  v_digits := regexp_replace(v_q, '[^0-9]', '', 'g');
  v_limit := greatest(1, least(coalesce(p_limit, 25), 100));

  select count(*) into v_total
  from public.simrs_patient_history_cache c
  where
    (v_digits <> '' and (c.norm = v_digits or c.norm like v_digits || '%' or c.nik like v_digits || '%'))
    or c.nama ilike '%' || v_q || '%';

  select coalesce(jsonb_agg(item), '[]'::jsonb)
  into v_rows
  from (
    select jsonb_build_object(
      'norm', c.norm,
      'nik', coalesce(c.nik, ''),
      'name', c.nama,
      'nama', c.nama,
      'tglLahir', coalesce(c.tgl_lahir, ''),
      'usiaDetail', coalesce(c.profile_data->>'usia_detail', c.profile_data->>'age', ''),
      'jenkel', coalesce(c.jenkel, ''),
      'jk', coalesce(c.profile_data->>'jk', c.jenkel, ''),
      'alamatLengkap', coalesce(c.alamat_lengkap, ''),
      'jenisPasien', coalesce(c.jenis_pasien, ''),
      'caraBayar', coalesce(c.cara_bayar, ''),
      'aktif', coalesce(c.aktif, ''),
      'simrsSyncedAt', c.simrs_synced_at,
      'counts', c.counts
    ) as item
    from public.simrs_patient_history_cache c
    where
      (v_digits <> '' and (c.norm = v_digits or c.norm like v_digits || '%' or c.nik like v_digits || '%'))
      or c.nama ilike '%' || v_q || '%'
    order by
      case when v_digits <> '' and c.norm = v_digits then 0 else 1 end,
      c.simrs_synced_at desc
    limit v_limit
  ) sub;

  return jsonb_build_object(
    'ok', true,
    'total', v_total,
    'source', 'SUPABASE_CACHE',
    'data', v_rows
  );
end;
$$;

create or replace function public.siirs_get_simrs_visit_detail_cache(
  p_pendaftaran_id text,
  p_visit_type text
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_pid text;
  v_type text;
  v_row public.simrs_visit_detail_cache%rowtype;
begin
  v_pid := trim(coalesce(p_pendaftaran_id, ''));
  v_type := lower(trim(coalesce(p_visit_type, '')));

  select * into v_row
  from public.simrs_visit_detail_cache
  where pendaftaran_id = v_pid and visit_type = v_type;

  if not found then
    return jsonb_build_object('found', false, 'pendaftaran_id', v_pid, 'visit_type', v_type);
  end if;

  update public.simrs_visit_detail_cache
  set last_accessed_at = now()
  where pendaftaran_id = v_pid and visit_type = v_type;

  return jsonb_build_object(
    'found', true,
    'source', 'SUPABASE_CACHE',
    'pendaftaran_id', v_row.pendaftaran_id,
    'visit_type', v_row.visit_type,
    'norm', v_row.norm,
    'simrs_synced_at', v_row.simrs_synced_at,
    'updated_at', v_row.updated_at,
    'detail', v_row.detail_data
  );
end;
$$;

-- ------------------------------------------------------------------------------
-- 7. RPC Monitoring Kapasitas Supabase & Pembersihan Cache Lama (LRU Retention)
-- ------------------------------------------------------------------------------
create or replace function public.siirs_get_storage_capacity_report()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
declare
  v_db_bytes bigint;
  v_free_limit_bytes constant bigint := 500 * 1024 * 1024; -- 500 MB Supabase Free Tier
  v_tables jsonb;
  v_patient_rows bigint;
  v_visit_rows bigint;
begin
  v_db_bytes := pg_database_size(current_database());

  select count(*) into v_patient_rows from public.simrs_patient_history_cache;
  select count(*) into v_visit_rows from public.simrs_visit_detail_cache;

  select coalesce(jsonb_agg(to_jsonb(t) order by t.total_bytes desc), '[]'::jsonb)
  into v_tables
  from (
    select
      c.relname as table_name,
      pg_total_relation_size(c.oid) as total_bytes,
      round(pg_total_relation_size(c.oid) / 1024.0 / 1024.0, 2) as total_mb,
      pg_relation_size(c.oid) as table_bytes,
      pg_indexes_size(c.oid) as index_bytes,
      coalesce(s.n_live_tup, 0) as est_rows
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    left join pg_stat_user_tables s on s.relid = c.oid
    where n.nspname = 'public' and c.relkind = 'r'
  ) t;

  return jsonb_build_object(
    'checked_at', now(),
    'database_bytes', v_db_bytes,
    'database_mb', round(v_db_bytes / 1024.0 / 1024.0, 2),
    'free_tier_limit_mb', 500,
    'free_tier_used_pct', round((v_db_bytes::numeric / v_free_limit_bytes::numeric) * 100.0, 2),
    'free_tier_remaining_mb', greatest(0, round((v_free_limit_bytes - v_db_bytes) / 1024.0 / 1024.0, 2)),
    'simrs_cache_summary', jsonb_build_object(
      'patient_rows', v_patient_rows,
      'visit_detail_rows', v_visit_rows,
      'patient_cache_mb', round(pg_total_relation_size('public.simrs_patient_history_cache'::regclass) / 1024.0 / 1024.0, 2),
      'visit_cache_mb', round(pg_total_relation_size('public.simrs_visit_detail_cache'::regclass) / 1024.0 / 1024.0, 2)
    ),
    'tables', v_tables
  );
end;
$$;

create or replace function public.siirs_prune_simrs_cache(
  p_retention_days integer default 180,
  p_dry_run boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_days integer;
  v_cutoff timestamptz;
  v_visit_candidates bigint;
  v_patient_candidates bigint;
  v_deleted_visits bigint := 0;
  v_deleted_patients bigint := 0;
begin
  v_days := greatest(7, coalesce(p_retention_days, 180));
  v_cutoff := now() - make_interval(days => v_days);

  select count(*) into v_visit_candidates
  from public.simrs_visit_detail_cache
  where last_accessed_at < v_cutoff;

  select count(*) into v_patient_candidates
  from public.simrs_patient_history_cache
  where last_accessed_at < v_cutoff;

  if not coalesce(p_dry_run, true) then
    delete from public.simrs_visit_detail_cache where last_accessed_at < v_cutoff;
    get diagnostics v_deleted_visits = row_count;

    delete from public.simrs_patient_history_cache where last_accessed_at < v_cutoff;
    get diagnostics v_deleted_patients = row_count;
  end if;

  return jsonb_build_object(
    'dry_run', coalesce(p_dry_run, true),
    'retention_days', v_days,
    'cutoff', v_cutoff,
    'visit_candidates', v_visit_candidates,
    'patient_candidates', v_patient_candidates,
    'deleted_visits', v_deleted_visits,
    'deleted_patients', v_deleted_patients
  );
end;
$$;

-- ------------------------------------------------------------------------------
-- 8. Hak Eksekusi RPC (Default Ketat: Hanya Authenticated & Service Role)
-- ------------------------------------------------------------------------------
revoke all on function public.siirs_upsert_simrs_patient_cache(text, jsonb, jsonb, text, text) from public;
revoke all on function public.siirs_upsert_simrs_visit_detail_cache(text, text, text, jsonb, text, text, text, text, text) from public;
revoke all on function public.siirs_get_simrs_patient_cache(text) from public;
revoke all on function public.siirs_search_simrs_patient_cache(text, integer) from public;
revoke all on function public.siirs_get_simrs_visit_detail_cache(text, text) from public;
revoke all on function public.siirs_get_storage_capacity_report() from public;
revoke all on function public.siirs_prune_simrs_cache(integer, boolean) from public;

grant execute on function public.siirs_upsert_simrs_patient_cache(text, jsonb, jsonb, text, text) to authenticated, service_role;
grant execute on function public.siirs_upsert_simrs_visit_detail_cache(text, text, text, jsonb, text, text, text, text, text) to authenticated, service_role;
grant execute on function public.siirs_get_simrs_patient_cache(text) to authenticated, service_role;
grant execute on function public.siirs_search_simrs_patient_cache(text, integer) to authenticated, service_role;
grant execute on function public.siirs_get_simrs_visit_detail_cache(text, text) to authenticated, service_role;
grant execute on function public.siirs_get_storage_capacity_report() to authenticated, service_role;
grant execute on function public.siirs_prune_simrs_cache(integer, boolean) to authenticated, service_role;

-- CATATAN PENTING UNTUK MODE LOGIN NIP LOKAL:
-- Saat ini login NIP (`verify_app_user_credentials`) di SIIRS belum menerbitkan
-- JWT Supabase Auth, sehingga klien berjalan sebagai role `anon`.
-- Rekomendasi produksi: aktifkan Supabase Auth (Google OAuth / Email) atau
-- gunakan Supabase Docker internal RS. Jika untuk tahap uji coba internal Anda
-- tetap ingin RPC baca/simpan bisa dipanggil tanpa JWT Supabase Auth, jalankan
-- GRANT di bawah ini secara sadar (JANGAN buka `siirs_prune_simrs_cache` ke anon):
--
-- grant execute on function public.siirs_upsert_simrs_patient_cache(text, jsonb, jsonb, text, text) to anon;
-- grant execute on function public.siirs_upsert_simrs_visit_detail_cache(text, text, text, jsonb, text, text, text, text, text) to anon;
-- grant execute on function public.siirs_get_simrs_patient_cache(text) to anon;
-- grant execute on function public.siirs_search_simrs_patient_cache(text, integer) to anon;
-- grant execute on function public.siirs_get_simrs_visit_detail_cache(text, text) to anon;
