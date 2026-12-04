/**
 * SIIRS — Sistem Informasi Integrasi Rumah Sakit
 * RSUD Dr. M. Soewandhie Surabaya
 * Main Application Orchestrator & Entry Point
 */

import { SIIRS_CONFIG, toggleDbTarget, setDbTarget, LOGTO_CONFIG } from './config.js';
import {
  initLogtoClient,
  signInWithLogto,
  signOutFromLogto,
  getCurrentLogtoUser,
  saveLogtoSettings
} from './logtoClient.js';
import {
  initSupabase,
  getSupabase,
  getConnectionState,
  getActiveSession,
  createSecureSession,
  handleGoogleOAuthCallback
} from './supabaseClient.js';

import { appState, ROLE_META, getRoleMeta, WARDS_DATA, IGD_QUEUE } from './state.js';
import { showToast } from './ui/toast.js';
import { initVisualEffects } from './ui/visualEffects.js';
import {
  switchTab,
  toggleSidebarCollapse,
  toggleSidebarMobile,
  renderSidebarWards,
  updateSidebarRoleFocus,
  updateWardHud,
  toggleComfortMode,
  openBriefingPlayer
} from './ui/navigation.js';

import {
  checkDbConnection,
  updateDbBadges,
  togglePasswordVisibility,
  handlePortalLogin,
  quickLoginAs,
  openTopLoginModal,
  closeTopLoginModal,
  submitModalLogin,
  enterPublicDisplay,
  enterDashboardWithRole,
  logoutToPortal,
  setNewAccountLockdown,
  switchRole,
  handleGoogleSignIn,
  openModalGoogleConfig,
  closeModalGoogleConfig,
  copySupabaseCallbackUri,
  testSimulateGoogleLogin,
  initIdleTimerWatcher,
  updateHeaderGreeting,
  startHeaderClockTicker
} from './modules/auth.js';

import {
  renderWardTable,
  openWardDetail,
  initWardSelector,
  renderBedBoard,
  openPatientDrawer,
  closePatientDrawer
} from './modules/wards.js';

import {
  loadTindakanData,
  filterTindakanData,
  handleInlineStatusChange,
  openDetailTindakan,
  closeDetailTindakan,
  openModalTambahTindakan,
  closeModalTambahTindakan,
  submitTambahTindakan,
  exportTindakanCsv
} from './modules/cathlab.js';

import { renderIgdQueue } from './modules/igd.js';

import {
  openAccountSettingsModal,
  closeAccountSettingsModal,
  switchAccountModalTab,
  applyWardDutySwitch,
  applyPasswordChange,
  openProfilePhotoModal,
  closeProfilePhotoModal,
  handleFilePhotoSelected,
  fetchPhotoFromGoogleDrive,
  saveCompressedPhoto,
  resetProfilePhotoToDefault,
  loadSavedAvatar,
  initClipboardPasteListener
} from './modules/account.js';

import { submitSpecialReport } from './modules/reports.js';

import {
  switchMasterSubTab,
  loadMasterData,
  filterMasterTable,
  openAddMasterModal,
  openEditMasterModal,
  closeMasterModal,
  submitMasterForm,
  confirmDeleteMasterItem,
  closeMasterDeleteModal,
  executeDeleteMasterItem
} from './modules/master.js';

// =========================================================================
// EXPOSE HANDLERS KE WINDOW UNTUK KOMPATIBILITAS EVENT HANDLER INLINE HTML
// =========================================================================
window.showToast = showToast;
window.switchTab = switchTab;
window.handlePortalLogin = handlePortalLogin;
window.openTopLoginModal = openTopLoginModal;
window.closeTopLoginModal = closeTopLoginModal;
window.submitModalLogin = submitModalLogin;
window.enterPublicDisplay = enterPublicDisplay;
window.logoutToPortal = logoutToPortal;
window.switchRole = switchRole;
window.updateHeaderGreeting = updateHeaderGreeting;
window.startHeaderClockTicker = startHeaderClockTicker;
window.openWardDetail = openWardDetail;
window.openPatientDrawer = openPatientDrawer;
window.closePatientDrawer = closePatientDrawer;
window.toggleComfortMode = toggleComfortMode;
window.openBriefingPlayer = openBriefingPlayer;
window.submitSpecialReport = submitSpecialReport;
window.togglePasswordVisibility = togglePasswordVisibility;
window.checkDbConnection = checkDbConnection;
window.updateDbBadges = updateDbBadges;
window.loadTindakanData = loadTindakanData;
window.filterTindakanData = filterTindakanData;
window.handleInlineStatusChange = handleInlineStatusChange;
window.openDetailTindakan = openDetailTindakan;
window.closeDetailTindakan = closeDetailTindakan;
window.openModalTambahTindakan = openModalTambahTindakan;
window.closeModalTambahTindakan = closeModalTambahTindakan;
window.submitTambahTindakan = submitTambahTindakan;
window.exportTindakanCsv = exportTindakanCsv;
window.toggleDbMode = () => toggleDbTarget();
window.handleGoogleSignIn = handleGoogleSignIn;
window.openModalGoogleConfig = openModalGoogleConfig;
window.closeModalGoogleConfig = closeModalGoogleConfig;
window.copySupabaseCallbackUri = copySupabaseCallbackUri;
window.testSimulateGoogleLogin = testSimulateGoogleLogin;
window.setNewAccountLockdown = setNewAccountLockdown;

