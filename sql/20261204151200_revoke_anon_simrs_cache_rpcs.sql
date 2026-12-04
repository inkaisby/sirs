-- ==============================================================================
-- Migration: Revoke Default Supabase `anon` Execute Privilege on SIMRS Cache RPCs
-- RSUD Dr. M. Soewandhie Surabaya
--
-- Supabase memiliki ALTER DEFAULT PRIVILEGES yang otomatis memberi GRANT EXECUTE
-- ke role `anon` untuk setiap function baru di schema `public`, sehingga
-- `REVOKE ... FROM public` saja tidak mencabut hak `anon`. Migrasi ini mencabut
-- hak `anon` secara eksplisit pada seluruh RPC cache SIMRS & monitoring kapasitas.
-- ==============================================================================

revoke all on function public.siirs_upsert_simrs_patient_cache(text, jsonb, jsonb, text, text) from anon, public;
revoke all on function public.siirs_upsert_simrs_visit_detail_cache(text, text, text, jsonb, text, text, text, text, text) from anon, public;
revoke all on function public.siirs_get_simrs_patient_cache(text) from anon, public;
revoke all on function public.siirs_search_simrs_patient_cache(text, integer) from anon, public;
revoke all on function public.siirs_get_simrs_visit_detail_cache(text, text) from anon, public;
revoke all on function public.siirs_get_storage_capacity_report() from anon, public;
revoke all on function public.siirs_prune_simrs_cache(integer, boolean) from anon, public;

grant execute on function public.siirs_upsert_simrs_patient_cache(text, jsonb, jsonb, text, text) to authenticated, service_role;
grant execute on function public.siirs_upsert_simrs_visit_detail_cache(text, text, text, jsonb, text, text, text, text, text) to authenticated, service_role;
grant execute on function public.siirs_get_simrs_patient_cache(text) to authenticated, service_role;
grant execute on function public.siirs_search_simrs_patient_cache(text, integer) to authenticated, service_role;
grant execute on function public.siirs_get_simrs_visit_detail_cache(text, text) to authenticated, service_role;
grant execute on function public.siirs_get_storage_capacity_report() to authenticated, service_role;
grant execute on function public.siirs_prune_simrs_cache(integer, boolean) to authenticated, service_role;
