/**
 * Modul Buku Telepon Ekstensi & Unit Internal RSUD Dr. M. Soewandhie Surabaya
 * Terhubung dengan Database Supabase (tabel public.hospital_phonebook) dan Sinkronisasi Lokal
 * Mendukung fitur:
 * 1. Menampilkan daftar kontak internal RS
 * 2. Edit Inline langsung di dalam tabel modal (Unit, Kategori, Ekstensi, No. HP, Catatan)
 * 3. Filter pencarian cepat & filter kategori unit
 * 4. Tambah dan Hapus kontak dengan autosave
 * 5. Fitur satu klik untuk menyalin nomor ekstensi
 */

import { getSupabase, getConnectionState } from '../../supabaseClient.js';
import { showToast } from '../../ui/toast.js';
import { annotateActiveModalTitle, clearModalAnnotations } from '../../ui/visualEffects.js';

const PHONEBOOK_MODAL_ID = 'siirs-hospital-phonebook-modal';
const STORAGE_KEY = 'siirs_hospital_phonebook_v1';

export const PHONEBOOK_CATEGORIES = [
  'Gawat Darurat',
  'Pelayanan Intensif',
  'Rawat Inap',
  'Penunjang Medis',
  'Administrasi'
];

/**
 * Data awal (Seed) Buku Telepon RSUD Dr. M. Soewandhie Surabaya
 */
