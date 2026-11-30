-- ==============================================================================
-- Migration: Drop Insecure Permissive Policies on Pasien & Tindakan
-- RSUD Dr. M. Soewandhie Surabaya
-- Fixes: Unauthorized anonymous SELECT, INSERT, UPDATE, DELETE on medical data
-- ==============================================================================

-- 1. Cabut policy permisif publik pada tabel pasien
drop policy if exists "Enable read access for anon" on public.pasien;
drop policy if exists "Allow public insert" on public.pasien;

-- 2. Cabut policy permisif publik pada tabel tindakan
drop policy if exists "Allow read" on public.tindakan;
drop policy if exists "Allow insert" on public.tindakan;
drop policy if exists "Allow update" on public.tindakan;
drop policy if exists "Allow delete" on public.tindakan;

-- 3. Hapus fungsi debug sementara
drop function if exists public.debug_get_policies();
