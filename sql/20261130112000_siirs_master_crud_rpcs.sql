-- ==============================================================================
-- Migration: SIIRS Master Data Secure CRUD RPCs
-- RSUD Dr. M. Soewandhie Surabaya
-- Functions: siirs_create_master_user, siirs_upsert_master_doctor, siirs_delete_master_data
-- ==============================================================================

create extension if not exists pgcrypto;

-- 1. RPC Registrasi Petugas SIMRS Terenkripsi (Bcrypt)
create or replace function public.siirs_create_master_user(
  p_username text,
  p_password text,
  p_role text
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_normalized_username text;
  v_hash text;
  v_new_id uuid;
begin
  v_normalized_username := lower(trim(p_username));

  if v_normalized_username is null or length(v_normalized_username) < 3 then
    return jsonb_build_object('success', false, 'message', 'NIP / Username minimal 3 karakter.');
  end if;

  if p_password is null or length(p_password) < 6 then
    return jsonb_build_object('success', false, 'message', 'Kata sandi minimal 6 karakter.');
  end if;

  if p_role not in ('admin', 'administrator', 'superadmin', 'perawat', 'cathlab', 'dokter', 'it', 'radiografer', 'casemix', 'distributor', 'depo_farmasi') then
    return jsonb_build_object('success', false, 'message', 'Role pengguna tidak valid.');
  end if;

  -- Periksa apakah username sudah terdaftar
  if exists (select 1 from public.app_users where lower(username) = v_normalized_username) then
    return jsonb_build_object('success', false, 'message', 'NIP / Username sudah terdaftar di sistem.');
  end if;

  -- Buat hash bcrypt standar
  v_hash := extensions.crypt(p_password, extensions.gen_salt('bf', 10));

  insert into public.app_users (username, password_hash, role)
  values (v_normalized_username, v_hash, p_role)
  returning id into v_new_id;

  return jsonb_build_object(
    'success', true,
    'id', v_new_id,
    'username', v_normalized_username,
    'role', p_role,
    'message', 'Akun petugas berhasil didaftarkan.'
  );
end;
$$;

grant execute on function public.siirs_create_master_user(text, text, text) to anon, authenticated, service_role;
comment on function public.siirs_create_master_user is 'RPC pembuatan user baru aman dengan password hash bcrypt.';

-- 2. RPC Tambah / Update Master Dokter (Bypass RLS dengan SECURITY DEFINER)
create or replace function public.siirs_upsert_master_doctor(
  p_id uuid default null,
  p_nama_dokter text default null,
  p_spesialis text default null,
  p_kontak text default null,
  p_nomor_sip text default null,
  p_nomor_str text default null,
  p_status boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_res record;
begin
  if p_nama_dokter is null or length(trim(p_nama_dokter)) = 0 then
    return jsonb_build_object('success', false, 'message', 'Nama dokter wajib diisi.');
  end if;

  if p_id is not null then
    update public.doctor
    set
      nama_dokter = trim(p_nama_dokter),
      spesialis = coalesce(nullif(trim(p_spesialis), ''), 'Umum'),
      kontak = trim(p_kontak),
      nomor_sip = trim(p_nomor_sip),
      nomor_str = trim(p_nomor_str),
      status = p_status
    where id = p_id
    returning * into v_res;

    if not found then
      return jsonb_build_object('success', false, 'message', 'Dokter tidak ditemukan.');
    end if;

    return jsonb_build_object('success', true, 'data', row_to_json(v_res), 'action', 'update');
  else
    insert into public.doctor (nama_dokter, spesialis, kontak, nomor_sip, nomor_str, status)
    values (
      trim(p_nama_dokter),
      coalesce(nullif(trim(p_spesialis), ''), 'Umum'),
      trim(p_kontak),
      trim(p_nomor_sip),
      trim(p_nomor_str),
      p_status
    )
    returning * into v_res;

    return jsonb_build_object('success', true, 'data', row_to_json(v_res), 'action', 'insert');
  end if;
end;
$$;

grant execute on function public.siirs_upsert_master_doctor(uuid, text, text, text, text, text, boolean) to anon, authenticated, service_role;
comment on function public.siirs_upsert_master_doctor is 'RPC simpan/update dokter DPJP dengan keamanan SECURITY DEFINER.';

-- 3. RPC Penghapusan Master Data (Soft Delete & Hard Delete Aman)
create or replace function public.siirs_delete_master_data(
  p_category text,
  p_id uuid,
  p_force_hard_delete boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  if p_category = 'ruangan' then
    if not p_force_hard_delete then
      update public.ruangan set aktif = false, updated_at = now() where id = p_id;
      return jsonb_build_object('success', true, 'action', 'soft_delete', 'message', 'Ruangan berhasil dinonaktifkan.');
    else
      begin
        delete from public.ruangan where id = p_id;
        return jsonb_build_object('success', true, 'action', 'hard_delete', 'message', 'Ruangan berhasil dihapus permanen.');
      exception when foreign_key_violation then
        update public.ruangan set aktif = false, updated_at = now() where id = p_id;
        return jsonb_build_object('success', true, 'action', 'soft_delete', 'message', 'Ruangan memiliki data terkait, status diubah menjadi Nonaktif.');
      end;
    end if;

  elsif p_category = 'doctor' then
    if not p_force_hard_delete then
      update public.doctor set status = false where id = p_id;
      return jsonb_build_object('success', true, 'action', 'soft_delete', 'message', 'Dokter berhasil dinonaktifkan.');
    else
      begin
        delete from public.doctor where id = p_id;
        return jsonb_build_object('success', true, 'action', 'hard_delete', 'message', 'Dokter berhasil dihapus permanen.');
      exception when foreign_key_violation then
        update public.doctor set status = false where id = p_id;
        return jsonb_build_object('success', true, 'action', 'soft_delete', 'message', 'Dokter memiliki riwayat tindakan, status diubah menjadi Nonaktif.');
      end;
    end if;

  elsif p_category = 'users' then
    -- Lindungi akun sistem inti
    if exists (select 1 from public.app_users where id = p_id and lower(username) in ('admin', '199204152020121004', 'cathlab')) then
      return jsonb_build_object('success', false, 'message', 'Akun sistem inti terlindungi dan tidak boleh dihapus.');
    end if;

    delete from public.app_users where id = p_id;
    if not found then
      return jsonb_build_object('success', false, 'message', 'Akun petugas tidak ditemukan.');
    end if;
    return jsonb_build_object('success', true, 'action', 'hard_delete', 'message', 'Akun petugas berhasil dihapus.');

  elsif p_category = 'tindakan' then
    if not p_force_hard_delete then
      update public.master_tindakan set aktif = false, updated_at = now() where id = p_id;
      return jsonb_build_object('success', true, 'action', 'soft_delete', 'message', 'Tindakan berhasil dinonaktifkan.');
    else
      begin
        delete from public.master_tindakan where id = p_id;
        return jsonb_build_object('success', true, 'action', 'hard_delete', 'message', 'Tindakan berhasil dihapus permanen.');
      exception when foreign_key_violation then
        update public.master_tindakan set aktif = false, updated_at = now() where id = p_id;
        return jsonb_build_object('success', true, 'action', 'soft_delete', 'message', 'Tindakan memiliki referensi kasus, status diubah menjadi Nonaktif.');
      end;
    end if;

  else
    return jsonb_build_object('success', false, 'message', 'Kategori master tidak dikenali.');
  end if;
end;
$$;

grant execute on function public.siirs_delete_master_data(text, uuid, boolean) to anon, authenticated, service_role;
comment on function public.siirs_delete_master_data is 'RPC penghapusan master data terpadu (soft delete / hard delete aman).';