export const INITIAL_PHONEBOOK_DATA = [
  // Gawat Darurat & Kritis
  { id: 'tel-igd-triase', unit_name: 'IGD Triase & Resusitasi', category: 'Gawat Darurat', extension: '118', direct_phone: '031-3717141 ext 118', contact_person: 'Dokter Jaga IGD / Perawat Primer', notes: 'Layanan 24 Jam gawat darurat bedah & non-bedah', sort_order: 1 },
  { id: 'tel-igd-observasi', unit_name: 'IGD Tindakan & Observasi', category: 'Gawat Darurat', extension: '119', direct_phone: '031-3717141 ext 119', contact_person: 'Perawat Jaga Observasi', notes: 'Area transit observasi pasien IGD', sort_order: 2 },
  { id: 'tel-igd-ponek', unit_name: 'IGD PONEK (Kebidanan Darurat)', category: 'Gawat Darurat', extension: '112', direct_phone: '031-3717141 ext 112', contact_person: 'Bidan Jaga PONEK', notes: 'Kegawatdaruratan maternal dan neonatal', sort_order: 3 },
  { id: 'tel-icu', unit_name: 'ICU / ICCU (Intensif)', category: 'Pelayanan Intensif', extension: '201', direct_phone: '031-3717141 ext 201', contact_person: 'Perawat Primer ICU', notes: 'Lantai 2 Gedung Bedah Sentral', sort_order: 4 },
  { id: 'tel-hcu', unit_name: 'HCU (High Care Unit)', category: 'Pelayanan Intensif', extension: '202', direct_phone: '031-3717141 ext 202', contact_person: 'Perawat Primer HCU', notes: 'Perawatan semi-intensif', sort_order: 5 },
  { id: 'tel-nicu', unit_name: 'NICU / PICU (Neonatal & Anak)', category: 'Pelayanan Intensif', extension: '203', direct_phone: '031-3717141 ext 203', contact_person: 'Perawat Primer NICU', notes: 'Perawatan intensif bayi & anak', sort_order: 6 },
  { id: 'tel-ok-sentral', unit_name: 'Kamar Operasi (OK Sentral)', category: 'Pelayanan Intensif', extension: '204', direct_phone: '031-3717141 ext 204', contact_person: 'Koordinator Kamar Bedah', notes: 'Jadwal dan konfirmasi operasi cito/elektif', sort_order: 7 },
  { id: 'tel-cathlab', unit_name: 'Cath Lab (Kateterisasi Jantung)', category: 'Pelayanan Intensif', extension: '205', direct_phone: '031-3717141 ext 205', contact_person: 'Tim Angiografi / Cathlab', notes: 'Tindakan intervensi koroner & vaskular', sort_order: 8 },
  { id: 'tel-vk', unit_name: 'Kamar Bersalin (VK)', category: 'Pelayanan Intensif', extension: '206', direct_phone: '031-3717141 ext 206', contact_person: 'Bidan Koordinator', notes: 'Persalinan fisiologis dan patologis', sort_order: 9 },

  // Rawat Inap
  { id: 'tel-dahlia', unit_name: 'Ruang Dahlia (Lantai 6)', category: 'Rawat Inap', extension: '601', direct_phone: '031-3717141 ext 601', contact_person: 'Nurse Station Dahlia (PJ Shift)', notes: 'Bed KLS 1 Dewasa, KLS 1 Anak, VVIP', sort_order: 10 },
  { id: 'tel-dahlia-depo', unit_name: 'Depo Farmasi Dahlia (Lt 6)', category: 'Rawat Inap', extension: '602', direct_phone: '031-3717141 ext 602', contact_person: 'Asisten Apoteker Depo Dahlia', notes: 'Pelayanan obat & retur ruangan Dahlia', sort_order: 11 },
  { id: 'tel-teratai', unit_name: 'Ruang Teratai (Lantai 5)', category: 'Rawat Inap', extension: '501', direct_phone: '031-3717141 ext 501', contact_person: 'Nurse Station Teratai (PJ Shift)', notes: 'Bed Kelas 2 dan Kelas 3', sort_order: 12 },
  { id: 'tel-melati', unit_name: 'Ruang Melati (Lantai 4)', category: 'Rawat Inap', extension: '401', direct_phone: '031-3717141 ext 401', contact_person: 'Nurse Station Melati', notes: 'Bed Penyakit Dalam & Bedah', sort_order: 13 },
  { id: 'tel-bougenville', unit_name: 'Ruang Bougenville (Lantai 3)', category: 'Rawat Inap', extension: '301', direct_phone: '031-3717141 ext 301', contact_person: 'Nurse Station Bougenville', notes: 'Bed Perawatan Umum Dewasa', sort_order: 14 },
  { id: 'tel-kenanga', unit_name: 'Ruang Kenanga / Anak', category: 'Rawat Inap', extension: '305', direct_phone: '031-3717141 ext 305', contact_person: 'Nurse Station Anak', notes: 'Perawatan pediatrik dan neonatus', sort_order: 15 },
  { id: 'tel-mawar', unit_name: 'Ruang Mawar / VIP', category: 'Rawat Inap', extension: '701', direct_phone: '031-3717141 ext 701', contact_person: 'Nurse Station VIP', notes: 'Paviliun VIP / VVIP Eksekutif', sort_order: 16 },
  { id: 'tel-isolasi', unit_name: 'Ruang Isolasi / Pinere', category: 'Rawat Inap', extension: '108', direct_phone: '031-3717141 ext 108', contact_person: 'Nurse Station Isolasi', notes: 'Tekanan negatif infeksius khusus', sort_order: 17 },

  // Penunjang Medis & Diagnostik
  { id: 'tel-lab-pk', unit_name: 'Laboratorium Patologi Klinik', category: 'Penunjang Medis', extension: '130', direct_phone: '031-3717141 ext 130', contact_person: 'Petugas Analis Laboratorium', notes: 'Pemeriksaan darah lengkap, BGA, kimia klinik 24 jam', sort_order: 18 },
  { id: 'tel-bdrs', unit_name: 'Bank Darah Rumah Sakit (BDRS)', category: 'Penunjang Medis', extension: '132', direct_phone: '031-3717141 ext 132', contact_person: 'Petugas BDRS', notes: 'Permintaan darah PRC, WB, TC, FFP', sort_order: 19 },
  { id: 'tel-radiologi', unit_name: 'Radiologi & CT-Scan', category: 'Penunjang Medis', extension: '140', direct_phone: '031-3717141 ext 140', contact_person: 'Radiografer Jaga', notes: 'X-Ray Cito, USG, CT-Scan 128 Slices', sort_order: 20 },
  { id: 'tel-farmasi-igd', unit_name: 'Farmasi IGD 24 Jam', category: 'Penunjang Medis', extension: '150', direct_phone: '031-3717141 ext 150', contact_person: 'Apoteker Jaga IGD', notes: 'Dispensing obat gawat darurat & rawat inap cito', sort_order: 21 },
  { id: 'tel-farmasi-sentral', unit_name: 'Farmasi Sentral & Gudang', category: 'Penunjang Medis', extension: '152', direct_phone: '031-3717141 ext 152', contact_person: 'Gudang Farmasi RS', notes: 'Penyediaan alkes & obat besar', sort_order: 22 },
  { id: 'tel-hd', unit_name: 'Hemodialisa (Cuci Darah)', category: 'Penunjang Medis', extension: '210', direct_phone: '031-3717141 ext 210', contact_person: 'Perawat Penanggung Jawab HD', notes: 'Jadwal rutin & cito HD', sort_order: 23 },
  { id: 'tel-rehab-medik', unit_name: 'Rehabilitasi Medik / Fisioterapi', category: 'Penunjang Medis', extension: '220', direct_phone: '031-3717141 ext 220', contact_person: 'Fisioterapis', notes: 'Layanan rawat jalan & visite rawat inap', sort_order: 24 },
  { id: 'tel-gizi', unit_name: 'Instalasi Gizi & Dietetika', category: 'Penunjang Medis', extension: '160', direct_phone: '031-3717141 ext 160', contact_person: 'Ahli Gizi Ruangan', notes: 'Konsultasi diet pasien & pemesanan makan pasien', sort_order: 25 },
  { id: 'tel-rekam-medis', unit_name: 'Instalasi Rekam Medis (RM)', category: 'Penunjang Medis', extension: '170', direct_phone: '031-3717141 ext 170', contact_person: 'Petugas Filling & Distribusi RM', notes: 'Permintaan berkas rekam medis manual', sort_order: 26 },
  { id: 'tel-cssd', unit_name: 'CSSD / Sterilisasi Alat', category: 'Penunjang Medis', extension: '180', direct_phone: '031-3717141 ext 180', contact_person: 'Petugas Sterilisasi CSSD', notes: 'Penerimaan & distribusi set instrumen steril', sort_order: 27 },

  // Administrasi & Manajemen
  { id: 'tel-admisi', unit_name: 'Admisi Rawat Inap (TPPRI)', category: 'Administrasi', extension: '101', direct_phone: '031-3717141 ext 101', contact_person: 'Petugas Pendaftaran Rawat Inap', notes: 'Registrasi pasien masuk, validasi BPJS & kamar', sort_order: 28 },
  { id: 'tel-kasir-ranap', unit_name: 'Kasir Rawat Inap', category: 'Administrasi', extension: '102', direct_phone: '031-3717141 ext 102', contact_person: 'Petugas Kasir Keuangan', notes: 'Pembayaran, rincian biaya & billing kepulangan', sort_order: 29 },
  { id: 'tel-yanmed', unit_name: 'Pelayanan Medik (Yanmed)', category: 'Administrasi', extension: '103', direct_phone: '031-3717141 ext 103', contact_person: 'Staf Sekretariat Yanmed', notes: 'Koordinasi DPJP, komite medik & regulasi rawat inap', sort_order: 30 },
  { id: 'tel-operator', unit_name: 'Operator / Sentral Telepon RS', category: 'Administrasi', extension: '100', direct_phone: '031-3717141 ext 0 / 100', contact_person: 'Operator Sambungan RS', notes: 'Panggilan publik & pengumuman paging code blue', sort_order: 31 },
  { id: 'tel-satpam', unit_name: 'Keamanan / Satpam Pos Utama', category: 'Administrasi', extension: '110', direct_phone: '031-3717141 ext 110', contact_person: 'Komandan Regu Security', notes: 'Pengamanan lingkungan, parkir & penertiban jam kunjung', sort_order: 32 },
  { id: 'tel-ambulans', unit_name: 'Ambulans 118 & Transport Medis', category: 'Administrasi', extension: '115', direct_phone: '031-3717141 ext 115', contact_person: 'Driver Jaga Ambulans', notes: 'Rujukan pasien antar-RS & penjemputan', sort_order: 33 },
  { id: 'tel-ipsrs', unit_name: 'IPSRS (Teknisi Medis & Kelistrikan)', category: 'Administrasi', extension: '190', direct_phone: '031-3717141 ext 190', contact_person: 'Teknisi Jaga Listrik / AC / Oksigen', notes: 'Perbaikan kelistrikan, sentral oksigen, AC & bed elektrik', sort_order: 34 }
];

