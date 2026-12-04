/**
 * Modul Data Master — SIIRS RSUD Dr. M. Soewandhie
 * Khusus Admin Pelayanan Medik (Yanmed)
 * Mengelola Master: Ruangan & Bed, Dokter DPJP, Akun Petugas SIMRS, dan Tindakan Medis
 */

import { getSupabase, getConnectionState } from '../supabaseClient.js';
import { appState, WARDS_DATA } from '../state.js';
import { showToast } from '../ui/toast.js';
import {
  annotateActiveModuleTitle,
  annotateActiveModalTitle,
  clearModalAnnotations,
  mountAllLotties,
  mountLottie,
  destroyLottiesIn
} from '../ui/visualEffects.js';

let currentMasterCategory = 'ruangan';
let masterCache = {
  ruangan: [],
  doctor: [],
  users: [],
  tindakan: []
};
let isMasterLoading = false;

/**
 * Ganti sub-tab kategori data master
 */
export function switchMasterSubTab(category) {
  if (['ruangan', 'doctor', 'users', 'tindakan'].indexOf(category) === -1) return;
  currentMasterCategory = category;

  // Update visual sub-tab pills
  document.querySelectorAll('.master-subtab-btn').forEach(btn => {
    const isActive = btn.dataset.masterCategory === category;
    if (isActive) {
      btn.className = 'master-subtab-btn px-4 py-2 rounded-xl text-xs font-bold bg-blue-700 text-white shadow-xs transition flex items-center gap-2 cursor-pointer';
    } else {
      btn.className = 'master-subtab-btn px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition flex items-center gap-2 cursor-pointer';
    }
  });

  // Reset input filter
  const searchInput = document.getElementById('master-search-input');
  if (searchInput) searchInput.value = '';

  const statusFilter = document.getElementById('master-status-filter');
  if (statusFilter) statusFilter.value = 'ALL';

  // Perbarui judul tombol Tambah & label sub-tab aktif untuk Rough Notation
  const btnAdd = document.getElementById('btn-add-master-text');
  if (btnAdd) {
    const labels = {
      ruangan: 'Tambah Ruangan',
      doctor: 'Tambah Dokter',
      users: 'Tambah Petugas',
      tindakan: 'Tambah Tindakan'
    };
    btnAdd.textContent = labels[category] || 'Tambah Data';
  }

  const activeSubLabel = document.getElementById('rn-master-active-subtab');
  if (activeSubLabel) {
    const subLabels = {
      ruangan: 'Ruangan & Bangsal',
      doctor: 'Dokter DPJP',
      users: 'Akun Petugas SIMRS',
      tindakan: 'Master Tindakan'
    };
    activeSubLabel.textContent = subLabels[category] || category;
  }

  annotateActiveModuleTitle('master');
  loadMasterData(category);
}

/**
 * Muat data master dari Supabase
 */
export async function loadMasterData(category = currentMasterCategory, forceRefresh = false) {
  if (isMasterLoading && !forceRefresh) return;
  isMasterLoading = true;

  const tableBody = document.getElementById('master-table-body');
  const countEl = document.getElementById('master-total-count');
  if (tableBody) {
    destroyLottiesIn(tableBody);
    tableBody.innerHTML = `
      <tr>
        <td colspan="6" class="px-6 py-12 text-center text-slate-500">
          <div class="flex flex-col items-center justify-center gap-2.5">
            <span id="master-loading-lottie" class="siirs-lottie-slot inline-flex items-center justify-center w-12 h-12" aria-hidden="true"></span>
            <span class="text-xs font-semibold">Mengambil data master dari database...</span>
          </div>
        </td>
      </tr>
    `;
    mountLottie('master-loading-lottie', 'databaseSync');
  }

  try {
    const client = getSupabase();
    const conn = getConnectionState();

    if (category === 'ruangan') {
      if (client && conn.isConnected) {
        const { data, error } = await client.from('ruangan').select('*').order('nama', { ascending: true });
        if (!error && data && data.length > 0) {
          masterCache.ruangan = data;
        } else {
          masterCache.ruangan = WARDS_DATA.map(w => ({
            id: w.id,
            nama: w.name,
            kode: w.id.toUpperCase(),
            kategori: w.category || 'Rawat Inap',
            kapasitas: w.totalBeds,
            aktif: true,
            keterangan: `${w.available} bed siap`
          }));
        }
      } else {
        masterCache.ruangan = WARDS_DATA.map(w => ({
          id: w.id,
          nama: w.name,
          kode: w.id.toUpperCase(),
          kategori: w.category || 'Rawat Inap',
          kapasitas: w.totalBeds,
          aktif: true,
          keterangan: `${w.available} bed siap`
        }));
      }
    } else if (category === 'doctor') {
      if (client && conn.isConnected) {
        const { data, error } = await client.from('doctor').select('*').order('nama_dokter', { ascending: true });
        if (!error && data) {
          masterCache.doctor = data;
        } else {
          masterCache.doctor = getFallbackDoctors();
        }
      } else {
        masterCache.doctor = getFallbackDoctors();
      }
    } else if (category === 'users') {
      try {
        if (client && conn.isConnected) {
          const { data: uData, error: uErr } = await client.rpc('siirs_get_master_users');
          if (!uErr && uData) {
            masterCache.users = uData;
          } else {
            masterCache.users = getFallbackUsers();
          }
        } else {
          masterCache.users = getFallbackUsers();
        }
      } catch (uErr) {
        masterCache.users = getFallbackUsers();
      }
    } else if (category === 'tindakan') {
      if (client && conn.isConnected) {
        const { data, error } = await client.from('master_tindakan').select('*').order('urutan', { ascending: true });
        if (!error && data) {
          masterCache.tindakan = data;
        } else {
          masterCache.tindakan = getFallbackTindakan();
        }
      } else {
        masterCache.tindakan = getFallbackTindakan();
      }
    }

    renderMasterTable(category);
  } catch (err) {
    console.error('Error loadMasterData:', err);
    if (tableBody) {
      tableBody.innerHTML = `
        <tr>
          <td colspan="6" class="px-6 py-8 text-center text-rose-600 text-xs font-semibold">
            Gagal memuat data master: ${err.message || 'Terjadi gangguan jaringan'}
          </td>
        </tr>
      `;
    }
  } finally {
    isMasterLoading = false;
  }
}

