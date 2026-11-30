-- ==============================================================================
-- Migrasi: Tabel & RPC Buku Telepon Ekstensi Internal Rumah Sakit
-- RSUD Dr. M. Soewandhie Surabaya
-- Tabel: public.hospital_phonebook
-- ==============================================================================

create table if not exists public.hospital_phonebook (
  id text primary key,
  unit_name text not null,
  category text not null default 'Rawat Inap',
  extension text not null,
  direct_phone text default '',
  contact_person text default '',
  notes text default '',
  sort_order integer default 0,
  is_active boolean default true,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- Index pencarian cepat
create index if not exists idx_hospital_phonebook_cat on public.hospital_phonebook (category);
create index if not exists idx_hospital_phonebook_ext on public.hospital_phonebook (extension);

-- Aktifkan RLS
alter table public.hospital_phonebook enable row level security;

-- Kebijakan RLS: Izinkan baca untuk semua (anon & authenticated)
create policy "Allow read hospital_phonebook to all"
  on public.hospital_phonebook for select
  using (true);

-- Kebijakan RLS: Izinkan simpan / update / hapus
create policy "Allow all operations hospital_phonebook to anon and authenticated"
  on public.hospital_phonebook for all
  using (true)
  with check (true);

-- Seed Data Awal Nomor Telepon Internal RSUD Dr. M. Soewandhie
insert into public.hospital_phonebook (id, unit_name, category, extension, direct_phone, contact_person, notes, sort_order)
values
  -- Gawat Darurat & Kritis
  ('tel-igd-triase', 'IGD Triase & Resusitasi', 'Gawat Darurat', '118', '031-3717141 ext 118', 'Dokter Jaga IGD / Perawat Primer', 'Layanan 24 Jam gawat darurat bedah & non-bedah', 1),
  ('tel-igd-observasi', 'IGD Tindakan & Observasi', 'Gawat Darurat', '119', '031-3717141 ext 119', 'Perawat Jaga Observasi', 'Area transit observasi pasien IGD', 2),
  ('tel-igd-ponek', 'IGD PONEK (Kebidanan Darurat)', 'Gawat Darurat', '112', '031-3717141 ext 112', 'Bidan Jaga PONEK', 'Kegawatdaruratan maternal dan neonatal', 3),
  ('tel-icu', 'ICU / ICCU (Intensif)', 'Pelayanan Intensif', '201', '031-3717141 ext 201', 'Perawat Primer ICU', 'Lantai 2 Gedung Bedah Sentral', 4),
  ('tel-hcu', 'HCU (High Care Unit)', 'Pelayanan Intensif', '202', '031-3717141 ext 202', 'Perawat Primer HCU', 'Perawatan semi-intensif', 5),
  ('tel-nicu', 'NICU / PICU (Neonatal & Anak)', 'Pelayanan Intensif', '203', '031-3717141 ext 203', 'Perawat Primer NICU', 'Perawatan intensif bayi & anak', 6),
  ('tel-ok-sentral', 'Kamar Operasi (OK Sentral)', 'Pelayanan Intensif', '204', '031-3717141 ext 204', 'Koordinator Kamar Bedah', 'Jadwal dan konfirmasi operasi cito/elektif', 7),
  ('tel-cathlab', 'Cath Lab (Kateterisasi Jantung)', 'Pelayanan Intensif', '205', '031-3717141 ext 205', 'Tim Angiografi / Cathlab', 'Tindakan intervensi koroner & vaskular', 8),
  ('tel-vk', 'Kamar Bersalin (VK)', 'Pelayanan Intensif', '206', '031-3717141 ext 206', 'Bidan Koordinator', 'Persalinan fisiologis dan patologis', 9),

  -- Rawat Inap
  ('tel-dahlia', 'Ruang Dahlia (Lantai 6)', 'Rawat Inap', '601', '031-3717141 ext 601', 'Nurse Station Dahlia (PJ Shift)', 'Bed KLS 1 Dewasa, KLS 1 Anak, VVIP', 10),
  ('tel-dahlia-depo', 'Depo Farmasi Dahlia (Lt 6)', 'Rawat Inap', '602', '031-3717141 ext 602', 'Asisten Apoteker Depo Dahlia', 'Pelayanan obat & retur ruangan Dahlia', 11),
  ('tel-teratai', 'Ruang Teratai (Lantai 5)', 'Rawat Inap', '501', '031-3717141 ext 501', 'Nurse Station Teratai (PJ Shift)', 'Bed Kelas 2 dan Kelas 3', 12),
  ('tel-melati', 'Ruang Melati (Lantai 4)', 'Rawat Inap', '401', '031-3717141 ext 401', 'Nurse Station Melati', 'Bed Penyakit Dalam & Bedah', 13),
  ('tel-bougenville', 'Ruang Bougenville (Lantai 3)', 'Rawat Inap', '301', '031-3717141 ext 301', 'Nurse Station Bougenville', 'Bed Perawatan Umum Dewasa', 14),
  ('tel-kenanga', 'Ruang Kenanga / Anak', 'Rawat Inap', '305', '031-3717141 ext 305', 'Nurse Station Anak', 'Perawatan pediatrik dan neonatus', 15),
  ('tel-mawar', 'Ruang Mawar / VIP', 'Rawat Inap', '701', '031-3717141 ext 701', 'Nurse Station VIP', 'Paviliun VIP / VVIP Eksekutif', 16),
  ('tel-isolasi', 'Ruang Isolasi / Pinere', 'Rawat Inap', '108', '031-3717141 ext 108', 'Nurse Station Isolasi', 'Tekanan negatif infeksius khusus', 17),

  -- Penunjang Medis & Diagnostik
  ('tel-lab-pk', 'Laboratorium Patologi Klinik', 'Penunjang Medis', '130', '031-3717141 ext 130', 'Petugas Analis Laboratorium', 'Pemeriksaan darah lengkap, BGA, kimia klinik 24 jam', 18),
  ('tel-bdrs', 'Bank Darah Rumah Sakit (BDRS)', 'Penunjang Medis', '132', '031-3717141 ext 132', 'Petugas BDRS', 'Permintaan darah PRC, WB, TC, FFP', 19),
  ('tel-radiologi', 'Radiologi & CT-Scan', 'Penunjang Medis', '140', '031-3717141 ext 140', 'Radiografer Jaga', 'X-Ray Cito, USG, CT-Scan 128 Slices', 20),
  ('tel-farmasi-igd', 'Farmasi IGD 24 Jam', 'Penunjang Medis', '150', '031-3717141 ext 150', 'Apoteker Jaga IGD', 'Dispensing obat gawat darurat & rawat inap cito', 21),
  ('tel-farmasi-sentral', 'Farmasi Sentral & Gudang', 'Penunjang Medis', '152', '031-3717141 ext 152', 'Gudang Farmasi RS', 'Penyediaan alkes & obat besar', 22),
  ('tel-hd', 'Hemodialisa (Cuci Darah)', 'Penunjang Medis', '210', '031-3717141 ext 210', 'Perawat Penanggung Jawab HD', 'Jadwal rutin & cito HD', 23),
  ('tel-rehab-medik', 'Rehabilitasi Medik / Fisioterapi', 'Penunjang Medis', '220', '031-3717141 ext 220', 'Fisioterapis', 'Layanan rawat jalan & visite rawat inap', 24),
  ('tel-gizi', 'Instalasi Gizi & Dietetika', 'Penunjang Medis', '160', '031-3717141 ext 160', 'Ahli Gizi Ruangan', 'Konsultasi diet pasien & pemesanan makan pasien', 25),
  ('tel-rekam-medis', 'Instalasi Rekam Medis (RM)', 'Penunjang Medis', '170', '031-3717141 ext 170', 'Petugas Filling & Distribusi RM', 'Permintaan berkas rekam medis manual', 26),
  ('tel-cssd', 'CSSD / Sterilisasi Alat', 'Penunjang Medis', '180', '031-3717141 ext 180', 'Petugas Sterilisasi CSSD', 'Penerimaan & distribusi set instrumen steril', 27),

  -- Administrasi & Manajemen
  ('tel-admisi', 'Admisi Rawat Inap (TPPRI)', 'Administrasi', '101', '031-3717141 ext 101', 'Petugas Pendaftaran Rawat Inap', 'Registrasi pasien masuk, validasi BPJS & kamar', 28),
  ('tel-kasir-ranap', 'Kasir Rawat Inap', 'Administrasi', '102', '031-3717141 ext 102', 'Petugas Kasir Keuangan', 'Pembayaran, rincian biaya & billing kepulangan', 29),
  ('tel-yanmed', 'Pelayanan Medik (Yanmed)', 'Administrasi', '103', '031-3717141 ext 103', 'Staf Sekretariat Yanmed', 'Koordinasi DPJP, komite medik & regulasi rawat inap', 30),
  ('tel-operator', 'Operator / Sentral Telepon RS', 'Administrasi', '100', '031-3717141 ext 0 / 100', 'Operator Sambungan RS', 'Panggilan publik & pengumuman paging code blue', 31),
  ('tel-satpam', 'Keamanan / Satpam Pos Utama', 'Administrasi', '110', '031-3717141 ext 110', 'Komandan Regu Security', 'Pengamanan lingkungan, parkir & penertiban jam kunjung', 32),
  ('tel-ambulans', 'Ambulans 118 & Transport Medis', 'Administrasi', '115', '031-3717141 ext 115', 'Driver Jaga Ambulans', 'Rujukan pasien antar-RS & penjemputan', 33),
  ('tel-ipsrs', 'IPSRS (Teknisi Medis & Kelistrikan)', 'Administrasi', '190', '031-3717141 ext 190', 'Teknisi Jaga Listrik / AC / Oksigen', 'Perbaikan kelistrikan, sentral oksigen, AC & bed elektrik', 34)
on conflict (id) do update set
  unit_name = excluded.unit_name,
  category = excluded.category,
  extension = excluded.extension,
  direct_phone = excluded.direct_phone,
  contact_person = excluded.contact_person,
  notes = excluded.notes,
  sort_order = excluded.sort_order,
  updated_at = now();
