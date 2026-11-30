/**
 * @file Globe runtime: builds the scene, runs the per-frame tick, and wires
 * orientation, the card field, the hint text, the modal, the pull quote and the
 * accessibility layer together. `initGlobeBlock` is the entry point a block calls.
 */

import * as THREE from '../../deps/three/dist/index.js';
import {
  CAM_FOV, CARD_ASPECT, COLUMN_EPS, GLOBE_SEED, MAX_VEL, TAN_HALF_FOV, WORLD_UP, YAW_ONLY_GEOMETRY,
  camZAtT, capDpr, clamp, clamp01, coverFit, cssNumber, createDisposer, cylinderMasonryLayout,
  decayToZero, dropTravel, easeInOutCubic, easeOutCubic, fibSpherePos, lerpN, logGlobe, planeAspect,
  prefersReducedMotion, resolveBP, seededRandom, smoothstep01, sphereCardScale, stopInertia,
  tAtCamZ, usesCylinderGeometry, wrapAngle,
} from './core.js';
import {
  createCardMaterial, createClickDragTexture, createPlaceholderTexture, createRenderer,
  createTextMaterial, loadCardTextures, loadHintFont, loadModalTexture,
} from './gl.js';
import createGlobeModal from './modal.js';
import createInteraction, { createCursor, createGalleryA11y, createGlobeControls } from './interaction.js';
import { blockStylesReady, onRemoved, scatterCards } from './authoring.js';
import { createPullQuote } from './quote-particles.js';

const Z_UNIT = new THREE.Vector3(0, 0, 1);

const LENIS_TRUST_PX = 2;
const SCROLL_LAG_PX = 8;
const SCROLL_JUMP_PX = 100;

// Rates are per 60fps frame; scale them by frame.dtScale at the use site.
const DRAG_FRICTION = 0.94;
const DRAG_CATCHUP = 0.5;
const AUTO_ROT_SPEED = 0.0005;
const KEY_PITCH_CAP = (85 * Math.PI) / 180;
const RESTING_PITCH = Math.PI / 3;
const PITCH_RELAX = 0.85;
const KEY_BROWSE_FRAMES = 90;
const KEY_MODAL_FRAMES = 20;
const ROTATE_STEP_FRAMES = 34;
const ROTATE_DEADZONE = 0.15;

const SPHERE_DRAG_WARP_BASELINE = 0.05;
const SPHERE_DRAG_WARP_VEL = 3.5;
const SPHERE_DRAG_WARP_MAX = 0.25;
const SPHERE_DRAG_WARP_EASE = 0.20;

const SCROLL_VEL_MAX = 18;
const HOVER_CA = 0.0125;
const SPHERE_DRAG_CA_MUL = 0.2;

const HOVER_WARP = 0.4;
export const HOVER_SCALE = 0.25;
const HOVER_RATE = 0.15;

const REVEAL_RATE = 0.06;
const MASONRY_MORPH_RATE = 0.05;

const FACING_EDGE_ON_BAND = 0.25;
const DRAG_FLIP_MAX_CAM_FRAC = 0.95;

const CARD_ORDER_STEPS = 1000;
export const CARD_ORDER_BASE = -(CARD_ORDER_STEPS + 8);
const HOVER_ORDER_STEPS = 7;
const TEXT_ORDER = CARD_ORDER_BASE - CARD_ORDER_STEPS - 8;

const TEXT_REBUILD_DEBOUNCE_MS = 150;
const TEXT_BEHIND_GAP = 15;
const TEXT_WARP_ENTER_MAX = 4.50;
const TEXT_OPACITY_PEAK = 0.15;
const TEXT_OPACITY_RESTING = 0.06;
const TEXT_WARP_OVERFLOW = 0.6;
const TEXT_CA_WARP_MUL = 0.75;
const HINT_EXIT_RATE = 0.007;

// Card caps are on texture HEIGHT; modal caps are on the longest side.
const BAND_RENDER = {
  sm: {
    CARD_TEX: 384, MODAL_TEX: 1024, ANTIALIAS: false, CA_MOTION_CAP: 0.01,
  },
  md: {
    CARD_TEX: 768, MODAL_TEX: 2048, ANTIALIAS: true, CA_MOTION_CAP: 0.03,
  },
};

// Shared by every globe block; a block's own breakpoint config overrides them.
const BAND_DEFAULTS = {
  sm: {
    NEAR_FADE_START: 2.0,
    NEAR_FADE_END: 1.5,
    CARD_ROLL_JITTER: 0.18,
    CYL_COLS_FIT: 0.65,
    DRAG_GEARING: 0.53, // fraction of 1:1 surface tracking
  },
  md: {
    NEAR_FADE_START: 2.0,
    NEAR_FADE_END: 1.6,
    CARD_ROLL_JITTER: 0.5, // per-card random roll: ±half this, in radians
    DRAG_GEARING: 0.6,
  },
};

const RM_GLOBE_SCALE_MD = 0.9; // sm stays at 1

const CANVAS_HIDE_MARGIN_T = 0.05;

/**
 * Creates a scroll reader that prefers Lenis's animated position when it agrees with the
 * DOM, and otherwise smooths out the DOM's whole-pixel steps.
 *
 * @returns {() => number} Reads the current scroll position
 */
export function createScrollReader() {
  let smoothY = window.scrollY;

  /**
   * Eases toward the DOM scroll position, jumping straight there on large moves.
   *
   * @param {number} y DOM scroll position
   * @returns {number}
   */
  function deQuantize(y) {
    const err = y - smoothY;
    const mag = Math.abs(err);
    smoothY = mag > SCROLL_JUMP_PX ? y : smoothY + err * (mag / (mag + SCROLL_LAG_PX));
    return smoothY;
  }

  return function readScrollY() {
    const domY = window.scrollY;
    if (!window.lenis?.isSmooth) return deQuantize(domY);
    const lenisY = window.lenis.animatedScroll;
    const trusted = Number.isFinite(lenisY) && Math.abs(lenisY - domY) <= LENIS_TRUST_PX;
    if (!trusted) return deQuantize(domY);
    smoothY = lenisY;
    return lenisY;
  };
}

/**
 * Creates the sphere orientation state: rotation, drag, nudge tween, pitch cap and warp.
 *
 * @returns {object}
 */
export function createOrientationState() {
  return {
    // x = pitch, y = yaw, z = keyboard-uprighting roll.
    orient: { x: 0, y: 0, z: 0 },
    // pendingX/Y: exact unapplied travel (rad). velX/Y: smoothed velocity per 60fps frame.
    drag: {
      isDragging: false, velX: 0, velY: 0, pendingX: 0, pendingY: 0,
    },
    nudge: {
      active: false,
      kind: '', // 'browse' | 'modal' | 'rotate' — who armed it; see the browse-exit edge + rotateStep
      targetX: 0,
      targetY: 0,
      targetZ: 0,
      startX: 0,
      startY: 0,
      startZ: 0,
      frame: 0,
      frames: 0,
    },
    pitchReleaseCap: RESTING_PITCH,
    warp: 0,
    wasBrowsing: false,
    inside: false,
  };
}

/**
 * Whether an orientation is anything but upright.
 *
 * @param {{ x: number, y: number, z: number }} orient Pitch, yaw and roll
 * @returns {boolean}
 */
const isRotated = ({ x, y, z }) => x !== 0 || y !== 0 || z !== 0;

/**
 * Resets orientation to upright and cancels any nudge. Does not touch drag velocity or warp.
 *
 * @param {object} state Orientation state
 */
function resetOrient(state) {
  state.orient.x = 0;
  state.orient.y = 0;
  state.orient.z = 0;
  state.pitchReleaseCap = RESTING_PITCH;
  state.nudge.active = false;
}

/**
 * Advances sphere rotation one frame: nudge tween, drag, inertia, auto-spin, pitch limits and
 * drag warp. Mutates `state` in place; uses no THREE and no DOM.
 *
 * @param {object} state Orientation state
 * @param {object} input
 * @param {number} input.dtScale Frame time as a multiple of 60fps
 * @param {boolean} input.interactive Whether the sphere has formed
 * @param {boolean} input.orientReset Reset fully (at the very top of the block)
 * @param {boolean} input.frozen Hold rotation (modal open)
 * @param {boolean} input.browsing Keyboard browsing is active
 * @param {boolean} input.spinEnabled Auto-spin allowed
 * @param {boolean} input.quoteOwnsCards The pull quote has taken the cards
 * @param {number} input.restK How much drag warp to allow, 0–1
 * @returns {boolean} Whether the orientation is non-identity, so callers can skip rotation
 *   math when upright
 */