/**
 * Filter & render tabel master
 */
export function filterMasterTable() {
  renderMasterTable(currentMasterCategory);
}

function renderMasterTable(category) {
  const tableHead = document.getElementById('master-table-head');
  const tableBody = document.getElementById('master-table-body');
  const countEl = document.getElementById('master-total-count');
  if (!tableHead || !tableBody) return;

  const q = (document.getElementById('master-search-input')?.value || '').toLowerCase().trim();
  const statusFilter = document.getElementById('master-status-filter')?.value || 'ALL';

  let items = masterCache[category] || [];

  // Filter teks
  if (q) {
    items = items.filter(it => {
      if (category === 'ruangan') {
        return (it.nama || '').toLowerCase().includes(q) || (it.kode || '').toLowerCase().includes(q) || (it.kategori || '').toLowerCase().includes(q);
      } else if (category === 'doctor') {
        return (it.nama_dokter || '').toLowerCase().includes(q) || (it.spesialis || '').toLowerCase().includes(q) || (it.kontak || '').toLowerCase().includes(q);
      } else if (category === 'users') {
        return (it.username || '').toLowerCase().includes(q) || (it.role || '').toLowerCase().includes(q);
      } else if (category === 'tindakan') {
        return (it.nama || '').toLowerCase().includes(q);
      }
      return true;
    });
  }

  // Filter status
  if (statusFilter !== 'ALL') {
    const isAktif = statusFilter === 'ACTIVE';
    items = items.filter(it => {
      if (category === 'doctor') return (it.status ?? it.status_aktif) === isAktif;
      return (it.aktif ?? true) === isAktif;
    });
  }

  if (countEl) countEl.textContent = `${items.length} Data`;

  // Render Kolom Header Sesuai Kategori
  if (category === 'ruangan') {
    tableHead.innerHTML = `
      <th class="px-4 py-3 text-left font-bold text-slate-700">Nama Ruangan / Bangsal</th>
      <th class="px-4 py-3 text-left font-bold text-slate-700">Kode Unit</th>
      <th class="px-4 py-3 text-left font-bold text-slate-700">Kategori Layanan</th>
      <th class="px-4 py-3 text-center font-bold text-slate-700">Kapasitas Bed</th>
      <th class="px-4 py-3 text-center font-bold text-slate-700">Status</th>
      <th class="px-4 py-3 text-right font-bold text-slate-700">Aksi</th>
    `;
  } else if (category === 'doctor') {
    tableHead.innerHTML = `
      <th class="px-4 py-3 text-left font-bold text-slate-700">Nama Dokter DPJP</th>
      <th class="px-4 py-3 text-left font-bold text-slate-700">Bidang Spesialis</th>
      <th class="px-4 py-3 text-left font-bold text-slate-700">Nomor SIP / STR</th>
      <th class="px-4 py-3 text-left font-bold text-slate-700">Kontak Jaga</th>
      <th class="px-4 py-3 text-center font-bold text-slate-700">Status Praktik</th>
      <th class="px-4 py-3 text-right font-bold text-slate-700">Aksi</th>
    `;
  } else if (category === 'users') {
    tableHead.innerHTML = `
      <th class="px-4 py-3 text-left font-bold text-slate-700">NIP / Username</th>
      <th class="px-4 py-3 text-left font-bold text-slate-700">Peran Sistem (RBAC)</th>
      <th class="px-4 py-3 text-left font-bold text-slate-700">Otoritas Akses</th>
      <th class="px-4 py-3 text-center font-bold text-slate-700">Terdaftar</th>
      <th class="px-4 py-3 text-center font-bold text-slate-700">Status Akun</th>
      <th class="px-4 py-3 text-right font-bold text-slate-700">Aksi</th>
    `;
  } else if (category === 'tindakan') {
    tableHead.innerHTML = `
      <th class="px-4 py-3 text-left font-bold text-slate-700">Nama Prosedur Medis</th>
      <th class="px-4 py-3 text-center font-bold text-slate-700">Urutan Tampilan</th>
      <th class="px-4 py-3 text-left font-bold text-slate-700">ID Referensi</th>
      <th class="px-4 py-3 text-center font-bold text-slate-700">Status Layanan</th>
      <th class="px-4 py-3 text-right font-bold text-slate-700">Aksi</th>
    `;
  }

  // Render Baris Data
  if (items.length === 0) {
    tableBody.innerHTML = `
      <tr>
        <td colspan="6" class="px-6 py-12 text-center text-slate-400">
          <div class="flex flex-col items-center justify-center gap-1.5">
            <svg class="w-8 h-8 text-slate-300" fill="none" stroke="currentColor" stroke-width="1.5" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M20 13V6a2 2 0 00-2-2H6a2 2 0 00-2 2v7m16 0v5a2 2 0 01-2 2H6a2 2 0 01-2-2v-5m16 0h-2.586a1 1 0 00-.707.293l-2.414 2.414a1 1 0 01-.707.293h-3.172a1 1 0 01-.707-.293l-2.414-2.414A1 1 0 006.586 13H4"/></svg>
            <span class="text-xs font-semibold text-slate-500">Tidak ada data master yang sesuai kriteria pencarian</span>
          </div>
        </td>
      </tr>
    `;
    return;
  }

  let rowsHtml = '';
  items.forEach((item, idx) => {
    const isEven = idx % 2 === 0;
    const bgRow = isEven ? 'bg-white' : 'bg-slate-50/50';

    if (category === 'ruangan') {
      const aktif = item.aktif ?? true;
      rowsHtml += `
        <tr class="${bgRow} hover:bg-blue-50/40 transition border-b border-slate-100">
          <td class="px-4 py-3 font-bold text-slate-800 flex items-center gap-2">
            <div class="w-7 h-7 rounded-lg bg-blue-50 text-blue-700 font-bold flex items-center justify-center shrink-0 border border-blue-200 text-xs">
              ${(item.nama || 'R')[0]}
            </div>
            <span>${escapeHtml(item.nama || '-')}</span>
          </td>
          <td class="px-4 py-3 text-slate-600 font-mono text-xs">${escapeHtml(item.kode || '-')}</td>
          <td class="px-4 py-3 text-slate-600">
            <span class="px-2 py-0.5 rounded-md text-[10px] font-bold bg-slate-100 text-slate-700 border border-slate-200">
              ${escapeHtml(item.kategori || 'Rawat Inap')}
            </span>
          </td>
          <td class="px-4 py-3 text-center font-bold text-slate-800">${item.kapasitas || '-'} Bed</td>
          <td class="px-4 py-3 text-center">
            <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold ${aktif ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-slate-100 text-slate-500 border border-slate-200'}">
              <span class="w-1.5 h-1.5 rounded-full ${aktif ? 'bg-emerald-500' : 'bg-slate-400'}"></span>
              ${aktif ? 'Aktif' : 'Nonaktif'}
            </span>
          </td>
          <td class="px-4 py-3 text-right">
            <div class="flex items-center justify-end gap-1.5">
              <button type="button" onclick="openEditMasterModal('ruangan', '${item.id}')" class="px-2.5 py-1 rounded-lg text-xs font-bold text-blue-700 hover:bg-blue-100/70 transition cursor-pointer">
                Edit
              </button>
              <button type="button" onclick="confirmDeleteMasterItem('ruangan', '${item.id}')" class="px-2 py-1 rounded-lg text-xs font-bold text-rose-600 hover:bg-rose-50 transition cursor-pointer" title="Hapus Ruangan">
                Hapus
              </button>
            </div>
          </td>
        </tr>
      `;
    } else if (category === 'doctor') {
      const aktif = item.status ?? item.status_aktif ?? true;
      rowsHtml += `
        <tr class="${bgRow} hover:bg-blue-50/40 transition border-b border-slate-100">
          <td class="px-4 py-3 font-bold text-slate-800 flex items-center gap-2">
            <div class="w-7 h-7 rounded-lg bg-emerald-50 text-emerald-700 font-bold flex items-center justify-center shrink-0 border border-emerald-200 text-xs">
              👨‍⚕️
            </div>
            <span>${escapeHtml(item.nama_dokter || '-')}</span>
          </td>
          <td class="px-4 py-3 text-slate-600 font-medium">
            <span class="px-2 py-0.5 rounded-md text-[10px] font-bold bg-blue-50 text-blue-700 border border-blue-200">
              ${escapeHtml(item.spesialis || 'Umum')}
            </span>
          </td>
          <td class="px-4 py-3 text-slate-500 font-mono text-xs">${escapeHtml(item.nomor_sip || item.nomor_str || '-')}</td>
          <td class="px-4 py-3 text-slate-600 font-mono text-xs">${escapeHtml(item.kontak || '-')}</td>
          <td class="px-4 py-3 text-center">
            <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold ${aktif ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-slate-100 text-slate-500 border border-slate-200'}">
              <span class="w-1.5 h-1.5 rounded-full ${aktif ? 'bg-emerald-500' : 'bg-slate-400'}"></span>
              ${aktif ? 'Aktif Jaga' : 'Cuti / Nonaktif'}
            </span>
          </td>
          <td class="px-4 py-3 text-right">
            <div class="flex items-center justify-end gap-1.5">
              <button type="button" onclick="openEditMasterModal('doctor', '${item.id}')" class="px-2.5 py-1 rounded-lg text-xs font-bold text-blue-700 hover:bg-blue-100/70 transition cursor-pointer">
                Edit
              </button>
              <button type="button" onclick="confirmDeleteMasterItem('doctor', '${item.id}')" class="px-2 py-1 rounded-lg text-xs font-bold text-rose-600 hover:bg-rose-50 transition cursor-pointer" title="Hapus Dokter">
                Hapus
              </button>
            </div>
          </td>
        </tr>
      `;
    } else if (category === 'users') {
      const roleBadge = getRoleDisplayBadge(item.role);
      const formattedDate = item.created_at ? new Date(item.created_at).toLocaleDateString('id-ID', { year: 'numeric', month: 'short', day: 'numeric' }) : '-';
      const isProtected = ['admin', '199204152020121004', 'cathlab'].includes((item.username || '').toLowerCase());
      rowsHtml += `
        <tr class="${bgRow} hover:bg-blue-50/40 transition border-b border-slate-100">
          <td class="px-4 py-3 font-bold text-slate-800 flex items-center gap-2">
            <div class="w-7 h-7 rounded-lg bg-indigo-50 text-indigo-700 font-bold flex items-center justify-center shrink-0 border border-indigo-200 text-xs">
              👤
            </div>
            <span class="font-mono text-xs font-bold text-slate-800">${escapeHtml(item.username || '-')}</span>
          </td>
          <td class="px-4 py-3">
            ${roleBadge}
          </td>
          <td class="px-4 py-3 text-slate-600 text-xs font-medium">
            ${getRoleScopeDescription(item.role)}
          </td>
          <td class="px-4 py-3 text-center text-slate-500 font-mono text-xs">${formattedDate}</td>
          <td class="px-4 py-3 text-center">
            <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-emerald-50 text-emerald-700 border border-emerald-200">
              <span class="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
              Aktif
            </span>
          </td>
          <td class="px-4 py-3 text-right">
            <div class="flex items-center justify-end gap-1.5">
              <button type="button" onclick="openEditMasterModal('users', '${item.id}')" class="px-2.5 py-1 rounded-lg text-xs font-bold text-blue-700 hover:bg-blue-100/70 transition cursor-pointer">
                Edit
              </button>
              ${isProtected ? `
                <span class="px-2 py-1 rounded-lg text-[10px] font-bold text-slate-400 bg-slate-100 border border-slate-200 cursor-not-allowed" title="Akun sistem terlindungi">
                  Kunci
                </span>
              ` : `
                <button type="button" onclick="confirmDeleteMasterItem('users', '${item.id}')" class="px-2 py-1 rounded-lg text-xs font-bold text-rose-600 hover:bg-rose-50 transition cursor-pointer" title="Hapus Akun">
                  Hapus
                </button>
              `}
            </div>
          </td>
        </tr>
      `;
    } else if (category === 'tindakan') {
      const aktif = item.aktif ?? true;
      rowsHtml += `
        <tr class="${bgRow} hover:bg-blue-50/40 transition border-b border-slate-100">
          <td class="px-4 py-3 font-bold text-slate-800 flex items-center gap-2">
            <div class="w-7 h-7 rounded-lg bg-teal-50 text-teal-700 font-bold flex items-center justify-center shrink-0 border border-teal-200 text-xs">
              🩺
            </div>
            <span>${escapeHtml(item.nama || '-')}</span>
          </td>
          <td class="px-4 py-3 text-center font-mono font-bold text-slate-700 text-xs">${item.urutan || 0}</td>
          <td class="px-4 py-3 text-slate-400 font-mono text-[11px]">${(item.id || '').substring(0, 8)}...</td>
          <td class="px-4 py-3 text-center">
            <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold ${aktif ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-slate-100 text-slate-500 border border-slate-200'}">
              <span class="w-1.5 h-1.5 rounded-full ${aktif ? 'bg-emerald-500' : 'bg-slate-400'}"></span>
              ${aktif ? 'Tersedia' : 'Ditutup'}
            </span>
          </td>
          <td class="px-4 py-3 text-right">
            <div class="flex items-center justify-end gap-1.5">
              <button type="button" onclick="openEditMasterModal('tindakan', '${item.id}')" class="px-2.5 py-1 rounded-lg text-xs font-bold text-blue-700 hover:bg-blue-100/70 transition cursor-pointer">
                Edit
              </button>
              <button type="button" onclick="confirmDeleteMasterItem('tindakan', '${item.id}')" class="px-2 py-1 rounded-lg text-xs font-bold text-rose-600 hover:bg-rose-50 transition cursor-pointer" title="Hapus Tindakan">
                Hapus
              </button>
            </div>
          </td>
        </tr>
      `;
    }
  });

  tableBody.innerHTML = rowsHtml;
}