let phonebookCache = [];
let isPhonebookLoaded = false;
let activePhoneSearchQuery = '';
let activePhoneCategoryFilter = 'ALL';
let isDbConnected = false;

/**
 * Muat data buku telepon dari Supabase atau fallback ke Local Storage
 */
export async function getPhonebookData(forceRefresh = false) {
  if (isPhonebookLoaded && !forceRefresh && phonebookCache.length > 0) {
    return phonebookCache;
  }

  const client = getSupabase();
  const conn = getConnectionState();
  let loadedFromDb = false;

  if (client && conn.isConnected) {
    try {
      const { data, error } = await client
        .from('hospital_phonebook')
        .select('*')
        .order('sort_order', { ascending: true });

      if (!error && Array.isArray(data) && data.length > 0) {
        phonebookCache = data;
        loadedFromDb = true;
        isDbConnected = true;
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
        } catch (e) {
          // Abaikan jika quota penyimpanan penuh
        }
      }
    } catch (e) {
      console.warn('Gagal memuat buku telepon dari Supabase, beralih ke cache lokal:', e);
    }
  }

  if (!loadedFromDb) {
    isDbConnected = false;
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          phonebookCache = parsed;
        } else {
          phonebookCache = [...INITIAL_PHONEBOOK_DATA];
          localStorage.setItem(STORAGE_KEY, JSON.stringify(phonebookCache));
        }
      } else {
        phonebookCache = [...INITIAL_PHONEBOOK_DATA];
        localStorage.setItem(STORAGE_KEY, JSON.stringify(phonebookCache));
      }
    } catch (e) {
      phonebookCache = [...INITIAL_PHONEBOOK_DATA];
    }
  }

  isPhonebookLoaded = true;
  return phonebookCache;
}