export function stepOrientation(state, {
  dtScale, interactive, orientReset, frozen, browsing, spinEnabled, quoteOwnsCards, restK,
}) {
  const { orient, drag, nudge } = state;

  // Cancel browse's own tween so it stops fighting resumed auto-spin. A rotate press collapses
  // browse (focusout) in the same turn it arms its nudge — don't eat that.
  if (state.wasBrowsing && !browsing && nudge.kind === 'browse') nudge.active = false;
  state.wasBrowsing = browsing;

  if (quoteOwnsCards) {
    dropTravel(drag);
    nudge.active = false;
    state.warp = 0;
    return isRotated(orient);
  }

  if (nudge.active) {
    nudge.frame += dtScale;
    const e = easeInOutCubic(Math.min(1, nudge.frame / nudge.frames));
    orient.y = lerpN(nudge.startY, nudge.targetY, e);
    orient.x = lerpN(nudge.startX, nudge.targetX, e);
    orient.z = lerpN(nudge.startZ, nudge.targetZ, e);
    if (e >= 1) nudge.active = false;
  }
  // frozen (modal open): holds its rotation. !interactive (still folding): no new drag and no
  // auto-spin, but inertia keeps coasting.
  // Consume the banked travel; anything but held-and-live drops it (no pooling on resume).
  const holding = drag.isDragging && !frozen && interactive;
  let stepX = 0;
  let stepY = 0;
  if (holding) {
    // Jerk limiter: under one frame's rotation passes through exactly; past it the step is
    // capped then eased and the rest stays banked.
    const maxStep = MAX_VEL * dtScale;
    const catchup = 1 - (1 - DRAG_CATCHUP) ** dtScale;
    const limit = (v) => (Math.abs(v) <= maxStep ? v : clamp(v * catchup, -maxStep, maxStep));
    stepX = limit(drag.pendingX);
    stepY = limit(drag.pendingY);
    drag.pendingX -= stepX;
    drag.pendingY -= stepY;
  } else {
    drag.pendingX = 0;
    drag.pendingY = 0;
  }
  if (!frozen) {
    // Inside the globe the far wall moves opposite, so negate to track the visible surface.
    const dragDir = state.inside ? -1 : 1;
    if (drag.isDragging) {
      orient.y += stepX * dragDir;
      orient.x += stepY * dragDir;
      if (!interactive) stopInertia(drag);
    } else {
      const friction = DRAG_FRICTION ** dtScale;
      drag.velX *= friction;
      drag.velY *= friction;
      // Ambient spin stays OUT of velX (a bias in it decays asymmetrically by direction).
      const spin = interactive && spinEnabled && !browsing ? AUTO_ROT_SPEED : 0;
      orient.y += (drag.velX + spin) * dtScale * dragDir;
      orient.x += drag.velY * dtScale * dragDir;
    }
    if (browsing) {
      orient.x = clamp(orient.x, -KEY_PITCH_CAP, KEY_PITCH_CAP);
      state.pitchReleaseCap = Math.max(RESTING_PITCH, Math.abs(orient.x));
    } else {
      orient.x = clamp(orient.x, -state.pitchReleaseCap, state.pitchReleaseCap);
      const relax = PITCH_RELAX ** dtScale;
      const extraPitch = state.pitchReleaseCap - RESTING_PITCH;
      state.pitchReleaseCap = RESTING_PITCH + decayToZero(extraPitch, relax);
      orient.z = decayToZero(orient.z, relax);
    }
  }

  let warpTarget = 0;
  if (!frozen && interactive) {
    const dragSpeed = Math.hypot(drag.velX, drag.velY);
    const baseline = drag.isDragging ? SPHERE_DRAG_WARP_BASELINE : 0;
    warpTarget = Math.min(SPHERE_DRAG_WARP_MAX, baseline + dragSpeed * SPHERE_DRAG_WARP_VEL);
  }
  state.warp += (warpTarget * restK - state.warp) * (1 - (1 - SPHERE_DRAG_WARP_EASE) ** dtScale);
  state.warp = Math.min(state.warp, SPHERE_DRAG_WARP_MAX * restK);
  if (Math.abs(state.warp) < 0.001) state.warp = 0;

  // Full reset only at the very top — a dip mid-scroll keeps orientation and inertia.
  if (orientReset) {
    resetOrient(state);
    stopInertia(drag);
  }

  return isRotated(orient);
}

/**
 * Wraps the orientation state with three.js rotation and the nudges used by keyboard
 * browsing, the modal and the rotate buttons. Euler order 'XYZ' is load-bearing.
 *
 * @param {object} ctx Shared globe context
 * @returns {object}
 */
function createOrientation(ctx) {
  const state = createOrientationState();
  const { orient, drag, nudge } = state;
  const rotQuat = new THREE.Quaternion();
  const rotEuler = new THREE.Euler(0, 0, 0, 'XYZ');
  const screenRollQuat = new THREE.Quaternion();
  const targetQuat = new THREE.Quaternion();
  const targetEuler = new THREE.Euler(0, 0, 0, 'XYZ');
  const cardUp = new THREE.Vector3();

  /**
   * Rebuilds the rotation quaternion from pitch, yaw and roll.
   */
  function refreshQuat() {
    rotEuler.set(orient.x, orient.y, 0);
    rotQuat.setFromEuler(rotEuler);
    if (orient.z !== 0) {
      screenRollQuat.setFromAxisAngle(Z_UNIT, orient.z);
      rotQuat.premultiply(screenRollQuat);
    }
  }

  /**
   * Shortest signed yaw that brings a slot front and centre. Scale-invariant, so on the barrel
   * it depends only on the column, which `rotateStep` relies on.
   *
   * @param {THREE.Vector3} spherePos Slot position
   * @param {number} [fromYaw] Starting yaw
   * @param {boolean} [inside] Whether the camera is inside the globe
   * @returns {number} Radians
   */
  function yawDeltaToCenter(spherePos, fromYaw = orient.y, inside = state.inside) {
    const cy = Math.cos(fromYaw);
    const sy = Math.sin(fromYaw);
    const px = spherePos.x * cy + spherePos.z * sy;
    const pz = -spherePos.x * sy + spherePos.z * cy;
    return wrapAngle(-Math.atan2(px, pz) + (inside ? Math.PI : 0));
  }

  /**
   * Yaw and pitch that centre a card.
   *
   * @param {number} idx Card index
   * @param {number} pitchCap Largest pitch allowed
   * @param {boolean} yawOnly Keep the current pitch
   * @param {boolean} [inside] Whether the camera is inside the globe
   * @returns {{ targetYaw: number, targetPitch: number }}
   */
  function cardCenterYawPitch(idx, pitchCap, yawOnly, inside = state.inside) {
    const { spherePos } = ctx.cards[idx];
    const targetYaw = orient.y + yawDeltaToCenter(spherePos, orient.y, inside);
    if (yawOnly) return { targetYaw, targetPitch: orient.x };
    const h = Math.hypot(spherePos.x, spherePos.z);
    const pitchMag = Math.atan2(spherePos.y, h);
    const targetPitch = clamp(inside ? -pitchMag : pitchMag, -pitchCap, pitchCap);
    return { targetYaw, targetPitch };
  }

  /**
   * Starts an eased rotation toward a target.
   *
   * @param {string} kind Who armed it: `browse`, `modal` or `rotate`
   * @param {number} frames Duration in 60fps frames
   * @param {number} targetX Target pitch
   * @param {number} targetY Target yaw
   * @param {number} targetZ Target roll
   */
  function armNudge(kind, frames, targetX, targetY, targetZ) {
    nudge.targetX = targetX;
    nudge.targetY = targetY;
    nudge.targetZ = targetZ;
    nudge.startX = orient.x;
    nudge.startY = orient.y;
    nudge.startZ = orient.z;
    nudge.frames = frames;
    nudge.frame = ctx.reducedMotion ? frames : 0;
    nudge.kind = kind;
    nudge.active = true;
  }

  /**
   * Turns the globe so the modal's card sits front and centre behind it.
   *
   * @param {number} idx Card index
   */
  function centerModalCard(idx) {
    const { targetYaw, targetPitch } = cardCenterYawPitch(idx, RESTING_PITCH, ctx.bp.CYLINDER);
    armNudge('modal', KEY_MODAL_FRAMES, targetPitch, targetYaw, orient.z);
  }

  /**
   * Eases to the next column boundary in a direction (never `y += pitch`). Measured from where
   * the last press is headed, so taps queue instead of re-targeting.
   *
   * @param {number} dir −1 moves the surface screen-left, 1 screen-right
   */
  function rotateStep(dir) {
    // Measure from where the last press is HEADED, so taps queue instead of re-targeting.
    const from = nudge.active && nudge.kind === 'rotate' ? nudge.targetY : orient.y;
    const deltas = [];
    ctx.cards.forEach((card) => {
      // Mid-morph spherePos has no column structure yet — read the target.
      const slot = card.morph?.posTo ?? card.spherePos;
      const d = yawDeltaToCenter(slot, from);
      if (!deltas.some((seen) => Math.abs(seen - d) < COLUMN_EPS)) deltas.push(d);
    });
    if (!deltas.length) return;
    const deadzone = ((2 * Math.PI) / deltas.length) * ROTATE_DEADZONE;
    const ahead = deltas.filter((d) => d * (state.inside ? -dir : dir) > deadzone);
    if (!ahead.length) return;
    const delta = ahead.reduce((a, b) => (Math.abs(a) < Math.abs(b) ? a : b));
    armNudge('rotate', ROTATE_STEP_FRAMES, orient.x, from + delta, orient.z);
    stopInertia(drag);
  }

  /**
   * Turns the globe so a focused card faces the camera upright.
   *
   * @param {number} idx Card index
   * @param {boolean} [snapPending] Focus is about to scroll to the formed position, where the
   *   camera is outside the globe
   */
  function centerCardOnScreen(idx, snapPending = false) {
    const card = ctx.cards[idx];
    const inside = !snapPending && state.inside;
    const yawOnly = ctx.bp.CYLINDER;
    const { targetYaw, targetPitch } = cardCenterYawPitch(idx, KEY_PITCH_CAP, yawOnly, inside);
    targetEuler.set(targetPitch, targetYaw, 0);
    targetQuat.setFromEuler(targetEuler).multiply(card.sphereQuat);
    cardUp.set(0, 1, 0).applyQuaternion(targetQuat);
    const rollTarget = Math.atan2(cardUp.x, cardUp.y);
    const dRoll = wrapAngle(rollTarget - orient.z);
    armNudge('browse', KEY_BROWSE_FRAMES, targetPitch, targetYaw, orient.z + dRoll);
    stopInertia(drag);
  }

  return {
    drag,
    rotQuat,
    isRotated: () => isRotated(orient),
    refreshQuat,
    setInside(inside) { state.inside = inside; },
    warp: () => state.warp,
    centerModalCard,
    rotateStep,
    centerCardOnScreen,
    dropTravel: () => dropTravel(drag),
    update(input) {
      const active = stepOrientation(state, input);
      refreshQuat();
      return active;
    },
    reset() {
      resetOrient(state);
      state.warp = 0;
      state.wasBrowsing = false;
      state.inside = false;
      drag.isDragging = false;
      dropTravel(drag);
    },
  };
}