/**
 * Buka modal tambah data baru sesuai kategori aktif
 */
export function openAddMasterModal() {
  const modal = document.getElementById('modal-master-form');
  const modalTitle = document.getElementById('modal-master-title');
  const formContainer = document.getElementById('modal-master-fields');
  const idInput = document.getElementById('modal-master-id');
  if (!modal || !formContainer) return;

  if (idInput) idInput.value = '';

  const titles = {
    ruangan: 'Tambah Master Ruangan Baru',
    doctor: 'Tambah Data Dokter DPJP Baru',
    users: 'Tambah Akun Petugas SIMRS',
    tindakan: 'Tambah Master Prosedur Tindakan'
  };
  if (modalTitle) modalTitle.textContent = titles[currentMasterCategory] || 'Tambah Data Master';

  renderModalFields(currentMasterCategory, null);
  modal.classList.remove('hidden');
  mountAllLotties(modal);
  annotateActiveModalTitle('modal-master-title', '#0d9488');
}

/**
 * Buka modal edit data
 */
export function openEditMasterModal(category, id) {
  const modal = document.getElementById('modal-master-form');
  const modalTitle = document.getElementById('modal-master-title');
  const formContainer = document.getElementById('modal-master-fields');
  const idInput = document.getElementById('modal-master-id');
  if (!modal || !formContainer) return;

  const item = (masterCache[category] || []).find(it => it.id === id);
  if (!item) {
    showToast('Data master tidak ditemukan', 'error');
    return;
  }

  if (idInput) idInput.value = id;

  const titles = {
    ruangan: 'Edit Data Ruangan: ' + (item.nama || ''),
    doctor: 'Edit Dokter: ' + (item.nama_dokter || ''),
    users: 'Edit Akun Petugas: ' + (item.username || ''),
    tindakan: 'Edit Tindakan Medis: ' + (item.nama || '')
  };
  if (modalTitle) modalTitle.textContent = titles[category] || 'Edit Data Master';

  renderModalFields(category, item);
  modal.classList.remove('hidden');
  mountAllLotties(modal);
  annotateActiveModalTitle('modal-master-title', '#0d9488');
}

