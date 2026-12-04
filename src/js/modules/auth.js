import { appState, ROLE_META, getRoleMeta } from '../state.js';
import { showToast } from '../ui/toast.js';
import {
  activatePortalVisuals,
  deactivatePortalVisuals,
  annotateActiveModalTitle,
  clearModalAnnotations,
  mountAllLotties
} from '../ui/visualEffects.js';
import { switchTab, renderSidebarWards, updateSidebarRoleFocus } from '../ui/navigation.js';
import { renderWardTable, renderBedBoard, initWardSelector } from './wards.js';
import { renderIgdQueue } from './igd.js';
import { loadSavedAvatar, openAccountSettingsModal } from './account.js';
import {
  initSupabase,
  getSupabase,
  getConnectionState,
  getActiveSession,
  authenticatePetugas,
  createSecureSession,
  updateSessionData,
  destroySession,
  logSecurityAudit,
  signInWithGoogle,
  simulateGoogleLogin
} from '../supabaseClient.js';
import { signOutFromLogto } from '../logtoClient.js';

let idleTimer = null;
const IDLE_LIMIT_MS = 8 * 60 * 60 * 1000; // 8 jam shift operasional RSUD

export function resetIdleTimer() {
  if (idleTimer) clearTimeout(idleTimer);
  const isDashboardActive = !document.getElementById('main-app-shell')?.classList.contains('hidden');
  if (isDashboardActive && appState.currentRole !== 'public_display') {
    idleTimer = setTimeout(() => {
      logoutToPortal('Sesi dinonaktifkan otomatis demi keamanan workstation (15 menit tanpa aktivitas).');
    }, IDLE_LIMIT_MS);
  }
}

export function initIdleTimerWatcher() {
  ['mousemove', 'keydown', 'click', 'scroll', 'touchstart'].forEach(evt => {
    window.addEventListener(evt, resetIdleTimer, { passive: true });
  });
}

export async function checkDbConnection(silent = false) {
  if (!silent) showToast('Memeriksa koneksi basis data Supabase...', 'info');
  try {
    await initSupabase();
    updateDbBadges();
    const conn = getConnectionState();
    if (!silent) {
      if (conn.isConnected && conn.mode !== 'migration_needed') {
        showToast('Basis data operasional terhubung.', 'success');
      } else if (conn.mode === 'migration_needed') {
        showToast('Supabase terhubung. Tabel siirs_beds siap dimigrasi via SQL.', 'warn');
      } else {
        showToast('Database offline, beralih ke mode mandiri lokal.', 'info');
      }
    }
  } catch (e) {
    updateDbBadges();
  }
}

export function updateDbBadges() {
  const conn = getConnectionState();
  const portalBadge = document.getElementById('portal-db-badge');
  const headerPill = document.getElementById('header-db-pill');

  let label = '⚪ Mode Mandiri (Offline)';
  let badgeClass = 'bg-slate-100 text-slate-700 border-slate-200';
  let titleTooltip = 'Menggunakan cache data lokal';

  if (conn.isConnected) {
    if (conn.mode === 'local') {
      label = '🟢 DB Lokal (Docker: 54321)';
      badgeClass = 'bg-emerald-50 text-emerald-800 border-emerald-300';
      titleTooltip = `Terhubung ke PostgreSQL Docker (${conn.endpoint || '127.0.0.1:54321'})`;
    } else if (conn.mode === 'cloud') {
      label = '🟢 DB Cloud (Supabase)';
      badgeClass = 'bg-emerald-50 text-emerald-800 border-emerald-300';
      titleTooltip = `Terhubung ke Supabase Cloud (${conn.endpoint || 'whbinarvynbyemvqbfjg.supabase.co'})`;
    } else if (conn.mode === 'migration_needed') {
      label = '🟡 DB Terhubung (Perlu Migrasi SQL)';
      badgeClass = 'bg-amber-50 text-amber-800 border-amber-300';
      titleTooltip = 'Supabase terhubung. Eksekusi file SQL di supabase/migrations untuk mengaktifkan tabel siirs_beds.';
    }
  } else if (conn.mode === 'checking') {
    label = '🔄 Memeriksa DB...';
    badgeClass = 'bg-blue-50 text-blue-700 border-blue-200 animate-pulse';
    titleTooltip = 'Sedang menguji koneksi jaringan ke basis data...';
  }

  if (portalBadge) {
    portalBadge.textContent = label;
    portalBadge.className = `px-2.5 py-0.5 rounded-full text-[10px] font-extrabold border transition cursor-pointer ${badgeClass}`;
    portalBadge.title = `${titleTooltip} — Klik untuk periksa ulang`;
  }
  if (headerPill) {
    headerPill.textContent = label;
    headerPill.className = `hidden sm:inline-flex px-2.5 py-0.5 rounded-md text-[10px] font-extrabold border transition cursor-pointer ${badgeClass}`;
    headerPill.title = `${titleTooltip} — Klik untuk periksa ulang`;
  }
}

