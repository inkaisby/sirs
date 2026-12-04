/**
 * Visual Effects Coordinator — SIIRS RSUD Dr. M. Soewandhie
 * Mengoordinasikan Vanta.js (latar WebGL), Rough Notation (judul bagian aktif),
 * dan Lottie (animasi mikro/ikon klinis) secara terpadu di seluruh modul SIIRS.
 */

import {
  activatePortalVanta,
  destroyPortalVanta,
  activateModuleVanta,
  resizeActiveVanta,
  setVantaPaused,
  initVantaResizeListener
} from './vantaManager.js';

import {
  annotatePortalTitles,
  clearPortalAnnotations,
  annotateActiveModuleTitle,
  annotateActiveModalTitle,
  clearModalAnnotations,
  refreshActiveAnnotations,
  initRoughNotationListeners
} from './roughNotationManager.js';

import {
  mountLottie,
  mountAllLotties,
  destroyLottie,
  destroyLottiesIn,
  createLottieSlotHtml
} from './lottieManager.js';

const WARD_LOTTIE_BY_CATEGORY = {
  standard: 'hospitalBed',
  intensive: 'medicalPulse',
  maternity: 'maternityHeart',
  isolation: 'isolationBarrier'
};

let initialized = false;

export function initVisualEffects() {
  if (!initialized) {
    initialized = true;
    initVantaResizeListener();
    initRoughNotationListeners();
  }
  mountAllLotties(document);

  const portalVisible = !document.getElementById('landing-login-gateway')?.classList.contains('hidden');
  if (portalVisible) {
    activatePortalVisuals();
  }
}

export function activatePortalVisuals() {
  mountAllLotties(document.getElementById('landing-login-gateway') || document);
  activatePortalVanta();
  annotatePortalTitles();
}

export function deactivatePortalVisuals() {
  destroyPortalVanta();
  clearPortalAnnotations();
}

export function syncModuleVisuals(tabName, context = {}) {
  const sectionEl = document.getElementById(`tab-${tabName}`);
  if (sectionEl) {
    mountAllLotties(sectionEl);
  }
  activateModuleVanta(tabName, context.wardCategory || 'standard');
  annotateActiveModuleTitle(tabName, context);
}

export function syncWardVisuals(wardCategory = 'standard') {
  const hudLottieEl = document.getElementById('ward-hud-lottie');
  const assetName = WARD_LOTTIE_BY_CATEGORY[wardCategory] || 'hospitalBed';
  if (hudLottieEl) {
    mountLottie(hudLottieEl, assetName);
  }

  const grid = document.getElementById('bed-board-grid');
  if (grid) {
    mountAllLotties(grid);
  }

  activateModuleVanta('wards', wardCategory);
  annotateActiveModuleTitle('wards', { wardCategory });
}

export function handleLayoutShift() {
  resizeActiveVanta();
  refreshActiveAnnotations();
}

export function handleComfortModeVisuals(isWarmMode) {
  setVantaPaused(isWarmMode);
}

export {
  mountLottie,
  mountAllLotties,
  destroyLottie,
  destroyLottiesIn,
  createLottieSlotHtml,
  annotateActiveModalTitle,
  clearModalAnnotations,
  annotateActiveModuleTitle
};