/**
 * Tutup modal master form
 */
export function closeMasterModal() {
  clearModalAnnotations();
  const modal = document.getElementById('modal-master-form');
  if (modal) modal.classList.add('hidden');
}

/**
 * Render input fields modal form dinamis
 */
function renderModalFields(category, item = null) {
  const container = document.getElementById('modal-master-fields');
  if (!container) return;

  if (category === 'ruangan') {
    container.innerHTML = `
      <div class="space-y-3">
        <div>
          <label class="block text-xs font-bold text-slate-700 mb-1">Nama Ruangan / Bangsal *</label>
          <input type="text" id="mfield-nama" value="${escapeHtml(item?.nama || '')}" required placeholder="Contoh: Ruang Teratai Lt. 2" class="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs sm:text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500" />
        </div>
        <div class="grid grid-cols-2 gap-3">
          <div>
            <label class="block text-xs font-bold text-slate-700 mb-1">Kode Ruangan</label>
            <input type="text" id="mfield-kode" value="${escapeHtml(item?.kode || '')}" placeholder="Contoh: TRT" class="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs sm:text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500" />
          </div>
          <div>
            <label class="block text-xs font-bold text-slate-700 mb-1">Kapasitas Bed (TT)</label>
            <input type="number" id="mfield-kapasitas" value="${item?.kapasitas || 16}" min="1" max="100" class="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs sm:text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500" />
          </div>
        </div>
        <div>
          <label class="block text-xs font-bold text-slate-700 mb-1">Kategori Layanan</label>
          <select id="mfield-kategori" class="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs sm:text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white">
            <option value="Rawat Inap" ${item?.kategori === 'Rawat Inap' ? 'selected' : ''}>Rawat Inap Reguler</option>
            <option value="Perawatan Intensif" ${item?.kategori === 'Perawatan Intensif' ? 'selected' : ''}>Perawatan Intensif (ICU/ICCU)</option>
            <option value="Gawat Darurat" ${item?.kategori === 'Gawat Darurat' ? 'selected' : ''}>Gawat Darurat (IGD)</option>
            <option value="Tindakan Medis" ${item?.kategori === 'Tindakan Medis' ? 'selected' : ''}>Tindakan Medis (Cathlab/OK)</option>
          </select>
        </div>
        <div>
          <label class="flex items-center gap-2 cursor-pointer pt-1">
            <input type="checkbox" id="mfield-aktif" ${item ? (item.aktif ? 'checked' : '') : 'checked'} class="rounded text-blue-600 focus:ring-blue-500 w-4 h-4" />
            <span class="text-xs font-bold text-slate-700">Ruangan Aktif Operasional</span>
          </label>
        </div>
      </div>
    `;
  } else if (category === 'doctor') {
    container.innerHTML = `
      <div class="space-y-3">
        <div>
          <label class="block text-xs font-bold text-slate-700 mb-1">Nama Lengkap Dokter & Gelar *</label>
          <input type="text" id="mfield-nama-dokter" value="${escapeHtml(item?.nama_dokter || '')}" required placeholder="Contoh: dr. M. Faishal Riza, SpJP(K), FIHA" class="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs sm:text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500" />
        </div>
        <div class="grid grid-cols-2 gap-3">
          <div>
            <label class="block text-xs font-bold text-slate-700 mb-1">Spesialisasi</label>
            <input type="text" id="mfield-spesialis" value="${escapeHtml(item?.spesialis || '')}" placeholder="Contoh: Jantung & Pembuluh Darah" class="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs sm:text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500" />
          </div>
          <div>
            <label class="block text-xs font-bold text-slate-700 mb-1">Nomor Kontak / WhatsApp Jaga</label>
            <input type="text" id="mfield-kontak" value="${escapeHtml(item?.kontak || '')}" placeholder="Contoh: 08123456789" class="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs sm:text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500" />
          </div>
        </div>
        <div class="grid grid-cols-2 gap-3">
          <div>
            <label class="block text-xs font-bold text-slate-700 mb-1">Nomor SIP</label>
            <input type="text" id="mfield-sip" value="${escapeHtml(item?.nomor_sip || '')}" placeholder="Nomor SIP aktif" class="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs sm:text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500" />
          </div>
          <div>
            <label class="block text-xs font-bold text-slate-700 mb-1">Nomor STR</label>
            <input type="text" id="mfield-str" value="${escapeHtml(item?.nomor_str || '')}" placeholder="Nomor STR aktif" class="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs sm:text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500" />
          </div>
        </div>
        <div>
          <label class="flex items-center gap-2 cursor-pointer pt-1">
            <input type="checkbox" id="mfield-doctor-aktif" ${item ? ((item.status ?? item.status_aktif) ? 'checked' : '') : 'checked'} class="rounded text-blue-600 focus:ring-blue-500 w-4 h-4" />
            <span class="text-xs font-bold text-slate-700">Status Praktik Aktif</span>
          </label>
        </div>
      </div>
    `;
  } else if (category === 'users') {
    const isEdit = Boolean(item);
    container.innerHTML = `
      <div class="space-y-3">
        <div>
          <label class="block text-xs font-bold text-slate-700 mb-1">NIP / Username SIMRS *</label>
          <input type="text" id="mfield-username" value="${escapeHtml(item?.username || '')}" ${isEdit ? 'readonly' : 'required'} placeholder="NIP 18 Digit atau ID Petugas" class="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs sm:text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500 ${isEdit ? 'bg-slate-100 text-slate-500 cursor-not-allowed' : 'bg-white'}" />
        </div>
        <div>
          <label class="block text-xs font-bold text-slate-700 mb-1">Peran / Hak Akses (Role) *</label>
          <select id="mfield-role" class="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs sm:text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white">
            <option value="admin" ${item?.role === 'admin' ? 'selected' : ''}>Administrator / Pelayanan Medik (Akses Penuh)</option>
            <option value="perawat" ${item?.role === 'perawat' ? 'selected' : ''}>Perawat / Bidan Bangsal Jaga</option>
            <option value="cathlab" ${item?.role === 'cathlab' ? 'selected' : ''}>Petugas Khusus Cathlab</option>
            <option value="depo_farmasi" ${item?.role === 'depo_farmasi' ? 'selected' : ''}>Depo Farmasi & Logistik Obat</option>
            <option value="distributor" ${item?.role === 'distributor' ? 'selected' : ''}>Distributor / Vendor Eksternal</option>
          </select>
        </div>
        ${!isEdit ? `
        <div>
          <label class="block text-xs font-bold text-slate-700 mb-1">Kata Sandi Akun Baru *</label>
          <input type="password" id="mfield-password" required placeholder="Minimal 6 karakter" class="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs sm:text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500" />
        </div>
        ` : `
        <div class="p-3 bg-amber-50 rounded-xl border border-amber-200 text-xs text-amber-800">
          Untuk reset kata sandi petugas, gunakan fitur Ubah Kata Sandi di modul Pengaturan Akun.
        </div>
        `}
      </div>
    `;
  } else if (category === 'tindakan') {
    container.innerHTML = `
      <div class="space-y-3">
        <div>
          <label class="block text-xs font-bold text-slate-700 mb-1">Nama Prosedur Tindakan *</label>
          <input type="text" id="mfield-tindakan-nama" value="${escapeHtml(item?.nama || '')}" required placeholder="Contoh: ANGIOPLASTY, ABLASI, PCI" class="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs sm:text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500" />
        </div>
        <div>
          <label class="block text-xs font-bold text-slate-700 mb-1">Urutan Prioritas Tampilan</label>
          <input type="number" id="mfield-urutan" value="${item?.urutan || 10}" min="1" max="999" class="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs sm:text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500" />
        </div>
        <div>
          <label class="flex items-center gap-2 cursor-pointer pt-1">
            <input type="checkbox" id="mfield-tindakan-aktif" ${item ? (item.aktif ? 'checked' : '') : 'checked'} class="rounded text-blue-600 focus:ring-blue-500 w-4 h-4" />
            <span class="text-xs font-bold text-slate-700">Tindakan Aktif Tersedia</span>
          </label>
        </div>
      </div>
    `;
  }
}