export function togglePasswordVisibility() {
  const input = document.getElementById('login-password');
  if (input) input.type = input.type === 'password' ? 'text' : 'password';
}

export async function handlePortalLogin(e) {
  e.preventDefault();
  const nipInput = document.getElementById('login-nip')?.value;
  const passInput = document.getElementById('login-password')?.value;
  const role = document.getElementById('login-role-select')?.value;
  const submitBtn = e.target.querySelector('button[type="submit"]');

  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.innerHTML = '<span>Memverifikasi Keamanan...</span>';
  }

  try {
    const authResult = await authenticatePetugas(nipInput, passInput, role);
    if (!authResult.success) {
      showToast(authResult.message, 'warn');
      return;
    }

    let effectiveRole = authResult.role || (nipInput?.toLowerCase() === 'cathlab' ? 'cathlab' : 'admin_yanmed');
    const roleMeta = getRoleMeta(effectiveRole);

    if (role === 'new_account') {
      effectiveRole = 'new_account';
      localStorage.removeItem('siirs_ward_selected_' + authResult.nip);
    }

    const resolvedUserName = authResult.userDetails?.full_name || authResult.userDetails?.name || roleMeta.user || authResult.nip;
    const isSpecificWard = roleMeta.allowedWard && roleMeta.allowedWard !== 'ALL' && roleMeta.allowedWard !== 'NONE';
    const initialTab = effectiveRole === 'cathlab' ? 'cathlab' : (effectiveRole === 'igd_admission' ? 'igd' : (isSpecificWard ? 'wards' : 'dashboard'));
    const initialWard = isSpecificWard ? roleMeta.allowedWard : 'DAHLIA';

    // Bersihkan sesi OAuth lama dari local state agar kredensial petugas tidak tertimpa
    try {
      const sb = getSupabase();
      if (sb && sb.auth) {
        sb.auth.signOut().catch(() => {});
      }
    } catch (_) {}

    const sessionData = createSecureSession({
      user: resolvedUserName,
      fullName: resolvedUserName,
      nip: authResult.nip,
      role: effectiveRole,
      allowedWard: roleMeta.allowedWard,
      activeWard: initialWard,
      activeTab: initialTab
    });

    enterDashboardWithRole(effectiveRole, authResult.nip, sessionData, true);
  } finally {
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.innerHTML = `<span>Masuk ke Dashboard SIIRS</span>
        <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2.2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M14 5l7 7m0 0l-7 7m7-7H3"/></svg>`;
    }
  }
}

export async function quickLoginAs(role) {
  const roleDefaultNips = {
    cathlab: 'cathlab',
    admin_yanmed: '199204152020121004',
    igd_admission: '199508102022032008'
  };
  const nip = roleDefaultNips[role] || '';
  const nipInput = document.getElementById('login-nip');
  if (nipInput && nip) {
    nipInput.value = nip;
    document.getElementById('login-password')?.focus();
    showToast(`NIP untuk ${role} diisikan. Masukkan kata sandi jaga Anda.`, 'info');
  }
}

