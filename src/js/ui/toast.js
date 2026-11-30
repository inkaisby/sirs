export function showToast(message, type = 'info') {
  const container = document.getElementById('toast-container');
  if (!container) return;
  const toast = document.createElement('div');
  const colors = type === 'success'
    ? 'bg-emerald-950/95 text-emerald-100 border-emerald-600 shadow-emerald-950/40'
    : type === 'warn'
    ? 'bg-rose-950/95 text-rose-100 border-rose-600 shadow-rose-950/40'
    : 'bg-slate-900/95 text-slate-100 border-slate-700 shadow-black/40';

  const icon = type === 'success'
    ? '<svg class="w-4 h-4 text-emerald-400 shrink-0" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M5 13l4 4L19 7"/></svg>'
    : type === 'warn'
    ? '<svg class="w-4 h-4 text-rose-400 shrink-0" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"/></svg>'
    : '<svg class="w-4 h-4 text-blue-400 shrink-0" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"/></svg>';

  toast.className = `${colors} border px-4 py-3 rounded-2xl shadow-2xl text-xs sm:text-sm font-semibold pointer-events-auto motion-view-enter flex items-center gap-2.5 backdrop-blur-md`;
  
  const span = document.createElement('span');
  span.textContent = message;
  toast.innerHTML = icon;
  toast.appendChild(span);

  container.appendChild(toast);
  setTimeout(() => {
    toast.style.transition = 'all 0.3s ease-out';
    toast.style.opacity = '0';
    toast.style.transform = 'translateY(-10px)';
    setTimeout(() => toast.remove(), 300);
  }, 3400);
}
