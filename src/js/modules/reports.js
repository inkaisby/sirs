import { showToast } from '../ui/toast.js';
import { escapeHtml } from '../ui/sanitize.js';
import { mountLottie } from '../ui/visualEffects.js';
import { lookupPatientByNorm, formatPatientVerificationLine } from '../services/bdrsApi.js';

let feedbackTimer = null;

export function submitSpecialReport(e) {
  e.preventDefault();
  const type = document.getElementById('rep-type')?.value;
  const name = document.getElementById('rep-name')?.value;
  const msg = `${type} atas nama ${name} berhasil disimpan ke sistem Yanmed SIIRS.`;
  showToast(msg, 'success');

  const box = document.getElementById('report-submit-feedback');
  const textEl = document.getElementById('report-submit-feedback-text');
  if (box && textEl) {
    textEl.textContent = msg;
    box.classList.remove('hidden');
    mountLottie('report-submit-lottie', 'toastSuccess', { loop: false });
    clearTimeout(feedbackTimer);
    feedbackTimer = setTimeout(() => {
      box.classList.add('hidden');
    }, 5000);
  }

  const infoEl = document.getElementById('rep-bdrs-info');
  if (infoEl) {
    infoEl.classList.add('hidden');
    infoEl.textContent = '';
  }

  e.target.reset();
}

export async function lookupReportPatientByNorm() {
  const normInput = document.getElementById('rep-norm');
  const nameInput = document.getElementById('rep-name');
  const btn = document.getElementById('rep-btn-lookup-bdrs');
  const infoEl = document.getElementById('rep-bdrs-info');
  const rawNorm = normInput?.value.trim() || '';

  if (!rawNorm) {
    showToast('Masukkan No. RM pasien terlebih dahulu.', 'warn');
    normInput?.focus();
    return;
  }

  const showInfo = (styleClass, html) => {
    if (!infoEl) return;
    infoEl.className = `sm:col-span-2 lg:col-span-3 rounded-lg border px-3 py-2 text-[11px] font-medium ${styleClass}`;
    infoEl.innerHTML = html;
  };

  if (btn) {
    btn.disabled = true;
    btn.textContent = '...';
  }
  showInfo('bg-blue-50 border-blue-200 text-blue-800', 'Mencari data pasien dari SIMRS/BDRS RSUD...');

  try {
    const res = await lookupPatientByNorm(rawNorm, { includeHistory: true });
    if (res.found && res.data) {
      const p = res.data;
      if (normInput) normInput.value = p.norm || rawNorm;
      if (nameInput && p.name) nameInput.value = p.name;

      const dpjpInput = document.getElementById('rep-dpjp');
      if (dpjpInput && p.dpjp && !dpjpInput.value.trim()) dpjpInput.value = p.dpjp;

      const wardSel = document.getElementById('rep-ward');
      if (wardSel && p.ruangTerakhir) {
        const targetUpper = p.ruangTerakhir.toUpperCase();
        const matchedOpt = Array.from(wardSel.options).find(o => targetUpper.includes(o.value.toUpperCase()) || o.value.toUpperCase().includes(targetUpper));
        if (matchedOpt) wardSel.value = matchedOpt.value;
      }

      const summary = formatPatientVerificationLine(p);
      showInfo(
        'bg-emerald-50 border-emerald-200 text-emerald-900',
        `<strong>SIMRS Terverifikasi:</strong> ${escapeHtml(p.name)}${summary ? ` &bull; ${escapeHtml(summary)}` : ''}`
      );
      showToast(`Data pasien ${p.name} berhasil ditarik dari SIMRS.`, 'success');
    } else {
      showInfo(
        res.offline ? 'bg-rose-50 border-rose-200 text-rose-900' : 'bg-amber-50 border-amber-200 text-amber-900',
        escapeHtml(res.message || 'Data pasien tidak ditemukan.')
      );
      showToast(res.message || 'Data pasien tidak ditemukan di SIMRS.', res.offline ? 'error' : 'warn');
    }
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = 'SIMRS';
    }
  }
}