export function openTopLoginModal() {
  const modal = document.getElementById('top-login-modal');
  modal?.classList.remove('hidden');
  if (modal) mountAllLotties(modal);
  annotateActiveModalTitle('rn-modal-login-title', '#1d4ed8');
  document.getElementById('modal-nip')?.focus();
}

export function closeTopLoginModal() {
  document.getElementById('top-login-modal')?.classList.add('hidden');
  clearModalAnnotations();
  const passEl = document.getElementById('modal-password');
  if (passEl) passEl.value = '';
}

export async function submitModalLogin() {
  const nip = document.getElementById('modal-nip')?.value.trim();
  const pass = document.getElementById('modal-password')?.value;
  const role = document.getElementById('modal-role')?.value || 'admin_yanmed';

  if (!nip || !pass) {
    showToast('NIP dan kata sandi wajib diisi.', 'warn');
    return;
  }

  const authResult = await authenticatePetugas(nip, pass, role);
  if (!authResult.success) {
    showToast(authResult.message, 'warn');
    return;
  }

  closeTopLoginModal();
  const effectiveRole = authResult.role || (nip.toLowerCase() === 'cathlab' ? 'cathlab' : role);
  const roleMeta = getRoleMeta(effectiveRole);
  const resolvedUserName = authResult.userDetails?.full_name || authResult.userDetails?.name || roleMeta.user || authResult.nip;
  const isSpecificWard = roleMeta.allowedWard && roleMeta.allowedWard !== 'ALL' && roleMeta.allowedWard !== 'NONE';
  const initialTab = effectiveRole === 'cathlab' ? 'cathlab' : (effectiveRole === 'igd_admission' ? 'igd' : (isSpecificWard ? 'wards' : 'dashboard'));
  const initialWard = isSpecificWard ? roleMeta.allowedWard : 'DAHLIA';

  // Bersihkan sesi OAuth lama dari local state agar kredensial petugas tidak tertimpa
  try {
    const sb = getSupabase();
    if (sb && sb.auth) {
      sb.auth.signOut().catch(() => {});
    }
  } catch (_) {}

  const sessionData = createSecureSession({
    user: resolvedUserName,
    fullName: resolvedUserName,
    nip: authResult.nip,
    role: effectiveRole,
    allowedWard: roleMeta.allowedWard || 'NONE',
    activeWard: initialWard,
    activeTab: initialTab
  });

  enterDashboardWithRole(effectiveRole, authResult.nip, sessionData, true);
  showToast(`Selamat bertugas, ${resolvedUserName}`, 'success');
}

export function enterPublicDisplay() {
  destroySession();
  document.documentElement.classList.add('siirs-authenticated');
  enterDashboardWithRole('public_display', 'PUBLIK', null, false);
}

export function enterDashboardWithRole(role, nip, sessionData = null, showNotification = true) {
  appState.currentNip = nip;
  deactivatePortalVisuals();
  document.documentElement.classList.add('siirs-authenticated');
  document.getElementById('landing-login-gateway')?.classList.add('hidden');
  document.getElementById('main-app-shell')?.classList.remove('hidden');
  switchRole(role, nip, sessionData);
  resetIdleTimer();
  updateDbBadges();
  if (showNotification) {
    const meta = getRoleMeta(role);
    showToast(`Berhasil masuk sebagai ${meta.label}`, 'success');
  }
}

export async function logoutToPortal(customMsg) {
  if (idleTimer) clearTimeout(idleTimer);
  await logSecurityAudit('AUTH_LOGOUT', appState.currentNip, appState.currentRole, {
    reason: customMsg || 'User logged out voluntarily'
  });
  await signOutFromLogto();
  try {
    const sb = getSupabase();
    if (sb && sb.auth) {
      await sb.auth.signOut().catch(() => {});
    }
  } catch (_) {}
  destroySession();
  document.documentElement.classList.remove('siirs-authenticated');
  document.getElementById('main-app-shell')?.classList.add('hidden');
  document.getElementById('landing-login-gateway')?.classList.remove('hidden');
  activatePortalVisuals();
  showToast(customMsg || 'Anda telah keluar dari sesi operasional SIIRS.', 'info');
}

