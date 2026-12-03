/**
 * @file Shared constants, math helpers and frame plumbing for the globe modules.
 * Imports three.js only for vectors.
 */

import * as THREE from '../../deps/three/dist/index.js';

export const GLOBE_SEED = 'One day I will return to your side';
const RANDOM_MOD = 2147483647;

export const CAM_FOV = 60;
export const TAN_HALF_FOV = Math.tan((CAM_FOV * Math.PI) / 360);
const MAX_DPR = 2;

export const FRAME_MS = 1000 / 60;
export const MAX_VEL = 0.08;
export const DT_SCALE_MIN = 0.25;
export const DT_SCALE_MAX = 3;
export const TEXT_APPEAR_START = 0.10;

export const CARD_ASPECT = 456 / 631;
export const CARD_RADIUS = 22 / 631;
export const WORLD_UP = new THREE.Vector3(0, 1, 0);
const GOLDEN_ANGLE = Math.PI * (1 + Math.sqrt(5));
const BALANCE_PASSES = 20;
export const COLUMN_EPS = 1e-6;

export const YAW_ONLY_GEOMETRY = {
  CYL_COLS_FIT: 0.80,
  CYL_COL_GAP_RATIO: 0.20,
  CYL_ROW_GAP_RATIO: 0.10,
  CYL_ASPECT_CAP: 1.9,
  CYL_BULGE: 0.18,
  CARD_FACE_CAMERA: 0.1,
};

/**
 * Cubic ease-out.
 *
 * @param {number} t Progress, 0–1
 * @returns {number}
 */
export function easeOutCubic(t) { return 1 - (1 - t) ** 3; }
/**
 * Cubic ease-in-out.
 *
 * @param {number} t Progress, 0–1
 * @returns {number}
 */
export function easeInOutCubic(t) { return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2; }

/**
 * Linear interpolation between two numbers.
 *
 * @param {number} a Start
 * @param {number} b End
 * @param {number} t Progress, 0–1
 * @returns {number}
 */
export function lerpN(a, b, t) { return a + (b - a) * t; }

/**
 * Smoothstep on an already-clamped 0–1 input.
 *
 * @param {number} t Progress, 0–1
 * @returns {number}
 */
export function smoothstep01(t) { return t * t * (3 - 2 * t); }

/**
 * Multiplies by a decay factor and snaps to 0 once below `eps`.
 *
 * @param {number} v Value
 * @param {number} k Decay factor per step
 * @param {number} [eps] Snap threshold
 * @returns {number}
 */
export function decayToZero(v, k, eps = 0.001) {
  const out = v * k;
  return Math.abs(out) < eps ? 0 : out;
}

/**
 * Clamps to 0–1. NaN becomes 0.
 *
 * @param {number} t Value
 * @returns {number}
 */
export function clamp01(t) { return t > 0 ? Math.min(1, t) : 0; }

/**
 * Clamps a value to a range.
 *
 * @param {number} v Value
 * @param {number} lo Minimum
 * @param {number} hi Maximum
 * @returns {number}
 */
export function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }

/**
 * Wraps an angle to (−π, π].
 *
 * @param {number} a Angle in radians
 * @returns {number}
 */
export function wrapAngle(a) { return Math.atan2(Math.sin(a), Math.cos(a)); }

/**
 * Resolves on the next animation frame.
 *
 * @returns {Promise<number>} The frame timestamp
 */
export const nextFrame = () => new Promise((res) => { requestAnimationFrame(res); });

/**
 * Logs a globe message through LANA, when it is on the page.
 *
 * @param {string} name Block name, used as the tag
 * @param {string} msg Message
 * @param {string} [severity] LANA severity
 */
export function logGlobe(name, msg, severity = 'warning') {
  window.lana?.log?.(`${name}: ${msg}`, { tags: name, severity });
}

/**
 * Hashes a seed string to a non-zero integer for `seededRandom`.
 *
 * @param {string} seed Seed text
 * @returns {number}
 */
function hashSeed(seed) {
  let h = 0;
  for (let i = 0; i < seed.length; i += 1) h = (h * 31 + seed.charCodeAt(i)) % RANDOM_MOD;
  return h || 1;
}

/**
 * Creates a deterministic Lehmer random generator.
 *
 * @param {string} seed Seed text
 * @returns {() => number} Returns values in (0, 1)
 */
export function seededRandom(seed) {
  let state = hashSeed(seed);
  return () => {
    state = (state * 48271) % RANDOM_MOD;
    return state / RANDOM_MOD;
  };
}

/**
 * UV repeat and offset that fill `planeAspect` with `imgAspect`, centre-cropping the overflow.
 *
 * @param {number} imgAspect Image width ÷ height
 * @param {number} planeAspect Plane width ÷ height
 * @param {object} [out] Reused result object; the caller owns it
 * @returns {{ rx: number, ry: number, ox: number, oy: number }}
 */
