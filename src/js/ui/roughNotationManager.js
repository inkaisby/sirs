/**
 * Rough Notation Active Section Title Manager — SIIRS RSUD Dr. M. Soewandhie
 * Menerapkan anotasi tangan (underline/highlight/box) pada judul bagian yang sedang aktif
 * di Portal, seluruh modul tab, banner bangsal dinamis, sub-tab Data Master, dan modal aktif.
 */

const activeGroups = {
  portal: [],
  module: [],
  modal: []
};

let lastModuleRequest = null;
let refreshTimer = null;

function prefersReducedMotion() {
  return typeof window !== 'undefined' &&
    window.matchMedia &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function getRoughNotation() {
  if (typeof window !== 'undefined' && window.RoughNotation && typeof window.RoughNotation.annotate === 'function') {
    return window.RoughNotation;
  }
  return null;
}

function clearGroup(groupKey) {
  const list = activeGroups[groupKey];
  if (!Array.isArray(list)) return;
  list.forEach(ann => {
    try {
      ann.remove();
    } catch (_) {}
  });
  activeGroups[groupKey] = [];
}

function isVisible(el) {
  if (!el) return false;
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0 && !el.closest('.hidden');
}

function applyAnnotations(groupKey, specs) {
  const RN = getRoughNotation();
  clearGroup(groupKey);
  if (!RN) return;

  const animate = !prefersReducedMotion();
  const created = [];

  specs.forEach(spec => {
    const el = typeof spec.el === 'string' ? document.getElementById(spec.el) : spec.el;
    if (!el || !isVisible(el)) return;

    try {
      const ann = RN.annotate(el, {
        type: spec.type || 'underline',
        color: spec.color || '#2563eb',
        strokeWidth: spec.strokeWidth || 2.4,
        padding: spec.padding !== undefined ? spec.padding : [2, 4],
        iterations: spec.iterations || 2,
        multiline: spec.multiline !== undefined ? spec.multiline : true,
        animate,
        animationDuration: spec.duration || 650
      });
      created.push(ann);
    } catch (_) {}
  });

  activeGroups[groupKey] = created;

  if (created.length === 1) {
    created[0].show();
  } else if (created.length > 1) {
    if (typeof RN.annotationGroup === 'function' && animate) {
      RN.annotationGroup(created).show();
    } else {
      created.forEach(a => a.show());
    }
  }
}

export function annotatePortalTitles() {
  clearGroup('module');
  lastModuleRequest = null;

  requestAnimationFrame(() => {
    setTimeout(() => {
      const portalEl = document.getElementById('landing-login-gateway');
      if (!portalEl || portalEl.classList.contains('hidden')) return;
      applyAnnotations('portal', [
        {
          el: 'rn-portal-realtime',
          type: 'highlight',
          color: 'rgba(250, 204, 21, 0.36)',
          padding: [1, 6],
          iterations: 2,
          duration: 600
        },
        {
          el: 'rn-portal-login',
          type: 'underline',
          color: '#1d4ed8',
          strokeWidth: 2.2,
          padding: [1, 2],
          duration: 550
        }
      ]);
    }, 140);
  });
}

export function clearPortalAnnotations() {
  clearGroup('portal');
}

const WARD_CATEGORY_COLORS = {
  standard: '#facc15',
  intensive: '#22d3ee',
  maternity: '#fda4af',
  isolation: '#fbbf24'
};

export function annotateActiveModuleTitle(tabName, context = {}) {
  clearGroup('portal');
  lastModuleRequest = { tabName, context };

  requestAnimationFrame(() => {
    setTimeout(() => {
      if (!lastModuleRequest || lastModuleRequest.tabName !== tabName) return;

      const specs = [];

      if (tabName === 'dashboard') {
        specs.push(
          {
            el: 'rn-title-dashboard',
            type: 'underline',
            color: '#facc15',
            strokeWidth: 2.6,
            padding: [1, 3],
            duration: 650
          },
          {
            el: 'rn-title-dashboard-table',
            type: 'underline',
            color: '#2563eb',
            strokeWidth: 2,
            padding: [1, 2],
            duration: 550
          }
        );
      } else if (tabName === 'igd') {
        specs.push({
          el: 'rn-title-igd',
          type: 'underline',
          color: '#fbbf24',
          strokeWidth: 2.6,
          padding: [1, 3],
          duration: 650
        });
      } else if (tabName === 'wards') {
        const cat = context.wardCategory || 'standard';
        const color = WARD_CATEGORY_COLORS[cat] || '#facc15';
        specs.push({
          el: 'ward-hud-title',
          type: 'underline',
          color,
          strokeWidth: 2.6,
          padding: [1, 3],
          duration: 620
        });
        const subHeading = document.querySelector('#bed-board-grid [data-rn-ward-sub]');
        if (subHeading) {
          specs.push({
            el: subHeading,
            type: 'underline',
            color,
            strokeWidth: 2,
            padding: [1, 2],
            duration: 520
          });
        }
      } else if (tabName === 'cathlab') {
        specs.push({
          el: 'rn-title-cathlab',
          type: 'underline',
          color: '#22d3ee',
          strokeWidth: 2.6,
          padding: [1, 3],
          duration: 650
        });
      } else if (tabName === 'reports') {
        specs.push({
          el: 'rn-title-reports',
          type: 'underline',
          color: '#fb7185',
          strokeWidth: 2.6,
          padding: [1, 3],
          duration: 650
        });
      } else if (tabName === 'history') {
        specs.push({
          el: 'rn-title-history',
          type: 'underline',
          color: '#38bdf8',
          strokeWidth: 2.6,
          padding: [1, 3],
          duration: 600
        });
      } else if (tabName === 'master') {
        specs.push({
          el: 'rn-title-master',
          type: 'underline',
          color: '#2dd4bf',
          strokeWidth: 2.6,
          padding: [1, 3],
          duration: 650
        });
        const subLabel = document.getElementById('rn-master-active-subtab');
        if (subLabel) {
          specs.push({
            el: subLabel,
            type: 'underline',
            color: '#0d9488',
            strokeWidth: 2.2,
            padding: [1, 3],
            duration: 480
          });
        }
      }

      applyAnnotations('module', specs);
    }, 130);
  });
}

export function annotateActiveModalTitle(targetElOrId, color = '#1d4ed8', type = 'underline') {
  requestAnimationFrame(() => {
    setTimeout(() => {
      applyAnnotations('modal', [
        {
          el: targetElOrId,
          type,
          color,
          strokeWidth: 2.2,
          padding: [1, 3],
          duration: 520
        }
      ]);
    }, 120);
  });
}

export function clearModalAnnotations() {
  clearGroup('modal');
}

export function refreshActiveAnnotations() {
  clearTimeout(refreshTimer);
  refreshTimer = setTimeout(() => {
    const portalVisible = !document.getElementById('landing-login-gateway')?.classList.contains('hidden');
    if (portalVisible) {
      annotatePortalTitles();
    } else if (lastModuleRequest) {
      annotateActiveModuleTitle(lastModuleRequest.tabName, lastModuleRequest.context);
    }
  }, 320);
}

export function initRoughNotationListeners() {
  if (typeof window === 'undefined') return;
  window.addEventListener('resize', refreshActiveAnnotations, { passive: true });
}