/**
 * Rotation that faces a card outward from a point inside the surface. The `lookAt` target
 * is inside, so local +Z points out.
 *
 * @param {THREE.Vector3} pos Card position
 * @param {THREE.Vector3} inward A point inside the surface
 * @returns {THREE.Quaternion}
 */
const facingOut = (pos, inward) => new THREE.Quaternion()
  .setFromRotationMatrix(new THREE.Matrix4().lookAt(pos, inward, WORLD_UP));

/**
 * Card slots on a Fibonacci sphere, back to front, each with a seeded random roll.
 *
 * @param {object} bp Band profile
 * @param {number} count Card count
 * @returns {object[]} Position, rotation, scale and world height per slot
 */
function sphereSlots(bp, count) {
  const rollRandom = seededRandom(GLOBE_SEED);
  const center = new THREE.Vector3();
  const { SPHERE_R, CARD_ROLL_JITTER, CARD_H_SPHERE } = bp;
  return Array.from({ length: count }, (unused, k) => fibSpherePos(k, count, SPHERE_R))
    .sort((a, b) => a.z - b.z)
    .map((pos) => {
      const roll = new THREE.Quaternion()
        .setFromAxisAngle(Z_UNIT, (rollRandom() - 0.5) * CARD_ROLL_JITTER);
      const quat = facingOut(pos, center).multiply(roll);
      return {
        pos, quat, sX: 1, sY: 1, worldH: CARD_H_SPHERE,
      };
    });
}

/**
 * Card slots on the masonry barrel.
 *
 * @param {object} bp Band profile
 * @param {number[]} aspects Card aspects
 * @returns {object[]} Position, rotation, scale and world height per slot
 */
function barrelSlots(bp, aspects) {
  return cylinderMasonryLayout({
    aspects,
    radius: bp.SPHERE_R,
    frustumH: bp.CYL_FRUSTUM_H,
    colsFit: bp.CYL_COLS_FIT,
    colGapRatio: bp.CYL_COL_GAP_RATIO,
    rowGapRatio: bp.CYL_ROW_GAP_RATIO,
    aspectCap: bp.CYL_ASPECT_CAP,
    bulge: bp.CYL_BULGE,
  }).map((mas) => ({
    pos: mas.pos,
    quat: facingOut(mas.pos, mas.pos.clone().sub(mas.normal)),
    sX: mas.w / bp.CARD_W_SPHERE,
    sY: mas.h / bp.CARD_H_SPHERE,
    worldH: mas.h,
  }));
}

/**
 * Creates the card field: places, fades, tilts and orders every card each frame, and owns
 * the depth thresholds the drag flip and pull-quote cue hang off.
 *
 * @param {object} opts
 * @param {object} opts.ctx Shared globe context
 * @param {object} opts.frame Current frame
 * @param {object} opts.orientation Orientation from `createOrientation`
 * @param {object} opts.pullQuote Pull-quote controller
 * @param {number} opts.easePow Camera ease exponent
 * @returns {object}
 */
