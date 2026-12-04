import { appState, IGD_QUEUE } from '../state.js';
import { escapeHtml } from '../ui/sanitize.js';
import { fetchSimrsIgdQueue } from '../services/bdrsApi.js';
import { showToast } from '../ui/toast.js';

const igdLiveState = {
  loaded: false,
  mode: 'inden', // 'inden' (Pro MRS / Inden Kamar) | 'igd' (Kunjungan IGD Aktif)
  source: 'LOCAL',
  igdBed: null,
  indenList: [],
  patients: [],
  lastSync: null
};

function getTriageStyle(triage) {
  const s = String(triage || '').toLowerCase();
  if (s.includes('merah') || s.includes('p1') || s.includes('resusitasi')) {
    return 'bg-rose-50 text-rose-800 border-rose-200';
  }
  if (s.includes('kuning') || s.includes('p2') || s.includes('urgent')) {
    return 'bg-amber-50 text-amber-800 border-amber-200';
  }
  if (s.includes('hijau') || s.includes('p3')) {
    return 'bg-emerald-50 text-emerald-800 border-emerald-200';
  }
  return 'bg-slate-100 text-slate-700 border-slate-200';
}

export function switchIgdViewMode(mode) {
  igdLiveState.mode = mode === 'igd' ? 'igd' : 'inden';
  renderIgdQueue();
}

export async function loadIgdQueueFromSimrs(forceRefresh = false) {
  const btn = document.getElementById('btn-sync-simrs-igd');
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Memuat...';
  }

  try {
    const res = await fetchSimrsIgdQueue({ refresh: forceRefresh, limit: 50 });
    if (!res.ok) {
      if (forceRefresh) showToast(res.message || 'Gagal menarik data IGD dari SIMRS.', 'warning');
      renderIgdQueue();
      return false;
    }

    igdLiveState.loaded = true;
    igdLiveState.source = 'SIMRS_LIVE';
    igdLiveState.igdBed = res.igd_bed || null;
    igdLiveState.indenList = Array.isArray(res.inden_list) ? res.inden_list : [];
    igdLiveState.patients = Array.isArray(res.patients) ? res.patients : [];
    igdLiveState.lastSync = new Date();

    const badge = document.getElementById('igd-live-bed-badge');
    if (badge && igdLiveState.igdBed) {
      const b = igdLiveState.igdBed;
      badge.textContent = `IGD: ${b.occupied}/${b.total} Bed Terisi • ${igdLiveState.indenList.length} Inden Kamar • ${igdLiveState.patients.length} Kunjungan Aktif`;
    }

    const navTab = document.querySelector('#main-nav-tabs button[data-tab="igd"]');
    if (navTab) {
      navTab.textContent = `Antrean IGD Pro MRS (${igdLiveState.indenList.length})`;
    }

    renderIgdQueue();
    if (forceRefresh) {
      showToast(`Data IGD SIMRS diperbarui (${igdLiveState.indenList.length} inden kamar, ${igdLiveState.patients.length} kunjungan IGD).`, 'success');
    }
    return true;
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = 'Segarkan SIMRS';
    }
  }
}

function renderModeToolbar() {
  const toolbar = document.getElementById('igd-mode-toolbar');
  if (!toolbar) return;

  if (igdLiveState.source !== 'SIMRS_LIVE') {
    toolbar.classList.add('hidden');
    return;
  }

  toolbar.classList.remove('hidden');
  const isInden = igdLiveState.mode === 'inden';
  const syncTxt = igdLiveState.lastSync
    ? `Live SIMRS • ${igdLiveState.lastSync.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })} WIB`
    : 'Live SIMRS';

  toolbar.innerHTML = `
    <div class="flex flex-wrap items-center justify-between gap-2 bg-white rounded-xl border border-slate-200 p-2.5 shadow-2xs">
      <div class="flex items-center gap-1.5 flex-wrap">
        <button type="button" onclick="switchIgdViewMode('inden')"
          class="px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
            isInden ? 'bg-blue-700 text-white shadow-xs' : 'text-slate-600 hover:bg-slate-100'
          }">
          Inden Kamar / Pro MRS (${igdLiveState.indenList.length})
        </button>
        <button type="button" onclick="switchIgdViewMode('igd')"
          class="px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
            !isInden ? 'bg-blue-700 text-white shadow-xs' : 'text-slate-600 hover:bg-slate-100'
          }">
          Kunjungan Triage IGD (${igdLiveState.patients.length})
        </button>
      </div>
      <span class="px-2.5 py-1 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-bold">
        ${escapeHtml(syncTxt)}
      </span>
    </div>
  `;
}