export function setNewAccountLockdown(active) {
  appState.isNewAccountLockdown = active;
  const banner = document.getElementById('new-account-lockdown-banner');
  if (banner) banner.classList.toggle('hidden', !active);

  // Nonaktifkan / aktifkan menu utama di sidebar
  document.querySelectorAll('.sidebar-nav-item').forEach(el => {
    if (active) {
      el.classList.add('pointer-events-none', 'opacity-30', 'cursor-not-allowed');
      el.setAttribute('tabindex', '-1');
    } else {
      el.classList.remove('pointer-events-none', 'opacity-30', 'cursor-not-allowed');
      el.removeAttribute('tabindex');
    }
  });

  // Nonaktifkan / aktifkan daftar 22 bangsal di sidebar
  const wardList = document.getElementById('sidebar-wards-list');
  const wardFilter = document.getElementById('sidebar-ward-filter');
  if (wardList) {
    if (active) {
      wardList.classList.add('pointer-events-none', 'opacity-30', 'cursor-not-allowed');
    } else {
      wardList.classList.remove('pointer-events-none', 'opacity-30', 'cursor-not-allowed');
    }
  }
  if (wardFilter) {
    wardFilter.disabled = active;
    if (active) wardFilter.classList.add('opacity-40');
    else wardFilter.classList.remove('opacity-40');
  }

  // Nonaktifkan / aktifkan nav tabs horizontal
  const navTabs = document.getElementById('main-nav-tabs');
  if (navTabs) {
    if (active) {
      navTabs.classList.add('pointer-events-none', 'opacity-30');
    } else {
      navTabs.classList.remove('pointer-events-none', 'opacity-30');
    }
  }

  // Nonaktifkan switcher peran jika terkunci
  const switcher = document.getElementById('active-role-switcher');
  if (switcher) {
    switcher.disabled = active;
  }

  // Berikan animasi sorotan khusus pada tombol Pengaturan di sidebar
  const btnSettings = document.getElementById('btn-sidebar-settings');
  if (btnSettings) {
    if (active) {
      btnSettings.classList.add('ring-2', 'ring-amber-500', 'bg-amber-100', 'text-amber-950', 'font-black', 'animate-pulse');
    } else {
      btnSettings.classList.remove('ring-2', 'ring-amber-500', 'bg-amber-100', 'text-amber-950', 'font-black', 'animate-pulse');
    }
  }
}