/**
 * Simpan data master (Insert atau Update) ke Supabase
 */
export async function submitMasterForm(event) {
  if (event) event.preventDefault();
  const id = document.getElementById('modal-master-id')?.value || null;
  const client = getSupabase();
  const conn = getConnectionState();

  try {
    if (currentMasterCategory === 'ruangan') {
      const nama = document.getElementById('mfield-nama')?.value.trim();
      const kode = document.getElementById('mfield-kode')?.value.trim() || null;
      const kapasitas = parseInt(document.getElementById('mfield-kapasitas')?.value || '16', 10);
      const kategori = document.getElementById('mfield-kategori')?.value || 'Rawat Inap';
      const aktif = document.getElementById('mfield-aktif')?.checked ?? true;

      if (!nama) throw new Error('Nama ruangan wajib diisi');

      const payload = { nama, kode, kapasitas, kategori, aktif };

      if (id) {
        if (client && conn.isConnected) {
          const { error } = await client.from('ruangan').update(payload).eq('id', id);
          if (error) throw error;
        }
        const idx = masterCache.ruangan.findIndex(r => r.id === id);
        if (idx >= 0) masterCache.ruangan[idx] = { ...masterCache.ruangan[idx], ...payload };
        showToast(`Ruangan "${nama}" berhasil diperbarui`, 'success');
      } else {
        if (client && conn.isConnected) {
          const { data, error } = await client.from('ruangan').insert([payload]).select().single();
          if (error) throw error;
          masterCache.ruangan.unshift(data || { ...payload, id: 'room_' + Date.now() });
        } else {
          const newId = (typeof crypto !== 'undefined' && crypto.randomUUID) ? crypto.randomUUID() : 'room_' + Date.now();
          masterCache.ruangan.unshift({ ...payload, id: newId });
        }
        showToast(`Ruangan baru "${nama}" berhasil ditambahkan`, 'success');
      }
    } else if (currentMasterCategory === 'doctor') {
      const nama_dokter = document.getElementById('mfield-nama-dokter')?.value.trim();
      const spesialis = document.getElementById('mfield-spesialis')?.value.trim() || 'Umum';
      const kontak = document.getElementById('mfield-kontak')?.value.trim() || null;
      const nomor_sip = document.getElementById('mfield-sip')?.value.trim() || null;
      const nomor_str = document.getElementById('mfield-str')?.value.trim() || null;
      const status = document.getElementById('mfield-doctor-aktif')?.checked ?? true;

      if (!nama_dokter) throw new Error('Nama dokter wajib diisi');

      if (client && conn.isConnected) {
        const { data: res, error: err } = await client.rpc('siirs_upsert_master_doctor', {
          p_id: id || null,
          p_nama_dokter: nama_dokter,
          p_spesialis: spesialis,
          p_kontak: kontak,
          p_nomor_sip: nomor_sip,
          p_nomor_str: nomor_str,
          p_status: status
        });

        if (err || (res && !res.success)) {
          throw new Error(res?.message || err?.message || 'Gagal menyimpan data dokter');
        }

        const savedData = res.data;
        if (id) {
          const idx = masterCache.doctor.findIndex(d => d.id === id);
          if (idx >= 0) masterCache.doctor[idx] = savedData;
          showToast(`Data dokter "${nama_dokter}" berhasil diperbarui`, 'success');
        } else {
          masterCache.doctor.unshift(savedData);
          showToast(`Dokter "${nama_dokter}" berhasil didaftarkan`, 'success');
        }
      } else {
        const payload = { nama_dokter, spesialis, kontak, nomor_sip, nomor_str, status, status_aktif: status };
        if (id) {
          const idx = masterCache.doctor.findIndex(d => d.id === id);
          if (idx >= 0) masterCache.doctor[idx] = { ...masterCache.doctor[idx], ...payload };
          showToast(`Data dokter "${nama_dokter}" diperbarui (offline)`, 'info');
        } else {
          const newId = (typeof crypto !== 'undefined' && crypto.randomUUID) ? crypto.randomUUID() : 'doc_' + Date.now();
          masterCache.doctor.unshift({ ...payload, id: newId });
          showToast(`Dokter "${nama_dokter}" ditambahkan (offline)`, 'info');
        }
      }
    } else if (currentMasterCategory === 'users') {
      const username = document.getElementById('mfield-username')?.value.trim();
      const role = document.getElementById('mfield-role')?.value || 'perawat';
      const password = document.getElementById('mfield-password')?.value || '';

      if (!username) throw new Error('NIP / Username wajib diisi');

      if (id) {
        if (client && conn.isConnected) {
          const { data: rpcRes, error: rpcErr } = await client.rpc('siirs_update_user_role', {
            p_user_id: id,
            p_role: role
          });
          if (rpcErr || (rpcRes && !rpcRes.success)) {
            throw new Error(rpcRes?.message || rpcErr?.message || 'Gagal memperbarui peran pengguna di database');
          }
        }
        const idx = masterCache.users.findIndex(u => u.id === id);
        if (idx >= 0) masterCache.users[idx].role = role;
        showToast(`Peran petugas "${username}" diperbarui menjadi "${role}"`, 'success');
      } else {
        if (!password || password.length < 6) throw new Error('Kata sandi minimal 6 karakter');

        if (client && conn.isConnected) {
          const { data: rpcRes, error: rpcErr } = await client.rpc('siirs_create_master_user', {
            p_username: username,
            p_password: password,
            p_role: role
          });
          if (rpcErr || (rpcRes && !rpcRes.success)) {
            throw new Error(rpcRes?.message || rpcErr?.message || 'Gagal mendaftarkan akun petugas');
          }
          masterCache.users.unshift({
            id: rpcRes.id,
            username: rpcRes.username,
            role: rpcRes.role,
            created_at: new Date().toISOString()
          });
          showToast(`Petugas "${username}" berhasil didaftarkan ke SIMRS`, 'success');
        } else {
          const newId = (typeof crypto !== 'undefined' && crypto.randomUUID) ? crypto.randomUUID() : 'usr_' + Date.now();
          masterCache.users.unshift({
            id: newId,
            username,
            role,
            created_at: new Date().toISOString()
          });
          showToast(`Petugas "${username}" ditambahkan ke registri lokal`, 'info');
        }
      }
    } else if (currentMasterCategory === 'tindakan') {
      const nama = document.getElementById('mfield-tindakan-nama')?.value.trim().toUpperCase();
      const urutan = parseInt(document.getElementById('mfield-urutan')?.value || '10', 10);
      const aktif = document.getElementById('mfield-tindakan-aktif')?.checked ?? true;

      if (!nama) throw new Error('Nama tindakan wajib diisi');

      const payload = { nama, urutan, aktif };

      if (id) {
        if (client && conn.isConnected) {
          const { error } = await client.from('master_tindakan').update(payload).eq('id', id);
          if (error) throw error;
        }
        const idx = masterCache.tindakan.findIndex(t => t.id === id);
        if (idx >= 0) masterCache.tindakan[idx] = { ...masterCache.tindakan[idx], ...payload };
        showToast(`Tindakan "${nama}" berhasil diperbarui`, 'success');
      } else {
        if (client && conn.isConnected) {
          const { data, error } = await client.from('master_tindakan').insert([payload]).select().single();
          if (error) throw error;
          masterCache.tindakan.push(data || { ...payload, id: 'act_' + Date.now() });
        } else {
          const newId = (typeof crypto !== 'undefined' && crypto.randomUUID) ? crypto.randomUUID() : 'act_' + Date.now();
          masterCache.tindakan.push({ ...payload, id: newId });
        }
        showToast(`Tindakan baru "${nama}" berhasil ditambahkan`, 'success');
      }
    }

    closeMasterModal();
    renderMasterTable(currentMasterCategory);
  } catch (err) {
    console.error('Error submitMasterForm:', err);
    showToast(err.message || 'Gagal menyimpan data master', 'error');
  }
}