function createCardField({
  ctx, frame, orientation, pullQuote, easePow,
}) {
  const { drag, rotQuat } = orientation;
  const masonryMorph = { active: false, t: 0 };
  let fadeRefH = 0; // wall-wide card height the near-camera fade bands off; recomputeDragFlip
  let dragFlipZ = 0; // camera z at which drag inverts; set once cards are built
  let pqAppearT = 1; // scrollT the last card leaves the screen at; see publishCue

  const cardNormal = new THREE.Vector3();
  const facingTarget = new THREE.Vector3();
  const facingAlign = new THREE.Quaternion();
  const facingPartial = new THREE.Quaternion();
  const IDENTITY_QUAT = new THREE.Quaternion();
  const tmpVec3 = new THREE.Vector3();
  const uvScratch = {};

  /**
   * Depth (world units from the camera) at which a card has fully faded. `placeSphereCard` owns
   * the rule; the drag flip and the pull-quote cue are both anchored to it. Note: those two
   * apply the sphere group's scale differently; see the call sites.
   *
   * @returns {number}
   */
  const cardVanishDepth = () => ctx.bp.NEAR_FADE_END * fadeRefH;

  /**
   * Tells the pull quote when to appear: where the last card leaves the screen, not where the
   * camera clears the shell. `placeSphereCard` hides a card `NEAR_FADE_END` card-heights out,
   * and the deepest card centre sits at −`SPHERE_R` under any rotation. A `fadeRefH` of 0 falls
   * back to −`SPHERE_R`, which errs late.
   */
  function publishCue() {
    const { bp } = ctx;
    const clearZ = -bp.SPHERE_R + cardVanishDepth();
    pqAppearT = tAtCamZ(clearZ, bp.CAM_Z_SPHERE, bp.CAM_Z_END, easePow);
    pullQuote.setCue(pqAppearT);
  }

  /**
   * Sets the camera z below which drag inverts, anchored to where cards vanish. The only writer
   * of `fadeRefH`. Rerun once textures land, because `sphereWorldH` starts as a placeholder.
   */
  function recomputeDragFlip() {
    const { cards } = ctx;
    const groupScale = ctx.sphereGroup.scale.x;
    const maxRadial = cards.reduce(
      (m, c) => Math.max(m, Math.hypot(c.spherePos.x, c.spherePos.z)),
      0,
    ) * groupScale;
    fadeRefH = cards.reduce((s, c) => s + c.sphereWorldH, 0) / cards.length;
    dragFlipZ = Math.min(
      maxRadial + cardVanishDepth() * groupScale,
      ctx.bp.CAM_Z_SPHERE * DRAG_FLIP_MAX_CAM_FRAC,
    );
    publishCue();
  }

  /**
   * Sizes a sphere card to its photo's aspect.
   *
   * @param {object} card Card
   * @param {number} srcAspect Photo aspect
   */
  function updateCardSphereSizing(card, srcAspect) {
    const { sX, sY } = sphereCardScale(srcAspect);
    card.sphereScaleSX = sX;
    card.sphereScaleSY = sY;
    card.sphereWorldH = ctx.bp.CARD_H_SPHERE * sY;
  }

  /**
   * Re-solves the barrel packing with the real photo aspects and starts morphing to it.
   */
  function resolveMasonryLayout() {
    const { cards } = ctx;
    const slots = barrelSlots(ctx.bp, cards.map((card) => card.srcAspect));
    cards.forEach((card, i) => {
      const slot = slots[i];
      card.morph = {
        posFrom: card.spherePos.clone(),
        posTo: slot.pos,
        quatFrom: card.sphereQuat.clone(),
        quatTo: slot.quat,
        ssxFrom: card.sphereScaleSX,
        ssxTo: slot.sX,
        ssyFrom: card.sphereScaleSY,
        ssyTo: slot.sY,
        swhFrom: card.sphereWorldH,
        swhTo: slot.worldH,
      };
    });
    masonryMorph.active = true;
    masonryMorph.t = 0;
  }

  /**
   * Tilts limb cards toward the camera, mutating the quaternion in place. The target is
   * sign(n.z) × view direction, so back cards keep facing away.
   *
   * @param {THREE.Quaternion} quat Card rotation
   * @param {number} [amount] Strength multiplier
   */
  function applySphereFacing(quat, amount = 1) {
    let k = ctx.bp.CARD_FACE_CAMERA * amount;
    if (!k) return;
    cardNormal.set(0, 0, 1).applyQuaternion(quat);
    // Fade out around edge-on, else the target's sign flip teleports the card.
    const edgeOnT = Math.min(1, Math.abs(cardNormal.z) / FACING_EDGE_ON_BAND);
    k *= smoothstep01(edgeOnT);
    if (k < 1e-6) return;
    facingTarget.set(0, 0, cardNormal.z < 0 ? -1 : 1);
    facingAlign.setFromUnitVectors(cardNormal, facingTarget);
    facingPartial.copy(IDENTITY_QUAT).slerp(facingAlign, k);
    quat.premultiply(facingPartial);
  }

  /**
   * Applies `applySphereFacing` to a mesh.
   *
   * @param {THREE.Mesh} mesh Card mesh
   * @param {number} [amount] Strength multiplier
   */
  const applyCardFacing = (mesh, amount = 1) => applySphereFacing(mesh.quaternion, amount);

  /**
   * A card's slot position and rotation, with the globe's rotation applied when it has one.
   *
   * @param {object} card Card
   * @param {boolean} rotated Whether to apply the globe rotation
   * @param {THREE.Vector3} pos Position to fill
   * @param {THREE.Quaternion} quat Rotation to fill
   */
  function slotPose(card, rotated, pos, quat) {
    pos.copy(card.spherePos);
    quat.copy(card.sphereQuat);
    if (!rotated) return;
    pos.applyQuaternion(rotQuat);
    quat.premultiply(rotQuat);
  }

  /**
   * Snaps a card to its sphere slot with the live drag rotation baked in, so a reparent can't
   * flash it unrotated.
   *
   * @param {object} card Card
   */
  function snapCardToSphereSlot(card) {
    const rotated = orientation.isRotated();
    if (rotated) orientation.refreshQuat();
    slotPose(card, rotated, card.mesh.position, card.mesh.quaternion);
    applyCardFacing(card.mesh); // match placeSphereCard's tilt (else a one-frame flash)
    card.mesh.scale.set(card.sphereScaleSX, card.sphereScaleSY, 1);
    card.hoverTarget = 0;
    card.hoverT = 0;
  }

  /**
   * Sets a card's motion-blur colour split from its movement this frame.
   *
   * @param {THREE.Mesh} mesh Card mesh
   * @param {number} dx World x movement
   * @param {number} dy World y movement
   * @param {number} [ampOverride] Fixed strength instead of one from scroll and drag speed
   */
  function applyMotionCA(mesh, dx, dy, ampOverride) {
    const { bp } = ctx;
    const s = bp.CA_MOTION_CAP;
    const sX = Math.max(mesh.scale.x, 0.01);
    const sY = Math.max(mesh.scale.y, 0.01);
    const dt = frame.dtScale;
    const uvDX = dx / (bp.CARD_W_SPHERE * sX * dt);
    const uvDY = dy / (bp.CARD_H_SPHERE * sY * dt);
    const dragSpeed = Math.hypot(drag.velX, drag.velY);
    const ampRaw = Math.min(1.0, Math.max(frame.scrollVel / SCROLL_VEL_MAX, dragSpeed / MAX_VEL));
    const amp = ampOverride ?? Math.sqrt(ampRaw);
    const rep = mesh.material.uniforms.uRepeat.value;
    const mx = clamp(uvDX * amp, -s, s) * rep.x;
    const my = clamp(uvDY * amp, -s, s) * rep.y;
    mesh.material.uniforms.uMotionDir.value.set(mx, my);
  }

  /**
   * Cover-crops a card's photo to the shape it is drawn at.
   *
   * @param {THREE.Mesh} mesh Card mesh
   * @param {object} card Card
   * @param {number} [fixedAspect] Plane aspect; derived from the mesh scale by default
   */
  function applyCardFit(mesh, card, fixedAspect) {
    const aspect = fixedAspect ?? planeAspect(mesh.scale);
    const uv = coverFit(card.srcAspect, aspect, uvScratch);
    const u = mesh.material.uniforms;
    u.uRepeat.value.set(uv.rx, uv.ry);
    u.uOffset.value.set(uv.ox, uv.oy);
    u.uAspect.value = aspect;
  }

  /**
   * Advances a card's texture reveal and its masonry morph.
   *
   * @param {object} card Card
   * @param {number} dtScale Frame time as a multiple of 60fps
   */
  function advanceCard(card, dtScale) {
    if (card.hasTexture) card.revealT = Math.min(1, card.revealT + REVEAL_RATE * dtScale);
    if (masonryMorph.active && card.morph) {
      const e = easeInOutCubic(masonryMorph.t);
      const mo = card.morph;
      card.spherePos.lerpVectors(mo.posFrom, mo.posTo, e);
      card.sphereQuat.slerpQuaternions(mo.quatFrom, mo.quatTo, e);
      card.sphereScaleSX = lerpN(mo.ssxFrom, mo.ssxTo, e);
      card.sphereScaleSY = lerpN(mo.ssyFrom, mo.ssyTo, e);
      card.sphereWorldH = lerpN(mo.swhFrom, mo.swhTo, e);
    }
  }

  /**
   * Eases a card's hover. Gates on the global live predicate, not per-card progress, to match
   * interaction.js: `hoverTarget` is only rewritten on pointermove, so a pointer parked over a
   * card while the page scrolls past the cue would otherwise hold its hover.
   *
   * @param {object} card Card
   * @param {object} frame `dtScale` and `scrollT`
   * @param {boolean} live Whether the globe is live to the pointer
   */
  function updateCardHover(card, { dtScale, scrollT }, live) {
    if (!live || ctx.reducedMotion) card.hoverTarget = 0;
    card.hoverT += (card.hoverTarget - card.hoverT) * (1 - (1 - HOVER_RATE) ** dtScale);
    card.hoverT = Math.min(card.hoverT, pullQuote.handoffEase(scrollT));
  }

  /**
   * Applies hover and drag colour split and warp. Done per card rather than in
   * `placeSphereCard`: the hover gate is global but placement can be per card, so a card still
   * folding at 0.999 would raise `hoverT` and render nothing.
   *
   * @param {object} card Card
   * @param {THREE.Mesh} mesh Card mesh
   * @param {number} [baseCA] Colour split from the card's phase
   */
  function applyCardCA(card, mesh, baseCA = 0) {
    const { uniforms } = mesh.material;
    uniforms.uCA.value = baseCA + card.hoverT * HOVER_CA + orientation.warp() * SPHERE_DRAG_CA_MUL;
    uniforms.uWarp.value = card.hoverT * HOVER_WARP;
    if (card.hoverT > 0.01) uniforms.uHoverPos.value.copy(card.hoverUV);
    else uniforms.uHoverPos.value.set(0.5, 0.5);
  }

  /**
   * Places a card on the sphere for this frame and fades it near the camera, handing it to the
   * scatter when it gets too close.
   *
   * @param {object} card Card
   * @param {THREE.Mesh} mesh Card mesh
   * @param {object} frame `sphereRotActive` and `sphGroupZ`
   */
  function placeSphereCard(card, mesh, { sphereRotActive, sphGroupZ }) {
    const { bp } = ctx;
    const hs = 1 + card.hoverT * HOVER_SCALE;
    slotPose(card, sphereRotActive, mesh.position, mesh.quaternion);
    const depth = ctx.camera.position.z - (sphGroupZ + mesh.position.z);
    const fadeEnd = cardVanishDepth();
    const fadeStart = bp.NEAR_FADE_START * fadeRefH;
    const proxFade = pullQuote.isOn() && mesh.position.z < 0
      ? 1
      : clamp01((depth - fadeEnd) / (fadeStart - fadeEnd));
    mesh.visible = proxFade > 0;
    mesh.scale.set(card.sphereScaleSX * hs, card.sphereScaleSY * hs, hs);
    applyCardFit(mesh, card);
    applyCardFacing(mesh);
    if (depth <= 0) {
      mesh.visible = false;
      return;
    }
    if (pullQuote.takeNear(card, proxFade)) mesh.visible = false;
    mesh.material.opacity = Math.min(proxFade, card.revealT);
    mesh.material.uniforms.uDissolve.value = 1 - card.revealT;
    mesh.material.uniforms.uReveal.value = card.revealT;
    mesh.material.uniforms.uContourFade.value = proxFade;
    mesh.material.uniforms.uWarp.value = card.hoverT * HOVER_WARP + orientation.warp();
    applyMotionCA(
      mesh,
      card.spherePos.z * drag.velX * frame.dtScale,
      -card.spherePos.z * drag.velY * frame.dtScale,
    );
  }

  /**
   * Sets a card's draw order from its depth, lifting hovered front cards above the rest.
   *
   * @param {object} card Card
   * @param {THREE.Mesh} mesh Card mesh
   * @param {object} frame `sphereRotActive`
   */
  function applyDepthOrder(card, mesh, { sphereRotActive }) {
    tmpVec3.copy(card.spherePos);
    if (sphereRotActive) tmpVec3.applyQuaternion(rotQuat);
    const n = clamp(tmpVec3.z / ctx.bp.SPHERE_R, -1, 1);
    let order = CARD_ORDER_BASE + Math.round(n * CARD_ORDER_STEPS);
    if (n >= 0 && card.hoverT > 0.01) {
      order = CARD_ORDER_BASE + CARD_ORDER_STEPS + 1 + Math.round(card.hoverT * HOVER_ORDER_STEPS);
    }
    mesh.renderOrder = order;
  }

  /**
   * Advances the masonry morph and updates every card.
   *
   * @param {object} currentFrame Frame
   * @param {(i: number, frame: object) => void} updateCard Per-card update
   */
  function updateAll(currentFrame, updateCard) {
    if (masonryMorph.active) {
      masonryMorph.t = Math.min(1, masonryMorph.t + MASONRY_MORPH_RATE * currentFrame.dtScale);
    }
    for (let i = 0; i < ctx.count; i += 1) updateCard(i, currentFrame);
    if (masonryMorph.active && masonryMorph.t >= 1) {
      masonryMorph.active = false;
      ctx.cards.forEach((card) => { card.morph = null; });
      recomputeDragFlip();
    }
  }

  return {
    publishCue,
    recomputeDragFlip,
    updateCardSphereSizing,
    resolveMasonryLayout,
    applySphereFacing,
    applyCardFacing,
    slotPose,
    snapCardToSphereSlot,
    applyMotionCA,
    applyCardFit,
    advanceCard,
    updateCardHover,
    applyCardCA,
    placeSphereCard,
    applyDepthOrder,
    updateAll,
    pqAppearT: () => pqAppearT,
    dragFlipZ: () => dragFlipZ,
  };
}