export function coverFit(imgAspect, planeAspect, out = {}) {
  Object.assign(out, {
    rx: 1, ry: 1, ox: 0, oy: 0,
  });
  if (!(imgAspect > 0) || !(planeAspect > 0)) return out;
  if (imgAspect > planeAspect) {
    out.rx = planeAspect / imgAspect;
    out.ox = (1 - out.rx) / 2;
  } else if (imgAspect < planeAspect) {
    out.ry = imgAspect / planeAspect;
    out.oy = (1 - out.ry) / 2;
  }
  return out;
}

/**
 * Device pixel ratio, capped to limit fill cost.
 *
 * @returns {number}
 */
export const capDpr = () => Math.min(window.devicePixelRatio, MAX_DPR);

/**
 * Screen pixels per world unit at a camera distance.
 *
 * @param {number} dist Distance from the camera
 * @param {number} H Viewport height in CSS pixels
 * @returns {number}
 */
export function pxPerWorldAt(dist, H) { return H / (2 * dist * TAN_HALF_FOV); }

/**
 * Frame time as a multiple of a 60fps frame, clamped.
 *
 * @param {number} now Current timestamp
 * @param {number} prevNow Previous timestamp, or 0 on the first frame
 * @returns {number}
 */
function dtScaleOf(now, prevNow) {
  const dtMs = prevNow ? now - prevNow : FRAME_MS;
  return clamp(dtMs / FRAME_MS, DT_SCALE_MIN, DT_SCALE_MAX);
}

/**
 * Camera z for a travel progress, eased with `pow`.
 *
 * @param {number} t Travel progress, 0–1
 * @param {number} camZSphere Camera z at the formed sphere
 * @param {number} camZEnd Camera z at the end of travel
 * @param {number} pow Ease exponent
 * @returns {number}
 */
export function camZAtT(t, camZSphere, camZEnd, pow) {
  return lerpN(camZSphere, camZEnd, 1 - (1 - clamp01(t)) ** pow);
}

/**
 * Inverse of `camZAtT`: the travel progress at a camera z.
 *
 * @param {number} z Camera z
 * @param {number} camZSphere Camera z at the formed sphere
 * @param {number} camZEnd Camera z at the end of travel
 * @param {number} pow Ease exponent
 * @returns {number} Progress, 0–1
 */
export function tAtCamZ(z, camZSphere, camZEnd, pow) {
  const span = camZSphere - camZEnd;
  if (!(span > 0)) return 0;
  const eased = clamp01((camZSphere - z) / span);
  return 1 - ((1 - eased) ** (1 / pow));
}

/**
 * Scroll distance past the formed position over which the camera travels.
 *
 * @param {{ blockHeight: number, formPx?: number, travelPx?: number }} span Block metrics
 * @returns {number} Pixels, at least 1
 */
export function travelSpanPx({ blockHeight, formPx = 0, travelPx = 0 }) {
  return travelPx > 0 ? travelPx : Math.max(1, blockHeight - formPx);
}

/**
 * Document scroll position for a travel progress.
 *
 * @param {number} t Travel progress, 0–1
 * @param {object} span Block metrics: `blockDocTop`, `blockHeight`, optional `formPx` and
 *   `travelPx`
 * @returns {number}
 */
export function scrollYAtTravelT(t, span) {
  return span.blockDocTop + (span.formPx || 0) + t * travelSpanPx(span);
}

/**
 * Creates the per-frame state object. Every field is initialised here so the shape stays
 * monomorphic.
 *
 * @returns {object}
 */
export function createBaseFrame() {
  return {
    scrollY: 0,
    scrollVel: 0,
    dtScale: 1,
    sphereFormT: 0,
    scrollT: 0,
    interactive: false,
    orientReset: true,
    hintEntryT: 0,
    hintRetirable: true,
    beforeEntry: false,
    activeCamera: null,
    sphereRotActive: false,
    sphGroupZ: 0,
  };
}

/**
 * Creates the per-frame input object read by `deriveBaseFrame`.
 *
 * @returns {object}
 */
export function createBaseFrameInput() {
  return {
    scrollY: 0,
    prevScrollY: 0,
    now: 0,
    prevNow: 0, // 0 = no previous frame (first tick / resume) → dtScale 1
    reducedMotion: false,
    blockDocTop: 0,
    blockHeight: 0,
    formPx: 0,
    travelPx: 0,
    viewportH: 0,
  };
}

/**
 * Fills the frame's timing and scroll fields from input, without allocating.
 * The caller carries `frame.scrollY` back into `input.prevScrollY`.
 *
 * @param {object} frame Frame from `createBaseFrame`
 * @param {object} input Input from `createBaseFrameInput`
 * @returns {number} Effective scroll position (pinned under reduced motion)
 */