/**
 * Simpan / perbarui satu kontak ke database dan cache lokal
 */
export async function savePhonebookEntry(entry) {
  if (!entry || !entry.id) return false;

  // 1. Simpan ke cache lokal
  const idx = phonebookCache.findIndex(item => item.id === entry.id);
  if (idx !== -1) {
    phonebookCache[idx] = { ...phonebookCache[idx], ...entry, updated_at: new Date().toISOString() };
  } else {
    phonebookCache.unshift({ ...entry, created_at: new Date().toISOString(), updated_at: new Date().toISOString() });
  }

  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(phonebookCache));
  } catch (e) {
    console.warn('Gagal menyimpan buku telepon ke localStorage:', e);
  }

  // 2. Sinkronkan ke Supabase jika terhubung
  const client = getSupabase();
  const conn = getConnectionState();
  if (client && conn.isConnected) {
    try {
      const { error } = await client
        .from('hospital_phonebook')
        .upsert({
          id: entry.id,
          unit_name: entry.unit_name,
          category: entry.category || 'Rawat Inap',
          extension: entry.extension || '',
          direct_phone: entry.direct_phone || '',
          contact_person: entry.contact_person || '',
          notes: entry.notes || '',
          sort_order: Number(entry.sort_order) || 0,
          updated_at: new Date().toISOString()
        });

      if (!error) {
        isDbConnected = true;
        return true;
      } else {
        console.warn('Gagal upsert buku telepon ke Supabase:', error.message);
      }
    } catch (e) {
      console.warn('Koneksi Supabase bermasalah saat simpan telepon:', e);
    }
  }

  return true;
}

/**
 * Hapus satu kontak dari database dan cache lokal
 */
export async function deletePhonebookEntry(id) {
  if (!id) return false;

  phonebookCache = phonebookCache.filter(item => item.id !== id);

  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(phonebookCache));
  } catch (e) {
    console.warn('Gagal menyimpan buku telepon ke localStorage:', e);
  }

  const client = getSupabase();
  const conn = getConnectionState();
  if (client && conn.isConnected) {
    try {
      await client
        .from('hospital_phonebook')
        .delete()
        .eq('id', id);
    } catch (e) {
      console.warn('Gagal menghapus kontak dari Supabase:', e);
    }
  }

  return true;
}

/**
 * Buka Modal Popup Buku Telepon Internal RSUD Dr. M. Soewandhie
 * Dilengkapi kemampuan Edit Inline, Pencarian, Filter Kategori, dan Copy Nomor
 */