/**
 * Creates the "Click & Drag" hint plane behind the globe, which warps in on entry and
 * dissolves as the camera travels.
 *
 * @param {object} opts
 * @param {object} opts.ctx Shared globe context
 * @param {object} opts.frame Current frame
 * @param {string} opts.text Hint text
 * @param {() => number} opts.getCueT Travel progress of the pull-quote cue
 * @returns {object} `setup`, `onResize`, `update`, `retire` and `isRetired`
 */
function createHintText({
  ctx, frame, text, getCueT,
}) {
  let mesh = null;
  let retired = false;
  let exitT = 0;
  let rebuildTimer = 0;

  /**
   * Distance from the camera to the hint plane when the sphere is formed.
   *
   * @returns {number}
   */
  const restDist = () => ctx.bp.CAM_Z_SPHERE + ctx.bp.SPHERE_R + TEXT_BEHIND_GAP;

  /**
   * Removes and disposes the hint mesh.
   */
  function disposeMesh() {
    if (!mesh) return;
    mesh.removeFromParent();
    mesh.geometry.dispose();
    mesh.material.uniforms.uMap.value?.dispose();
    mesh.material.dispose();
    mesh = null;
  }

  /**
   * Builds the hint plane once fonts load. See README (Hint plane).
   */
  function build() {
    const replacing = !!mesh;
    disposeMesh();
    const targetGroup = ctx.sphereGroup;
    /**
     * Creates the plane, unless the globe was rebuilt meanwhile or the entry has already begun.
     */
    const create = () => {
      if (ctx.sphereGroup !== targetGroup) return;
      if (!replacing && !ctx.reducedMotion && frame.hintEntryT > 0) return;
      const { W, H } = ctx;
      const { aspect } = ctx.camera;
      const texture = createClickDragTexture(aspect, text);
      if (!texture) return;
      const dpr = capDpr();
      const h = 2 * TAN_HALF_FOV * restDist();
      const mat = createTextMaterial({
        texture,
        aspect,
        resolution: { x: W * dpr, y: H * dpr },
      });
      const created = new THREE.Mesh(new THREE.PlaneGeometry(h * aspect, h), mat);
      created.position.set(0, 0, -(ctx.bp.SPHERE_R + TEXT_BEHIND_GAP));
      created.renderOrder = TEXT_ORDER;
      created.visible = false; // the tick stage reveals it once the entry is underway
      mesh = created;
      targetGroup.add(created);
    };
    // Two-arg then, NOT .then().catch(): a throw inside create must not re-run create and
    // orphan the mesh it already added.
    Promise.all([document.fonts?.ready, loadHintFont(text)]).then(create, () => {});
  }

  /**
   * Rebuilds the hint for a new size: at once while visible, debounced while off-screen.
   */
  function onResize() {
    if (!mesh) return;
    clearTimeout(rebuildTimer);
    rebuildTimer = 0;
    if (mesh.visible) {
      build();
    } else {
      rebuildTimer = setTimeout(() => {
        rebuildTimer = 0;
        if (mesh) build();
      }, TEXT_REBUILD_DEBOUNCE_MS);
    }
  }

  /**
   * Scales, warps and fades the hint for this frame.
   *
   * @param {object} frame `dtScale`, `scrollT` and `hintEntryT`
   * @param {number} sphereDist Live camera-to-sphere distance, which the plane's scale tracks
   */
  function update({ dtScale, scrollT, hintEntryT }, sphereDist) {
    if (retired) exitT = Math.min(1, exitT + dtScale * HINT_EXIT_RATE);
    if (!mesh) return;
    const { uniforms } = mesh.material;

    if (ctx.reducedMotion) {
      mesh.visible = true;
      uniforms.uOpacity.value = TEXT_OPACITY_RESTING;
      return;
    }
    if (hintEntryT <= 0) {
      mesh.visible = false;
      mesh.scale.setScalar(1); // plane is viewport-sized; the warp does the entrance
      return;
    }

    const txtT = easeOutCubic(hintEntryT);
    const txtWarpEntrance = lerpN(TEXT_WARP_ENTER_MAX, 0, hintEntryT * hintEntryT);
    // Fill the viewport at the current camera distance + warp-proportional overflow.
    const currDist = sphereDist + ctx.bp.SPHERE_R + TEXT_BEHIND_GAP;
    mesh.scale.setScalar(currDist / restDist() + txtWarpEntrance * TEXT_WARP_OVERFLOW);
    const txtOp = lerpN(TEXT_OPACITY_PEAK, TEXT_OPACITY_RESTING, txtT)
      * (1 - clamp01(scrollT / getCueT()));

    mesh.visible = txtOp > 0.001 && exitT < 1;
    uniforms.uOpacity.value = txtOp;
    uniforms.uZoom.value = scrollT;
    uniforms.uWarp.value = txtWarpEntrance;
    uniforms.uExitP.value = exitT;

    uniforms.uCA.value = txtWarpEntrance * TEXT_CA_WARP_MUL;
  }

  /**
   * Cancels a pending rebuild and disposes the mesh.
   */
  function dispose() {
    clearTimeout(rebuildTimer);
    disposeMesh();
  }

  /**
   * Builds the hint on the sphere layout (the barrel has none).
   */
  function setup() {
    ctx.disposer.add(dispose);
    if (!ctx.bp.CYLINDER) build();
  }

  return {
    setup,
    onResize,
    update,
    retire() { retired = true; },
    isRetired: () => retired,
  };
}

/**
 * Creates a globe runtime for one block.
 *
 * @param {object} spec Variant spec: breakpoints, timeline, hooks, URLs and options
 * @param {object} opts
 * @param {object[]} opts.cards Shuffled card content
 * @param {string} opts.hintText Hint text
 * @param {string} opts.instructions Gallery instructions
 * @param {Element} opts.root Block element
 * @param {number} opts.gid Instance id
 * @param {object} opts.labels Accessible labels
 * @returns {{ init: () => (boolean|undefined), destroy: (finalize?: boolean) => void }}
 */
