-- Migration: Add siirs_upsert_master_doctor RPC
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
