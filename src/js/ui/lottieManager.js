/**
 * Lottie Animation Manager — SIIRS RSUD Dr. M. Soewandhie
 * Mengelola siklus hidup animasi Lottie (SVG ringan bebas-eval) di seluruh modul.
 */

import { LOTTIE_ASSETS } from './lottieAssets.js';

const activeInstances = new Map();

function prefersReducedMotion() {
  return typeof window !== 'undefined' &&
    window.matchMedia &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function cloneAssetData(assetName) {
  const source = LOTTIE_ASSETS[assetName];
  if (!source) return null;
  return JSON.parse(JSON.stringify(source));
}

export function destroyLottie(containerOrId) {
  const el = typeof containerOrId === 'string'
    ? document.getElementById(containerOrId)
    : containerOrId;
  if (!el) return;

  const existing = activeInstances.get(el);
  if (existing) {
    try {
      existing.destroy();
    } catch (_) {}
    activeInstances.delete(el);
  }
}

export function destroyLottiesIn(root = document) {
  if (!root) return;
  for (const [el, anim] of activeInstances.entries()) {
    if (root === document || root.contains(el)) {
      try {
        anim.destroy();
      } catch (_) {}
      activeInstances.delete(el);
    }
  }
}

export function mountLottie(containerOrId, assetName, options = {}) {
  const el = typeof containerOrId === 'string'
    ? document.getElementById(containerOrId)
    : containerOrId;
  if (!el || typeof window === 'undefined' || !window.lottie) return null;

  const animationData = cloneAssetData(assetName);
  if (!animationData) return null;

  destroyLottie(el);
  el.innerHTML = '';

  const reduced = prefersReducedMotion();
  const loop = options.loop !== undefined ? options.loop : !reduced;
  const autoplay = options.autoplay !== undefined ? options.autoplay : !reduced;
  const speed = options.speed !== undefined ? options.speed : 1;

  try {
    const anim = window.lottie.loadAnimation({
      container: el,
      renderer: 'svg',
      loop,
      autoplay,
      animationData,
      rendererSettings: {
        preserveAspectRatio: 'xMidYMid meet',
        progressiveLoad: false
      }
    });

    if (speed !== 1) {
      anim.setSpeed(speed);
    }

    if (reduced) {
      anim.goToAndStop(Math.floor((animationData.op || 30) * 0.45), true);
    }

    activeInstances.set(el, anim);
    return anim;
  } catch (err) {
    console.warn('[Lottie] Gagal memuat animasi:', assetName, err);
    return null;
  }
}

export function mountAllLotties(root = document) {
  if (!root || typeof window === 'undefined' || !window.lottie) return;
  const nodes = root.querySelectorAll('[data-lottie]');
  nodes.forEach(node => {
    const assetName = node.getAttribute('data-lottie');
    if (!assetName) return;
    const loopAttr = node.getAttribute('data-lottie-loop');
    const speedAttr = node.getAttribute('data-lottie-speed');
    mountLottie(node, assetName, {
      loop: loopAttr === 'false' ? false : true,
      speed: speedAttr ? parseFloat(speedAttr) : 1
    });
  });
}

export function createLottieSlotHtml(assetName, sizeClass = 'w-10 h-10', extraClass = '') {
  return `<span class="siirs-lottie-slot inline-flex items-center justify-center shrink-0 ${sizeClass} ${extraClass}" data-lottie="${assetName}" aria-hidden="true"></span>`;
}
