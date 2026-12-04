import { WARDS_DATA } from '../../state.js';
import { fetchSimrsBedStatus } from '../../services/bdrsApi.js';
import { showToast } from '../../ui/toast.js';
import { escapeHtml } from '../../ui/sanitize.js';

export const WARD_CATEGORIES = {
  ICU: 'intensive',
  ICCU: 'intensive',
  MICU: 'intensive',
  ISU: 'intensive',
  NICU: 'intensive',
  SAFIR: 'intensive',
  VK: 'maternity',
  NEONATUS: 'maternity',
  BURN: 'isolation',
  ICU_ISO: 'isolation',
  RPI_ISO: 'isolation'
};

export const CATEGORY_META = {
  intensive: { label: 'Intensif', badge: 'bg-cyan-50 text-cyan-800 border-cyan-200' },
  maternity: { label: 'Kebidanan', badge: 'bg-pink-50 text-pink-800 border-pink-200' },
  isolation: { label: 'Isolasi', badge: 'bg-amber-50 text-amber-800 border-amber-200' },
  standard: { label: 'Bangsal', badge: 'bg-blue-50 text-blue-800 border-blue-200' }
};

const SIMRS_TO_SIIRS_WARD_ID = {
  'DAHLIA': 'DAHLIA',
  'DAHLIA TRANSISI': 'DAHLIA',
  'BOUGENVIL': 'BOUGENVILLE',
  'SERUNI': 'SERUNI',
  'ANGGREK': 'ANGGREK',
  'TERATAI': 'TERATAI',
  'BERSALIN (VK)': 'VK',
  'LAVENDER': 'LAVENDER',
  'ICU': 'ICU',
  'ICCU': 'ICCU',
  'BURN UNIT': 'BURN',
  'ISOLASI ICU': 'ICU_ISO',
  'MICU': 'MICU',
  'STROKEUNIT': 'ISU',
  'NICU': 'NICU',
  'NEONATUS (BAYI)': 'NEONATUS',
  'ASTER': 'ASTER',
  'FLAMBOYAN': 'FLAMBOYAN',
  'FLAMBOYAN TRANSISI': 'FLAMBOYAN',
  'SAFIR': 'SAFIR',
  'CAMELIA': 'CAMELIA',
  'TULIP': 'TULIP',
  'RPI ISO': 'RPI_ISO'
};

let lastSimrsSummary = null;

export function updateDashboardKpis() {
  const totalBed = lastSimrsSummary
    ? Number(lastSimrsSummary.total_bed || 0)
    : WARDS_DATA.reduce((s, w) => s + Number(w.total || 0), 0);
  const occupied = lastSimrsSummary
    ? Number(lastSimrsSummary.occupied || 0)
    : WARDS_DATA.reduce((s, w) => s + Number(w.occupied || 0), 0);
  const available = lastSimrsSummary
    ? Number(lastSimrsSummary.available || 0)
    : WARDS_DATA.reduce((s, w) => s + Number(w.available || 0), 0);
  const inden = lastSimrsSummary
    ? Number(lastSimrsSummary.inden || 0)
    : WARDS_DATA.reduce((s, w) => s + Number(w.inden || 0), 0);
  const prereferral = lastSimrsSummary
    ? Number(lastSimrsSummary.rencana_krs || 0)
    : WARDS_DATA.reduce((s, w) => s + Number(w.prereferral || 0), 0);
  const borPct = totalBed > 0 ? ((occupied / totalBed) * 100).toFixed(2).replace('.', ',') : '0,00';

  const setTxt = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.textContent = String(val);
  };
  setTxt('kpi-total', totalBed);
  setTxt('kpi-occupied', occupied);
  setTxt('kpi-available', available);
  setTxt('kpi-inden', inden);
  setTxt('kpi-prereferral', prereferral);
  setTxt('kpi-bor', `${borPct}%`);

  const liveWardCount = lastSimrsSummary ? Number(lastSimrsSummary.total_wards || WARDS_DATA.length) : WARDS_DATA.length;
  const badge = document.getElementById('dashboard-ward-count-badge');
  if (badge) badge.textContent = `${liveWardCount} Bangsal • ${totalBed} Bed`;
}

