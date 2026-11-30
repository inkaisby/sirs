-- ==============================================================================
-- Migrasi: Seed 42 Tempat Tidur Riil Ruang Dahlia (Lantai 6)
-- RSUD Dr. M. Soewandhie Surabaya
-- ==============================================================================

-- 1. Bersihkan data dummy bangsal Dahlia jika ada
delete from public.siirs_beds
where lower(ward_id) = 'dahlia';

-- 2. Masukkan 42 Tempat Tidur Riil Ruang Dahlia
-- Kamar 601 A s/d 608 B (KLS 1 DWS)
-- Kamar 609 A s/d 611 B (KLS 1 ANAK)
-- Kamar 612 A s/d 620 B (KLS 1 DWS)
-- Kamar 621 & 622 (VVIP)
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
  admission_date,
  updated_by
)
values
  -- Kamar 601 - 608: KLS 1 DWS
  ('dahlia', 'Ruang Dahlia', 'KLS 1 DWS', '601 A', 'occupied', '01-24-89', 'Ny. Siti Aminah', 'P', 'Dyspepsia Syndrome + HT Gr. II', now() - interval '4 days', 'system'),
  ('dahlia', 'Ruang Dahlia', 'KLS 1 DWS', '601 B', 'occupied', '02-18-45', 'Tn. Bambang Sutrisno', 'L', 'DM Tipe 2 + Ulkus Pedis Dextra', now() - interval '5 days', 'system'),
  ('dahlia', 'Ruang Dahlia', 'KLS 1 DWS', '602 A', 'occupied', '01-92-33', 'Ny. Sri Wahyuni', 'P', 'Pneumonia Komuniti + PPOK Eksaserbasi', now() - interval '3 days', 'system'),
  ('dahlia', 'Ruang Dahlia', 'KLS 1 DWS', '602 B', 'occupied', '03-55-71', 'Tn. M. Sholeh', 'L', 'Post Laparatomi Appendisitis Perforasi', now() - interval '3 days', 'system'),
  ('dahlia', 'Ruang Dahlia', 'KLS 1 DWS', '603 A', 'occupied', '02-88-14', 'Ny. Kartini', 'P', 'CVA Infark Trombotik + Afasia Motorik', now() - interval '4 days', 'system'),
  ('dahlia', 'Ruang Dahlia', 'KLS 1 DWS', '603 B', 'occupied', '04-12-67', 'Tn. Agus Prasetyo', 'L', 'Gagal Jantung Kongestif (CHF NYHA III)', now() - interval '2 days', 'system'),
  ('dahlia', 'Ruang Dahlia', 'KLS 1 DWS', '604 A', 'occupied', '01-77-90', 'Ny. Indah Lestari', 'P', 'Demam Berdarah Dengue (DBD Gr. II)', now() - interval '2 days', 'system'),
  ('dahlia', 'Ruang Dahlia', 'KLS 1 DWS', '604 B', 'cleaning', '02-39-81', 'Ny. Endang Susilowati', 'P', 'Gastritis Erosif Kronik (Rencana PP)', now() - interval '3 days', 'system'),
  ('dahlia', 'Ruang Dahlia', 'KLS 1 DWS', '605 A', 'occupied', '03-44-25', 'Tn. Eko Wahyudi', 'L', 'CKD Stage V on HD Reguler + Anemia', now() - interval '4 days', 'system'),
  ('dahlia', 'Ruang Dahlia', 'KLS 1 DWS', '605 B', 'available', null, null, null, null, null, 'system'),
  ('dahlia', 'Ruang Dahlia', 'KLS 1 DWS', '606 A', 'occupied', '01-65-42', 'Tn. Achmad Rizal', 'L', 'Fraktur Cruris Dextra Post Gips', now() - interval '2 days', 'system'),
  ('dahlia', 'Ruang Dahlia', 'KLS 1 DWS', '606 B', 'occupied', '04-80-19', 'Ny. Suparni', 'P', 'Vertigo Perifer Akut + HT Emergensi', now() - interval '1 days', 'system'),
  ('dahlia', 'Ruang Dahlia', 'KLS 1 DWS', '607 A', 'reserved', '05-11-82', 'Tn. Hendra Wijaya', 'L', 'Obs Penurunan Kesadaran susp Ensefalopati', now(), 'system'),
  ('dahlia', 'Ruang Dahlia', 'KLS 1 DWS', '607 B', 'available', null, null, null, null, null, 'system'),
  ('dahlia', 'Ruang Dahlia', 'KLS 1 DWS', '608 A', 'occupied', '02-73-58', 'Tn. Joko Widodo', 'L', 'BPH Retensi Urin Post Kateter', now() - interval '2 days', 'system'),
  ('dahlia', 'Ruang Dahlia', 'KLS 1 DWS', '608 B', 'cleaning', '03-91-24', 'Ny. Mariani', 'P', 'Kista Ovarium Terpuntir Post Laparoskopi', now() - interval '3 days', 'system'),

  -- Kamar 609 - 611: KLS 1 ANAK
  ('dahlia', 'Ruang Dahlia', 'KLS 1 ANAK', '609 A', 'occupied', '05-39-16', 'An. Alkhalifi', 'L', 'Anemia Gravis susp Thalasemia', now() - interval '2 days', 'system'),
  ('dahlia', 'Ruang Dahlia', 'KLS 1 ANAK', '609 B', 'occupied', '05-55-12', 'An. Bilqis Humaira', 'P', 'Bronkopneumonia + Febris Konvulsi', now() - interval '3 days', 'system'),
  ('dahlia', 'Ruang Dahlia', 'KLS 1 ANAK', '610 A', 'reserved', '05-62-34', 'An. Kenzo Alfarizqi', 'L', 'DHF Grade II + Trombositopenia', now(), 'system'),
  ('dahlia', 'Ruang Dahlia', 'KLS 1 ANAK', '610 B', 'available', null, null, null, null, null, 'system'),
  ('dahlia', 'Ruang Dahlia', 'KLS 1 ANAK', '611 A', 'occupied', '05-71-89', 'An. Rayyan Arkan', 'L', 'GEA Dehidrasi Sedang + Ketosis', now() - interval '1 days', 'system'),
  ('dahlia', 'Ruang Dahlia', 'KLS 1 ANAK', '611 B', 'available', null, null, null, null, null, 'system'),

  -- Kamar 612 - 620: KLS 1 DWS
  ('dahlia', 'Ruang Dahlia', 'KLS 1 DWS', '612 A', 'occupied', '01-84-63', 'Tn. Sugeng Riyadi', 'L', 'Kolesistitis Akut Kalkulosa', now() - interval '2 days', 'system'),
  ('dahlia', 'Ruang Dahlia', 'KLS 1 DWS', '612 B', 'occupied', '04-26-95', 'Ny. Wulandari', 'P', 'GEA Akut Dehidrasi Sedang', now() - interval '1 days', 'system'),
  ('dahlia', 'Ruang Dahlia', 'KLS 1 DWS', '613 A', 'occupied', '02-50-37', 'Tn. Hendra Gunawan', 'L', 'Hepatitis Akut + Ikterus Obstruktif', now() - interval '4 days', 'system'),
  ('dahlia', 'Ruang Dahlia', 'KLS 1 DWS', '613 B', 'reserved', '05-23-40', 'Ny. Kusmawati', 'P', 'Hematemesis Melena ec Sirosis Hepatis', now(), 'system'),
  ('dahlia', 'Ruang Dahlia', 'KLS 1 DWS', '614 A', 'occupied', '01-33-72', 'Tn. Dedy Mulyadi', 'L', 'Hernia Inguinalis Lateralis Reponibilis', now() - interval '2 days', 'system'),
  ('dahlia', 'Ruang Dahlia', 'KLS 1 DWS', '614 B', 'available', null, null, null, null, null, 'system'),
  ('dahlia', 'Ruang Dahlia', 'KLS 1 DWS', '615 A', 'occupied', '02-99-41', 'Ny. Ratna Sari', 'P', 'Urolitiasis Bilateral Post ESWL', now() - interval '3 days', 'system'),
  ('dahlia', 'Ruang Dahlia', 'KLS 1 DWS', '615 B', 'cleaning', '04-18-29', 'Tn. Taufik Hidayat', 'L', 'Post Appendektomi H-3 (Rencana PP)', now() - interval '3 days', 'system'),
  ('dahlia', 'Ruang Dahlia', 'KLS 1 DWS', '616 A', 'occupied', '03-77-50', 'Tn. Slamet Raharjo', 'L', 'Penyakit Paru Obstruktif Kronik (PPOK)', now() - interval '2 days', 'system'),
  ('dahlia', 'Ruang Dahlia', 'KLS 1 DWS', '616 B', 'available', null, null, null, null, null, 'system'),
  ('dahlia', 'Ruang Dahlia', 'KLS 1 DWS', '617 A', 'occupied', '01-44-18', 'Ny. Nurul Hidayati', 'P', 'Tifoid Fever + Ensefalopati Ringan', now() - interval '3 days', 'system'),
  ('dahlia', 'Ruang Dahlia', 'KLS 1 DWS', '617 B', 'available', null, null, null, null, null, 'system'),
  ('dahlia', 'Ruang Dahlia', 'KLS 1 DWS', '618 A', 'occupied', '02-66-83', 'Tn. Anwar Sadat', 'L', 'Ileus Obstruktif Parsial ec Adhesi', now() - interval '2 days', 'system'),
  ('dahlia', 'Ruang Dahlia', 'KLS 1 DWS', '618 B', 'reserved', '05-47-92', 'Tn. Rudi Hartono', 'L', 'STEMI Inferior Post Trombolisis', now(), 'system'),
  ('dahlia', 'Ruang Dahlia', 'KLS 1 DWS', '619 A', 'occupied', '04-33-21', 'Ny. Siti Fatimah', 'P', 'KAD Resolusi + DM Tipe 2 Baru', now() - interval '4 days', 'system'),
  ('dahlia', 'Ruang Dahlia', 'KLS 1 DWS', '619 B', 'available', null, null, null, null, null, 'system'),
  ('dahlia', 'Ruang Dahlia', 'KLS 1 DWS', '620 A', 'occupied', '03-12-99', 'Tn. Haryono', 'L', 'Abses Mandibula Post Drainase', now() - interval '3 days', 'system'),
  ('dahlia', 'Ruang Dahlia', 'KLS 1 DWS', '620 B', 'available', null, null, null, null, null, 'system'),

  -- Kamar 621 - 622: VVIP
  ('dahlia', 'Ruang Dahlia', 'VVIP', '621', 'occupied', '01-11-22', 'Tn. H. Bambang Irawan', 'L', 'Post PCI 1 DES LAD + Post Observasi', now() - interval '2 days', 'system'),
  ('dahlia', 'Ruang Dahlia', 'VVIP', '622', 'available', null, null, null, null, null, 'system')
on conflict (ward_id, bed_number) do update
set
  ward_name = excluded.ward_name,
  class_type = excluded.class_type,
  status = excluded.status,
  patient_mrn = excluded.patient_mrn,
  patient_name = excluded.patient_name,
  patient_gender = excluded.patient_gender,
  diagnosis = excluded.diagnosis,
  admission_date = excluded.admission_date,
  updated_by = excluded.updated_by,
  updated_at = now();