export async function openPhonebookModal(canEdit = true) {
  let modal = document.getElementById(PHONEBOOK_MODAL_ID);
  if (!modal) {
    modal = document.createElement('div');
    modal.id = PHONEBOOK_MODAL_ID;
    document.body.appendChild(modal);
  }

  modal.className = 'fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-slate-900/60 backdrop-blur-xs transition-opacity duration-200';
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');

  // Muat data terlebih dahulu
  await getPhonebookData();

  renderPhonebookModalContent(modal, canEdit);
}

/**
 * Tutup Modal Buku Telepon
 */
export function closePhonebookModal() {
  clearModalAnnotations();
  const modal = document.getElementById(PHONEBOOK_MODAL_ID);
  if (modal) {
    modal.innerHTML = '';
    modal.className = 'hidden';
  }
}

/**
 * Render konten lengkap modal buku telepon
 */
function renderPhonebookModalContent(modal, canEdit = true) {
  // Saring data berdasarkan kata kunci pencarian dan filter kategori
  const filteredData = phonebookCache.filter(item => {
    if (activePhoneCategoryFilter !== 'ALL' && item.category !== activePhoneCategoryFilter) {
      return false;
    }
    if (activePhoneSearchQuery) {
      const q = activePhoneSearchQuery.toLowerCase();
      const match = (item.unit_name || '').toLowerCase().includes(q) ||
                    (item.extension || '').toLowerCase().includes(q) ||
                    (item.direct_phone || '').toLowerCase().includes(q) ||
                    (item.contact_person || '').toLowerCase().includes(q) ||
                    (item.notes || '').toLowerCase().includes(q) ||
                    (item.category || '').toLowerCase().includes(q);
      if (!match) return false;
    }
    return true;
  });

  const syncBadgeHtml = isDbConnected
    ? `<span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
         <span class="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span> Database Supabase Aktif
       </span>`
    : `<span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
         <span class="w-1.5 h-1.5 rounded-full bg-amber-500"></span> Mode Penyimpanan Lokal
       </span>`;

  modal.innerHTML = `
    <div class="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-200">
      
      <!-- Header Modal -->
      <div class="px-5 py-4 border-b border-slate-200/90 bg-slate-50 flex items-center justify-between gap-3 shrink-0">
        <div class="flex items-center gap-3">
          <div class="w-10 h-10 rounded-xl bg-sky-600 text-white flex items-center justify-center shadow-xs shrink-0">
            <svg class="w-5 h-5" fill="none" stroke="currentColor" stroke-width="2.2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M3 5a2 2 0 012-2h3.28a1 1 0 01.948.684l1.498 4.493a1 1 0 01-.502 1.21l-2.257 1.13a11.042 11.042 0 005.516 5.516l1.13-2.257a1 1 0 011.21-.502l4.493 1.498a1 1 0 01.684.949V19a2 2 0 01-2 2h-1C9.716 21 3 14.284 3 6V5z"/></svg>
          </div>
          <div>
            <div class="flex items-center gap-2 flex-wrap">
              <h2 class="text-base font-extrabold text-slate-900 leading-tight"><span id="rn-phonebook-title" class="inline-block">Daftar Telepon &amp; Ekstensi Unit RS</span></h2>
              ${syncBadgeHtml}
            </div>
            <p class="text-xs text-slate-500 mt-0.5">RSUD Dr. M. Soewandhie Surabaya • Hubungi ruangan via nomor ekstensi</p>
          </div>
        </div>

        <button type="button" id="btn-close-phonebook-modal" class="p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 transition cursor-pointer" title="Tutup Modal (Esc)">
          <svg class="w-5 h-5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M6 18L18 6M6 6l12 12"/></svg>
        </button>
      </div>

      <!-- Bilah Alat / Filter & Pencarian -->
      <div class="p-3.5 bg-white border-b border-slate-100 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
        <!-- Input Pencarian Cepat -->
        <div class="relative flex-1 min-w-[200px]">
          <svg class="w-4 h-4 text-slate-400 absolute left-3 top-2.5 pointer-events-none" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"/></svg>
          <input type="text" id="phonebook-search-input" value="${activePhoneSearchQuery}" placeholder="Cari unit atau ekstensi..." class="w-full pl-9 pr-3 py-1.5 rounded-xl border border-slate-200 text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-600 font-medium" />
        </div>

        <!-- Filter Kategori Dropdown Ringkas -->
        <select id="phonebook-category-select" class="px-2.5 py-1.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-bold text-slate-700 focus:outline-none focus:ring-2 focus:ring-sky-600 cursor-pointer shrink-0">
          <option value="ALL" ${activePhoneCategoryFilter === 'ALL' ? 'selected' : ''}>Semua Kategori (${phonebookCache.length})</option>
          ${PHONEBOOK_CATEGORIES.map(cat => {
            const count = phonebookCache.filter(item => item.category === cat).length;
            return `<option value="${cat}" ${activePhoneCategoryFilter === cat ? 'selected' : ''}>${cat} (${count})</option>`;
          }).join('')}
        </select>

        <!-- Tombol Tambah Kontak Baru -->
        ${canEdit ? `
          <button type="button" id="btn-add-phone-row" class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-2xs transition cursor-pointer shrink-0">
            <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M12 4v16m8-8H4"/></svg>
            <span>Tambah</span>
          </button>
        ` : ''}
      </div>

      <!-- Tabel Daftar Telepon dengan Edit Inline (Terlihat Penuh) -->
      <div class="flex-1 overflow-y-auto p-3.5 no-scrollbar">
        <div class="border border-slate-200 rounded-xl overflow-hidden shadow-2xs bg-white">
          <table class="w-full text-left border-collapse text-xs table-auto">
            <thead class="sticky top-0 z-10 bg-slate-100 text-slate-700 text-[11px] font-black uppercase tracking-wider border-b border-slate-200">
              <tr>
                <th class="py-2.5 px-3 w-12 text-center">No</th>
                <th class="py-2.5 px-3">Nama Unit / Ruangan</th>
                <th class="py-2.5 px-3 w-36 text-center">No. Ekstensi</th>
                <th class="py-2.5 px-3 w-20 text-center">Aksi</th>
              </tr>
            </thead>
            <tbody id="phonebook-table-tbody" class="divide-y divide-slate-100 font-medium">
              ${renderPhonebookTableRows(filteredData, canEdit)}
            </tbody>
          </table>
        </div>
      </div>

      <!-- Footer Petunjuk & Status -->
      <div class="px-5 py-3 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500 shrink-0">
        <div class="flex items-center gap-2">
          <span class="inline-block w-2 h-2 rounded-full bg-sky-500"></span>
          <span>Klik nomor ekstensi untuk menyalin langsung. ${canEdit ? 'Ketik langsung di dalam tabel untuk mengedit data.' : ''}</span>
        </div>
        <div class="flex items-center gap-2">
          <span class="font-bold text-slate-700">Total ${filteredData.length} kontak ditampilkan</span>
          <button type="button" id="btn-done-phonebook-modal" class="px-4 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-900 text-white font-bold transition text-xs cursor-pointer">
            Tutup
          </button>
        </div>
      </div>

    </div>
  `;

  attachPhonebookModalEvents(modal, canEdit);
}