// =========================================================================
// OPERASI HAPUS MASTER DATA (DELETE)
// =========================================================================
let pendingDeleteTarget = null;

export function confirmDeleteMasterItem(category, id) {
  const item = (masterCache[category] || []).find(it => it.id === id);
  if (!item) {
    showToast('Data master tidak ditemukan', 'error');
    return;
  }

  pendingDeleteTarget = { category, id, item };

  const modal = document.getElementById('modal-master-delete');
  const subtitleEl = document.getElementById('modal-delete-subtitle');
  const messageEl = document.getElementById('modal-delete-message');

  let itemName = '';
  if (category === 'ruangan') itemName = item.nama || item.kode || 'Ruangan';
  else if (category === 'doctor') itemName = item.nama_dokter || 'Dokter';
  else if (category === 'users') itemName = item.username || 'Petugas';
  else if (category === 'tindakan') itemName = item.nama || 'Tindakan';

  const categoryLabels = {
    ruangan: 'Master Ruangan / Bangsal',
    doctor: 'Master Dokter DPJP',
    users: 'Akun Petugas SIMRS',
    tindakan: 'Master Prosedur Tindakan'
  };

  if (subtitleEl) {
    subtitleEl.textContent = categoryLabels[category] || 'Data Master';
  }

  if (messageEl) {
    messageEl.innerHTML = `
      Apakah Anda yakin ingin menghapus <strong>"${escapeHtml(itemName)}"</strong>?<br>
      <span class="text-[11px] text-slate-500 mt-1 block">Jika data terkait riwayat rekam medis, status otomatis dialihkan menjadi Nonaktif demi menjaga integritas data.</span>
    `;
  }

  if (modal) modal.classList.remove('hidden');
}