function createGlobeRuntime(spec, {
  cards: CARD_CONTENT, hintText, instructions, root, gid, labels,
}) {
  const { name, breakpoints, timeline } = spec;
  const easePow = timeline.TRAVEL_EASE_POW;
  const { hoistToBody = false } = spec.modal;
  /**
   * Finds an element inside the block.
   *
   * @param {string} sel Selector
   * @returns {Element|null}
   */
  const q = (sel) => root.querySelector(sel);

  /**
   * Authored position of a shuffled card.
   *
   * @param {number} i Card index
   * @returns {number}
   */
  const authoredIdx = (i) => CARD_CONTENT[i].authoredIndex;

  const AUTHORED_ORDER = [];
  CARD_CONTENT.forEach((_, i) => { AUTHORED_ORDER[authoredIdx(i)] = i; });

  /**
   * Content for a card.
   *
   * @param {number} i Card index
   * @returns {object}
   */
  const cardMeta = (i) => CARD_CONTENT[i];
  /**
   * 1-based authored number of a card, for the counter.
   *
   * @param {number} i Card index
   * @returns {number}
   */
  const authoredNo = (i) => authoredIdx(i) + 1;

  /**
   * The next or previous card in authored order, wrapping.
   *
   * @param {number} i Card index
   * @param {number} dir −1 or 1
   * @returns {number} Card index
   */
  function stepCard(i, dir) {
    const n = AUTHORED_ORDER.length;
    return AUTHORED_ORDER[(authoredIdx(i) + dir + n) % n];
  }

  let reducedMotion = false;

  // Frozen within a band; rebuilt on a crossing. null until initRuntime runs.
  let bp = null;

  /**
   * Builds the frozen profile for a band from defaults, the block's config and render caps.
   *
   * @param {string} bandName `sm` or `md`
   * @param {object} cfg The block's config for the band
   * @param {boolean} cylinder Whether the band uses the barrel
   * @returns {object}
   */
  function resolveBpProfile(bandName, cfg, cylinder) {
    return Object.freeze({
      ...YAW_ONLY_GEOMETRY,
      ...BAND_DEFAULTS[bandName],
      ...cfg,
      name: bandName,
      CYLINDER: cylinder,
      ...BAND_RENDER[bandName],
      CARD_W_SPHERE: cfg.CARD_H_SPHERE * CARD_ASPECT,
      // 0 = radially outward (true sphere)
      CARD_FACE_CAMERA: cylinder ? YAW_ONLY_GEOMETRY.CARD_FACE_CAMERA : cfg.CARD_FACE_CAMERA ?? 0,
      // Frustum height at the cylinder's centre plane — the column solve's vertical budget.
      CYL_FRUSTUM_H: 2 * TAN_HALF_FOV * cfg.CAM_Z_SPHERE,
      ...spec.bpExtras?.(cfg, CARD_CONTENT.length),
    });
  }

  let build = null;

  let renderer = null;
  const rendererDisposer = createDisposer();
  const contextLoss = { active: false, rebuildPending: false };
  /**
   * Whether the WebGL context is lost.
   *
   * @returns {boolean}
   */
  const contextLost = () => contextLoss.active || !!renderer?.getContext().isContextLost();

  let blockDocTop = 0;
  let blockHeight = 0;
  let formationVh = 0; // from --globe-formation-vh, where a block has one (see readCssVars)
  let W = 0;
  let H = 0;
  let navH = 0; // --globe-nav-h; see README (The nav band)

  const worldEl = q('.globe__world');

  /**
   * Scroll distance into the block at which the sphere has formed.
   *
   * @returns {number}
   */
  function formedScrollPx() {
    return Math.min((formationVh / 100) * H, blockHeight);
  }

  const ctx = {
    q,
    root,
    worldEl,
    formedScrollPx,
    get bp() { return bp; },
    get W() { return W; },
    get H() { return H; },
    get navH() { return navH; },
    get cards() { return build.cards; },
    get scene() { return build.scene; },
    get renderer() { return renderer; },
    get camera() { return build.camera; },
    get sphereGroup() { return build.sphereGroup; },
    get field() { return build.field; },
    get disposer() { return build.disposer; },
    get frameInput() { return build.frameInput; },
    get blockDocTop() { return blockDocTop; },
    get formationVh() { return formationVh; },
    get reducedMotion() { return reducedMotion; },
    get dragSensitivity() {
      const radiusPx = (bp.SPHERE_R * H) / bp.CYL_FRUSTUM_H;
      return ((Math.PI / 2) * bp.DRAG_GEARING) / Math.max(1, radiusPx);
    },
    count: CARD_CONTENT.length,
    cardOrder: AUTHORED_ORDER,
    cardMeta,
    authoredNo,
    stepCard,
  };

  const orientation = createOrientation(ctx);
  ctx.drag = orientation.drag;

  let modal;
  let a11y;

  let suppressFocusSnap = false;

  /**
   * Records the block's document top and height.
   */
  function measureBlock() {
    blockDocTop = root.getBoundingClientRect().top + window.scrollY;
    blockHeight = root.offsetHeight;
  }

  const pullQuote = createPullQuote(ctx, {
    ...spec.pullQuote,
    easePow,
    isCardManaged: (card) => modal.isCardManaged(card),
    onHeightChange: measureBlock,
  });

  /**
   * Creates the per-build state that a rebuild throws away.
   *
   * @returns {object}
   */
  function createBuild() {
    // The single source for the clocks — never cache them.
    const frame = timeline.createFrame();
    const field = createCardField({
      ctx, frame, orientation, pullQuote, easePow,
    });
    const hint = createHintText({
      ctx, frame, text: hintText, getCueT: field.pqAppearT,
    });
    return {
      disposer: createDisposer(),
      scene: null,
      camera: null,
      sphereGroup: null,
      cards: [],
      textures: [],
      frame,
      frameInput: timeline.createFrameInput(),
      field,
      hint,
      hooks: spec.createHooks(ctx),
      renderReady: false,
      onScreen: true, // assume visible until the observer's first callback corrects it
      canvasHidden: false, // set by updateCanvasVisibility; also skips the scene draw
      appliedDpr: 0,
      appliedViewOffsetY: null, // W and H are baked into the call; null on any change to either
    };
  }
  build = createBuild();

  /**
   * Creates a card mesh per slot on a placeholder texture.
   */
  function buildCards() {
    const { CARD_W_SPHERE, CARD_H_SPHERE } = bp;
    const {
      cards, textures, disposer, field, hooks,
    } = build;
    const placeholderTex = createPlaceholderTexture();
    disposer.add(() => {
      cards.forEach(({ mesh, modalMat }) => {
        mesh.geometry.dispose();
        [mesh.origMaterial || mesh.material, modalMat].forEach((m) => m?.dispose());
      });
      textures.forEach((t) => t.dispose());
      placeholderTex.dispose();
    });
    const sphereGroup = new THREE.Group();
    build.sphereGroup = sphereGroup;
    build.scene.add(sphereGroup);
    if (reducedMotion && bp.name !== 'sm') sphereGroup.scale.setScalar(RM_GLOBE_SCALE_MD);

    const slots = bp.CYLINDER
      ? barrelSlots(bp, CARD_CONTENT.map(() => CARD_ASPECT))
      : sphereSlots(bp, CARD_CONTENT.length);
    slots.forEach((slot) => {
      const geo = new THREE.PlaneGeometry(CARD_W_SPHERE, CARD_H_SPHERE, 1, 1);
      const mat = createCardMaterial({
        texture: placeholderTex,
        aspect: CARD_ASPECT,
      });
      const mesh = new THREE.Mesh(geo, mat);
      sphereGroup.add(mesh);
      cards.push({
        mesh,
        spherePos: slot.pos,
        sphereQuat: slot.quat,
        srcAspect: CARD_ASPECT,
        sphereScaleSX: slot.sX,
        sphereScaleSY: slot.sY,
        sphereWorldH: slot.worldH,
        hoverT: 0,
        hoverTarget: 0,
        hoverUV: new THREE.Vector2(0.5, 0.5),
        hasTexture: false,
        revealT: 0,
        morph: null,
      });
    });
    field.recomputeDragFlip();
    hooks.onCardsBuilt?.();
  }

  modal = createGlobeModal(ctx, {
    ...spec.modal,
    name,
    cardLabel: labels.cardLabel,
    // Returns the pending Image (cancellable), or null when the base cap already meets it.
    loadModalUpgrade: (idx, onReady, onError) => {
      const maxTex = bp.MODAL_TEX;
      if (maxTex <= bp.CARD_TEX) return null;
      const meta = cardMeta(idx);
      const { crossOrigin } = meta;
      const src = spec.modalImageUrl(meta, maxTex);
      return loadModalTexture({
        src, maxTex, crossOrigin, name,
      }, onReady, onError);
    },
    requestNavNudge: (idx) => {
      if (a11y.isBrowsing()) orientation.centerCardOnScreen(idx);
      else orientation.centerModalCard(idx);
    },
    restoreFocusOnClose: (idx) => a11y.focusCard(idx),
  });

  /**
   * Reads `--globe-formation-vh` and `--globe-nav-h`.
   */
  function readCssVars() {
    formationVh = cssNumber(root, '--globe-formation-vh', formationVh);
    navH = cssNumber(root, '--globe-nav-h', navH);
  }

  /**
   * Viewport height, from the sticky world element.
   *
   * @returns {number}
   */
  const measureViewportH = () => Math.max(1, worldEl.offsetHeight);

  /**
   * Scrolls to where keyboard browsing happens, unless a tab-return suppressed it.
   */
  function snapToBrowseView() {
    if (suppressFocusSnap) return;
    const top = build.hooks.browseScrollTop();
    if (window.lenis?.scrollTo) window.lenis.scrollTo(top, { force: true, immediate: true });
    else window.scrollTo(0, top);
  }

  /**
   * Suppresses the focus snap. Armed on blur or hide, disarmed a frame after focus, so
   * returning to the tab can't re-snap.
   */
  const armFocusGuard = () => { suppressFocusSnap = true; };
  /**
   * Allows the focus snap again from the next frame.
   */
  const disarmFocusGuard = () => { requestAnimationFrame(() => { suppressFocusSnap = false; }); };
  /**
   * Arms the focus guard when the page hides and disarms it when it shows.
   */
  const onVisibilityChange = () => {
    if (document.visibilityState === 'hidden') armFocusGuard();
    else disarmFocusGuard();
  };

  /**
   * Retires the hint, once it is allowed to.
   */
  const retireHint = () => { if (build.frame.hintRetirable) build.hint.retire(); };

  /**
   * Opens a card and retires the hint.
   *
   * @param {number} idx Card index
   * @param {number} x Viewport x the open started from
   * @param {number} y Viewport y the open started from
   */
  const openModalAndDismissHint = (idx, x, y) => {
    retireHint();
    modal.open(idx, x, y);
  };

  /**
   * Opens a card from a canvas tap and reports it. Canvas taps only; the keyboard path reports
   * itself.
   *
   * @param {number} idx Card index
   * @param {number} x Viewport x
   * @param {number} y Viewport y
   */
  const openModalFromCanvas = (idx, x, y) => {
    openModalAndDismissHint(idx, x, y);
    if (modal.getModalIdx() >= 0) a11y.trackCardOpen(idx);
  };

  /**
   * Whether the globe is formed and no modal covers it. The keyboard path stays on this even
   * past the pull-quote cue: focusing a card runs `snapToBrowseView`, which scrolls back into
   * range, so retiring the tab stops early would remove the entry point before the snap could
   * use it.
   *
   * @returns {boolean}
   */
  const globeFormed = () => build.frame.interactive && modal.getModalIdx() < 0;

  /**
   * Whether the globe is live to the pointer. Drag, tap-to-open, the canvas cursor and the
   * on-canvas controls all retire together. Interactivity saturates for the whole travel tail,
   * so the pull-quote cue is what ends the pointer-interactive stretch.
   *
   * @returns {boolean}
   */
  const globeLive = () => globeFormed() && build.frame.scrollT < pullQuote.liveUntil();

  a11y = createGalleryA11y(ctx, {
    name,
    getModalIdx: modal.getModalIdx,
    isGlobeFormed: globeFormed,
    // A focus snap follows unless it is suppressed (tab-return): solve for where the camera lands.
    centerCard: (i) => orientation.centerCardOnScreen(i, !suppressFocusSnap),
    openCard: (i) => openModalAndDismissHint(i, W / 2, H / 2),
    onFocus: snapToBrowseView,
    galleryInstructions: instructions,
    gid,
  });

  const controls = createGlobeControls(ctx, {
    name,
    labels,
    getVisible: globeLive,
    getHintDismissed: () => build.hint.isRetired(),
    rotate: (dir) => {
      retireHint();
      orientation.rotateStep(dir);
    },
  });

  const cursor = createCursor(ctx, {
    getGlobeLive: globeFormed,
    getCursorRetired: () => build.hint.isRetired() || build.frame.scrollT >= pullQuote.liveUntil(),
    labelText: hintText,
  });

  const interaction = createInteraction(ctx, {
    openModal: openModalFromCanvas,
    isGlobeLive: globeLive,
    onDrag: retireHint,
  });

  const readScrollY = createScrollReader();

  /**
   * Reads scroll and time into the frame input and derives this frame.
   *
   * @param {number} [now] Frame timestamp
   * @returns {object} Frame
   */
  function computeFrame(now) {
    const { frame, frameInput, hooks } = build;
    frameInput.scrollY = readScrollY();
    frameInput.reducedMotion = reducedMotion;
    frameInput.blockDocTop = blockDocTop;
    frameInput.blockHeight = blockHeight;
    frameInput.formPx = formedScrollPx();
    frameInput.travelPx = pullQuote.travelPx();
    frameInput.viewportH = H;
    hooks.fillFrameInput?.(frameInput);
    frameInput.now = now || performance.now();
    timeline.deriveFrame(frame, frameInput);
    frameInput.prevScrollY = frame.scrollY;
    frameInput.prevNow = frameInput.now;
    return frame;
  }

  /**
   * Shifts the camera view vertically, only when the offset changes.
   *
   * @param {number} offY Offset in CSS pixels; 0 clears it
   */
  function applyCentringOffset(offY) {
    if (offY === build.appliedViewOffsetY) return;
    build.appliedViewOffsetY = offY;
    const { camera } = build;
    if (offY) camera.setViewOffset(W, H, 0, -offY, W, H);
    else camera.clearViewOffset();
  }

  /**
   * Moves the camera for this frame and flips drag direction once it is inside the globe.
   *
   * @param {object} frame Frame
   * @returns {THREE.Camera} The camera to render with
   */
  function updateActiveCamera(frame) {
    const { sphereFormT, scrollT } = frame;
    const { CAM_Z_SPHERE, CAM_Z_END } = bp;
    const { camera, field, hooks } = build;
    camera.position.z = scrollT === 0
      ? lerpN(hooks.entryCamZ(), CAM_Z_SPHERE, sphereFormT ** 3)
      : camZAtT(scrollT, CAM_Z_SPHERE, CAM_Z_END, easePow);
    applyCentringOffset(hooks.viewOffsetY(frame));
    // Flip the drag once the camera is INSIDE; the threshold is dragFlipZ, not SPHERE_R.
    orientation.setInside(scrollT > 0 && Math.abs(camera.position.z) < field.dragFlipZ());
    return hooks.activeCamera?.(frame) ?? camera;
  }

  /**
   * Steps the orientation for this frame.
   *
   * @param {object} frame Frame
   * @returns {boolean} Whether the sphere is rotated
   */
  function updateSphereRotation(frame) {
    return orientation.update({
      dtScale: frame.dtScale,
      interactive: frame.interactive,
      orientReset: frame.orientReset,
      frozen: modal.getModalIdx() >= 0,
      browsing: a11y.isBrowsing(),
      spinEnabled: !reducedMotion && !controls.isSpinPaused(),
      quoteOwnsCards: pullQuote.ownsCards(),
      restK: pullQuote.handoffEase(frame.scrollT),
    });
  }

  const ringWorld = new THREE.Vector3();
  const ringEdge = new THREE.Vector3();
  /**
   * Positions the focused card's a11y button over the card on screen.
   */
  function updateA11yFocusRing() {
    const {
      camera, canvasHidden, cards, sphereGroup,
    } = build;
    const idx = a11y.getFocusedIdx();
    if (idx < 0) return;
    const { mesh } = cards[idx];
    mesh.getWorldPosition(ringWorld);
    if (canvasHidden || !mesh.visible || camera.position.z - ringWorld.z <= 0.01) {
      a11y.setFocusRect(0, 0, 0, 0);
      return;
    }
    const groupScale = sphereGroup.scale.x;
    ringEdge.set(
      ringWorld.x + 0.5 * bp.CARD_W_SPHERE * mesh.scale.x * groupScale,
      ringWorld.y + 0.5 * bp.CARD_H_SPHERE * mesh.scale.y * groupScale,
      ringWorld.z,
    );
    camera.updateMatrixWorld();
    ringWorld.project(camera);
    ringEdge.project(camera);
    const cx = (ringWorld.x * 0.5 + 0.5) * W;
    const cy = (-ringWorld.y * 0.5 + 0.5) * H;
    const wPx = Math.abs(ringEdge.x - ringWorld.x) * W;
    const hPx = Math.abs(ringEdge.y - ringWorld.y) * H;
    a11y.setFocusRect(cx, cy, wPx, hPx);
  }

  /**
   * Hides the canvas before the block and after the quote takes over. It stays shown while the
   * modal is open, because the modal's backdrop blurs it.
   *
   * @param {object} frame `scrollY`, `scrollT` and `beforeEntry`
   */
  function updateCanvasVisibility({ scrollY, scrollT, beforeEntry }) {
    const pastEnd = pullQuote.isOn()
      ? pullQuote.isDone(scrollY)
      : scrollT >= build.field.pqAppearT() + CANVAS_HIDE_MARGIN_T;
    // The modal's backdrop blurs this canvas, so it stays shown while open.
    build.canvasHidden = !reducedMotion && modal.getModalIdx() < 0 && (beforeEntry || pastEnd);
    renderer.domElement.style.display = build.canvasHidden ? 'none' : 'block';
  }

  /**
   * Renders the globe (when shown) and the modal.
   *
   * @param {THREE.Camera} activeCamera Camera
   */
  function renderScene(activeCamera) {
    if (!build.canvasHidden) renderer.render(build.scene, activeCamera);
    modal.render();
  }

  /**
   * Updates one card for this frame, unless the modal owns it.
   *
   * @param {number} i Card index
   * @param {object} frame Frame
   */
  function updateCardTransform(i, frame) {
    const { cards, field, hooks } = build;
    const card = cards[i];
    const { mesh } = card;

    if (modal.isCardManaged(card)) return;

    // Both BEFORE the placement reads them.
    field.advanceCard(card, frame.dtScale);
    const phase = hooks.cardPhase?.(card, i, frame);

    field.updateCardHover(card, frame, globeLive());
    field.applyCardCA(card, mesh, phase?.baseCA);

    if (hooks.placeCard) {
      hooks.placeCard(card, mesh, i, frame, phase);
    } else {
      field.placeSphereCard(card, mesh, frame);
      field.applyDepthOrder(card, mesh, frame);
    }
  }

  /**
   * Runs one frame. Stage order is load-bearing.
   *
   * @param {number} now Frame timestamp
   */
  function tick(now) {
    const {
      camera, field, hint, hooks,
    } = build;
    const frame = computeFrame(now);
    hooks.beforeFrame?.(frame);

    a11y.updateTabStops();
    pullQuote.update(frame, frame.scrollY);
    frame.activeCamera = updateActiveCamera(frame);
    frame.sphereRotActive = updateSphereRotation(frame);
    modal.updateAnimation(frame.sphereRotActive, frame.dtScale);
    modal.updateCrossNav();
    updateCanvasVisibility(frame);

    hooks.beforeCards?.(frame);
    field.updateAll(frame, updateCardTransform);
    pullQuote.afterCards();
    updateA11yFocusRing(); // after card transforms — reads the meshes' fresh world positions
    hint.update(
      frame,
      hooks.hintSphereDist?.(frame) ?? Math.max(camera.position.z, bp.CAM_Z_SPHERE),
    );
    cursor.update();
    interaction.applyCursor();
    controls.update();
    hooks.afterFrame?.(frame);
    renderScene(frame.activeCamera);
  }

  let rafId = 0;
  /**
   * Animation-frame loop; skips frames while the context is lost.
   *
   * @param {number} now Frame timestamp
   */
  function rafLoop(now) {
    rafId = requestAnimationFrame(rafLoop);
    if (contextLost()) return;
    tick(now);
  }
  /**
   * Starts the loop, re-baselining scroll and the frame clock (the parked interval isn't a dt).
   */
  function startTicker() {
    if (rafId) return;
    // Re-baseline scroll and the frame clock; the parked interval isn't a dt.
    build.frameInput.prevScrollY = readScrollY();
    build.frameInput.prevNow = 0;
    rafId = requestAnimationFrame(rafLoop);
  }
  /**
   * Stops the loop and drops drag travel, since inertia can't coast while parked.
   */
  function stopTicker() {
    if (!rafId) return;
    cancelAnimationFrame(rafId);
    rafId = 0;
    // Inertia can't coast while the loop is parked — retire it.
    orientation.dropTravel();
  }
  /**
   * Runs the loop only while ready and on screen; hides the canvas otherwise.
   */
  function syncTicker() {
    if (build.renderReady && build.onScreen) {
      startTicker();
    } else {
      stopTicker();
      if (renderer) renderer.domElement.style.display = 'none';
    }
  }

  /**
   * Hides the block after a failure.
   *
   * @returns {false}
   */
  function collapse() {
    root.classList.add('globe--empty');
    return false;
  }

  /**
   * Disposes the current build and starts a fresh one.
   */
  function teardownBuild() {
    stopTicker();
    build.disposer.dispose();
    build = createBuild();
    orientation.reset();
  }

  /**
   * Tears the globe down.
   *
   * @param {boolean} [finalize] Also remove a modal hoisted out of the block
   */
  function destroy(finalize = hoistToBody) {
    teardownBuild();
    modal.destroy(finalize);
    rendererDisposer.dispose();
  }

  /**
   * Rebuilds the scene, keeping `bp` so `doLayout` can compare against it.
   */
  function rebuild() {
    teardownBuild();
    modal.reset();
    // `bp` survives: doLayout compares against it.
    // eslint-disable-next-line no-use-before-define -- initRuntime closes over rebuild
    initRuntime();
  }

  /**
   * Pauses rendering when the WebGL context is lost.
   *
   * @param {Event} e `webglcontextlost` event
   */
  function onContextLost(e) {
    e.preventDefault();
    contextLoss.active = true;
    build.renderReady = false;
    syncTicker();
  }
  /**
   * Resumes after a restore, rebuilding if a rebuild was requested while lost.
   */
  function onContextRestored() {
    contextLoss.active = false;
    if (contextLoss.rebuildPending) {
      contextLoss.rebuildPending = false;
      rebuild();
      return;
    }
    if (!build.scene) return;
    build.hint.onResize();
    build.renderReady = true;
    syncTicker();
  }

  /**
   * Re-measures after a resize or layout change, rebuilding on a band or reduced-motion change
   * and resizing in place otherwise.
   *
   * @param {{ fromResize?: boolean }} [opts] Whether a resize triggered it
   */
  function doLayout({ fromResize = false } = {}) {
    readCssVars();
    measureBlock();
    pullQuote.syncHeight();
    const nextW = window.innerWidth;
    const nextH = measureViewportH();
    if (fromResize && nextW === W && nextH === H) {
      pullQuote.layout(); // the quote box can change width without the viewport doing so
      return;
    }
    W = nextW;
    H = nextH;
    build.appliedViewOffsetY = null;

    // A band crossing or RM toggle rebuilds (geometry is baked at build time); resizing
    // within a band takes the cheap path.
    const nextBand = resolveBP(breakpoints, W);
    if (nextBand.name !== bp.name || prefersReducedMotion() !== reducedMotion) {
      rebuild();
      return;
    }
    const { camera, hooks, hint } = build;
    const dpr = capDpr();
    if (dpr !== build.appliedDpr) {
      build.appliedDpr = dpr;
      renderer.setPixelRatio(dpr);
    }
    renderer.setSize(W, H);
    modal.resize(W, H);
    camera.aspect = W / H;
    camera.updateProjectionMatrix();
    hooks.onResize?.();
    hint.onResize();
    pullQuote.layout();
  }

  /**
   * Loads the card photos for the current build, then re-solves sizing once all have landed.
   */
  function loadTextures() {
    const owner = build;
    const { cards, textures, field } = owner;
    const maxTexH = bp.CARD_TEX;
    loadCardTextures({
      count: CARD_CONTENT.length,
      // Ask at the cap, by HEIGHT, matching fitCardDims.
      getSrc: (i) => spec.cardImageUrl(cardMeta(i), maxTexH),
      maxTexH,
      name,
      getCrossOrigin: (i) => cardMeta(i).crossOrigin,
    }, (i, tex, srcAspect) => {
      if (owner !== build) {
        tex.dispose();
        return;
      }
      textures[i] = tex;
      const card = cards[i];
      card.mesh.material.map = tex; // property proxy writes uMap
      if (!contextLost()) renderer.initTexture(tex);
      card.srcAspect = srcAspect; // every phase's fit derives from it; the modal falls back to it
      // md sizes per-card in place; sm re-solves its packing in onDone.
      if (!bp.CYLINDER) field.updateCardSphereSizing(card, srcAspect);
      card.hasTexture = true;
    }, () => {
      if (owner !== build) return;
      if (bp.CYLINDER) field.resolveMasonryLayout();
      else field.recomputeDragFlip();
    });
  }

  /**
   * Creates the renderer once and listens for context loss.
   *
   * @param {HTMLCanvasElement} canvas Globe canvas
   * @returns {boolean} Whether a renderer exists
   */
  function ensureRenderer(canvas) {
    if (renderer) return true;
    try {
      renderer = createRenderer(canvas, bp.ANTIALIAS);
    } catch (e) {
      logGlobe(name, `WebGL renderer creation failed: ${e?.message || e}`);
      return false;
    }
    rendererDisposer.add(() => {
      renderer.dispose();
      renderer = null;
      contextLoss.active = false;
      contextLoss.rebuildPending = false;
    });
    rendererDisposer.listen(canvas, 'webglcontextlost', onContextLost);
    rendererDisposer.listen(canvas, 'webglcontextrestored', onContextRestored);
    return true;
  }

  /**
   * Builds the globe: waits for a non-zero box, resolves the band, creates the renderer,
   * camera, cards, hint and a11y layer, and starts the loop.
   *
   * @returns {boolean|undefined} False on failure; undefined while waiting
   */
  function initRuntime() {
    const canvas = q('.globe__canvas');
    if (!canvas) return collapse();
    const {
      disposer, field, hint, hooks,
    } = build;

    if (contextLost()) {
      contextLoss.rebuildPending = true;
      return undefined;
    }

    // See README (Zero-box gate).
    if (root.offsetHeight <= 0) {
      const layoutWaitObs = new ResizeObserver(() => {
        if (root.offsetHeight <= 0) return;
        layoutWaitObs.disconnect();
        initRuntime();
      });
      layoutWaitObs.observe(root);
      disposer.add(() => layoutWaitObs.disconnect());
      return undefined;
    }

    reducedMotion = prefersReducedMotion();
    root.classList.toggle('globe--reduced', reducedMotion);
    hooks.beforeBuild?.(canvas);

    W = window.innerWidth;
    H = measureViewportH();

    const band = resolveBP(breakpoints, W);
    bp = resolveBpProfile(band.name, band.cfg, usesCylinderGeometry(band.name));
    field.publishCue();

    if (!ensureRenderer(canvas)) return collapse();
    disposer.add(() => { canvas.style.display = 'none'; });

    const scene = new THREE.Scene();
    build.scene = scene;

    const camera = new THREE.PerspectiveCamera(CAM_FOV, W / H, 0.1, 5000);
    build.camera = camera;
    camera.position.set(0, 0, hooks.entryCamZ());
    camera.lookAt(0, 0, 0);
    hooks.onCameraReady?.();

    pullQuote.setup();
    doLayout();
    /**
     * Re-lays the quote when a webfont lands after first layout.
     */
    const afterFonts = () => pullQuote.layout(true);
    document.fonts?.ready.then(afterFonts, afterFonts);
    disposer.listen(window, 'resize', () => doLayout({ fromResize: true }), { passive: true });

    // RM can toggle mid-session without a resize.
    const reducedMotionMQ = window.matchMedia('(prefers-reduced-motion: reduce)');
    disposer.listen(reducedMotionMQ, 'change', () => doLayout());

    // Page height changes shift offsetTop with no window resize behind them.
    const layoutObs = new ResizeObserver(() => doLayout({ fromResize: true }));
    layoutObs.observe(document.body);
    disposer.add(() => layoutObs.disconnect());

    const intersectionObs = new IntersectionObserver(([entry]) => {
      build.onScreen = entry.isIntersecting;
      syncTicker();
    }, { rootMargin: '100% 0px 100% 0px' });
    intersectionObs.observe(root);
    disposer.add(() => intersectionObs.disconnect());

    interaction.setup(canvas);
    if (!bp.CYLINDER && !reducedMotion) cursor.setup(canvas);
    root.classList.toggle('globe--barrel', bp.CYLINDER);

    disposer.listen(window, 'blur', armFocusGuard);
    disposer.listen(window, 'focus', disarmFocusGuard);
    disposer.listen(document, 'visibilitychange', onVisibilityChange);

    canvas.style.display = 'block';

    modal.setup();

    buildCards();

    hint.setup();
    renderer.compile(scene, camera);
    a11y.setup();
    controls.setup();

    build.renderReady = true;
    syncTicker();

    loadTextures();
    return true;
  }

  return { init: initRuntime, destroy };
}

/**
 * A globe block's `init`. `parseContent` runs before `buildDom` replaces the rows, and both
 * run before any await.
 *
 * @param {Element} el Block element
 * @param {object} spec Variant spec
 * @returns {Promise<Element>} The block
 */
export async function initGlobeBlock(el, spec) {
  const styles = blockStylesReady(spec.name);
  el.classList.toggle('globe--reduced', prefersReducedMotion());

  const content = spec.parseContent(el);
  const gid = spec.buildDom(el, content);
  const authored = await spec.loadCards(content);
  await styles;
  if (!authored?.length) {
    el.classList.add('globe--empty');
    return el;
  }
  const cards = scatterCards(authored);
  const runtime = createGlobeRuntime(spec, {
    ...content, gid, cards, root: el,
  });
  if (runtime.init() === false) return el;
  el.globeRuntime = runtime;

  onRemoved(el, () => runtime.destroy());

  return el;
}