export function renderIgdQueue() {
  const container = document.getElementById('igd-queue-list');
  if (!container) return;
  container.innerHTML = '';
  const isPublic = appState.currentRole === 'public_display';
  renderModeToolbar();

  if (igdLiveState.source === 'SIMRS_LIVE') {
    if (igdLiveState.mode === 'inden') {
      if (igdLiveState.indenList.length === 0) {
        container.innerHTML = `<div class="col-span-full bg-white rounded-2xl border border-slate-200 p-8 text-center text-xs text-slate-500">Tidak ada pasien inden kamar aktif di SIMRS saat ini.</div>`;
        return;
      }

      igdLiveState.indenList.forEach((item, idx) => {
        const card = document.createElement('div');
        card.className = 'bg-white rounded-2xl border border-slate-200 p-4 space-y-2.5 shadow-2xs flex flex-col justify-between';

        const displayName = isPublic ? 'Pasien Anonim (***)' : escapeHtml(item.nama || '-');
        const displayDiag = isPublic ? 'Kondisi Medis Dilindungi (Mode Publik)' : escapeHtml(item.diagnosa || 'Belum ada catatan diagnosa');
        const rmHtml = !isPublic && item.norm
          ? `<button type="button" onclick="openPatientHistoryByNorm('${escapeHtml(item.norm)}')"
              class="px-2 py-0.5 rounded bg-blue-50 hover:bg-blue-700 hover:text-white border border-blue-200 text-blue-800 font-mono text-[10px] font-extrabold transition cursor-pointer"
              title="Klik No. RM untuk buka History Pasien SIMRS">RM: ${escapeHtml(item.norm)}</button>`
          : '';

        const targetLabel = [item.ruang_tujuan, item.kamar, item.bed].filter(Boolean).join(' • ') || 'Menunggu Bed';

        card.innerHTML = `
          <div class="space-y-2">
            <div class="flex items-start justify-between gap-2">
              <div class="flex items-center gap-2 min-w-0">
                <span class="px-2 py-0.5 rounded-lg bg-slate-900 text-white font-mono text-[11px] font-extrabold shrink-0">#${idx + 1}</span>
                <h4 class="text-sm font-extrabold text-slate-900 truncate">${displayName}</h4>
              </div>
              <span class="px-2 py-0.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-[10px] font-bold shrink-0">
                ${escapeHtml(targetLabel)}
              </span>
            </div>
            <div class="flex items-center gap-1.5 flex-wrap">
              ${rmHtml}
              ${item.ruang_asal ? `<span class="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-semibold">Asal: ${escapeHtml(item.ruang_asal)}</span>` : ''}
              ${item.jenis_kasus ? `<span class="px-2 py-0.5 rounded bg-indigo-50 text-indigo-800 border border-indigo-200 text-[10px] font-semibold">${escapeHtml(item.jenis_kasus)}</span>` : ''}
            </div>
            <p class="text-xs text-slate-700 leading-relaxed">${displayDiag}</p>
          </div>
          <div class="pt-2 border-t border-slate-100 flex items-center justify-between text-[10px] text-slate-500 font-semibold">
            <span>Mulai: ${escapeHtml(item.mulai || '-')}</span>
            <span class="text-amber-700 font-bold">${escapeHtml(item.sisa || item.status || '-')}</span>
          </div>
        `;
        container.appendChild(card);
      });
      return;
    }

    // Mode Kunjungan IGD Aktif
    if (igdLiveState.patients.length === 0) {
      container.innerHTML = `<div class="col-span-full bg-white rounded-2xl border border-slate-200 p-8 text-center text-xs text-slate-500">Belum ada kunjungan IGD aktif tercatat di SIMRS.</div>`;
      return;
    }

    igdLiveState.patients.forEach((item) => {
      const card = document.createElement('div');
      card.className = 'bg-white rounded-2xl border border-slate-200 p-4 space-y-2 shadow-2xs';

      const displayName = isPublic ? 'Pasien Anonim (***)' : escapeHtml(item.nama || '-');
      const displayInfo = isPublic
        ? 'Kondisi Medis Dilindungi (Mode Publik)'
        : escapeHtml([item.diagnosa_inden, item.kondisi, item.status_pelayanan, item.keterangan].filter(Boolean).join(' • ') || 'Dalam pemantauan IGD');
      const rmHtml = !isPublic && item.norm
        ? `<button type="button" onclick="openPatientHistoryByNorm('${escapeHtml(item.norm)}')"
            class="px-2 py-0.5 rounded bg-blue-50 hover:bg-blue-700 hover:text-white border border-blue-200 text-blue-800 font-mono text-[10px] font-extrabold transition cursor-pointer"
            title="Klik No. RM untuk buka History Pasien SIMRS">RM: ${escapeHtml(item.norm)}</button>`
        : '';

      card.innerHTML = `
        <div class="flex items-start justify-between gap-2">
          <div class="min-w-0">
            <h4 class="text-sm font-extrabold text-slate-900 truncate">${displayName}</h4>
            <div class="text-[10px] text-slate-500 font-mono">${escapeHtml(item.jam_mrs || item.tgl_mrs || '-')}</div>
          </div>
          <span class="px-2 py-0.5 rounded-md border text-[10px] font-bold shrink-0 ${getTriageStyle(item.triage)}">
            ${escapeHtml(item.triage || 'Triage')}
          </span>
        </div>
        <div class="flex items-center gap-1.5 flex-wrap">
          ${rmHtml}
          ${item.cara_bayar ? `<span class="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-semibold">${escapeHtml(item.cara_bayar)}</span>` : ''}
          ${item.ruang_tujuan ? `<span class="px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-800 text-[10px] font-bold">Inden: ${escapeHtml(item.ruang_tujuan)}</span>` : ''}
        </div>
        <p class="text-xs text-slate-700 leading-relaxed">${displayInfo}</p>
      `;
      container.appendChild(card);
    });
    return;
  }

  // Fallback offline jika gateway SIMRS belum berjalan
  IGD_QUEUE.forEach(item => {
    const card = document.createElement('div');
    card.className = 'bg-white rounded-2xl border border-slate-200 p-4 space-y-2 shadow-2xs';

    const displayName = isPublic ? 'Pasien Anonim (***)' : escapeHtml(item.name);
    const displayDiag = isPublic ? 'Kondisi Medis Dilindungi (Mode Publik)' : escapeHtml(item.diag);
    const displayConsult = isPublic ? 'Tim Dokter Jaga RSUD' : `Konsul: ${escapeHtml(item.consult)}`;
    const bedName = escapeHtml(item.bed);
    const targetName = escapeHtml(item.target);

    card.innerHTML = `
      <div class="flex items-center justify-between">
        <div class="flex items-center gap-2">
          <span class="px-2.5 py-1 rounded-lg bg-blue-700 text-white text-xs font-extrabold">${bedName}</span>
          <h4 class="text-sm font-extrabold text-slate-900">${displayName}</h4>
        </div>
        <span class="px-2.5 py-1 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-bold">Tujuan: ${targetName}</span>
      </div>
      <p class="text-xs text-slate-700 leading-relaxed">${displayDiag}</p>
      <p class="text-[11px] text-slate-500 font-medium">${displayConsult}</p>
    `;
    container.appendChild(card);
  });
}