export function closeMasterDeleteModal() {
  pendingDeleteTarget = null;
  const modal = document.getElementById('modal-master-delete');
  if (modal) modal.classList.add('hidden');
}

export async function executeDeleteMasterItem(forceHard = true) {
  if (!pendingDeleteTarget) return;
  const { category, id } = pendingDeleteTarget;
  const client = getSupabase();
  const conn = getConnectionState();

  const btnConfirm = document.getElementById('btn-confirm-delete-master');
  const btnText = document.getElementById('btn-confirm-delete-text');
  if (btnConfirm) btnConfirm.disabled = true;
  if (btnText) btnText.textContent = 'Menghapus...';

  try {
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);

    if (client && conn.isConnected && isUuid) {
      const { data: res, error: err } = await client.rpc('siirs_delete_master_data', {
        p_category: category,
        p_id: id,
        p_force_hard_delete: forceHard
      });

      if (err || (res && !res.success)) {
        throw new Error(res?.message || err?.message || 'Gagal menghapus data master');
      }

      if (res.action === 'soft_delete') {
        const target = (masterCache[category] || []).find(it => it.id === id);
        if (target) {
          if (category === 'doctor') {
            target.status = false;
            target.status_aktif = false;
          } else {
            target.aktif = false;
          }
        }
        showToast(res.message || 'Status data diubah menjadi nonaktif', 'info');
      } else {
        masterCache[category] = (masterCache[category] || []).filter(it => it.id !== id);
        showToast(res.message || 'Data master berhasil dihapus', 'success');
      }
    } else {
      masterCache[category] = (masterCache[category] || []).filter(it => it.id !== id);
      showToast('Data berhasil dihapus dari memori', 'success');
    }

    closeMasterDeleteModal();
    renderMasterTable(category);
  } catch (err) {
    console.error('Error executeDeleteMasterItem:', err);
    showToast(err.message || 'Gagal menghapus data master', 'error');
  } finally {
    if (btnConfirm) btnConfirm.disabled = false;
    if (btnText) btnText.textContent = 'Ya, Hapus Data';
  }
}

