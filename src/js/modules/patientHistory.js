import {
  lookupPatientByNorm,
  lookupVisitDetailById,
  openSimrsDocumentWindow,
  searchPatientsInSimrs,
  checkSimrsHealth,
  getGatewayConfig,
  saveGatewayConfig,
  sanitizeNorm
} from '../services/bdrsApi.js';
import { escapeHtml } from '../ui/sanitize.js';
import { showToast } from '../ui/toast.js';
import { switchTab } from '../ui/navigation.js';
import { appState } from '../state.js';

const RECENT_STORAGE_KEY = 'siirs_recent_history_rms';
const MAX_RECENT_ITEMS = 8;

const historyState = {
  initialized: false,
  searchQuery: '',
  searchResults: [],
  searchTotal: 0,
  searchSource: '',
  selectedNorm: '',
  selectedRecord: null,
  activeSubTab: 'utama',
  pmTypeFilter: 'ALL',
  pmSearchText: '',
  loadingSearch: false,
  loadingDetail: false
};

const visitModalState = {
  open: false,
  type: 'ri',
  row: null,
  activeTab: 'diagnosa',
  loading: false,
  error: '',
  detail: null,
  cached: false,
  latencyMs: null
};

function loadRecentNorms() {
  try {
    const raw = sessionStorage.getItem(RECENT_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveRecentNorm(norm, name) {
  const cleanNorm = sanitizeNorm(norm);
  if (!cleanNorm) return;
  const list = loadRecentNorms().filter((item) => item.norm !== cleanNorm);
  list.unshift({ norm: cleanNorm, name: String(name || '').trim() });
  try {
    sessionStorage.setItem(RECENT_STORAGE_KEY, JSON.stringify(list.slice(0, MAX_RECENT_ITEMS)));
  } catch {
    // Abaikan jika storage penuh atau dibatasi browser
  }
  renderRecentNormChips();
}

function renderRecentNormChips() {
  const container = document.getElementById('hp-recent-chips');
  const wrapper = document.getElementById('hp-recent-wrapper');
  if (!container || !wrapper) return;

  const recent = loadRecentNorms();
  if (recent.length === 0) {
    wrapper.classList.add('hidden');
    container.innerHTML = '';
    return;
  }

  wrapper.classList.remove('hidden');
  container.innerHTML = recent.map((item) => {
    const isActive = item.norm === historyState.selectedNorm;
    const cls = isActive
      ? 'bg-blue-700 text-white border-blue-700'
      : 'bg-white text-slate-700 border-slate-200 hover:border-blue-400 hover:bg-blue-50';
    return `
      <button type="button" onclick="selectHistoryPasienNorm('${escapeHtml(item.norm)}')"
        class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition cursor-pointer ${cls}"
        title="Buka semua data No. RM ${escapeHtml(item.norm)}">
        <span class="font-mono font-extrabold tabular-nums">${escapeHtml(item.norm)}</span>
        ${item.name ? `<span class="max-w-[140px] truncate opacity-85">${escapeHtml(item.name)}</span>` : ''}
      </button>
    `;
  }).join('');
}

function renderConnectionBadge(status, label, detail = '') {
  const badge = document.getElementById('hp-connection-badge');
  if (!badge) return;

  const styles = {
    checking: 'bg-slate-800 text-slate-200 border-slate-700',
    simrs: 'bg-emerald-950/90 text-emerald-200 border-emerald-700/70',
    bdrs: 'bg-amber-950/90 text-amber-200 border-amber-700/70',
    offline: 'bg-rose-950/90 text-rose-200 border-rose-700/70'
  };
  const dotStyles = {
    checking: 'bg-slate-400 animate-pulse',
    simrs: 'bg-emerald-400',
    bdrs: 'bg-amber-400',
    offline: 'bg-rose-400'
  };

  badge.className = `inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-[11px] font-bold ${styles[status] || styles.checking}`;
  badge.title = detail || label;
  badge.innerHTML = `
    <span class="w-2 h-2 rounded-full shrink-0 ${dotStyles[status] || dotStyles.checking}"></span>
    <span>${escapeHtml(label)}</span>
  `;
}

function updateGatewayButtonState() {
  const dot = document.getElementById('hp-gateway-config-dot');
  const btn = document.getElementById('hp-btn-gateway-settings');
  const cfg = getGatewayConfig();
  const isCustom = Boolean(cfg.customUrl || cfg.hasToken);
  if (dot) {
    dot.classList.toggle('hidden', !isCustom);
  }
  if (btn) {
    btn.title = isCustom
      ? `Gateway kustom aktif: ${cfg.activeOrigin}${cfg.hasToken ? ' (dengan token)' : ''}`
      : `Pengaturan URL & Token Gateway (aktif: ${cfg.activeOrigin})`;
  }
}

export async function checkHistorySimrsConnection(force = false) {
  updateGatewayButtonState();
  renderConnectionBadge('checking', 'Memeriksa SIMRS...');
  const health = await checkSimrsHealth();
  if (health.authRequired || health.status === 401 || health.code === 401) {
    renderConnectionBadge('offline', 'Perlu Token Gateway', health.message || 'Masukkan token autentikasi di Pengaturan Gateway.');
    if (force) showToast(health.message || 'Gateway SIMRS memerlukan token autentikasi. Buka Pengaturan Gateway.', 'warning');
    return false;
  }
  if (health.simrs?.authenticated) {
    const ms = health.simrs.latency_ms ? ` (${health.simrs.latency_ms} ms)` : '';
    const authTag = health.auth_protected ? ' • Terproteksi' : '';
    renderConnectionBadge('simrs', `SIMRS Aktif${ms}${authTag}`, `Gateway: ${health.baseUrl} -> ${health.simrs.base}`);
    if (force) showToast('Koneksi SIMRS RSUD aktif dan siap digunakan.', 'success');
    return true;
  }
  if (health.bdrs?.reachable) {
    renderConnectionBadge('bdrs', 'Mode Fallback BDRS', health.simrs?.error || 'SIMRS belum aktif, memakai API BDRS');
    if (force) showToast('SIMRS belum merespons, sistem memakai fallback BDRS.', 'warning');
    return true;
  }
  renderConnectionBadge('offline', 'Gateway Offline', health.error || 'Jalankan JALANKAN_SIIRS.bat di jaringan RS atau atur URL Gateway.');
  if (force) showToast(health.error || 'Gateway SIMRS tidak terjangkau.', 'error');
  return false;
}

export function initHistoryPasienTab() {
  renderRecentNormChips();
  updateGatewayButtonState();
  if (!historyState.initialized) {
    historyState.initialized = true;
    checkHistorySimrsConnection(false);
  }
  setTimeout(() => {
    const input = document.getElementById('hp-search-input');
    if (input && !historyState.selectedNorm) input.focus();
  }, 80);
}

function getTriageBadgeClass(triage) {
  const t = String(triage || '').toLowerCase();
  if (t.includes('merah') || t.includes('resusitasi') || t.includes('1') || t.includes('2')) {
    return 'bg-rose-50 text-rose-800 border-rose-200';
  }
  if (t.includes('kuning') || t.includes('3') || t.includes('4')) {
    return 'bg-amber-50 text-amber-800 border-amber-200';
  }
  if (t.includes('hijau') || t.includes('5')) {
    return 'bg-emerald-50 text-emerald-800 border-emerald-200';
  }
  if (t.includes('hitam') || t.includes('doa')) {
    return 'bg-slate-800 text-white border-slate-700';
  }
  return 'bg-slate-100 text-slate-700 border-slate-200';
}

function renderSearchTable() {
  const tbody = document.getElementById('hp-search-tbody');
  const countEl = document.getElementById('hp-search-count');
  const tableWrap = document.getElementById('hp-search-results-card');
  if (!tbody || !tableWrap) return;

  if (historyState.loadingSearch) {
    tableWrap.classList.remove('hidden');
    if (countEl) countEl.textContent = 'Mencari di SIMRS...';
    tbody.innerHTML = `
      <tr>
        <td colspan="7" class="py-8 text-center text-slate-500 text-xs font-semibold">
          Mengambil daftar pasien dari SIMRS RSUD...
        </td>
      </tr>
    `;
    return;
  }

  const rows = historyState.searchResults;
  if (!historyState.searchQuery && rows.length === 0) {
    tableWrap.classList.add('hidden');
    return;
  }

  tableWrap.classList.remove('hidden');
  if (countEl) {
    const srcLabel = historyState.searchSource === 'BDRS_SIMRS' ? 'BDRS' : 'SIMRS';
    countEl.textContent = `${rows.length} ditampilkan dari ${historyState.searchTotal} hasil (${srcLabel})`;
  }

  if (rows.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="7" class="py-8 text-center text-slate-500 text-xs">
          <div class="font-bold text-slate-700">Pasien dengan kata kunci "${escapeHtml(historyState.searchQuery)}" tidak ditemukan.</div>
          <div class="text-[11px] text-slate-500 mt-1">Periksa kembali No. RM atau ejaan nama pasien.</div>
        </td>
      </tr>
    `;
    return;
  }

  tbody.innerHTML = rows.map((row) => {
    const norm = row.norm || '';
    const isSelected = norm && norm === historyState.selectedNorm;
    const rowBg = isSelected ? 'bg-blue-50/80' : 'hover:bg-slate-50';
    const jkBadge = row.jenkel === 'L' || row.jk === 'Laki-laki'
      ? '<span class="px-1.5 py-0.5 rounded bg-sky-50 text-sky-800 border border-sky-200 font-bold text-[10px]">L</span>'
      : row.jenkel === 'P' || row.jk === 'Perempuan'
        ? '<span class="px-1.5 py-0.5 rounded bg-rose-50 text-rose-800 border border-rose-200 font-bold text-[10px]">P</span>'
        : '<span class="text-slate-400">-</span>';

    const aktifText = String(row.aktif || '').toLowerCase();
    const statusBadge = aktifText === 'y'
      ? '<span class="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold">Aktif</span>'
      : aktifText === 't' || aktifText === 'n'
        ? '<span class="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 border border-slate-200 text-[10px] font-bold">Nonaktif</span>'
        : '<span class="text-slate-400 text-[10px]">-</span>';

    return `
      <tr class="border-b border-slate-100 transition ${rowBg}">
        <td class="py-2.5 px-3 whitespace-nowrap">
          <button type="button" onclick="selectHistoryPasienNorm('${escapeHtml(norm)}')"
            class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg font-mono text-xs font-extrabold tabular-nums transition cursor-pointer ${
              isSelected
                ? 'bg-blue-700 text-white shadow-xs'
                : 'bg-blue-50 text-blue-800 border border-blue-200 hover:bg-blue-700 hover:text-white hover:border-blue-700'
            }"
            title="Klik No. RM ${escapeHtml(norm)} untuk menampilkan semua data pasien">
            <span>${escapeHtml(norm || '-')}</span>
          </button>
        </td>
        <td class="py-2.5 px-3 font-mono text-[11px] text-slate-600 whitespace-nowrap tabular-nums">
          ${escapeHtml(row.nik || '-')}
        </td>
        <td class="py-2.5 px-3">
          <button type="button" onclick="selectHistoryPasienNorm('${escapeHtml(norm)}')"
            class="text-left font-extrabold text-slate-900 hover:text-blue-700 transition cursor-pointer">
            ${escapeHtml(row.name || '-')}
          </button>
          ${row.tglLahir ? `<div class="text-[10px] text-slate-500">Lahir: ${escapeHtml(row.tglLahir)}</div>` : ''}
        </td>
        <td class="py-2.5 px-3 text-[11px] text-slate-700 whitespace-nowrap">
          ${escapeHtml(row.usiaDetail || row.age || '-')}
        </td>
        <td class="py-2.5 px-2 text-center whitespace-nowrap">${jkBadge}</td>
        <td class="py-2.5 px-3 text-[11px] text-slate-600 max-w-xs truncate" title="${escapeHtml(row.alamatLengkap || row.alamat || '')}">
          ${escapeHtml(row.alamatLengkap || row.alamat || '-')}
        </td>
        <td class="py-2.5 px-3 whitespace-nowrap">
          <div class="flex items-center gap-1.5">
            <span class="text-[11px] font-semibold text-slate-700">${escapeHtml(row.jenisPasien || row.caraBayar || '-')}</span>
            ${statusBadge}
          </div>
        </td>
      </tr>
    `;
  }).join('');
}

export async function searchHistoryPasien(event) {
  if (event && typeof event.preventDefault === 'function') event.preventDefault();

  const input = document.getElementById('hp-search-input');
  const query = String(input?.value || '').trim();
  if (!query) {
    showToast('Masukkan No. RM atau nama pasien terlebih dahulu.', 'warning');
    input?.focus();
    return;
  }

  historyState.searchQuery = query;
  historyState.loadingSearch = true;
  renderSearchTable();

  const btn = document.getElementById('hp-search-btn');
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Mencari...';
  }

  try {
    const res = await searchPatientsInSimrs(query, { limit: 25 });
    historyState.loadingSearch = false;

    if (!res.ok) {
      historyState.searchResults = [];
      historyState.searchTotal = 0;
      renderSearchTable();
      showToast(res.message || 'Pencarian SIMRS gagal.', 'error');
      return;
    }

    historyState.searchResults = res.results || [];
    historyState.searchTotal = res.total || historyState.searchResults.length;
    historyState.searchSource = res.source || 'SIMRS_HISTORY';
    renderSearchTable();

    const numericQuery = sanitizeNorm(query);
    const isPureNorm = numericQuery && numericQuery === query.replace(/\s+/g, '');

    if (historyState.searchResults.length === 1) {
      await selectHistoryPasienNorm(historyState.searchResults[0].norm, { scrollToDetail: false });
    } else if (isPureNorm) {
      const exact = historyState.searchResults.find((item) => item.norm === numericQuery);
      if (exact) {
        await selectHistoryPasienNorm(exact.norm, { scrollToDetail: false });
      } else if (historyState.searchResults.length === 0) {
        await selectHistoryPasienNorm(numericQuery, { scrollToDetail: false });
      }
    }
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = 'Cari SIMRS';
    }
  }
}

export function resetHistoryPasienSearch() {
  const input = document.getElementById('hp-search-input');
  if (input) input.value = '';
  historyState.searchQuery = '';
  historyState.searchResults = [];
  historyState.searchTotal = 0;
  historyState.selectedNorm = '';
  historyState.selectedRecord = null;
  historyState.pmTypeFilter = 'ALL';
  historyState.pmSearchText = '';
  renderSearchTable();
  renderRecentNormChips();
  renderDetailWorkspace();
  input?.focus();
}

export async function selectHistoryPasienNorm(rawNorm, { refresh = false, scrollToDetail = true } = {}) {
  const norm = sanitizeNorm(rawNorm);
  if (!norm) {
    showToast('No. RM tidak valid.', 'warning');
    return;
  }

  historyState.selectedNorm = norm;
  historyState.loadingDetail = true;
  historyState.pmTypeFilter = 'ALL';
  historyState.pmSearchText = '';
  renderSearchTable();
  renderRecentNormChips();
  renderDetailWorkspace();

  const res = await lookupPatientByNorm(norm, { refresh, includeHistory: true, limit: 80 });
  historyState.loadingDetail = false;

  if (!res.ok || !res.found || !res.data) {
    historyState.selectedRecord = {
      error: res.message || `Data pasien No. RM ${norm} tidak ditemukan.`,
      offline: Boolean(res.offline),
      norm
    };
    renderDetailWorkspace();
    showToast(historyState.selectedRecord.error, res.offline ? 'error' : 'warning');
    return;
  }

  historyState.selectedRecord = {
    data: res.data,
    raw: res.raw || null,
    source: res.source || res.data.source || 'SIMRS_HISTORY',
    cached: Boolean(res.cached),
    latencyMs: res.latencyMs || null,
    loadedAt: new Date()
  };

  // Jika pengguna klik No. RM langsung (mis. dari chip riwayat / modul lain), tampilkan juga di tabel daftar agar konsisten
  if (!historyState.searchResults.some((item) => item.norm === norm)) {
    historyState.searchQuery = norm;
    historyState.searchResults = [{ ...res.data, raw: res.raw || null }];
    historyState.searchTotal = 1;
    historyState.searchSource = historyState.selectedRecord.source;
    const input = document.getElementById('hp-search-input');
    if (input) input.value = norm;
  }

  saveRecentNorm(norm, res.data.name);
  renderSearchTable();
  renderDetailWorkspace();

  if (scrollToDetail) {
    const detailEl = document.getElementById('hp-detail-workspace');
    detailEl?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}

export function refreshActiveHistoryPasien() {
  if (!historyState.selectedNorm) return;
  selectHistoryPasienNorm(historyState.selectedNorm, { refresh: true, scrollToDetail: false });
}

export function switchHistoryDetailSubTab(subTab) {
  historyState.activeSubTab = subTab;
  renderDetailSubTabs();
}

export function filterHistoryPenunjang(typeFilter, queryText) {
  if (typeof typeFilter === 'string') historyState.pmTypeFilter = typeFilter;
  if (typeof queryText === 'string') historyState.pmSearchText = queryText;
  renderPenunjangBody();
}

function renderDataUtamaTab(patient, raw) {
  const fieldRow = (label, value, mono = false) => `
    <div class="flex items-start justify-between gap-3 py-1.5 border-b border-slate-100 last:border-b-0">
      <span class="text-[11px] font-semibold text-slate-500 shrink-0">${escapeHtml(label)}</span>
      <span class="text-xs font-bold text-slate-900 text-right break-words ${mono ? 'font-mono tabular-nums' : ''}">${escapeHtml(value || '—')}</span>
    </div>
  `;

  const rawEntries = raw && typeof raw === 'object' ? Object.entries(raw) : [];
  const rawTableHtml = rawEntries.length > 0 ? `
    <details class="mt-4 rounded-xl border border-slate-200 bg-slate-50/70">
      <summary class="px-4 py-2.5 text-xs font-bold text-slate-700 cursor-pointer select-none hover:text-blue-700 flex items-center justify-between">
        <span>Inspeksi Seluruh Kolom Asli SIMRS (${rawEntries.length} field)</span>
        <span class="text-[10px] font-semibold text-slate-500">Klik untuk buka / tutup</span>
      </summary>
      <div class="border-t border-slate-200 overflow-x-auto bg-white rounded-b-xl">
        <table class="w-full text-[11px] text-left border-collapse">
          <thead class="bg-slate-100 text-slate-600 uppercase text-[10px]">
            <tr>
              <th class="py-2 px-3 border-b border-slate-200 w-1/3">Nama Field SIMRS</th>
              <th class="py-2 px-3 border-b border-slate-200">Nilai</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-100">
            ${rawEntries.map(([key, val]) => `
              <tr class="hover:bg-slate-50">
                <td class="py-1.5 px-3 font-mono font-semibold text-slate-600">${escapeHtml(key)}</td>
                <td class="py-1.5 px-3 text-slate-900 font-medium break-all">${escapeHtml(val === null || val === undefined || val === '' ? '—' : String(val))}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </details>
  ` : '';

  return `
    <div class="grid grid-cols-1 lg:grid-cols-3 gap-4">
      <div class="rounded-xl border border-slate-200 bg-white p-4">
        <h4 class="text-[11px] font-extrabold uppercase tracking-wider text-slate-500 mb-2.5">Identitas Pasien</h4>
        ${fieldRow('No. Rekam Medis', patient.norm, true)}
        ${fieldRow('ID Pasien SIMRS', patient.idSimrs, true)}
        ${fieldRow('Nama Lengkap', patient.name)}
        ${fieldRow('Sebutan', patient.sebutan)}
        ${fieldRow('NIK', patient.nik, true)}
        ${fieldRow('Jenis Kelamin', patient.jk || patient.jenkel)}
        ${fieldRow('Tempat / Tgl Lahir', [patient.tempatLahir, patient.tglLahir].filter(Boolean).join(', '))}
        ${fieldRow('Usia Detail', patient.usiaDetail || patient.age)}
        ${fieldRow('Status Pernikahan', patient.statusKawin)}
      </div>

      <div class="rounded-xl border border-slate-200 bg-white p-4">
        <h4 class="text-[11px] font-extrabold uppercase tracking-wider text-slate-500 mb-2.5">Kontak &amp; Domisili</h4>
        ${fieldRow('No. HP', patient.noHp || patient.noTelp, true)}
        ${fieldRow('No. Telepon Rumah', patient.noTelpRumah, true)}
        ${fieldRow('Alamat', patient.alamat)}
        ${fieldRow('Kelurahan / Desa', patient.kelurahan)}
        ${fieldRow('Kecamatan', patient.kecamatan)}
        ${fieldRow('Kota / Kabupaten', patient.kota)}
        ${fieldRow('Provinsi', patient.propinsi)}
        ${fieldRow('Negara', patient.negara)}
      </div>

      <div class="rounded-xl border border-slate-200 bg-white p-4">
        <h4 class="text-[11px] font-extrabold uppercase tracking-wider text-slate-500 mb-2.5">Klinis &amp; Penjaminan</h4>
        ${fieldRow('Jenis Pasien', patient.jenisPasien)}
        ${fieldRow('Cara Bayar', patient.caraBayar || patient.pembiayaan)}
        ${fieldRow('Golongan Darah', patient.golDarah)}
        ${fieldRow('Berat / Tinggi Badan', `${patient.bb || '0'} kg / ${patient.tb || '0'} cm`)}
        ${fieldRow('DPJP Terakhir', patient.dpjp)}
        ${fieldRow('Unit / Ruang Terakhir', [patient.ruangTerakhir, patient.bedTerakhir, patient.kelasTerakhir].filter(Boolean).join(' • '))}
        ${fieldRow('Triage IGD Terakhir', patient.triageIgdTerakhir)}
        ${fieldRow('Status RM / Aktif', [patient.aktif === 'y' ? 'Aktif' : patient.aktif, patient.normAktif ? `RM Aktif: ${patient.normAktif}` : ''].filter(Boolean).join(' • '))}
        ${fieldRow('Tempat Menaruh / Ket.', [patient.tempatMenaruh, patient.keterangan].filter(Boolean).join(' • '))}
      </div>
    </div>
    ${rawTableHtml}
  `;
}

function renderRawatInapTab(rows) {
  if (!rows || rows.length === 0) {
    return `<div class="py-10 text-center text-xs text-slate-500">Belum ada riwayat Rawat Inap tercatat di SIMRS untuk pasien ini.</div>`;
  }
  return `
    <div class="space-y-2">
      <div class="flex items-center justify-between text-[11px] text-slate-500">
        <span>Klik salah satu baris Rawat Inap untuk membuka modal <strong>Detail History</strong> (Diagnosa, Procedure, Tindakan, Penunjang Medis, Terapi, SOAP, Catatan Keperawatan, Laporan Operasi).</span>
      </div>
      <div class="overflow-x-auto rounded-xl border border-slate-200">
        <table class="w-full text-xs text-left border-collapse">
          <thead class="bg-slate-100 text-slate-600 text-[10px] uppercase tracking-wider border-b border-slate-200">
            <tr>
              <th class="py-2.5 px-3">No. Pendaftaran</th>
              <th class="py-2.5 px-3">Masuk (MRS)</th>
              <th class="py-2.5 px-3">Keluar (KRS)</th>
              <th class="py-2.5 px-3">Ruang / Kamar / Bed</th>
              <th class="py-2.5 px-3">Kelas</th>
              <th class="py-2.5 px-3">DPJP</th>
              <th class="py-2.5 px-3">Cara Bayar</th>
              <th class="py-2.5 px-3 text-right">Detail</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-100 bg-white">
            ${rows.map((r, idx) => `
              <tr onclick="openVisitHistoryDetailModal('ri', ${idx})"
                class="hover:bg-blue-50/70 transition cursor-pointer group"
                title="Klik untuk membuka Detail History Rawat Inap">
                <td class="py-2.5 px-3 font-mono text-[11px] font-bold text-blue-800 group-hover:underline whitespace-nowrap">${escapeHtml(r.pendaftaran_no || '-')}</td>
                <td class="py-2.5 px-3 font-mono text-[11px] text-slate-800 whitespace-nowrap tabular-nums">${escapeHtml(r.jam_masuk || r.tgl_masuk || '-')}</td>
                <td class="py-2.5 px-3 whitespace-nowrap">
                  ${r.masih_dirawat
                    ? '<span class="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200 text-[10px] font-extrabold">Masih Dirawat</span>'
                    : `<span class="font-mono text-[11px] text-slate-600 tabular-nums">${escapeHtml(r.tgl_keluar || '-')}</span>`}
                </td>
                <td class="py-2.5 px-3">
                  <div class="font-bold text-slate-900">${escapeHtml(r.ruang || '-')}</div>
                  <div class="text-[10px] text-slate-500">${escapeHtml([r.kamar, r.bed].filter(Boolean).join(' • ') || '-')}</div>
                </td>
                <td class="py-2.5 px-3 text-[11px] font-semibold text-slate-700 whitespace-nowrap">${escapeHtml(r.kelas || '-')}</td>
                <td class="py-2.5 px-3 text-[11px] font-semibold text-slate-800">${escapeHtml(r.dpjp || '-')}</td>
                <td class="py-2.5 px-3 text-[11px] text-slate-700 whitespace-nowrap">${escapeHtml(r.cara_bayar || '-')}</td>
                <td class="py-2.5 px-3 text-right whitespace-nowrap">
                  <span class="inline-flex items-center px-2 py-1 rounded-md bg-blue-50 group-hover:bg-blue-700 text-blue-800 group-hover:text-white border border-blue-200 group-hover:border-blue-700 text-[10px] font-bold transition">
                    Lihat Detail
                  </span>
                </td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

function renderIgdTab(rows) {
  if (!rows || rows.length === 0) {
    return `<div class="py-10 text-center text-xs text-slate-500">Belum ada riwayat kunjungan Rawat Darurat (IGD) di SIMRS.</div>`;
  }
  return `
    <div class="space-y-2">
      <div class="text-[11px] text-slate-500">
        Klik baris kunjungan IGD untuk membuka modal <strong>Detail History Rawat Darurat</strong> (Diagnosa, Procedure, Tindakan, Penunjang Medis, Terapi, SOAP).
      </div>
      <div class="overflow-x-auto rounded-xl border border-slate-200">
        <table class="w-full text-xs text-left border-collapse">
          <thead class="bg-slate-100 text-slate-600 text-[10px] uppercase tracking-wider border-b border-slate-200">
            <tr>
              <th class="py-2.5 px-3">No. Pendaftaran</th>
              <th class="py-2.5 px-3">Waktu MRS</th>
              <th class="py-2.5 px-3">Waktu KRS</th>
              <th class="py-2.5 px-3">Triage</th>
              <th class="py-2.5 px-3">Kondisi MRS</th>
              <th class="py-2.5 px-3">Kondisi KRS</th>
              <th class="py-2.5 px-3">Cara Bayar</th>
              <th class="py-2.5 px-3 text-right">Detail</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-100 bg-white">
            ${rows.map((r, idx) => `
              <tr onclick="openVisitHistoryDetailModal('igd', ${idx})"
                class="hover:bg-blue-50/70 transition cursor-pointer group"
                title="Klik untuk membuka Detail History Rawat Darurat">
                <td class="py-2.5 px-3 font-mono text-[11px] font-bold text-blue-800 group-hover:underline whitespace-nowrap">${escapeHtml(r.pendaftaran_no || '-')}</td>
                <td class="py-2.5 px-3 font-mono text-[11px] text-slate-800 whitespace-nowrap tabular-nums">${escapeHtml(r.jam_mrs || r.tgl_mrs || '-')}</td>
                <td class="py-2.5 px-3 font-mono text-[11px] text-slate-600 whitespace-nowrap tabular-nums">${escapeHtml(r.tgl_krs || '-')}</td>
                <td class="py-2.5 px-3 whitespace-nowrap">
                  <span class="px-2 py-0.5 rounded-md border text-[10px] font-bold ${getTriageBadgeClass(r.triage)}">${escapeHtml(r.triage || '-')}</span>
                </td>
                <td class="py-2.5 px-3 text-[11px] text-slate-700">${escapeHtml(r.kondisi_mrs || '-')}</td>
                <td class="py-2.5 px-3 text-[11px] text-slate-700">${escapeHtml(r.kondisi_krs || '-')}</td>
                <td class="py-2.5 px-3 text-[11px] text-slate-700 whitespace-nowrap">${escapeHtml(r.cara_bayar || '-')}</td>
                <td class="py-2.5 px-3 text-right whitespace-nowrap">
                  <span class="inline-flex items-center px-2 py-1 rounded-md bg-blue-50 group-hover:bg-blue-700 text-blue-800 group-hover:text-white border border-blue-200 group-hover:border-blue-700 text-[10px] font-bold transition">
                    Lihat Detail
                  </span>
                </td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

function renderRawatJalanTab(rows) {
  if (!rows || rows.length === 0) {
    return `<div class="py-10 text-center text-xs text-slate-500">Belum ada riwayat kunjungan Rawat Jalan di SIMRS.</div>`;
  }
  return `
    <div class="space-y-2">
      <div class="text-[11px] text-slate-500">
        Klik baris Rawat Jalan untuk membuka modal <strong>Detail History Rawat Jalan</strong> (Diagnosa, Procedure, Tindakan, Penunjang Medis, Terapi, SOAP, Konsultasi).
      </div>
      <div class="overflow-x-auto rounded-xl border border-slate-200">
        <table class="w-full text-xs text-left border-collapse">
          <thead class="bg-slate-100 text-slate-600 text-[10px] uppercase tracking-wider border-b border-slate-200">
            <tr>
              <th class="py-2.5 px-3">No. Pendaftaran</th>
              <th class="py-2.5 px-3">Tanggal Kunjungan</th>
              <th class="py-2.5 px-3">Poliklinik / Unit</th>
              <th class="py-2.5 px-3">Dokter Pemeriksa</th>
              <th class="py-2.5 px-3">Cara Bayar</th>
              <th class="py-2.5 px-3">Status Konsul</th>
              <th class="py-2.5 px-3 text-right">Detail</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-100 bg-white">
            ${rows.map((r, idx) => `
              <tr onclick="openVisitHistoryDetailModal('rj', ${idx})"
                class="hover:bg-blue-50/70 transition cursor-pointer group"
                title="Klik untuk membuka Detail History Rawat Jalan">
                <td class="py-2.5 px-3 font-mono text-[11px] font-bold text-blue-800 group-hover:underline whitespace-nowrap">${escapeHtml(r.pendaftaran_no || '-')}</td>
                <td class="py-2.5 px-3 font-mono text-[11px] text-slate-800 whitespace-nowrap tabular-nums">${escapeHtml(r.tgl_kunjungan || '-')}</td>
                <td class="py-2.5 px-3 font-bold text-slate-900">${escapeHtml(r.poli || '-')}</td>
                <td class="py-2.5 px-3 text-[11px] font-semibold text-slate-800">${escapeHtml(r.dokter || '-')}</td>
                <td class="py-2.5 px-3 text-[11px] text-slate-700 whitespace-nowrap">${escapeHtml(r.cara_bayar || '-')}</td>
                <td class="py-2.5 px-3 text-[11px] text-slate-600 whitespace-nowrap">${escapeHtml(r.status_konsul || '-')}</td>
                <td class="py-2.5 px-3 text-right whitespace-nowrap">
                  <span class="inline-flex items-center px-2 py-1 rounded-md bg-blue-50 group-hover:bg-blue-700 text-blue-800 group-hover:text-white border border-blue-200 group-hover:border-blue-700 text-[10px] font-bold transition">
                    Lihat Detail
                  </span>
                </td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

function getFilteredPenunjangRows() {
  const rows = historyState.selectedRecord?.data?.history?.penunjang_medis || [];
  const typeF = historyState.pmTypeFilter;
  const q = historyState.pmSearchText.toLowerCase().trim();

  return rows.filter((r) => {
    const jenis = String(r.jenis || '').toUpperCase();
    if (typeF === 'LAB' && !jenis.includes('LAB')) return false;
    if (typeF === 'RAD' && !jenis.includes('RAD')) return false;
    if (typeF === 'OTHER' && (jenis.includes('LAB') || jenis.includes('RAD'))) return false;

    if (q) {
      const hay = `${r.nama_pemeriksaan || ''} ${r.jenis || ''} ${r.dokter || ''} ${r.hasil || ''} ${r.keterangan || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

function renderPenunjangBody() {
  const tbody = document.getElementById('hp-pm-tbody');
  const countEl = document.getElementById('hp-pm-count');
  if (!tbody) return;

  const filtered = getFilteredPenunjangRows();
  const total = (historyState.selectedRecord?.data?.history?.penunjang_medis || []).length;
  if (countEl) countEl.textContent = `${filtered.length} dari ${total} pemeriksaan`;

  if (filtered.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="5" class="py-8 text-center text-xs text-slate-500">
          Tidak ada pemeriksaan penunjang yang cocok dengan filter.
        </td>
      </tr>
    `;
    return;
  }

  tbody.innerHTML = filtered.map((r) => {
    const allRows = historyState.selectedRecord?.data?.history?.penunjang_medis || [];
    const origIdx = allRows.indexOf(r);
    const jenisUpper = String(r.jenis || '').toUpperCase();
    const jenisCls = jenisUpper.includes('LAB')
      ? 'bg-sky-50 text-sky-800 border-sky-200'
      : jenisUpper.includes('RAD')
        ? 'bg-indigo-50 text-indigo-800 border-indigo-200'
        : 'bg-slate-100 text-slate-700 border-slate-200';
    const clickable = Boolean(r.pendaftaran_id);
    return `
      <tr ${clickable ? `onclick="openVisitHistoryDetailModal('pm', ${origIdx})"` : ''}
        class="${clickable ? 'hover:bg-blue-50/70 cursor-pointer group' : 'hover:bg-slate-50'} transition"
        ${clickable ? 'title="Klik untuk melihat detail & hasil pemeriksaan penunjang"' : ''}>
        <td class="py-2.5 px-3 font-mono text-[11px] text-slate-700 whitespace-nowrap tabular-nums">${escapeHtml(r.tgl_periksa || '-')}</td>
        <td class="py-2.5 px-3 whitespace-nowrap">
          <span class="px-2 py-0.5 rounded-md border text-[10px] font-bold ${jenisCls}">${escapeHtml(r.jenis || '-')}</span>
        </td>
        <td class="py-2.5 px-3 font-bold text-slate-900 group-hover:text-blue-800">${escapeHtml(r.nama_pemeriksaan || '-')}</td>
        <td class="py-2.5 px-3 text-[11px] text-slate-700">${escapeHtml(r.dokter || '-')}</td>
        <td class="py-2.5 px-3 text-[11px] text-slate-700">
          ${escapeHtml([r.hasil, r.keterangan].filter(Boolean).join(' • ') || '-')}
        </td>
      </tr>
    `;
  }).join('');
}

function renderPenunjangTab(rows) {
  if (!rows || rows.length === 0) {
    return `<div class="py-10 text-center text-xs text-slate-500">Belum ada riwayat Penunjang Medis (Lab/Radiologi) di SIMRS.</div>`;
  }

  const pills = [
    { key: 'ALL', label: 'Semua' },
    { key: 'LAB', label: 'Laboratorium' },
    { key: 'RAD', label: 'Radiologi' },
    { key: 'OTHER', label: 'Lainnya' }
  ];

  return `
    <div class="space-y-3">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex items-center gap-1.5 flex-wrap">
          ${pills.map((p) => {
            const active = historyState.pmTypeFilter === p.key;
            return `
              <button type="button" onclick="filterHistoryPenunjang('${p.key}'); switchHistoryDetailSubTab('pm');"
                class="px-2.5 py-1 rounded-lg text-[11px] font-bold border transition cursor-pointer ${
                  active
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                }">${p.label}</button>
            `;
          }).join('')}
        </div>
        <div class="flex items-center gap-2">
          <input type="text" value="${escapeHtml(historyState.pmSearchText)}"
            oninput="filterHistoryPenunjang(undefined, this.value)"
            placeholder="Filter nama pemeriksaan / dokter..."
            class="px-3 py-1.5 rounded-lg border border-slate-200 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 w-56" />
          <span id="hp-pm-count" class="text-[11px] font-semibold text-slate-500 whitespace-nowrap"></span>
        </div>
      </div>

      <div class="overflow-x-auto rounded-xl border border-slate-200">
        <table class="w-full text-xs text-left border-collapse">
          <thead class="bg-slate-100 text-slate-600 text-[10px] uppercase tracking-wider border-b border-slate-200">
            <tr>
              <th class="py-2.5 px-3">Tanggal</th>
              <th class="py-2.5 px-3">Jenis</th>
              <th class="py-2.5 px-3">Nama Pemeriksaan</th>
              <th class="py-2.5 px-3">Dokter</th>
              <th class="py-2.5 px-3">Hasil / Keterangan</th>
            </tr>
          </thead>
          <tbody id="hp-pm-tbody" class="divide-y divide-slate-100 bg-white"></tbody>
        </table>
      </div>
    </div>
  `;
}

function renderRujukanTab(rows) {
  if (!rows || rows.length === 0) {
    return `<div class="py-10 text-center text-xs text-slate-500">Belum ada riwayat rujukan tercatat di SIMRS untuk pasien ini.</div>`;
  }
  return `
    <div class="overflow-x-auto rounded-xl border border-slate-200">
      <table class="w-full text-xs text-left border-collapse">
        <thead class="bg-slate-100 text-slate-600 text-[10px] uppercase tracking-wider border-b border-slate-200">
          <tr>
            <th class="py-2.5 px-3">Tanggal</th>
            <th class="py-2.5 px-3">Nomor Rujukan</th>
            <th class="py-2.5 px-3">Asal</th>
            <th class="py-2.5 px-3">Tujuan</th>
            <th class="py-2.5 px-3">Diagnosa</th>
            <th class="py-2.5 px-3">Keterangan</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-slate-100 bg-white">
          ${rows.map((r) => `
            <tr class="hover:bg-slate-50">
              <td class="py-2.5 px-3 font-mono text-[11px] text-slate-700 whitespace-nowrap tabular-nums">${escapeHtml(r.tanggal || '-')}</td>
              <td class="py-2.5 px-3 font-mono text-[11px] font-bold text-slate-800 whitespace-nowrap">${escapeHtml(r.nomor || '-')}</td>
              <td class="py-2.5 px-3 text-[11px] text-slate-700">${escapeHtml(r.asal || '-')}</td>
              <td class="py-2.5 px-3 text-[11px] font-semibold text-slate-800">${escapeHtml(r.tujuan || '-')}</td>
              <td class="py-2.5 px-3 text-[11px] text-slate-700">${escapeHtml(r.diagnosa || '-')}</td>
              <td class="py-2.5 px-3 text-[11px] text-slate-600">${escapeHtml(r.keterangan || '-')}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
  `;
}

function renderDetailSubTabs() {
  const navEl = document.getElementById('hp-detail-subtabs');
  const bodyEl = document.getElementById('hp-detail-tab-body');
  if (!navEl || !bodyEl || !historyState.selectedRecord?.data) return;

  const patient = historyState.selectedRecord.data;
  const raw = historyState.selectedRecord.raw;
  const h = patient.history;

  const tabs = [
    { id: 'utama', label: 'Data Utama', count: null },
    { id: 'ri', label: 'History Rawat Inap', count: h?.summary?.total_ri ?? h?.rawat_inap?.length ?? 0 },
    { id: 'igd', label: 'History Rawat Darurat', count: h?.summary?.total_igd ?? h?.igd?.length ?? 0 },
    { id: 'rj', label: 'History Rawat Jalan', count: h?.summary?.total_rj ?? h?.rawat_jalan?.length ?? 0 },
    { id: 'pm', label: 'History Penunjang Medis', count: h?.summary?.total_pm ?? h?.penunjang_medis?.length ?? 0 },
    { id: 'rujukan', label: 'Daftar Riwayat Rujukan', count: h?.summary?.total_rujukan ?? h?.rujukan?.length ?? 0 }
  ];

  navEl.innerHTML = tabs.map((t) => {
    const active = historyState.activeSubTab === t.id;
    const countHtml = t.count !== null
      ? `<span class="px-1.5 py-0.5 rounded text-[10px] font-extrabold tabular-nums ${
          active ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'
        }">${t.count}</span>`
      : '';
    return `
      <button type="button" onclick="switchHistoryDetailSubTab('${t.id}')"
        class="px-3 py-2 rounded-lg text-xs font-bold whitespace-nowrap transition inline-flex items-center gap-1.5 cursor-pointer ${
          active
            ? 'bg-blue-700 text-white shadow-xs'
            : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
        }">
        <span>${t.label}</span>
        ${countHtml}
      </button>
    `;
  }).join('');

  if (historyState.activeSubTab === 'utama') {
    bodyEl.innerHTML = renderDataUtamaTab(patient, raw);
  } else if (!h) {
    bodyEl.innerHTML = `
      <div class="py-10 text-center text-xs text-slate-500">
        Riwayat kunjungan lengkap hanya tersedia saat terhubung ke server SIMRS RSUD (saat ini data berasal dari fallback BDRS).
      </div>
    `;
  } else if (historyState.activeSubTab === 'ri') {
    bodyEl.innerHTML = renderRawatInapTab(h.rawat_inap);
  } else if (historyState.activeSubTab === 'igd') {
    bodyEl.innerHTML = renderIgdTab(h.igd);
  } else if (historyState.activeSubTab === 'rj') {
    bodyEl.innerHTML = renderRawatJalanTab(h.rawat_jalan);
  } else if (historyState.activeSubTab === 'pm') {
    bodyEl.innerHTML = renderPenunjangTab(h.penunjang_medis);
    renderPenunjangBody();
  } else if (historyState.activeSubTab === 'rujukan') {
    bodyEl.innerHTML = renderRujukanTab(h.rujukan);
  }
}

function renderDetailWorkspace() {
  const container = document.getElementById('hp-detail-workspace');
  if (!container) return;

  if (historyState.loadingDetail) {
    container.innerHTML = `
      <div class="bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-2 shadow-2xs">
        <div class="w-8 h-8 mx-auto rounded-lg border-2 border-blue-600 border-t-transparent animate-spin"></div>
        <div class="text-sm font-extrabold text-slate-800">Memuat seluruh data No. RM <span class="font-mono">${escapeHtml(historyState.selectedNorm)}</span>...</div>
        <p class="text-xs text-slate-500">Menarik Data Utama, Rawat Inap, IGD, Rawat Jalan, Penunjang Medis, dan Rujukan dari SIMRS.</p>
      </div>
    `;
    return;
  }

  if (!historyState.selectedRecord) {
    container.innerHTML = `
      <div class="bg-white rounded-2xl border border-dashed border-slate-300 p-8 text-center space-y-2">
        <div class="text-sm font-extrabold text-slate-800">Belum ada pasien yang dipilih</div>
        <p class="text-xs text-slate-500 max-w-md mx-auto">
          Cari pasien berdasarkan <strong>No. RM</strong> atau <strong>Nama</strong> pada kotak pencarian di atas, lalu klik <strong>No. RM</strong> pada daftar hasil untuk menampilkan seluruh riwayat medisnya.
        </p>
      </div>
    `;
    return;
  }

  if (historyState.selectedRecord.error) {
    container.innerHTML = `
      <div class="bg-rose-50 rounded-2xl border border-rose-200 p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div class="text-sm font-extrabold text-rose-900">Gagal memuat No. RM ${escapeHtml(historyState.selectedRecord.norm || '')}</div>
          <p class="text-xs text-rose-700 mt-0.5">${escapeHtml(historyState.selectedRecord.error)}</p>
        </div>
        <button type="button" onclick="refreshActiveHistoryPasien()"
          class="px-3.5 py-2 rounded-lg bg-rose-700 hover:bg-rose-800 text-white text-xs font-bold transition cursor-pointer">
          Coba Lagi
        </button>
      </div>
    `;
    return;
  }

  const { data: p, source, cached, latencyMs } = historyState.selectedRecord;
  const sum = p.history?.summary || {};
  const isSimrs = source === 'SIMRS_HISTORY';
  const activeRi = sum.active_ri;

  const statusKunjungan = activeRi?.masih_dirawat
    ? `Dirawat: ${activeRi.ruang}`
    : (p.ruangTerakhir || 'Tidak ada rawat inap aktif');

  container.innerHTML = `
    <div class="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
      <!-- Header Identitas Pasien -->
      <div class="p-4 sm:p-5 border-b border-slate-200 bg-slate-50/70 flex flex-wrap items-start justify-between gap-4">
        <div class="space-y-1.5 min-w-0">
          <div class="flex items-center gap-2 flex-wrap">
            <span class="px-2.5 py-1 rounded-lg bg-blue-700 text-white font-mono text-xs font-extrabold tabular-nums">
              RM ${escapeHtml(p.norm)}
            </span>
            <span class="px-2 py-0.5 rounded-md text-[10px] font-bold border ${
              isSimrs ? 'bg-emerald-50 text-emerald-800 border-emerald-200' : 'bg-amber-50 text-amber-800 border-amber-200'
            }">
              ${isSimrs ? 'Sumber: SIMRS RSUD' : 'Sumber: Fallback BDRS'}
            </span>
            ${p.caraBayar || p.pembiayaan ? `
              <span class="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 border border-slate-200 text-[10px] font-bold">
                ${escapeHtml(p.caraBayar || p.pembiayaan)}
              </span>` : ''}
            ${cached ? '<span class="text-[10px] font-semibold text-slate-400">cache lokal</span>' : ''}
            ${latencyMs ? `<span class="text-[10px] font-mono text-slate-400">${latencyMs} ms</span>` : ''}
          </div>
          <h3 class="text-lg font-extrabold text-slate-900 tracking-tight break-words">
            ${escapeHtml(p.name || 'Nama tidak tercatat')}
          </h3>
          <div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
            ${p.nik ? `<span class="font-mono tabular-nums">NIK: <strong class="text-slate-800">${escapeHtml(p.nik)}</strong></span>` : ''}
            ${p.jk ? `<span>${escapeHtml(p.jk)}</span>` : ''}
            ${p.tglLahir ? `<span>Lahir: <strong class="text-slate-800">${escapeHtml(p.tglLahir)}</strong>${p.usiaDetail || p.age ? ` (${escapeHtml(p.usiaDetail || p.age)})` : ''}</span>` : ''}
            ${p.golDarah ? `<span>Gol. Darah: <strong class="text-slate-800">${escapeHtml(p.golDarah)}</strong></span>` : ''}
          </div>
        </div>

        <div class="flex items-center gap-2 flex-wrap shrink-0">
          <button type="button" onclick="refreshActiveHistoryPasien()"
            class="px-3 py-1.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 text-xs font-bold transition cursor-pointer">
            Segarkan
          </button>
          <button type="button" onclick="copyHistoryPasienSummary()"
            class="px-3 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 text-xs font-bold transition cursor-pointer">
            Salin Ringkasan WA
          </button>
          <button type="button" onclick="printHistoryPasien()"
            class="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition cursor-pointer">
            Cetak Ringkas
          </button>
        </div>
      </div>

      ${isSimrs && p.idSimrs ? `
        <div class="px-4 sm:px-5 py-2 border-b border-slate-200 bg-white flex flex-wrap items-center gap-1.5 text-[11px]">
          <span class="font-bold text-slate-500 mr-1">Dokumen Resmi SIMRS:</span>
          <button type="button" onclick="openSimrsPatientDocument('history')"
            class="px-2.5 py-1 rounded-md border border-slate-200 bg-slate-50 hover:bg-blue-50 hover:border-blue-300 hover:text-blue-800 text-slate-700 font-bold transition cursor-pointer">
            Cetak History
          </button>
          <button type="button" onclick="openSimrsPatientDocument('history_obat')"
            class="px-2.5 py-1 rounded-md border border-slate-200 bg-slate-50 hover:bg-blue-50 hover:border-blue-300 hover:text-blue-800 text-slate-700 font-bold transition cursor-pointer">
            Cetak History + Obat
          </button>
          <button type="button" onclick="openSimrsPatientDocument('rm00rj')"
            class="px-2.5 py-1 rounded-md border border-slate-200 bg-slate-50 hover:bg-blue-50 hover:border-blue-300 hover:text-blue-800 text-slate-700 font-bold transition cursor-pointer">
            RM 00 RJ
          </button>
          <button type="button" onclick="openSimrsPatientDocument('prmrj')"
            class="px-2.5 py-1 rounded-md border border-slate-200 bg-slate-50 hover:bg-blue-50 hover:border-blue-300 hover:text-blue-800 text-slate-700 font-bold transition cursor-pointer">
            PRMRJ
          </button>
        </div>
      ` : ''}

      <!-- Ringkasan Jumlah Kunjungan Nyata dari SIMRS -->
      <div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 border-b border-slate-200 bg-white">
        <div class="p-3">
          <div class="text-[10px] font-bold uppercase text-slate-500">Rawat Inap</div>
          <div class="text-lg font-extrabold text-slate-900 tabular-nums mt-0.5">${sum.total_ri ?? 0}</div>
        </div>
        <div class="p-3">
          <div class="text-[10px] font-bold uppercase text-slate-500">Rawat Darurat (IGD)</div>
          <div class="text-lg font-extrabold text-slate-900 tabular-nums mt-0.5">${sum.total_igd ?? 0}</div>
        </div>
        <div class="p-3">
          <div class="text-[10px] font-bold uppercase text-slate-500">Rawat Jalan</div>
          <div class="text-lg font-extrabold text-slate-900 tabular-nums mt-0.5">${sum.total_rj ?? 0}</div>
        </div>
        <div class="p-3">
          <div class="text-[10px] font-bold uppercase text-slate-500">Penunjang Medis</div>
          <div class="text-lg font-extrabold text-slate-900 tabular-nums mt-0.5">${sum.total_pm ?? 0}</div>
        </div>
        <div class="p-3">
          <div class="text-[10px] font-bold uppercase text-slate-500">Riwayat Rujukan</div>
          <div class="text-lg font-extrabold text-slate-900 tabular-nums mt-0.5">${sum.total_rujukan ?? 0}</div>
        </div>
        <div class="p-3">
          <div class="text-[10px] font-bold uppercase text-slate-500">Unit Terakhir</div>
          <div class="text-xs font-extrabold text-blue-800 truncate mt-1.5" title="${escapeHtml(statusKunjungan)}">${escapeHtml(statusKunjungan)}</div>
        </div>
      </div>

      <!-- Bar Sub-Tab Detail -->
      <div id="hp-detail-subtabs" class="p-3 border-b border-slate-200 bg-slate-50/50 flex items-center gap-1.5 overflow-x-auto no-scrollbar"></div>

      <!-- Konten Sub-Tab Aktif -->
      <div id="hp-detail-tab-body" class="p-4 sm:p-5 bg-white"></div>
    </div>
  `;

  renderDetailSubTabs();
}

export async function copyHistoryPasienSummary() {
  const rec = historyState.selectedRecord;
  if (!rec?.data) return;
  const p = rec.data;
  const sum = p.history?.summary || {};
  const lines = [
    '*HISTORY PASIEN SIMRS — RSUD DR. M. SOEWANDHIE*',
    `• No. RM : ${p.norm}`,
    `• Nama   : ${p.name}`,
    `• NIK    : ${p.nik || '-'}`,
    `• JK/Lhr : ${p.jk || '-'} | ${p.tglLahir || '-'} (${p.usiaDetail || p.age || '-'})`,
    `• Alamat : ${p.alamatLengkap || p.alamat || '-'}`,
    `• Bayar  : ${p.caraBayar || p.pembiayaan || '-'}`,
    `• DPJP   : ${p.dpjp || '-'}`,
    `• Unit   : ${p.ruangTerakhir || '-'} ${p.bedTerakhir ? `(${p.bedTerakhir})` : ''}`.trim(),
    `• Total Kunjungan: RI ${sum.total_ri ?? 0} | IGD ${sum.total_igd ?? 0} | RJ ${sum.total_rj ?? 0} | Penunjang ${sum.total_pm ?? 0} | Rujukan ${sum.total_rujukan ?? 0}`
  ];

  try {
    await navigator.clipboard.writeText(lines.join('\n'));
    showToast(`Ringkasan No. RM ${p.norm} disalin ke clipboard.`, 'success');
  } catch {
    showToast('Gagal menyalin otomatis. Periksa izin clipboard browser.', 'warning');
  }
}

export function printHistoryPasien() {
  const rec = historyState.selectedRecord;
  if (!rec?.data) return;
  const p = rec.data;
  const h = p.history || {};

  const win = window.open('', '_blank', 'width=960,height=740');
  if (!win) {
    showToast('Izinkan popup browser untuk mencetak ringkasan history pasien.', 'warning');
    return;
  }

  const makeTable = (title, headers, rowsHtml) => `
    <h3>${escapeHtml(title)}</h3>
    <table>
      <thead><tr>${headers.map((col) => `<th>${escapeHtml(col)}</th>`).join('')}</tr></thead>
      <tbody>${rowsHtml || `<tr><td colspan="${headers.length}" style="text-align:center;color:#64748b">Tidak ada data</td></tr>`}</tbody>
    </table>
  `;

  const riRows = (h.rawat_inap || []).map((r) => `
    <tr>
      <td>${escapeHtml(r.pendaftaran_no)}</td>
      <td>${escapeHtml(r.jam_masuk || r.tgl_masuk)}</td>
      <td>${escapeHtml(r.masih_dirawat ? 'Masih Dirawat' : r.tgl_keluar)}</td>
      <td>${escapeHtml([r.ruang, r.kamar, r.bed].filter(Boolean).join(' / '))}</td>
      <td>${escapeHtml(r.dpjp)}</td>
      <td>${escapeHtml(r.cara_bayar)}</td>
    </tr>
  `).join('');

  const igdRows = (h.igd || []).map((r) => `
    <tr>
      <td>${escapeHtml(r.pendaftaran_no)}</td>
      <td>${escapeHtml(r.jam_mrs || r.tgl_mrs)}</td>
      <td>${escapeHtml(r.tgl_krs)}</td>
      <td>${escapeHtml(r.triage)}</td>
      <td>${escapeHtml(r.kondisi_krs || r.kondisi_mrs)}</td>
      <td>${escapeHtml(r.cara_bayar)}</td>
    </tr>
  `).join('');

  const rjRows = (h.rawat_jalan || []).slice(0, 30).map((r) => `
    <tr>
      <td>${escapeHtml(r.pendaftaran_no)}</td>
      <td>${escapeHtml(r.tgl_kunjungan)}</td>
      <td>${escapeHtml(r.poli)}</td>
      <td>${escapeHtml(r.dokter)}</td>
      <td>${escapeHtml(r.cara_bayar)}</td>
    </tr>
  `).join('');

  win.document.write(`<!DOCTYPE html>
  <html lang="id"><head><meta charset="utf-8"><title>History Pasien ${escapeHtml(p.norm)}</title>
  <style>
    body{font-family:Segoe UI,Arial,sans-serif;color:#0f172a;margin:24px;font-size:12px}
    h1{font-size:16px;margin:0 0 4px} h3{font-size:13px;margin:18px 0 6px;border-bottom:1px solid #cbd5e1;padding-bottom:3px}
    .meta{display:grid;grid-template-columns:1fr 1fr;gap:4px 20px;margin:12px 0;padding:10px;border:1px solid #cbd5e1;border-radius:6px}
    table{width:100%;border-collapse:collapse;font-size:11px}
    th,td{border:1px solid #cbd5e1;padding:5px 7px;text-align:left;vertical-align:top}
    th{background:#f1f5f9}
    @media print{body{margin:10px}}
  </style></head><body>
    <h1>History Rekam Medis Pasien — RSUD Dr. M. Soewandhie Surabaya</h1>
    <div style="color:#475569;font-size:11px">Dicetak dari SIIRS pada ${new Date().toLocaleString('id-ID')}</div>
    <div class="meta">
      <div><strong>No. RM:</strong> ${escapeHtml(p.norm)}</div>
      <div><strong>NIK:</strong> ${escapeHtml(p.nik || '-')}</div>
      <div><strong>Nama:</strong> ${escapeHtml(p.name)}</div>
      <div><strong>L/P &amp; Tgl Lahir:</strong> ${escapeHtml(p.jk || '-')} / ${escapeHtml(p.tglLahir || '-')} (${escapeHtml(p.usiaDetail || p.age || '-')})</div>
      <div><strong>Alamat:</strong> ${escapeHtml(p.alamatLengkap || p.alamat || '-')}</div>
      <div><strong>Cara Bayar:</strong> ${escapeHtml(p.caraBayar || p.pembiayaan || '-')}</div>
    </div>
    ${makeTable(`History Rawat Inap (${(h.rawat_inap || []).length})`, ['No. Daftar', 'Masuk', 'Keluar', 'Ruang / Bed', 'DPJP', 'Bayar'], riRows)}
    ${makeTable(`History Rawat Darurat / IGD (${(h.igd || []).length})`, ['No. Daftar', 'MRS', 'KRS', 'Triage', 'Kondisi', 'Bayar'], igdRows)}
    ${makeTable(`History Rawat Jalan (${(h.rawat_jalan || []).length})`, ['No. Daftar', 'Tanggal', 'Poliklinik', 'Dokter', 'Bayar'], rjRows)}
  </body></html>`);
  win.document.close();
  win.focus();
  win.print();
}

export async function openPatientHistoryByNorm(rawNorm) {
  if (appState.currentRole === 'public_display') {
    showToast('History Pasien dinonaktifkan pada mode layar publik demi privasi pasien.', 'warning');
    return;
  }

  const norm = sanitizeNorm(rawNorm);
  switchTab('history');
  if (!norm) return;

  const input = document.getElementById('hp-search-input');
  if (input) input.value = norm;
  historyState.activeSubTab = 'utama';
  await selectHistoryPasienNorm(norm, { refresh: false, scrollToDetail: true });
}

// ============================================================================
// MODAL DETAIL HISTORY KUNJUNGAN (RI / IGD / RJ / PENUNJANG MEDIS)
// ============================================================================

const VISIT_MODAL_TITLES = {
  ri: 'Detail History Rawat Inap',
  igd: 'Detail History Rawat Darurat (IGD)',
  rj: 'Detail History Rawat Jalan',
  pm: 'Detail History Penunjang Medis'
};

function isSafeHttpUrl(url) {
  const s = String(url || '').trim();
  return /^https?:\/\/.+/i.test(s);
}

function ensureVisitModalContainer() {
  let modal = document.getElementById('modal-history-visit-detail');
  if (modal) return modal;

  modal = document.createElement('div');
  modal.id = 'modal-history-visit-detail';
  modal.className = 'hidden fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-3 sm:p-5';
  modal.addEventListener('click', (e) => {
    if (e.target === modal) closeVisitHistoryDetailModal();
  });
  document.body.appendChild(modal);

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && visitModalState.open) {
      closeVisitHistoryDetailModal();
    }
  });
  return modal;
}

function getModalTabDefs(type, detail) {
  const counts = detail?.counts || {};
  const hasHasil = (detail?.hasil_penunjang || []).length > 0;

  if (type === 'pm') {
    return [
      { id: 'hasil_penunjang', label: 'Hasil Lab / Penunjang', count: counts.hasil_penunjang ?? (detail?.hasil_penunjang?.length || 0) },
      { id: 'penunjang_medis', label: 'Daftar Order Penunjang', count: counts.penunjang_medis ?? (detail?.penunjang_medis?.length || 0) }
    ];
  }

  const base = [
    { id: 'diagnosa', label: 'Diagnosa', count: counts.diagnosa ?? (detail?.diagnosa?.length || 0) },
    { id: 'procedure', label: 'Procedure', count: counts.procedure ?? (detail?.procedure?.length || 0) },
    { id: 'tindakan', label: 'Tindakan', count: counts.tindakan ?? (detail?.tindakan?.length || 0) },
    { id: 'penunjang_medis', label: 'Penunjang Medis', count: counts.penunjang_medis ?? (detail?.penunjang_medis?.length || 0) },
    { id: 'terapi', label: 'Terapi', count: counts.terapi ?? (detail?.terapi?.length || 0) },
    { id: 'soap', label: 'SOAP', count: counts.soap ?? (detail?.soap?.length || 0) }
  ];

  if (type === 'ri') {
    base.push(
      { id: 'catatan_keperawatan', label: 'Catatan Keperawatan', count: counts.catatan_keperawatan ?? (detail?.catatan_keperawatan?.length || 0) },
      { id: 'laporan_operasi', label: 'Laporan Operasi', count: counts.laporan_operasi ?? (detail?.laporan_operasi?.length || 0) },
      { id: 'kamar', label: 'Riwayat Kamar', count: counts.kamar ?? (detail?.kamar?.length || 0) }
    );
  } else if (type === 'rj') {
    base.push({ id: 'konsultasi', label: 'Konsultasi', count: counts.konsultasi ?? (detail?.konsultasi?.length || 0) });
  }

  if (hasHasil) {
    base.push({ id: 'hasil_penunjang', label: 'Hasil Lab / Rad', count: counts.hasil_penunjang ?? detail.hasil_penunjang.length });
  }

  return base;
}

function renderModalEmpty(text) {
  return `<div class="py-12 text-center text-xs text-slate-500">${escapeHtml(text)}</div>`;
}

function renderModalDiagnosa(rows) {
  if (!rows || rows.length === 0) return renderModalEmpty('Belum ada data diagnosa ICD-10 pada kunjungan ini.');
  return `
    <div class="overflow-x-auto rounded-xl border border-slate-200">
      <table class="w-full text-xs text-left border-collapse">
        <thead class="bg-slate-100 text-slate-600 text-[10px] uppercase tracking-wider border-b border-slate-200">
          <tr>
            <th class="py-2.5 px-3">Kode ICD</th>
            <th class="py-2.5 px-3">Nama Diagnosa</th>
            <th class="py-2.5 px-3">Jenis</th>
            <th class="py-2.5 px-3">Kasus</th>
            <th class="py-2.5 px-3">Dokter</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-slate-100 bg-white">
          ${rows.map((r) => `
            <tr class="hover:bg-slate-50">
              <td class="py-2.5 px-3 font-mono font-extrabold text-blue-800 whitespace-nowrap">${escapeHtml(r.kode || '-')}</td>
              <td class="py-2.5 px-3 font-bold text-slate-900">${escapeHtml(r.nama || '-')}</td>
              <td class="py-2.5 px-3 whitespace-nowrap">
                <span class="px-2 py-0.5 rounded bg-slate-100 border border-slate-200 text-slate-700 text-[10px] font-bold">${escapeHtml(r.jenis || '-')}</span>
              </td>
              <td class="py-2.5 px-3 text-[11px] text-slate-600 whitespace-nowrap">${escapeHtml(r.kasus || '-')}</td>
              <td class="py-2.5 px-3 text-[11px] text-slate-700">${escapeHtml(r.dokter || '-')}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
  `;
}

function renderModalProcedure(rows) {
  if (!rows || rows.length === 0) return renderModalEmpty('Belum ada data procedure (ICD-9) pada kunjungan ini.');
  return `
    <div class="overflow-x-auto rounded-xl border border-slate-200">
      <table class="w-full text-xs text-left border-collapse">
        <thead class="bg-slate-100 text-slate-600 text-[10px] uppercase tracking-wider border-b border-slate-200">
          <tr>
            <th class="py-2.5 px-3">Kode ICD-9</th>
            <th class="py-2.5 px-3">Nama Procedure</th>
            <th class="py-2.5 px-3">Jenis</th>
            <th class="py-2.5 px-3">Kasus</th>
            <th class="py-2.5 px-3">Dokter</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-slate-100 bg-white">
          ${rows.map((r) => `
            <tr class="hover:bg-slate-50">
              <td class="py-2.5 px-3 font-mono font-extrabold text-indigo-800 whitespace-nowrap">${escapeHtml(r.kode || '-')}</td>
              <td class="py-2.5 px-3 font-bold text-slate-900">${escapeHtml(r.nama || '-')}</td>
              <td class="py-2.5 px-3 text-[11px] text-slate-700 whitespace-nowrap">${escapeHtml(r.jenis || '-')}</td>
              <td class="py-2.5 px-3 text-[11px] text-slate-600 whitespace-nowrap">${escapeHtml(r.kasus || '-')}</td>
              <td class="py-2.5 px-3 text-[11px] text-slate-700">${escapeHtml(r.dokter || '-')}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
  `;
}

function renderModalTindakan(rows) {
  if (!rows || rows.length === 0) return renderModalEmpty('Belum ada data tindakan medis pada kunjungan ini.');
  return `
    <div class="overflow-x-auto rounded-xl border border-slate-200">
      <table class="w-full text-xs text-left border-collapse">
        <thead class="bg-slate-100 text-slate-600 text-[10px] uppercase tracking-wider border-b border-slate-200">
          <tr>
            <th class="py-2.5 px-3 w-10 text-center">No</th>
            <th class="py-2.5 px-3">Nama Tindakan</th>
            <th class="py-2.5 px-3">Dokter / Pelaksana</th>
            <th class="py-2.5 px-3">Keterangan / Lampiran</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-slate-100 bg-white">
          ${rows.map((r, i) => {
            const links = [];
            if (isSafeHttpUrl(r.urllink1)) {
              links.push(`<a href="${escapeHtml(r.urllink1)}" target="_blank" rel="noopener noreferrer" class="px-2 py-0.5 rounded bg-blue-50 text-blue-800 border border-blue-200 hover:bg-blue-100 text-[10px] font-bold">Lihat Foto 1</a>`);
            }
            if (isSafeHttpUrl(r.urllink2)) {
              links.push(`<a href="${escapeHtml(r.urllink2)}" target="_blank" rel="noopener noreferrer" class="px-2 py-0.5 rounded bg-blue-50 text-blue-800 border border-blue-200 hover:bg-blue-100 text-[10px] font-bold">Lihat Foto 2</a>`);
            }
            return `
              <tr class="hover:bg-slate-50">
                <td class="py-2.5 px-3 text-center font-mono text-[11px] text-slate-400">${i + 1}</td>
                <td class="py-2.5 px-3 font-bold text-slate-900">${escapeHtml(r.nama || '-')}</td>
                <td class="py-2.5 px-3 text-[11px] font-semibold text-slate-700">${escapeHtml(r.dokter || '-')}</td>
                <td class="py-2.5 px-3 text-[11px] text-slate-600">
                  <div class="flex flex-wrap items-center gap-1.5">
                    ${r.keterangan ? `<span>${escapeHtml(r.keterangan)}</span>` : (links.length === 0 ? '<span>—</span>' : '')}
                    ${links.join('')}
                  </div>
                </td>
              </tr>
            `;
          }).join('')}
        </tbody>
      </table>
    </div>
  `;
}

function renderModalPenunjangGrouped(rows, hasHasil) {
  if (!rows || rows.length === 0) {
    return renderModalEmpty('Belum ada order Penunjang Medis (Laboratorium/Radiologi) pada kunjungan ini.');
  }

  // Kelompokkan berdasarkan order_no + jenis, meniru tampilan GroupingStore SIMRS
  const groups = new Map();
  for (const r of rows) {
    const key = r.order_no || 'Tanpa Nomor Order';
    if (!groups.has(key)) {
      groups.set(key, {
        orderNo: key,
        jenis: r.jenis || '',
        tanggal: r.tanggal || '',
        items: []
      });
    }
    groups.get(key).items.push(r);
  }

  return `
    <div class="space-y-3">
      ${hasHasil ? `
        <div class="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-sky-50 border border-sky-200 text-xs">
          <span class="font-semibold text-sky-900">Hasil pemeriksaan laboratorium/radiologi tersedia untuk kunjungan ini.</span>
          <button type="button" onclick="switchVisitHistoryModalTab('hasil_penunjang')"
            class="px-2.5 py-1 rounded-md bg-sky-700 hover:bg-sky-800 text-white text-[11px] font-bold transition cursor-pointer shrink-0">
            Buka Hasil Lab / Rad
          </button>
        </div>
      ` : ''}
      <div class="overflow-x-auto rounded-xl border border-slate-200">
        <table class="w-full text-xs text-left border-collapse">
          <thead class="bg-slate-100 text-slate-600 text-[10px] uppercase tracking-wider border-b border-slate-200">
            <tr>
              <th class="py-2.5 px-3">Pemeriksaan</th>
              <th class="py-2.5 px-3">Dokter</th>
              <th class="py-2.5 px-3">Keterangan / Hasil</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-100 bg-white">
            ${Array.from(groups.values()).map((grp) => `
              <tr class="bg-blue-50/80 border-t border-b border-blue-200/80">
                <td colspan="3" class="py-2 px-3 font-extrabold text-blue-950 text-[11px]">
                  <span class="font-mono">${escapeHtml(grp.orderNo)}</span>
                  ${grp.jenis ? `<span class="ml-1.5 uppercase text-blue-800">( ${escapeHtml(grp.jenis)} )</span>` : ''}
                  ${grp.tanggal ? `<span class="ml-2 font-mono font-normal text-[10px] text-slate-500">${escapeHtml(grp.tanggal)}</span>` : ''}
                  <span class="ml-2 px-1.5 py-0.5 rounded bg-white text-blue-800 border border-blue-200 text-[10px] font-bold">${grp.items.length} item</span>
                </td>
              </tr>
              ${grp.items.map((item) => {
                const jUp = String(item.jenis || grp.jenis || '').toUpperCase();
                const isRad = jUp.includes('RAD');
                const isPa = jUp.includes('PATOLOGI') || jUp === 'PA';
                return `
                <tr class="hover:bg-slate-50">
                  <td class="py-2 px-3 pl-5 font-semibold text-slate-900">${escapeHtml(item.nama_pemeriksaan || '-')}</td>
                  <td class="py-2 px-3 text-[11px] text-slate-700">${escapeHtml(item.dokter || '-')}</td>
                  <td class="py-2 px-3 text-[11px] text-slate-700">
                    <div class="flex flex-wrap items-center justify-between gap-2">
                      <span>${escapeHtml([item.keterangan, item.hasil].filter(Boolean).join(' • ') || '-')}</span>
                      ${item.id ? `
                        <span class="inline-flex items-center gap-1 shrink-0">
                          ${isRad ? `<button type="button" onclick="openSimrsPenunjangDoc('rad','${escapeHtml(item.id)}')" class="px-1.5 py-0.5 rounded bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 text-[10px] font-bold cursor-pointer">Rad</button>
                          <button type="button" onclick="openSimrsPenunjangDoc('pacs','${escapeHtml(item.id)}')" class="px-1.5 py-0.5 rounded bg-sky-50 hover:bg-sky-100 text-sky-800 border border-sky-200 text-[10px] font-bold cursor-pointer">PACS</button>` : ''}
                          ${isPa ? `<button type="button" onclick="openSimrsPenunjangDoc('pa','${escapeHtml(item.id)}')" class="px-1.5 py-0.5 rounded bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-[10px] font-bold cursor-pointer">Hasil PA</button>` : ''}
                        </span>
                      ` : ''}
                    </div>
                  </td>
                </tr>
              `;
              }).join('')}
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

function renderModalTerapi(rows) {
  if (!rows || rows.length === 0) return renderModalEmpty('Belum ada data terapi / resep obat pada kunjungan ini.');
  return `
    <div class="overflow-x-auto rounded-xl border border-slate-200">
      <table class="w-full text-xs text-left border-collapse">
        <thead class="bg-slate-100 text-slate-600 text-[10px] uppercase tracking-wider border-b border-slate-200">
          <tr>
            <th class="py-2.5 px-3">No. Resep / Jual</th>
            <th class="py-2.5 px-3">Nama Obat</th>
            <th class="py-2.5 px-3 text-right">Jumlah</th>
            <th class="py-2.5 px-3">Aturan Pakai</th>
            <th class="py-2.5 px-3">Keterangan</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-slate-100 bg-white">
          ${rows.map((r) => `
            <tr class="hover:bg-slate-50">
              <td class="py-2.5 px-3 font-mono text-[11px] text-slate-600 whitespace-nowrap">${escapeHtml(r.jual_no || '-')}</td>
              <td class="py-2.5 px-3 font-bold text-slate-900">${escapeHtml(r.obat || '-')}</td>
              <td class="py-2.5 px-3 font-mono font-bold text-slate-800 text-right whitespace-nowrap tabular-nums">${escapeHtml(r.jumlah || '-')}</td>
              <td class="py-2.5 px-3 text-[11px] font-semibold text-blue-900">${escapeHtml(r.aturan_pakai || '-')}</td>
              <td class="py-2.5 px-3 text-[11px] text-slate-600">${escapeHtml(r.keterangan || '-')}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
  `;
}

function renderModalSoap(rows) {
  if (!rows || rows.length === 0) return renderModalEmpty('Belum ada catatan SOAP dokter pada kunjungan ini.');
  return `
    <div class="space-y-3">
      ${rows.map((r) => `
        <div class="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div class="px-3.5 py-2 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <div class="flex items-center gap-2">
              <span class="font-mono font-bold text-slate-700 tabular-nums">${escapeHtml(r.tanggal || '-')}</span>
              ${r.jenis ? `<span class="px-1.5 py-0.5 rounded bg-blue-50 text-blue-800 border border-blue-200 text-[10px] font-bold">${escapeHtml(r.jenis)}</span>` : ''}
            </div>
            <span class="font-bold text-slate-800">${escapeHtml(r.dokter || '-')}</span>
          </div>
          <div class="grid grid-cols-1 md:grid-cols-2 gap-3 p-3.5 text-xs">
            <div class="rounded-lg bg-slate-50/80 border border-slate-100 p-2.5">
              <div class="text-[10px] font-extrabold uppercase text-blue-800 mb-1">S — Subjective</div>
              <div class="text-slate-800 whitespace-pre-line leading-relaxed">${escapeHtml(r.subject || '—')}</div>
            </div>
            <div class="rounded-lg bg-slate-50/80 border border-slate-100 p-2.5">
              <div class="text-[10px] font-extrabold uppercase text-emerald-800 mb-1">O — Objective</div>
              <div class="text-slate-800 whitespace-pre-line leading-relaxed">${escapeHtml(r.object || '—')}</div>
            </div>
            <div class="rounded-lg bg-slate-50/80 border border-slate-100 p-2.5">
              <div class="text-[10px] font-extrabold uppercase text-amber-800 mb-1">A — Assessment</div>
              <div class="text-slate-800 whitespace-pre-line leading-relaxed">${escapeHtml(r.assesment || '—')}</div>
            </div>
            <div class="rounded-lg bg-slate-50/80 border border-slate-100 p-2.5">
              <div class="text-[10px] font-extrabold uppercase text-indigo-800 mb-1">P — Plan</div>
              <div class="text-slate-800 whitespace-pre-line leading-relaxed">${escapeHtml(r.plan || '—')}</div>
            </div>
          </div>
        </div>
      `).join('')}
    </div>
  `;
}

function renderModalCaper(rows) {
  if (!rows || rows.length === 0) return renderModalEmpty('Belum ada Catatan Keperawatan pada kunjungan ini.');
  return `
    <div class="overflow-x-auto rounded-xl border border-slate-200">
      <table class="w-full text-xs text-left border-collapse">
        <thead class="bg-slate-100 text-slate-600 text-[10px] uppercase tracking-wider border-b border-slate-200">
          <tr>
            <th class="py-2.5 px-3 whitespace-nowrap">Tanggal / Jam</th>
            <th class="py-2.5 px-3 whitespace-nowrap">Perawat / Petugas</th>
            <th class="py-2.5 px-3">Catatan Perkembangan / Implementasi</th>
            <th class="py-2.5 px-3">Evaluasi / Keterangan</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-slate-100 bg-white">
          ${rows.map((r) => `
            <tr class="hover:bg-slate-50 align-top">
              <td class="py-2.5 px-3 font-mono text-[11px] text-slate-700 whitespace-nowrap tabular-nums">${escapeHtml(r.tanggal || '-')}</td>
              <td class="py-2.5 px-3 text-[11px] font-bold text-slate-800 whitespace-nowrap">${escapeHtml(r.pegawai || '-')}</td>
              <td class="py-2.5 px-3 text-[11px] text-slate-800 whitespace-pre-line leading-relaxed">${escapeHtml(r.isi || '-')}</td>
              <td class="py-2.5 px-3 text-[11px] text-slate-600 whitespace-pre-line leading-relaxed">${escapeHtml(r.isi2 || '-')}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
  `;
}

function renderModalLapOperasi(rows) {
  if (!rows || rows.length === 0) return renderModalEmpty('Belum ada Laporan Operasi pada kunjungan ini.');
  return `
    <div class="overflow-x-auto rounded-xl border border-slate-200">
      <table class="w-full text-xs text-left border-collapse">
        <thead class="bg-slate-100 text-slate-600 text-[10px] uppercase tracking-wider border-b border-slate-200">
          <tr>
            <th class="py-2.5 px-3">Tanggal</th>
            <th class="py-2.5 px-3">Operator</th>
            <th class="py-2.5 px-3">Pra-Diagnosa</th>
            <th class="py-2.5 px-3">Tindakan Operasi</th>
            <th class="py-2.5 px-3 text-right">Cetak</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-slate-100 bg-white">
          ${rows.map((r) => `
            <tr class="hover:bg-slate-50 align-top">
              <td class="py-2.5 px-3 font-mono text-[11px] text-slate-700 whitespace-nowrap tabular-nums">${escapeHtml(r.tanggal || '-')}</td>
              <td class="py-2.5 px-3 font-bold text-slate-900">${escapeHtml(r.operator || '-')}</td>
              <td class="py-2.5 px-3 text-[11px] text-slate-700 whitespace-pre-line">${escapeHtml(r.pradiagnosa || '-')}</td>
              <td class="py-2.5 px-3 text-[11px] text-slate-800 whitespace-pre-line">${escapeHtml(r.tindakan_op || '-')}</td>
              <td class="py-2.5 px-3 text-right whitespace-nowrap">
                ${r.id ? `<button type="button" onclick="openSimrsVisitDocument('lapoperasi','${escapeHtml(r.id)}')" class="px-2 py-1 rounded bg-slate-100 hover:bg-blue-700 hover:text-white text-slate-700 text-[10px] font-bold transition cursor-pointer">Cetak</button>` : '—'}
              </td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
  `;
}

function renderModalKamar(rows) {
  if (!rows || rows.length === 0) return renderModalEmpty('Tidak ada riwayat perpindahan kamar tercatat pada kunjungan ini.');
  return `
    <div class="overflow-x-auto rounded-xl border border-slate-200">
      <table class="w-full text-xs text-left border-collapse">
        <thead class="bg-slate-100 text-slate-600 text-[10px] uppercase tracking-wider border-b border-slate-200">
          <tr>
            <th class="py-2.5 px-3">Ruang / Bangsal</th>
            <th class="py-2.5 px-3">Kamar / Bed</th>
            <th class="py-2.5 px-3">Kelas</th>
            <th class="py-2.5 px-3">Masuk</th>
            <th class="py-2.5 px-3">Keluar / Pindah</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-slate-100 bg-white">
          ${rows.map((r) => `
            <tr class="hover:bg-slate-50">
              <td class="py-2.5 px-3 font-bold text-slate-900">${escapeHtml(r.ruang || '-')}</td>
              <td class="py-2.5 px-3 text-[11px] text-slate-700">${escapeHtml([r.kamar, r.bed].filter(Boolean).join(' • ') || '-')}</td>
              <td class="py-2.5 px-3 text-[11px] font-semibold text-slate-700 whitespace-nowrap">${escapeHtml(r.kelas || '-')}</td>
              <td class="py-2.5 px-3 font-mono text-[11px] text-slate-800 whitespace-nowrap tabular-nums">${escapeHtml(r.masuk || '-')}</td>
              <td class="py-2.5 px-3 font-mono text-[11px] text-slate-600 whitespace-nowrap tabular-nums">${escapeHtml(r.keluar || 'Masih Dirawat')}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
  `;
}

function renderModalKonsultasi(rows) {
  if (!rows || rows.length === 0) return renderModalEmpty('Belum ada data konsultasi pada kunjungan ini.');
  return `
    <div class="overflow-x-auto rounded-xl border border-slate-200">
      <table class="w-full text-xs text-left border-collapse">
        <thead class="bg-slate-100 text-slate-600 text-[10px] uppercase tracking-wider border-b border-slate-200">
          <tr>
            <th class="py-2.5 px-3">Dokter</th>
            <th class="py-2.5 px-3">Keluhan</th>
            <th class="py-2.5 px-3">Saran / Jawaban</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-slate-100 bg-white">
          ${rows.map((r) => `
            <tr class="hover:bg-slate-50 align-top">
              <td class="py-2.5 px-3 font-bold text-slate-900 whitespace-nowrap">${escapeHtml(r.dokter || '-')}</td>
              <td class="py-2.5 px-3 text-[11px] text-slate-800 whitespace-pre-line">${escapeHtml(r.keluhan || '-')}</td>
              <td class="py-2.5 px-3 text-[11px] text-slate-700 whitespace-pre-line">${escapeHtml(r.saran || '-')}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
  `;
}

function renderModalHasilPenunjang(rows) {
  if (!rows || rows.length === 0) return renderModalEmpty('Belum ada hasil pemeriksaan penunjang (Lab/Radiologi) tercatat.');
  return `
    <div class="overflow-x-auto rounded-xl border border-slate-200">
      <table class="w-full text-xs text-left border-collapse">
        <thead class="bg-slate-100 text-slate-600 text-[10px] uppercase tracking-wider border-b border-slate-200">
          <tr>
            <th class="py-2.5 px-3">Grup / Order</th>
            <th class="py-2.5 px-3">Parameter Pemeriksaan</th>
            <th class="py-2.5 px-3">Hasil</th>
            <th class="py-2.5 px-3">Satuan</th>
            <th class="py-2.5 px-3">Flag</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-slate-100 bg-white">
          ${rows.map((r) => {
            const flagUp = String(r.flag || '').toUpperCase();
            const isAbnormal = flagUp === 'H' || flagUp === 'HH' || flagUp === 'L' || flagUp === 'LL' || flagUp.includes('HIGH') || flagUp.includes('LOW') || flagUp === '*';
            const flagCls = isAbnormal
              ? 'bg-rose-50 text-rose-800 border-rose-200'
              : 'bg-slate-100 text-slate-600 border-slate-200';
            return `
              <tr class="hover:bg-slate-50">
                <td class="py-2 px-3 text-[11px] text-slate-600">
                  <div class="font-semibold text-slate-800">${escapeHtml(r.order_name || r.group || '-')}</div>
                  ${r.ono ? `<div class="font-mono text-[10px] text-slate-400">${escapeHtml(r.ono)}</div>` : ''}
                </td>
                <td class="py-2 px-3 font-bold text-slate-900">${escapeHtml(r.test_name || r.code || '-')}</td>
                <td class="py-2 px-3 font-mono font-extrabold ${isAbnormal ? 'text-rose-700' : 'text-slate-900'} whitespace-pre-line">${escapeHtml(r.value || '-')}</td>
                <td class="py-2 px-3 text-[11px] text-slate-600 whitespace-nowrap">${escapeHtml(r.unit || '-')}</td>
                <td class="py-2 px-3 whitespace-nowrap">
                  ${r.flag ? `<span class="px-1.5 py-0.5 rounded border text-[10px] font-extrabold ${flagCls}">${escapeHtml(r.flag)}</span>` : '<span class="text-slate-400">—</span>'}
                </td>
              </tr>
            `;
          }).join('')}
        </tbody>
      </table>
    </div>
  `;
}

function renderVisitHistoryModal() {
  const modal = ensureVisitModalContainer();
  if (!visitModalState.open) {
    modal.classList.add('hidden');
    return;
  }

  modal.classList.remove('hidden');
  const patient = historyState.selectedRecord?.data || {};
  const row = visitModalState.row || {};
  const type = visitModalState.type;
  const title = VISIT_MODAL_TITLES[type] || 'Detail History Kunjungan';

  const visitMetaParts = [];
  if (row.pendaftaran_no) visitMetaParts.push(`No. Daftar: ${row.pendaftaran_no}`);
  if (type === 'ri') {
    if (row.ruang) visitMetaParts.push(`Ruang: ${row.ruang}${row.kamar ? ` (${row.kamar})` : ''}`);
    if (row.jam_masuk || row.tgl_masuk) visitMetaParts.push(`MRS: ${row.jam_masuk || row.tgl_masuk}`);
    if (row.dpjp) visitMetaParts.push(`DPJP: ${row.dpjp}`);
  } else if (type === 'igd') {
    if (row.jam_mrs || row.tgl_mrs) visitMetaParts.push(`MRS: ${row.jam_mrs || row.tgl_mrs}`);
    if (row.triage) visitMetaParts.push(`Triage: ${row.triage}`);
  } else if (type === 'rj') {
    if (row.poli) visitMetaParts.push(`Poli: ${row.poli}`);
    if (row.tgl_kunjungan) visitMetaParts.push(`Tgl: ${row.tgl_kunjungan}`);
    if (row.dokter) visitMetaParts.push(`Dokter: ${row.dokter}`);
  } else if (type === 'pm') {
    if (row.nama_pemeriksaan) visitMetaParts.push(row.nama_pemeriksaan);
    if (row.tgl_periksa) visitMetaParts.push(`Tgl: ${row.tgl_periksa}`);
  }

  const detail = visitModalState.detail;
  const tabDefs = detail ? getModalTabDefs(type, detail) : [];
  const activeTab = visitModalState.activeTab;

  let bodyHtml = '';
  let activeCountText = '';

  if (visitModalState.loading) {
    bodyHtml = `
      <div class="py-14 text-center space-y-2">
        <div class="w-8 h-8 mx-auto rounded-lg border-2 border-blue-600 border-t-transparent animate-spin"></div>
        <div class="text-xs font-extrabold text-slate-800">Memuat ${escapeHtml(title)} dari SIMRS...</div>
        <p class="text-[11px] text-slate-500">Menarik Diagnosa, Procedure, Tindakan, Penunjang Medis, Terapi, SOAP, dan catatan klinis.</p>
      </div>
    `;
  } else if (visitModalState.error) {
    bodyHtml = `
      <div class="rounded-xl border border-rose-200 bg-rose-50 p-5 text-center space-y-2">
        <div class="text-xs font-extrabold text-rose-900">Gagal memuat detail kunjungan</div>
        <p class="text-xs text-rose-700">${escapeHtml(visitModalState.error)}</p>
        <button type="button" onclick="refreshVisitHistoryDetailModal()"
          class="px-3.5 py-1.5 rounded-lg bg-rose-700 hover:bg-rose-800 text-white text-xs font-bold transition cursor-pointer">
          Coba Lagi
        </button>
      </div>
    `;
  } else if (detail) {
    const activeDef = tabDefs.find((t) => t.id === activeTab);
    const activeArr = detail[activeTab] || [];
    activeCountText = `Menampilkan ${activeArr.length}${activeDef && activeDef.count > activeArr.length ? ` dari ${activeDef.count}` : ''} data`;

    if (activeTab === 'diagnosa') bodyHtml = renderModalDiagnosa(detail.diagnosa);
    else if (activeTab === 'procedure') bodyHtml = renderModalProcedure(detail.procedure);
    else if (activeTab === 'tindakan') bodyHtml = renderModalTindakan(detail.tindakan);
    else if (activeTab === 'penunjang_medis') bodyHtml = renderModalPenunjangGrouped(detail.penunjang_medis, (detail.hasil_penunjang || []).length > 0);
    else if (activeTab === 'terapi') bodyHtml = renderModalTerapi(detail.terapi);
    else if (activeTab === 'soap') bodyHtml = renderModalSoap(detail.soap);
    else if (activeTab === 'catatan_keperawatan') bodyHtml = renderModalCaper(detail.catatan_keperawatan);
    else if (activeTab === 'laporan_operasi') bodyHtml = renderModalLapOperasi(detail.laporan_operasi);
    else if (activeTab === 'kamar') bodyHtml = renderModalKamar(detail.kamar);
    else if (activeTab === 'konsultasi') bodyHtml = renderModalKonsultasi(detail.konsultasi);
    else if (activeTab === 'hasil_penunjang') bodyHtml = renderModalHasilPenunjang(detail.hasil_penunjang);
  }

  modal.innerHTML = `
    <div class="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-5xl max-h-[90vh] flex flex-col overflow-hidden">
      <!-- Header Modal -->
      <div class="px-5 py-4 bg-slate-900 text-white flex items-start justify-between gap-4 shrink-0">
        <div class="min-w-0 space-y-1">
          <div class="flex items-center gap-2 flex-wrap">
            <span class="px-2 py-0.5 rounded bg-blue-600 text-white font-mono text-[11px] font-extrabold tabular-nums">
              RM ${escapeHtml(patient.norm || historyState.selectedNorm || '-')}
            </span>
            <h3 class="text-sm sm:text-base font-extrabold tracking-tight">${escapeHtml(title)}</h3>
          </div>
          <div class="text-xs font-bold text-slate-200 truncate">${escapeHtml(patient.name || '')}</div>
          <div class="text-[11px] text-slate-300 flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
            ${visitMetaParts.map((m) => `<span>${escapeHtml(m)}</span>`).join('<span class="text-slate-600">•</span>')}
          </div>
        </div>
        <div class="flex items-center gap-1.5 shrink-0">
          <button type="button" onclick="refreshVisitHistoryDetailModal()"
            class="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 border border-white/15 text-white text-[11px] font-bold transition cursor-pointer">
            Segarkan
          </button>
          <button type="button" onclick="closeVisitHistoryDetailModal()"
            class="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 border border-white/15 text-white transition cursor-pointer"
            title="Tutup (Esc)">
            <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2.2" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
      </div>

      <!-- Bar Tab Detail SIMRS -->
      ${tabDefs.length > 0 ? `
        <div id="hp-visit-modal-tabs" class="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center gap-1.5 overflow-x-auto no-scrollbar shrink-0">
          ${tabDefs.map((t) => {
            const isActive = t.id === activeTab;
            return `
              <button type="button" onclick="switchVisitHistoryModalTab('${t.id}')"
                class="px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition inline-flex items-center gap-1.5 cursor-pointer ${
                  isActive
                    ? 'bg-blue-700 text-white shadow-xs'
                    : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                }">
                <span>${escapeHtml(t.label)}</span>
                <span class="px-1.5 py-0.5 rounded text-[10px] font-extrabold tabular-nums ${
                  isActive
                    ? 'bg-white/20 text-white'
                    : t.count > 0
                      ? 'bg-blue-50 text-blue-800'
                      : 'bg-slate-100 text-slate-400'
                }">${t.count}</span>
              </button>
            `;
          }).join('')}
        </div>
      ` : ''}

      <!-- Body Konten Scrollable -->
      <div id="hp-visit-modal-body" class="flex-1 overflow-y-auto p-4 sm:p-5 bg-white">
        ${bodyHtml}
      </div>

      <!-- Footer Modal -->
      <div class="px-5 py-3 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 shrink-0 text-xs">
        <div class="flex items-center gap-2 text-[11px] text-slate-500 font-semibold">
          <span>${escapeHtml(activeCountText || 'Detail History SIMRS')}</span>
          ${visitModalState.latencyMs ? `<span class="font-mono text-slate-400">• ${visitModalState.latencyMs} ms</span>` : ''}
          ${visitModalState.cached ? '<span class="text-slate-400">(cache)</span>' : ''}
        </div>
        <div class="flex items-center gap-1.5 flex-wrap">
          <button type="button" onclick="openSimrsVisitDocument('resume')"
            class="px-2.5 py-1.5 rounded-lg bg-white hover:bg-blue-50 border border-slate-200 hover:border-blue-300 text-slate-700 hover:text-blue-800 text-[11px] font-bold transition cursor-pointer">
            Resume Medis
          </button>
          <button type="button" onclick="openSimrsVisitDocument('soap')"
            class="px-2.5 py-1.5 rounded-lg bg-white hover:bg-blue-50 border border-slate-200 hover:border-blue-300 text-slate-700 hover:text-blue-800 text-[11px] font-bold transition cursor-pointer">
            Cetak SOAP
          </button>
          <button type="button" onclick="openSimrsVisitDocument('hasillab')"
            class="px-2.5 py-1.5 rounded-lg bg-white hover:bg-sky-50 border border-slate-200 hover:border-sky-300 text-slate-700 hover:text-sky-800 text-[11px] font-bold transition cursor-pointer">
            Cetak Hasil Lab
          </button>
          <button type="button" onclick="closeVisitHistoryDetailModal()"
            class="px-4 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition cursor-pointer">
            Tutup
          </button>
        </div>
      </div>
    </div>
  `;
}

export async function openVisitHistoryDetailModal(visitType, rowIndex, { refresh = false } = {}) {
  const h = historyState.selectedRecord?.data?.history;
  if (!h) {
    showToast('Data riwayat kunjungan tidak tersedia.', 'warning');
    return;
  }

  const mapByType = {
    ri: h.rawat_inap || [],
    igd: h.igd || [],
    rj: h.rawat_jalan || [],
    pm: h.penunjang_medis || []
  };
  const row = (mapByType[visitType] || [])[rowIndex];
  if (!row || !row.pendaftaran_id) {
    showToast('ID pendaftaran SIMRS tidak ditemukan pada baris ini.', 'warning');
    return;
  }

  visitModalState.open = true;
  visitModalState.type = visitType;
  visitModalState.row = row;
  visitModalState.rowIndex = rowIndex;
  visitModalState.loading = true;
  visitModalState.error = '';
  visitModalState.detail = null;
  visitModalState.activeTab = visitType === 'pm' ? 'hasil_penunjang' : 'diagnosa';
  renderVisitHistoryModal();

  const res = await lookupVisitDetailById(row.pendaftaran_id, {
    type: visitType,
    kamarpasienId: row.kamarpasien_id || '',
    refresh
  });

  visitModalState.loading = false;
  if (!res.ok || !res.detail) {
    visitModalState.error = res.message || 'Gagal memuat detail kunjungan dari SIMRS.';
    renderVisitHistoryModal();
    return;
  }

  visitModalState.detail = res.detail;
  visitModalState.cached = Boolean(res.cached);
  visitModalState.latencyMs = res.latencyMs || null;

  // Pilih tab pertama yang memiliki data jika tab default kosong
  const tabs = getModalTabDefs(visitType, res.detail);
  const currentTabHasData = (res.detail[visitModalState.activeTab] || []).length > 0;
  if (!currentTabHasData) {
    const firstNonEmpty = tabs.find((t) => (res.detail[t.id] || []).length > 0);
    if (firstNonEmpty) visitModalState.activeTab = firstNonEmpty.id;
  }

  renderVisitHistoryModal();
}

export function switchVisitHistoryModalTab(tabId) {
  visitModalState.activeTab = tabId;
  renderVisitHistoryModal();
}

export function refreshVisitHistoryDetailModal() {
  if (!visitModalState.open || visitModalState.rowIndex === undefined) return;
  openVisitHistoryDetailModal(visitModalState.type, visitModalState.rowIndex, { refresh: true });
}

export function closeVisitHistoryDetailModal() {
  visitModalState.open = false;
  renderVisitHistoryModal();
}

export async function openSimrsPatientDocument(docType) {
  const p = historyState.selectedRecord?.data;
  if (!p?.idSimrs || !p?.norm) {
    showToast('Data pasien SIMRS belum tersedia untuk dicetak.', 'warning');
    return;
  }
  const res = await openSimrsDocumentWindow(docType, {
    pasien_id: p.idSimrs,
    pasien_norm: p.norm
  });
  if (!res.ok) showToast(res.message || 'Gagal membuka dokumen SIMRS.', 'error');
}

export async function openSimrsVisitDocument(docType, extraId = '') {
  const p = historyState.selectedRecord?.data;
  const row = visitModalState.row;
  if (!row?.pendaftaran_id && !extraId) {
    showToast('ID kunjungan tidak tersedia untuk mencetak dokumen.', 'warning');
    return;
  }
  const res = await openSimrsDocumentWindow(docType, {
    pendaftaran_id: row?.pendaftaran_id || '',
    pendaftaran_no: row?.pendaftaran_no || '',
    pasien_id: p?.idSimrs || '',
    ids: extraId || ''
  });
  if (!res.ok) showToast(res.message || 'Gagal membuka dokumen kunjungan SIMRS.', 'error');
}

export async function openSimrsPenunjangDoc(docType, penunjangmedisId) {
  const row = visitModalState.row;
  const res = await openSimrsDocumentWindow(docType, {
    penunjangmedis_id: penunjangmedisId,
    pendaftaran_id: row?.pendaftaran_id || ''
  });
  if (!res.ok) showToast(res.message || 'Gagal membuka hasil penunjang SIMRS.', 'error');
}

function renderGatewayTestFeedback(tone, text) {
  const box = document.getElementById('gw-test-status');
  if (!box) return;
  if (!text) {
    box.className = 'hidden rounded-lg border px-3 py-2 text-xs font-medium';
    box.textContent = '';
    return;
  }
  const toneCls = {
    info: 'bg-slate-50 border-slate-200 text-slate-700',
    success: 'bg-emerald-50 border-emerald-200 text-emerald-900',
    warning: 'bg-amber-50 border-amber-200 text-amber-900',
    error: 'bg-rose-50 border-rose-200 text-rose-900'
  };
  box.className = `rounded-lg border px-3 py-2 text-xs font-medium ${toneCls[tone] || toneCls.info}`;
  box.textContent = text;
}

export function openGatewaySettingsModal() {
  const modal = document.getElementById('modal-gateway-settings');
  if (!modal) return;
  const cfg = getGatewayConfig();
  const urlInput = document.getElementById('gw-input-url');
  const tokenInput = document.getElementById('gw-input-token');
  const activeEl = document.getElementById('gw-active-origin');
  const httpsWarn = document.getElementById('gw-https-warning');

  if (urlInput) urlInput.value = cfg.customUrl || '';
  if (tokenInput) {
    tokenInput.value = cfg.token || '';
    tokenInput.type = 'password';
  }
  if (activeEl) activeEl.textContent = cfg.activeOrigin;
  if (httpsWarn) httpsWarn.classList.toggle('hidden', !cfg.isHttpsPage);

  renderGatewayTestFeedback('', '');
  modal.classList.remove('hidden');
}

export function closeGatewaySettingsModal() {
  const modal = document.getElementById('modal-gateway-settings');
  if (modal) modal.classList.add('hidden');
}

export function toggleGatewayTokenVisibility() {
  const input = document.getElementById('gw-input-token');
  const label = document.getElementById('gw-token-toggle-label');
  if (!input) return;
  const show = input.type === 'password';
  input.type = show ? 'text' : 'password';
  if (label) label.textContent = show ? 'Sembunyikan' : 'Tampilkan';
}

export async function resetGatewaySettings() {
  saveGatewayConfig({ url: '', token: '' });
  const cfg = getGatewayConfig();
  const urlInput = document.getElementById('gw-input-url');
  const tokenInput = document.getElementById('gw-input-token');
  const activeEl = document.getElementById('gw-active-origin');
  if (urlInput) urlInput.value = '';
  if (tokenInput) tokenInput.value = '';
  if (activeEl) activeEl.textContent = cfg.activeOrigin;

  updateGatewayButtonState();
  renderGatewayTestFeedback('info', `Pengaturan dikembalikan ke default (${cfg.activeOrigin}). Menguji koneksi...`);
  const ok = await checkHistorySimrsConnection(false);
  renderGatewayTestFeedback(
    ok ? 'success' : 'warning',
    ok
      ? `Terhubung ke gateway default (${cfg.activeOrigin}).`
      : `Default aktif (${cfg.activeOrigin}), namun gateway belum merespons.`
  );
}

export async function saveAndTestGatewaySettings(event) {
  if (event) event.preventDefault();
  const urlVal = document.getElementById('gw-input-url')?.value || '';
  const tokenVal = document.getElementById('gw-input-token')?.value || '';
  const submitBtn = document.getElementById('gw-btn-save');

  const saved = saveGatewayConfig({ url: urlVal, token: tokenVal });
  if (!saved.ok) {
    renderGatewayTestFeedback('error', saved.message || 'Konfigurasi gateway tidak valid.');
    return;
  }

  const activeEl = document.getElementById('gw-active-origin');
  if (activeEl) activeEl.textContent = saved.config.activeOrigin;
  updateGatewayButtonState();

  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.textContent = 'Menguji Koneksi...';
  }
  renderGatewayTestFeedback('info', `Menghubungi ${saved.config.activeOrigin}/api/simrs/health...`);

  try {
    const health = await checkSimrsHealth();
    if (health.authRequired || health.status === 401 || health.code === 401) {
      renderGatewayTestFeedback('error', health.message || 'Token autentikasi ditolak oleh gateway (HTTP 401).');
      await checkHistorySimrsConnection(false);
      return;
    }
    if (health.simrs?.authenticated) {
      const ms = health.simrs.latency_ms ? ` (${health.simrs.latency_ms} ms)` : '';
      const lockInfo = health.auth_protected ? ' dengan autentikasi token aktif' : '';
      renderGatewayTestFeedback('success', `Tersimpan. SIMRS terhubung${ms}${lockInfo}.`);
      await checkHistorySimrsConnection(false);
      showToast('Pengaturan Gateway SIMRS tersimpan dan terhubung.', 'success');
      return;
    }
    if (health.bdrs?.reachable) {
      renderGatewayTestFeedback('warning', `Tersimpan. Gateway aktif pada mode fallback BDRS (${health.simrs?.error || 'SIMRS belum terhubung'}).`);
      await checkHistorySimrsConnection(false);
      return;
    }
    renderGatewayTestFeedback('error', health.error || `Tersimpan, tetapi ${saved.config.activeOrigin} tidak dapat dijangkau.`);
    await checkHistorySimrsConnection(false);
  } finally {
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Simpan & Uji Koneksi';
    }
  }
}