/**
 * Render baris tabel buku telepon
 */
function renderPhonebookTableRows(items, canEdit = true) {
  if (!items || items.length === 0) {
    return `
      <tr>
        <td colspan="4" class="py-12 text-center text-slate-400">
          <p class="font-bold text-slate-600 text-sm">Tidak Ada Kontak Ditemukan</p>
          <p class="text-xs text-slate-400 mt-1">Sesuaikan kata kunci pencarian atau kategori unit yang dipilih.</p>
        </td>
      </tr>
    `;
  }

  return items.map((item, idx) => {
    const inputClass = canEdit
      ? 'w-full px-2.5 py-1 rounded-lg border border-slate-200 hover:border-slate-300 focus:border-sky-600 focus:bg-sky-50/30 focus:ring-1 focus:ring-sky-600 outline-none text-xs transition font-semibold text-slate-800 bg-transparent'
      : 'w-full px-2.5 py-1 text-xs font-semibold text-slate-800 bg-transparent border-none';

    return `
      <tr data-phone-id="${item.id}" class="hover:bg-slate-50/80 transition-colors group">
        <!-- Nomor Urut -->
        <td class="py-2 px-3 text-center text-slate-400 font-bold text-[11px]">
          ${idx + 1}
        </td>

        <!-- Nama Unit / Ruangan (Inline Edit) -->
        <td class="py-2 px-3">
          ${canEdit ? `
            <input type="text" data-field="unit_name" value="${item.unit_name || ''}" placeholder="Nama Unit / Ruangan..." class="${inputClass}" />
          ` : `
            <span class="font-bold text-slate-800">${item.unit_name || '—'}</span>
          `}
        </td>

        <!-- Nomor Ekstensi (Inline Edit + Quick Copy) -->
        <td class="py-2 px-3 text-center">
          <div class="flex items-center justify-center gap-1.5">
            ${canEdit ? `
              <input type="text" data-field="extension" value="${item.extension || ''}" placeholder="Ext..." class="w-24 px-2 py-1 rounded-lg border border-slate-200 hover:border-slate-300 focus:border-sky-600 focus:bg-sky-50/30 focus:ring-1 focus:ring-sky-600 outline-none text-xs transition font-mono font-black text-sky-700 text-center bg-transparent" />
            ` : `
              <span class="font-mono font-black text-sky-700 text-xs px-2.5 py-1 bg-sky-50 rounded-lg border border-sky-200/60">${item.extension || '—'}</span>
            `}
            <button type="button" data-copy-ext="${item.extension || ''}" class="btn-copy-ext p-1.5 rounded-lg text-slate-400 hover:text-sky-700 hover:bg-sky-100 transition cursor-pointer" title="Salin Ekstensi ${item.extension}">
              <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z"/></svg>
            </button>
          </div>
        </td>

        <!-- Aksi -->
        <td class="py-2 px-3 text-center">
          <div class="flex items-center justify-center gap-1">
            <!-- Indikator Status Simpan -->
            <span class="save-indicator text-emerald-600 opacity-0 transition-opacity p-1" title="Data tersimpan">
              <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M5 13l4 4L19 7"/></svg>
            </span>

            ${canEdit ? `
              <!-- Tombol Hapus Baris Kontak -->
              <button type="button" data-delete-id="${item.id}" class="btn-delete-phone p-1 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer" title="Hapus Kontak ${item.unit_name}">
                <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2.2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/></svg>
              </button>
            ` : ''}
          </div>
        </td>
      </tr>
    `;
  }).join('');
}