// =========================================================================
// HELPER INTERNAL & DATA CADANGAN (OFFLINE RESILIENCE)
// =========================================================================
function escapeHtml(str) {
  if (typeof str !== 'string') return str ?? '';
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function getRoleDisplayBadge(role) {
  const map = {
    admin: '<span class="px-2 py-0.5 rounded-md text-[10px] font-black uppercase bg-blue-100 text-blue-800 border border-blue-200">Admin Yanmed</span>',
    perawat: '<span class="px-2 py-0.5 rounded-md text-[10px] font-black uppercase bg-purple-100 text-purple-800 border border-purple-200">Perawat Bangsal</span>',
    cathlab: '<span class="px-2 py-0.5 rounded-md text-[10px] font-black uppercase bg-cyan-100 text-cyan-800 border border-cyan-200">Petugas Cathlab</span>',
    depo_farmasi: '<span class="px-2 py-0.5 rounded-md text-[10px] font-black uppercase bg-amber-100 text-amber-800 border border-amber-200">Depo Farmasi</span>',
    distributor: '<span class="px-2 py-0.5 rounded-md text-[10px] font-black uppercase bg-slate-100 text-slate-700 border border-slate-200">Distributor</span>'
  };
  return map[role] || `<span class="px-2 py-0.5 rounded-md text-[10px] font-black uppercase bg-slate-100 text-slate-700">${escapeHtml(role || 'User')}</span>`;
}

function getRoleScopeDescription(role) {
  const map = {
    admin: 'Akses penuh seluruh 22 bangsal, rekapitulasi BOR & audit log',
    perawat: 'Akses manajemen tempat tidur bangsal penugasan aktif',
    cathlab: 'Akses lembar kerja tindakan intervensi vaskular Cathlab',
    depo_farmasi: 'Akses stok obat & alokasi barang farmasi',
    distributor: 'Portal pengiriman barang & konfirmasi retur nota'
  };
  return map[role] || 'Hak akses umum SIMRS';
}

function getFallbackDoctors() {
  return [
    { id: '1', nama_dokter: 'dr. M. Faishal Riza, SpJP(K), FIHA, FAPSC, FAPSIC, FAsCC, FSC', spesialis: 'Kardiologis Intervensi', kontak: '087851134664', status: true },
    { id: '2', nama_dokter: 'dr. Andrianus Oktovianto, SpJP, FIHA', spesialis: 'Kardiologi', kontak: '081703404101', status: true },
    { id: '3', nama_dokter: 'dr. Isnaini, SpJP (K), FIHA, FAPSC, FAsCC', spesialis: 'Kardiologi', kontak: '08113456622', status: true },
    { id: '4', nama_dokter: 'dr. Achmad Lefi, SpJP(K), FIHA', spesialis: 'Kardiologi & Vaskular', kontak: '081230112233', status: true }
  ];
}

function getFallbackUsers() {
  return [
    { id: '1', username: '199204152020121004', role: 'admin', created_at: '2026-03-12T01:55:13Z' },
    { id: '2', username: 'cathlab', role: 'cathlab', created_at: '2026-03-27T00:48:18Z' },
    { id: '3', username: 'suci', role: 'depo_farmasi', created_at: '2026-03-25T02:26:33Z' },
    { id: '4', username: 'desi', role: 'depo_farmasi', created_at: '2026-03-25T03:49:29Z' },
    { id: '5', username: 'ayu', role: 'distributor', created_at: '2026-03-19T08:07:20Z' }
  ];
}

function getFallbackTindakan() {
  return [
    { id: '1', nama: 'ABLASI', urutan: 10, aktif: true },
    { id: '2', nama: 'ANGIOPLASTY', urutan: 20, aktif: true },
    { id: '3', nama: 'ARTERIOGRAPHY', urutan: 30, aktif: true },
    { id: '4', nama: 'CORONARY ANGIOGRAPHY (CAG)', urutan: 40, aktif: true },
    { id: '5', nama: 'PERCUTANEOUS CORONARY INTERVENTION (PCI)', urutan: 50, aktif: true },
    { id: '6', nama: 'PACEMAKER PERMANENT (PPM)', urutan: 60, aktif: true }
  ];
}