export function switchRole(role, nip = appState.currentNip, sessionData = null) {
  if (role !== 'public_display') {
    const session = sessionData || getActiveSession();
    if (!session || !session.role) {
      showToast('Akses ditolak. Silakan login dengan kredensial petugas.', 'warn');
      const activeSwitcher = document.getElementById('active-role-switcher');
      if (activeSwitcher) activeSwitcher.value = 'public_display';
      return;
    }
  }

  appState.currentRole = role;
  const meta = getRoleMeta(role);
  const activeSwitcher = document.getElementById('active-role-switcher');
  if (activeSwitcher) activeSwitcher.value = role;

  const badgeHeader = document.getElementById('role-badge-header');
  if (badgeHeader) badgeHeader.textContent = meta.label;

  const session = sessionData || getActiveSession();
  const displayName = session?.fullName || session?.user || meta.user;

  updateHeaderGreeting(displayName, nip);
  startHeaderClockTicker();

  // Perbarui label sidebar
  const sidebarUserName = document.getElementById('sidebar-user-name');
  const sidebarUserRole = document.getElementById('sidebar-user-role-badge');
  const sidebarFallback = document.getElementById('sidebar-avatar-fallback');
  if (sidebarUserName) sidebarUserName.textContent = displayName.split('(')[0].trim();
  if (sidebarUserRole) sidebarUserRole.textContent = meta.allowedWard !== 'ALL' && meta.allowedWard !== 'NONE' ? `Ruang ${meta.allowedWard}` : meta.label;
  if (sidebarFallback) {
    const words = (displayName || meta.label).split(' ');
    sidebarFallback.textContent = words.map(w => w[0]).join('').substring(0, 2).toUpperCase();
  }

  loadSavedAvatar(nip);

  const isPublic = role === 'public_display';
  document.getElementById('public-mode-banner')?.classList.toggle('hidden', !isPublic);
  document.getElementById('main-nav-tabs')?.classList.toggle('hidden', isPublic);
  document.getElementById('active-role-switcher')?.classList.toggle('hidden', isPublic);

  // Alur pengalihan tab sesuai sesi aktif atau role
  const targetTab = session?.activeTab;

  if (role === 'new_account') {
    setNewAccountLockdown(true);
    switchTab('dashboard');
    setTimeout(() => openAccountSettingsModal(true), 350);
    showToast('Akun Baru: Seluruh modul dikunci sementara. Silakan pilih ruangan jaga Anda terlebih dahulu.', 'warn');
  } else {
    setNewAccountLockdown(false);
    if (isPublic) {
      switchTab('dashboard');
    } else if (targetTab && ['dashboard', 'cathlab', 'igd', 'wards', 'reports', 'master'].includes(targetTab)) {
      switchTab(targetTab);
      if (targetTab === 'wards' && (session?.activeWard || meta.allowedWard)) {
        const wardSelector = document.getElementById('ward-selector');
        const targetWard = session?.activeWard || (meta.allowedWard !== 'ALL' && meta.allowedWard !== 'NONE' ? meta.allowedWard : 'DAHLIA');
        if (wardSelector) wardSelector.value = targetWard;
        renderBedBoard(targetWard);
      }
    } else if (role === 'cathlab') {
      switchTab('cathlab');
    } else if (role === 'igd_admission') {
      switchTab('igd');
    } else if (meta.allowedWard && meta.allowedWard !== 'ALL' && meta.allowedWard !== 'NONE') {
      const wardSelector = document.getElementById('ward-selector');
      if (wardSelector) wardSelector.value = meta.allowedWard;
      switchTab('wards');
      renderBedBoard(meta.allowedWard);
    } else {
      switchTab('dashboard');
    }
  }

  // Simpan perubahan role & activeTab ke sesi aktif
  updateSessionData({
    role: role,
    allowedWard: meta.allowedWard,
    activeTab: appState.currentTab
  });

  initWardSelector();
  updateSidebarRoleFocus(role);
  renderWardTable();
  renderIgdQueue();
  const currentWard = document.getElementById('ward-selector')?.value || (meta.allowedWard && meta.allowedWard !== 'ALL' && meta.allowedWard !== 'NONE' ? meta.allowedWard : 'DAHLIA');
  renderBedBoard(currentWard);
}

export async function handleGoogleSignIn() {
  const selectedRole = document.getElementById('login-role-select')?.value || 'cathlab';
  showToast('Menghubungkan ke layanan Google OAuth...', 'info');

  try {
    const res = await signInWithGoogle(selectedRole);
    if (!res.success) {
      if (res.providerNotEnabled || (res.message && (res.message.includes('not enabled') || res.message.includes('provider') || res.message.includes('OAuth')))) {
        showToast('Google provider belum diaktifkan di Supabase Dashboard.', 'warn');
        openModalGoogleConfig();
      } else {
        showToast('Koneksi Google: ' + res.message, 'warn');
      }
    }
  } catch (err) {
    showToast('Koneksi Google bermasalah: ' + err.message, 'warn');
  }
}

export function openModalGoogleConfig() {
  document.getElementById('modal-google-config')?.classList.remove('hidden');
  annotateActiveModalTitle('rn-modal-google-title', '#059669');
}

export function closeModalGoogleConfig() {
  document.getElementById('modal-google-config')?.classList.add('hidden');
  clearModalAnnotations();
}