/**
 * Hubungkan semua interaksi, pencarian, inline editing, dan tombol modal
 */
function attachPhonebookModalEvents(modal, canEdit = true) {
  annotateActiveModalTitle('rn-phonebook-title', '#0284c7');
  // Tombol Tutup
  modal.querySelector('#btn-close-phonebook-modal')?.addEventListener('click', closePhonebookModal);
  modal.querySelector('#btn-done-phonebook-modal')?.addEventListener('click', closePhonebookModal);

  // Tutup dengan klik di luar panel modal
  modal.addEventListener('click', (e) => {
    if (e.target === modal) {
      closePhonebookModal();
    }
  });

  // Tombol Escape
  const escHandler = (e) => {
    if (e.key === 'Escape') {
      closePhonebookModal();
      document.removeEventListener('keydown', escHandler);
    }
  };
  document.addEventListener('keydown', escHandler);

  // Input Pencarian Real-time
  const searchInp = modal.querySelector('#phonebook-search-input');
  searchInp?.addEventListener('input', (e) => {
    activePhoneSearchQuery = e.target.value.trim();
    refreshTableBody(modal, canEdit);
  });

  // Filter Kategori Dropdown
  modal.querySelector('#phonebook-category-select')?.addEventListener('change', (e) => {
    activePhoneCategoryFilter = e.target.value;
    renderPhonebookModalContent(modal, canEdit);
  });

  // Tombol Tambah Kontak Baru
  modal.querySelector('#btn-add-phone-row')?.addEventListener('click', async () => {
    const newId = `tel-custom-${Date.now()}`;
    const newEntry = {
      id: newId,
      unit_name: 'Unit / Ruangan Baru',
      category: activePhoneCategoryFilter !== 'ALL' ? activePhoneCategoryFilter : 'Rawat Inap',
      extension: '',
      direct_phone: '',
      contact_person: '',
      notes: '',
      sort_order: phonebookCache.length + 1
    };

    phonebookCache.unshift(newEntry);
    await savePhonebookEntry(newEntry);
    showToast('Kontak baru ditambahkan. Silakan ubah nama unit dan nomor ekstensi.', 'info');
    renderPhonebookModalContent(modal, canEdit);

    // Fokuskan input unit_name pada baris baru
    setTimeout(() => {
      const firstRow = modal.querySelector(`tr[data-phone-id="${newId}"] input[data-field="unit_name"]`);
      firstRow?.focus();
      firstRow?.select();
    }, 100);
  });

  // Event Delegasi untuk Edit Inline dan Aksi Tabel
  setupTableInlineEditing(modal, canEdit);
}

