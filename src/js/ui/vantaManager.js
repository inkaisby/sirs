/**
 * Vanta.js Ambient WebGL Manager — SIIRS RSUD Dr. M. Soewandhie
 * Mengelola maksimal 1 instance WebGL aktif per konteks (Portal atau Modul Aktif)
 * untuk menjaga performa perangkat workstation medis tetap ringan dan responsif.
 */

const instances = {
  portal: null,
  module: null
};

let activeModuleKey = null;
let isPaused = false;
let resizeTimer = null;

function prefersReducedMotion() {
  return typeof window !== 'undefined' &&
    window.matchMedia &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function canUseWebGL() {
  try {
    const canvas = document.createElement('canvas');
    return Boolean(
      window.WebGLRenderingContext &&
      (canvas.getContext('webgl') || canvas.getContext('experimental-webgl'))
    );
  } catch (_) {
    return false;
  }
}

function isElementVisible(el) {
  if (!el) return false;
  const rect = el.getBoundingClientRect();
  return rect.width > 10 && rect.height > 10 && !el.closest('.hidden');
}

function destroySlot(slot) {
  const current = instances[slot];
  if (current) {
    try {
      current.destroy();
    } catch (_) {}
    instances[slot] = null;
  }
}

const MODULE_PRESETS = {
  portal: {
    elId: 'vanta-portal-bg',
    effect: 'NET',
    config: {
      mouseControls: true,
      touchControls: true,
      gyroControls: false,
      minHeight: 200,
      minWidth: 200,
      scale: 1.0,
      scaleMobile: 1.0,
      color: 0x1d4ed8,
      backgroundColor: 0xf1f5f9,
      points: 8.0,
      maxDistance: 21.0,
      spacing: 20.0,
      showDots: true
    }
  },
  dashboard: {
    elId: 'vanta-dashboard-banner',
    effect: 'NET',
    config: {
      mouseControls: true,
      touchControls: false,
      gyroControls: false,
      minHeight: 80,
      minWidth: 200,
      scale: 1.0,
      scaleMobile: 1.0,
      color: 0x38bdf8,
      backgroundColor: 0x0b1f5b,
      points: 9.0,
      maxDistance: 19.0,
      spacing: 18.0,
      showDots: true
    }
  },
  igd: {
    elId: 'vanta-igd-banner',
    effect: 'WAVES',
    config: {
      mouseControls: true,
      touchControls: false,
      gyroControls: false,
      minHeight: 80,
      minWidth: 200,
      scale: 1.0,
      scaleMobile: 1.0,
      color: 0x1e293b,
      shininess: 22.0,
      waveHeight: 10.0,
      waveSpeed: 0.75,
      zoom: 0.95
    }
  },
  wards_standard: {
    elId: 'ward-admin-hud',
    effect: 'NET',
    config: {
      mouseControls: true,
      touchControls: false,
      gyroControls: false,
      minHeight: 80,
      minWidth: 200,
      scale: 1.0,
      scaleMobile: 1.0,
      color: 0x60a5fa,
      backgroundColor: 0x0b1f5b,
      points: 8.0,
      maxDistance: 19.0,
      spacing: 19.0,
      showDots: true
    }
  },
  wards_intensive: {
    elId: 'ward-admin-hud',
    effect: 'NET',
    config: {
      mouseControls: true,
      touchControls: false,
      gyroControls: false,
      minHeight: 80,
      minWidth: 200,
      scale: 1.0,
      scaleMobile: 1.0,
      color: 0x22d3ee,
      backgroundColor: 0x082f49,
      points: 9.0,
      maxDistance: 20.0,
      spacing: 18.0,
      showDots: true
    }
  },
  wards_maternity: {
    elId: 'ward-admin-hud',
    effect: 'WAVES',
    config: {
      mouseControls: true,
      touchControls: false,
      gyroControls: false,
      minHeight: 80,
      minWidth: 200,
      scale: 1.0,
      scaleMobile: 1.0,
      color: 0x881337,
      shininess: 20.0,
      waveHeight: 9.0,
      waveSpeed: 0.65,
      zoom: 1.0
    }
  },
  wards_isolation: {
    elId: 'ward-admin-hud',
    effect: 'WAVES',
    config: {
      mouseControls: true,
      touchControls: false,
      gyroControls: false,
      minHeight: 80,
      minWidth: 200,
      scale: 1.0,
      scaleMobile: 1.0,
      color: 0x451a03,
      shininess: 18.0,
      waveHeight: 9.0,
      waveSpeed: 0.65,
      zoom: 1.0
    }
  },
  cathlab: {
    elId: 'vanta-cathlab-banner',
    effect: 'NET',
    config: {
      mouseControls: true,
      touchControls: false,
      gyroControls: false,
      minHeight: 80,
      minWidth: 200,
      scale: 1.0,
      scaleMobile: 1.0,
      color: 0x06b6d4,
      backgroundColor: 0x082f49,
      points: 9.0,
      maxDistance: 20.0,
      spacing: 18.0,
      showDots: true
    }
  },
  reports: {
    elId: 'vanta-reports-banner',
    effect: 'WAVES',
    config: {
      mouseControls: true,
      touchControls: false,
      gyroControls: false,
      minHeight: 80,
      minWidth: 200,
      scale: 1.0,
      scaleMobile: 1.0,
      color: 0x1e293b,
      shininess: 18.0,
      waveHeight: 8.5,
      waveSpeed: 0.55,
      zoom: 1.0
    }
  },
  master: {
    elId: 'vanta-master-banner',
    effect: 'NET',
    config: {
      mouseControls: true,
      touchControls: false,
      gyroControls: false,
      minHeight: 80,
      minWidth: 200,
      scale: 1.0,
      scaleMobile: 1.0,
      color: 0x14b8a6,
      backgroundColor: 0x042f2e,
      points: 9.0,
      maxDistance: 20.0,
      spacing: 18.0,
      showDots: true
    }
  }
};

function createVanta(slot, preset) {
  if (isPaused || prefersReducedMotion() || !canUseWebGL()) return null;
  if (typeof window === 'undefined' || !window.VANTA || !window.THREE) return null;

  const el = document.getElementById(preset.elId);
  if (!el || !isElementVisible(el)) return null;

  const factory = window.VANTA[preset.effect];
  if (typeof factory !== 'function') return null;

  destroySlot(slot);

  try {
    const inst = factory({
      el,
      THREE: window.THREE,
      ...preset.config
    });

    // Pastikan canvas Vanta berada di belakang konten teks & mengikuti radius sudut banner
    const canvas = el.querySelector(':scope > canvas.vanta-canvas');
    if (canvas) {
      canvas.style.pointerEvents = 'none';
      canvas.style.borderRadius = 'inherit';
    }

    instances[slot] = inst;
    return inst;
  } catch (err) {
    console.warn('[Vanta] Gagal menginisialisasi latar WebGL:', preset.elId, err);
    return null;
  }
}

export function activatePortalVanta() {
  destroySlot('module');
  activeModuleKey = null;
  requestAnimationFrame(() => {
    createVanta('portal', MODULE_PRESETS.portal);
  });
}

export function destroyPortalVanta() {
  destroySlot('portal');
}

export function activateModuleVanta(tabName, wardCategory = 'standard') {
  destroySlot('portal');
  const key = tabName === 'wards' ? `wards_${wardCategory || 'standard'}` : tabName;
  const preset = MODULE_PRESETS[key];
  if (!preset) {
    destroySlot('module');
    activeModuleKey = null;
    return;
  }

  activeModuleKey = key;
  requestAnimationFrame(() => {
    setTimeout(() => {
      if (activeModuleKey === key) {
        createVanta('module', preset);
      }
    }, 60);
  });
}

export function resizeActiveVanta() {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    Object.values(instances).forEach(inst => {
      if (inst && typeof inst.resize === 'function') {
        try {
          inst.resize();
        } catch (_) {}
      }
    });
  }, 160);
}

export function setVantaPaused(paused) {
  isPaused = Boolean(paused);
  if (isPaused) {
    destroySlot('portal');
    destroySlot('module');
  } else {
    const portalVisible = !document.getElementById('landing-login-gateway')?.classList.contains('hidden');
    if (portalVisible) {
      activatePortalVanta();
    } else if (activeModuleKey && MODULE_PRESETS[activeModuleKey]) {
      createVanta('module', MODULE_PRESETS[activeModuleKey]);
    }
  }
}

export function initVantaResizeListener() {
  if (typeof window === 'undefined') return;
  window.addEventListener('resize', resizeActiveVanta, { passive: true });
}