export function deriveBaseFrame(frame, input) {
  frame.dtScale = dtScaleOf(input.now, input.prevNow);
  // RM pins scroll input to the formed-sphere position; the pin cancels in the clocks but canvas
  // visibility still uses real scroll.
  const scrollY = input.reducedMotion ? input.blockDocTop + input.formPx : input.scrollY;
  frame.scrollY = scrollY;
  frame.scrollVel = input.reducedMotion ? 0 : Math.abs(scrollY - input.prevScrollY) / frame.dtScale;
  return scrollY;
}

/**
 * Resolves the layout band for a viewport width.
 *
 * @param {{ md: { minWidth: number } }} breakpoints Band configs keyed by name
 * @param {number} w Viewport width in CSS pixels
 * @returns {{ name: string, cfg: object }}
 */
export function resolveBP(breakpoints, w) {
  const name = w >= breakpoints.md.minWidth ? 'md' : 'sm';
  return { name, cfg: breakpoints[name] };
}

/**
 * Card plane aspect after a non-uniform scale.
 *
 * @param {{ x: number, y: number }} scale Card scale
 * @returns {number}
 */
export const planeAspect = ({ x, y }) => CARD_ASPECT * (x / (y || 1));

/**
 * Scale that gives a sphere card its source aspect at constant area.
 *
 * @param {number} srcAspect Source image width ÷ height
 * @returns {{ sX: number, sY: number }}
 */
export function sphereCardScale(srcAspect) {
  const a = srcAspect > 0 ? srcAspect : CARD_ASPECT;
  const stretch = Math.sqrt(a / CARD_ASPECT);
  return { sX: stretch, sY: 1 / stretch };
}

/**
 * Whether a media query matches. False where `matchMedia` is missing.
 *
 * @param {string} query Media query
 * @returns {boolean}
 */
export const mediaMatches = (query) => !!window.matchMedia?.(query).matches;

/**
 * Whether to run the reduced-motion globe: the user asked for it, or a short high-density screen.
 *
 * @returns {boolean}
 */
export const prefersReducedMotion = () => mediaMatches('(prefers-reduced-motion: reduce)')
  || mediaMatches('(height <= 460px) and (resolution >= 1.5dppx)');

/**
 * Whether the primary pointer is coarse (touch).
 *
 * @returns {boolean}
 */
export const isCoarsePointer = () => mediaMatches('(pointer: coarse)');

/**
 * Whether the document is right-to-left.
 *
 * @returns {boolean}
 */
export const isRtl = () => document.documentElement.dir === 'rtl';

/**
 * Reads a numeric custom property.
 *
 * @param {Element} el Element to read from
 * @param {string} prop Property name
 * @param {number} fallback Returned when the value is not a number
 * @returns {number}
 */
export function cssNumber(el, prop, fallback) {
  const n = parseFloat(getComputedStyle(el).getPropertyValue(prop));
  return Number.isFinite(n) ? n : fallback;
}

/**
 * Whether a band lays cards out as a barrel instead of a sphere.
 *
 * @param {string} bandName Band name from `resolveBP`
 * @returns {boolean}
 */
export function usesCylinderGeometry(bandName) {
  return bandName === 'sm' || isCoarsePointer();
}

/**
 * Assigns items to columns so column heights are as even as possible:
 * tallest-first greedy placement, then pairwise swaps.
 *
 * @param {number[]} heights Item heights
 * @param {number} gap Gap added after each item
 * @param {number} cols Column count
 * @returns {number[]} Column index per item
 */
function balanceColumns(heights, gap, cols) {
  const n = heights.length;
  const load = new Array(cols).fill(0);
  const col = new Array(n);
  const tallestFirst = [...heights.keys()]
    .sort((a, b) => heights[b] - heights[a] || a - b);
  for (let k = 0; k < n; k += 1) {
    const i = tallestFirst[k];
    let best = 0;
    for (let c = 1; c < cols; c += 1) if (load[c] < load[best]) best = c;
    col[i] = best;
    load[best] += heights[i] + gap;
  }
  for (let pass = 0; pass < BALANCE_PASSES; pass += 1) {
    let swapped = false;
    for (let i = 0; i < n; i += 1) {
      for (let j = i + 1; j < n; j += 1) {
        const [a, b, d] = [col[i], col[j], heights[i] - heights[j]];
        if (a !== b && d * (load[b] - load[a] + d) < 0) {
          load[a] -= d;
          load[b] += d;
          col[i] = b;
          col[j] = a;
          swapped = true;
        }
      }
    }
    if (!swapped) break;
  }
  return col;
}