/**
 * Setup Edit Inline dengan Autosave Debounced
 */
function setupTableInlineEditing(modal, canEdit = true) {
  const tbody = modal.querySelector('#phonebook-table-tbody');
  if (!tbody) return;

  // Tangani Salin Nomor Ekstensi (Click to Copy)
  tbody.addEventListener('click', (e) => {
    const btnCopy = e.target.closest('.btn-copy-ext');
    if (btnCopy) {
      const ext = btnCopy.dataset.copyExt;
      if (ext) {
        navigator.clipboard?.writeText(ext).then(() => {
          showToast(`Nomor ekstensi ${ext} disalin ke papan klip.`, 'info');
        }).catch(() => {
          showToast(`Ekstensi: ${ext}`, 'info');
        });
      }
      return;
    }

    // Tangani Tombol Hapus Kontak
    const btnDel = e.target.closest('.btn-delete-phone');
    if (btnDel && canEdit) {
      const id = btnDel.dataset.deleteId;
      const row = tbody.querySelector(`tr[data-phone-id="${id}"]`);
      const unitName = row?.querySelector('input[data-field="unit_name"]')?.value || 'kontak ini';

      if (confirm(`Apakah Anda yakin ingin menghapus kontak "${unitName}" dari daftar telepon?`)) {
        deletePhonebookEntry(id).then(() => {
          showToast(`Kontak "${unitName}" berhasil dihapus.`, 'info');
          renderPhonebookModalContent(modal, canEdit);
        });
      }
    }
  });

  if (!canEdit) return;

  // Autosave saat input / change
  const saveTimers = new Map();

  const handleFieldChange = (target) => {
    const row = target.closest('tr[data-phone-id]');
    if (!row) return;

    const id = row.dataset.phoneId;
    const field = target.dataset.field;
    const value = target.value;

    const existing = phonebookCache.find(item => item.id === id);
    if (!existing) return;

    existing[field] = value;

    // Tampilkan indikator simpan
    const indicator = row.querySelector('.save-indicator');
    if (indicator) {
      indicator.classList.remove('opacity-0');
      indicator.classList.add('opacity-100');
    }

    // Debounce autosave
    if (saveTimers.has(id)) {
      clearTimeout(saveTimers.get(id));
    }

    saveTimers.set(id, setTimeout(async () => {
      await savePhonebookEntry(existing);
      setTimeout(() => {
        if (indicator) {
          indicator.classList.remove('opacity-100');
          indicator.classList.add('opacity-0');
        }
      }, 1000);
    }, 600));
  };

  tbody.addEventListener('input', (e) => {
    if (e.target.matches('input[data-field]')) {
      handleFieldChange(e.target);
    }
  });

  tbody.addEventListener('change', (e) => {
    if (e.target.matches('select[data-field], input[data-field]')) {
      handleFieldChange(e.target);
    }
  });
}

/**
 * Refresh hanya bagian baris tabel agar tidak merusak fokus kursor pencarian
 */
function refreshTableBody(modal, canEdit = true) {
  const tbody = modal.querySelector('#phonebook-table-tbody');
  if (!tbody) return;

  const filteredData = phonebookCache.filter(item => {
    if (activePhoneCategoryFilter !== 'ALL' && item.category !== activePhoneCategoryFilter) {
      return false;
    }
    if (activePhoneSearchQuery) {
      const q = activePhoneSearchQuery.toLowerCase();
      const match = (item.unit_name || '').toLowerCase().includes(q) ||
                    (item.extension || '').toLowerCase().includes(q) ||
                    (item.direct_phone || '').toLowerCase().includes(q) ||
                    (item.contact_person || '').toLowerCase().includes(q) ||
                    (item.notes || '').toLowerCase().includes(q) ||
                    (item.category || '').toLowerCase().includes(q);
      if (!match) return false;
    }
    return true;
  });

  tbody.innerHTML = renderPhonebookTableRows(filteredData, canEdit);
}