export function copySupabaseCallbackUri() {
  const uri = 'https://whbinarvynbyemvqbfjg.supabase.co/auth/v1/callback';
  navigator.clipboard.writeText(uri).then(() => {
    showToast('Supabase Callback URI disalin ke clipboard!', 'success');
  }).catch(() => {
    showToast(`URI: ${uri}`, 'info');
  });
}

export function testSimulateGoogleLogin(role) {
  closeModalGoogleConfig();
  const mockUser = simulateGoogleLogin(role);
  let effectiveRole = mockUser.role;
  if (role === 'new_account') {
    localStorage.removeItem('siirs_ward_selected_' + mockUser.nip);
    effectiveRole = 'new_account';
  }
  createSecureSession({
    user: mockUser.user,
    nip: mockUser.nip,
    role: effectiveRole,
    allowedWard: ROLE_META[effectiveRole]?.allowedWard || 'NONE',
    authProvider: 'GOOGLE_OAUTH_SIMULATION'
  });
  enterDashboardWithRole(effectiveRole, mockUser.nip);
  showToast(`Berhasil masuk via Google RSUD: ${mockUser.user}`, 'success');
}

export function updateHeaderGreeting(displayName, nip) {
  const salutationEl = document.getElementById('greeting-salutation');
  const iconEl = document.getElementById('greeting-icon');
  const userInfoEl = document.getElementById('header-user-info');
  const dateEl = document.getElementById('header-live-date');
  const timeEl = document.getElementById('header-live-time');

  const now = new Date();
  const hour = now.getHours();
  let salutation = 'Selamat Datang,';
  let icon = '👋';

  if (hour >= 4 && hour < 11) {
    salutation = 'Selamat Pagi,';
    icon = '🌅';
  } else if (hour >= 11 && hour < 15) {
    salutation = 'Selamat Siang,';
    icon = '☀️';
  } else if (hour >= 15 && hour < 18) {
    salutation = 'Selamat Sore,';
    icon = '🌤️';
  } else {
    salutation = 'Selamat Malam,';
    icon = '🌙';
  }

  if (salutationEl) salutationEl.textContent = salutation;
  if (iconEl) iconEl.textContent = icon;

  if (userInfoEl) {
    const rawName = displayName || userInfoEl.textContent || 'Petugas Jaga';
    const cleanName = rawName.replace(/\s*\(.*?\)\s*/g, '').trim();
    userInfoEl.textContent = cleanName;
    if (nip) {
      userInfoEl.title = `Petugas: ${cleanName} (NIP: ${nip})`;
    }
  }

  const days = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
  const months = [
    'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
    'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
  ];

  if (dateEl) {
    dateEl.textContent = `${days[now.getDay()]}, ${now.getDate()} ${months[now.getMonth()]} ${now.getFullYear()}`;
  }

  if (timeEl) {
    const hoursStr = String(now.getHours()).padStart(2, '0');
    const minutesStr = String(now.getMinutes()).padStart(2, '0');
    timeEl.innerHTML = `<span>${hoursStr}</span><span class="animate-clock-colon">:</span><span>${minutesStr}</span>&nbsp;<span class="text-[10px] text-slate-500 font-semibold">WIB</span>`;
  }
}

export function startHeaderClockTicker() {
  if (window._headerClockTickerStarted) return;
  window._headerClockTickerStarted = true;

  function tick() {
    const timeEl = document.getElementById('header-live-time');
    const now = new Date();
    const hoursStr = String(now.getHours()).padStart(2, '0');
    const minutesStr = String(now.getMinutes()).padStart(2, '0');

    if (timeEl) {
      timeEl.innerHTML = `<span>${hoursStr}</span><span class="animate-clock-colon">:</span><span>${minutesStr}</span>&nbsp;<span class="text-[10px] text-slate-500 font-semibold">WIB</span>`;
    }

    if (now.getSeconds() === 0) {
      updateHeaderGreeting();
    }
  }

  tick();
  setInterval(tick, 1000);
}
