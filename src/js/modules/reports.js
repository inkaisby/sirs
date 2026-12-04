import { showToast } from '../ui/toast.js';
import { mountLottie } from '../ui/visualEffects.js';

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

  e.target.reset();
}