export async function syncWardsFromSimrs(forceRefresh = false) {
  const statusEl = document.getElementById('dashboard-simrs-sync-status');
  const btnEl = document.getElementById('btn-sync-simrs-beds');
  if (btnEl) {
    btnEl.disabled = true;
    btnEl.textContent = 'Menyinkronkan...';
  }
  if (statusEl) statusEl.textContent = 'Menarik data SIMRS...';

  try {
    const res = await fetchSimrsBedStatus({ refresh: forceRefresh, includeBeds: false });
    if (!res.ok || !Array.isArray(res.wards)) {
      if (statusEl) statusEl.textContent = 'Mode Data Lokal';
      if (forceRefresh) showToast(res.message || 'Gateway SIMRS lokal belum aktif.', 'warning');
      return false;
    }

    // Agregasi bangsal SIMRS ke struktur WARDS_DATA SIIRS
    const merged = new Map();
    for (const w of res.wards) {
      const upper = String(w.ruang_nama || '').toUpperCase().trim();
      if (!upper) continue;

      if (upper === 'EDELWEIS') {
        const halfTot = Math.ceil(w.total / 2);
        const halfOcc = Math.ceil(w.occupied / 2);
        const remTot = Math.max(0, w.total - halfTot);
        const remOcc = Math.max(0, w.occupied - halfOcc);
        merged.set('EDELWEIS_2', {
          id: 'EDELWEIS_2', name: 'EDELWEIS LT.2', total: halfTot, occupied: halfOcc,
          available: Math.max(0, halfTot - halfOcc), inden: Math.ceil((w.inden || 0) / 2), prereferral: 0
        });
        merged.set('EDELWEIS_3', {
          id: 'EDELWEIS_3', name: 'EDELWEIS LT.3', total: remTot, occupied: remOcc,
          available: Math.max(0, remTot - remOcc), inden: Math.floor((w.inden || 0) / 2), prereferral: 0
        });
        continue;
      }

      const targetId = SIMRS_TO_SIIRS_WARD_ID[upper] || upper.replace(/[^A-Z0-9]+/g, '_');
      if (!merged.has(targetId)) {
        merged.set(targetId, {
          id: targetId,
          name: upper,
          total: 0,
          occupied: 0,
          available: 0,
          inden: 0,
          prereferral: 0
        });
      }
      const cur = merged.get(targetId);
      cur.total += Number(w.total || 0);
      cur.occupied += Number(w.occupied || 0);
      cur.available += Number(w.available || 0);
      cur.inden += Number(w.inden || 0);
    }

    if (res.igd_bed && Number(res.igd_bed.total) > 0) {
      const igdTot = Number(res.igd_bed.total);
      const igdOcc = Number(res.igd_bed.occupied || 0);
      merged.set('IGD', {
        id: 'IGD',
        name: 'IGD & TRIAGE',
        total: igdTot,
        occupied: igdOcc,
        available: Math.max(0, igdTot - igdOcc),
        inden: 0,
        prereferral: Number(res.igd_bed.extra_bed || 0)
      });
    }

    lastSimrsSummary = res.summary || null;

    const existingIds = new Set();
    for (const ward of WARDS_DATA) {
      existingIds.add(ward.id);
      const live = merged.get(ward.id);
      if (live) {
        ward.total = live.total;
        ward.occupied = live.occupied;
        ward.available = live.available;
        ward.inden = live.inden;
        if (ward.id === 'IGD') ward.prereferral = live.prereferral;
        ward._simrsLive = true;
      }
    }

    // Tambahkan bangsal aktif SIMRS lain (mis. ASTER, FLAMBOYAN, SAFIR, CAMELIA, TULIP, RPI ISO)
    for (const [id, live] of merged.entries()) {
      if (!existingIds.has(id) && live.total > 0) {
        WARDS_DATA.push({
          id,
          name: live.name,
          category: WARD_CATEGORIES[id] || 'standard',
          total: live.total,
          occupied: live.occupied,
          inden: live.inden,
          prereferral: 0,
          available: live.available,
          _simrsLive: true
        });
      }
    }

    updateDashboardKpis();
    renderWardTable();
    if (typeof window.renderSidebarWards === 'function') window.renderSidebarWards();

    const nowTime = new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
    if (statusEl) statusEl.textContent = `SIMRS Live • ${nowTime} WIB`;
    if (forceRefresh) {
      showToast(`Status bed SIMRS disinkronkan (${res.summary.occupied}/${res.summary.total_bed} terisi, ${res.summary.inden} inden).`, 'success');
    }
    return true;
  } finally {
    if (btnEl) {
      btnEl.disabled = false;
      btnEl.textContent = 'Sinkron SIMRS';
    }
  }
}

export function renderWardTable() {
  const query = (document.getElementById('search-ward-input')?.value || '').toLowerCase();
  const tbody = document.getElementById('ward-summary-tbody');
  if (!tbody) return;
  tbody.innerHTML = '';

  WARDS_DATA.filter(w => w.name.toLowerCase().includes(query) || (w.id || '').toLowerCase().includes(query)).forEach(w => {
    const pct = w.total > 0 ? Math.round((w.occupied / w.total) * 100) : 0;
    const barColor = pct >= 85 ? 'bg-rose-500' : pct >= 65 ? 'bg-amber-500' : 'bg-emerald-500';
    const categoryKey = WARD_CATEGORIES[w.id] || 'standard';
    const catMeta = CATEGORY_META[categoryKey] || CATEGORY_META.standard;

    const tr = document.createElement('tr');
    tr.className = 'hover:bg-slate-50/90 transition whitespace-nowrap';
    tr.innerHTML = `
      <td class="py-3 px-4">
        <div class="flex items-center gap-2">
          <span class="font-extrabold text-slate-900">${escapeHtml(w.name)}</span>
          <span class="px-1.5 py-0.5 rounded text-[9px] font-bold border ${catMeta.badge}">${catMeta.label}</span>
          ${w._simrsLive ? '<span class="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 text-[9px] font-bold">SIMRS</span>' : ''}
        </div>
      </td>
      <td class="py-3 px-3 text-center font-semibold text-slate-700 tabular-nums">${w.total}</td>
      <td class="py-3 px-3 text-center font-bold text-rose-600 tabular-nums">${w.occupied}</td>
      <td class="py-3 px-3 text-center font-bold text-amber-600 tabular-nums">${w.inden}</td>
      <td class="py-3 px-3 text-center font-semibold text-indigo-600 tabular-nums">${w.prereferral}</td>
      <td class="py-3 px-3 text-center font-extrabold text-emerald-600 tabular-nums">${w.available}</td>
      <td class="py-3 px-4">
        <div class="flex items-center gap-2">
          <div class="w-20 h-2 rounded-full bg-slate-100 overflow-hidden">
            <div class="h-full ${barColor}" style="width:${pct}%"></div>
          </div>
          <span class="font-bold text-[11px] text-slate-600 tabular-nums">${pct}%</span>
        </div>
      </td>
      <td class="py-3 px-4 text-right">
        <button onclick="openWardDetail('${escapeHtml(w.id)}')" class="px-2.5 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 font-bold text-[11px] transition shadow-2xs cursor-pointer">
          Lihat Denah
        </button>
      </td>
    `;
    tbody.appendChild(tr);
  });
}