/**
 * Cylindrical masonry layout, solved for the whole set at once.
 * See README (Layout: sphere or barrel) for the packing and column-count rules.
 *
 * @param {object} opts
 * @param {number[]} opts.aspects Card aspects, width ÷ height
 * @param {number} opts.radius Barrel radius
 * @param {number} opts.frustumH Visible height at the barrel
 * @param {number} opts.colsFit Fraction of `frustumH` the wall may fill
 * @param {number} opts.colGapRatio Column gap as a fraction of card width
 * @param {number} [opts.rowGapRatio] Row gap as a fraction of card width
 * @param {number} opts.aspectCap Most extreme aspect allowed
 * @param {number} [opts.bulge] Barrel bulge, 0 for a straight cylinder
 * @returns {{ pos: THREE.Vector3, normal: THREE.Vector3, w: number, h: number }[]}
 */
export function cylinderMasonryLayout({
  aspects, radius, frustumH, colsFit, colGapRatio, rowGapRatio = colGapRatio, aspectCap, bulge = 0,
}) {
  const n = aspects.length;
  // Clamp extremes so one panorama can't dominate a column (cover-crop handles the rest).
  const clamped = aspects.map((a) => clamp(a > 0 ? a : 1, 1 / aspectCap, aspectCap));

  const pack = (cols) => {
    const pitch = (2 * Math.PI * radius) / cols;
    const cardW = pitch / (1 + colGapRatio);
    const rowGap = cardW * rowGapRatio;
    const hs = clamped.map((a) => cardW / a);
    const col = balanceColumns(hs, rowGap, cols);
    const colH = new Array(cols).fill(0);
    const placed = hs.map((h, i) => {
      const c = col[i];
      const offset = colH[c];
      colH[c] += h + rowGap;
      return {
        col: c, offset, w: cardW, h,
      };
    });
    const totals = colH.map((h) => Math.max(0, h - rowGap));
    return { placed, totals, wallH: Math.max(...totals) };
  };

  let packed = null;
  for (let cols = Math.min(4, n); cols <= Math.max(4, n); cols += 1) {
    packed = pack(cols);
    if (packed.wallH <= frustumH * colsFit) break;
  }

  const cols = packed.totals.length;
  // Barrel bulge: r(t) = radius·(1 − bulge·t²), t = 2y/wallH ∈ [−1,1]. Azimuth is untouched.
  const wallH = packed.wallH || 1;
  return packed.placed.map((p) => {
    const colTotal = packed.totals[p.col];
    const y = colTotal / 2 - p.offset - p.h / 2;
    const azimuth = (2 * Math.PI * p.col) / cols;
    const cos = Math.cos(azimuth);
    const sin = Math.sin(azimuth);
    const t = clamp((2 * y) / wallH, -1, 1);
    const r = radius * (1 - bulge * t * t);
    // Outward normal of the surface of revolution r(y): (1, −dr/dy) normalized, at this azimuth.
    const dRdy = bulge === 0 ? 0 : radius * -2 * bulge * t * (2 / wallH);
    const nScale = 1 / Math.hypot(1, dRdy);
    return {
      pos: new THREE.Vector3(
        r * cos,
        y,
        r * sin,
      ),
      normal: new THREE.Vector3(
        nScale * cos,
        -dRdy * nScale,
        nScale * sin,
      ),
      w: p.w,
      h: p.h,
    };
  });
}

/**
 * Position of point `i` on a Fibonacci sphere.
 *
 * @param {number} i Point index
 * @param {number} total Point count
 * @param {number} radius Sphere radius
 * @returns {THREE.Vector3}
 */
export function fibSpherePos(i, total, radius) {
  const y = 1 - (2 * i + 1) / total;
  const polarAngle = Math.acos(clamp(y, -1, 1));
  const azimuth = GOLDEN_ANGLE * i;
  const ringRadius = radius * Math.sin(polarAngle);
  return new THREE.Vector3(
    ringRadius * Math.cos(azimuth),
    radius * Math.cos(polarAngle),
    ringRadius * Math.sin(azimuth),
  );
}

/**
 * Stops drag inertia.
 *
 * @param {object} drag Drag state
 */
export function stopInertia(drag) {
  drag.velX = 0;
  drag.velY = 0;
}

/**
 * Stops drag inertia and discards pending travel.
 *
 * @param {object} drag Drag state
 */
export function dropTravel(drag) {
  stopInertia(drag);
  drag.pendingX = 0;
  drag.pendingY = 0;
}

/**
 * Collects cleanups and runs them in reverse order.
 *
 * @returns {{ add: (fn: () => void) => void, listen: Function, dispose: () => void }}
 */
export function createDisposer() {
  const cleanups = [];
  return {
    add(fn) { cleanups.push(fn); },
    listen(target, type, fn, opts) {
      target.addEventListener(type, fn, opts);
      cleanups.push(() => target.removeEventListener(type, fn, opts));
    },
    dispose() {
      while (cleanups.length) cleanups.pop()();
    },
  };
}