// Sidebar & Pengaturan Akun & Foto Profil
window.toggleSidebarCollapse = toggleSidebarCollapse;
window.toggleSidebarMobile = toggleSidebarMobile;
window.renderSidebarWards = renderSidebarWards;
window.openAccountSettingsModal = openAccountSettingsModal;
window.closeAccountSettingsModal = closeAccountSettingsModal;
window.switchAccountModalTab = switchAccountModalTab;
window.applyWardDutySwitch = applyWardDutySwitch;
window.applyPasswordChange = applyPasswordChange;
window.openProfilePhotoModal = openProfilePhotoModal;
window.closeProfilePhotoModal = closeProfilePhotoModal;
window.handleFilePhotoSelected = handleFilePhotoSelected;
window.fetchPhotoFromGoogleDrive = fetchPhotoFromGoogleDrive;
window.saveCompressedPhoto = saveCompressedPhoto;
window.resetProfilePhotoToDefault = resetProfilePhotoToDefault;

// Data Master (Khusus Admin Yanmed)
window.switchMasterSubTab = switchMasterSubTab;
window.loadMasterData = loadMasterData;
window.filterMasterTable = filterMasterTable;
window.openAddMasterModal = openAddMasterModal;
window.openEditMasterModal = openEditMasterModal;
window.closeMasterModal = closeMasterModal;
window.submitMasterForm = submitMasterForm;
window.confirmDeleteMasterItem = confirmDeleteMasterItem;
window.closeMasterDeleteModal = closeMasterDeleteModal;
window.executeDeleteMasterItem = executeDeleteMasterItem;

// =========================================================================
// INISIALISASI UTAMA SAAT HALAMAN DIMUAT
// =========================================================================
async function initApp() {
  // 1. Inisialisasi event listener background, ticker jam header & efek visual (Vanta, Rough Notation, Lottie)
  initIdleTimerWatcher();
  initClipboardPasteListener();
  startHeaderClockTicker();
  updateHeaderGreeting();
  initVisualEffects();

  // 2. Pemulihan Sesi Instan (Prioritas Nol-Detik: Mencegah Flash ke Portal Login)
  const existingSession = getActiveSession();
  if (existingSession && existingSession.role) {
    appState.currentRole = existingSession.role;
    appState.currentNip = existingSession.nip;
    if (existingSession.activeTab) {
      appState.currentTab = existingSession.activeTab;
    } else if (existingSession.role === 'cathlab') {
      appState.currentTab = 'cathlab';
    }
    enterDashboardWithRole(existingSession.role, existingSession.nip, existingSession, false);
  }

  // 3. Perbarui label target database di kartu login
  const labelTarget = document.getElementById('label-db-target');
  if (labelTarget) {
    labelTarget.textContent = SIIRS_CONFIG.dbTarget === 'local' ? 'DB: Docker (54321)' : 'DB: Cloud Supabase';
  }

  // 4. Render awal komponen tabel dan denah sesuai peran aktif
  initWardSelector();
  updateSidebarRoleFocus(appState.currentRole);
  renderWardTable();
  renderIgdQueue();
  const meta = getRoleMeta(appState.currentRole);
  const initialWard = existingSession?.activeWard || (meta.allowedWard !== 'ALL' && meta.allowedWard !== 'NONE' ? meta.allowedWard : 'DAHLIA');
  renderBedBoard(initialWard);
  loadSavedAvatar(appState.currentNip);
  updateDbBadges();

  // 5. Hubungkan ke Supabase (Docker lokal atau Cloud) secara asinkron di latar belakang
  try {
    await initSupabase();
    updateDbBadges();
  } catch (err) {
    console.warn('Inisialisasi Supabase gagal, menggunakan mode mandiri:', err);
  }

  // 6. Cek sesi Google OAuth HANYA jika halaman dimuat dari callback redirect OAuth
  const hash = window.location.hash || '';
  const search = window.location.search || '';
  const isReturningFromOAuth = hash.includes('access_token=') || 
                               hash.includes('refresh_token=') || 
                               search.includes('code=');

  if (isReturningFromOAuth) {
    try {
      const googleUser = await handleGoogleOAuthCallback();
      if (googleUser && googleUser.role) {
        const savedWard = localStorage.getItem('siirs_ward_selected_' + googleUser.nip);
        let effectiveRole = googleUser.role;
        if (effectiveRole === 'new_account' || (!savedWard && effectiveRole !== 'admin_yanmed' && effectiveRole !== 'cathlab' && effectiveRole !== 'igd_admission')) {
          effectiveRole = 'new_account';
        }

        const sessionData = createSecureSession({
          user: googleUser.user,
          fullName: googleUser.user,
          nip: googleUser.nip,
          role: effectiveRole,
          allowedWard: getRoleMeta(effectiveRole)?.allowedWard || 'NONE',
          authProvider: 'GOOGLE_SUPABASE'
        });
        enterDashboardWithRole(effectiveRole, googleUser.nip, sessionData, true);
        showToast(`Berhasil masuk dengan Google: ${googleUser.user}`, 'success');
        return;
      }
    } catch (gErr) {
      console.warn('Google auth check error:', gErr);
    }
  }

  // 7. Deteksi parameter URL untuk kemudahan pengisian NIP login (tanpa bypass kata sandi)
  const urlParams = new URLSearchParams(window.location.search);
  const requestedLogin = urlParams.get('login');
  if (requestedLogin) {
    const nipInput = document.getElementById('login-nip');
    if (nipInput) {
      nipInput.value = requestedLogin;
      document.getElementById('login-password')?.focus();
    }
  }
}

if (document.readyState === 'loading') {
  window.addEventListener('DOMContentLoaded', initApp);
} else {
  initApp();
}
