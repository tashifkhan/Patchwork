/**
 * Material 3 motion tokens.
 *
 * Values come from the M3 motion spec (m3.material.io/styles/motion) so the
 * Android side matches Paisa's Compose defaults, and iOS inherits the same
 * rhythm rather than a second ad-hoc set of magic numbers.
 *
 * Use `EASING.emphasized` for anything the user's eye should follow (screen
 * and sheet transitions, expanding containers) and `EASING.standard` for
 * small, functional changes (a chip toggling, an icon swapping).
 */

import {
  Easing,
  FadeIn,
  FadeOut,
  LinearTransition,
  ReduceMotion,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

/** M3 easing curves as cubic-beziers. */
export const EASING = {
  /** Emphasized — the M3 default for on-screen, high-attention motion. */
  emphasized: Easing.bezier(0.2, 0.0, 0.0, 1.0),
  /** Emphasized decelerate — elements entering the screen. */
  emphasizedDecelerate: Easing.bezier(0.05, 0.7, 0.1, 1.0),
  /** Emphasized accelerate — elements leaving the screen. */
  emphasizedAccelerate: Easing.bezier(0.3, 0.0, 0.8, 0.15),
  /** Standard — small utility transitions. */
  standard: Easing.bezier(0.2, 0.0, 0.0, 1.0),
  standardDecelerate: Easing.bezier(0.0, 0.0, 0.0, 1.0),
  standardAccelerate: Easing.bezier(0.3, 0.0, 1.0, 1.0),
} as const;

/** M3 duration tokens (ms). */
export const DURATION = {
  short1: 50,
  short2: 100,
  short3: 150,
  short4: 200,
  medium1: 250,
  medium2: 300,
  medium3: 350,
  medium4: 400,
  long1: 450,
  long2: 500,
} as const;

/**
 * Spring presets. M3 "spatial" springs move position/size; "effect" springs
 * move color/opacity and are intentionally non-bouncy.
 */
export const SPRING = {
  /** Default spatial spring — press scale, drag settle, FAB. */
  spatial: { damping: 26, stiffness: 380, mass: 1 },
  /** Slower, softer spatial spring for larger surfaces (sheets, cards). */
  spatialSlow: { damping: 32, stiffness: 220, mass: 1 },
  /** Non-bouncy — opacity/color. */
  effect: { damping: 40, stiffness: 420, mass: 1 },
} as const;

/**
 * Livelier springs for things a finger touches, after Expressive Clock
 * (https://github.com/samuelbeckman/expressive-clock, MIT). Each is that
 * app's stiffness and damping ratio, with the ratio turned into the damping
 * value `withSpring` takes: 2 x ratio x sqrt(stiffness).
 */
export const EXPRESSIVE = {
  /** A control following the finger while held. Firm. */
  pressHold: { damping: 38.5, stiffness: 550, mass: 1 },
  /** The same control let go. Loose, with one visible overshoot. */
  pressRelease: { damping: 19.5, stiffness: 350, mass: 1 },
  /** Scale returning to 1 after a press. */
  scaleRelease: { damping: 25.4, stiffness: 420, mass: 1 },
  /** The edge of a selection pill that leads toward the new tab. */
  indicatorLead: { damping: 41.2, stiffness: 600, mass: 1 },
  /** The edge that follows, so the pill stretches on the way. */
  indicatorTrail: { damping: 32.2, stiffness: 320, mass: 1 },
  /** A digit rolling into place. */
  digit: { damping: 24, stiffness: 430, mass: 1 },
  /** Content rising into view. */
  entrance: { damping: 30.4, stiffness: 380, mass: 1 },
} as const;

/** `withTiming` using an M3 curve, honoring the OS reduce-motion setting. */
export function timing(
  toValue: number,
  duration: number = DURATION.medium1,
  easing = EASING.emphasized
) {
  'worklet';
  return withTiming(toValue, {
    duration,
    easing,
    reduceMotion: ReduceMotion.System,
  });
}

/** `withSpring` using an M3 spring preset, honoring reduce-motion. */
export function spring(toValue: number, preset: keyof typeof SPRING = 'spatial') {
  'worklet';
  return withSpring(toValue, {
    ...SPRING[preset],
    reduceMotion: ReduceMotion.System,
  });
}

/** Scale a pressable settles to while held. */
export const PRESS_SCALE = 0.97;

/**
 * Stagger delay for list entrance animations. Capped so long lists don't
 * leave the last rows animating in noticeably after the first.
 */
export function stagger(index: number, step = 22, max = 180): number {
  return Math.min(index * step, max);
}

/** Damping for `withSpring` from a Compose-style damping ratio: 2 x ratio x sqrt(stiffness). */
function ratio(dampingRatio: number, stiffness: number) {
  return { damping: 2 * dampingRatio * Math.sqrt(stiffness), stiffness, mass: 1 };
}

/**
 * Paisa's shared springs (from Expressive Clock), the same few running every
 * list, panel and empty state there. Values are Compose (dampingRatio,
 * stiffness) pairs, converted.
 */
export const PAISA = {
  /** Rows gliding to a new place, settling with a small bounce. `listPlacementSpring`. */
  listPlacement: ratio(0.68, 380),
  /** A panel opening or closing inside a card. `springExpand` / `springCollapse`. */
  expand: ratio(0.8, 450),
  /** Content fading in while it rises and grows. `riseIn`. */
  rise: ratio(0.78, 380),
  /** An expand arrow turning over. `expandArrowRotation`. */
  arrow: ratio(0.7, 400),
} as const;

/** Reanimated layout transition for list rows: Paisa's `animateItem(placementSpec = listPlacementSpring())`. */
export function listPlacement() {
  return LinearTransition.springify()
    .damping(PAISA.listPlacement.damping)
    .stiffness(PAISA.listPlacement.stiffness)
    .mass(1)
    .reduceMotion(ReduceMotion.System);
}

/** Layout transition for a container whose panel opens or closes. */
export function expandLayout() {
  return LinearTransition.springify()
    .damping(PAISA.expand.damping)
    .stiffness(PAISA.expand.stiffness)
    .mass(1)
    .reduceMotion(ReduceMotion.System);
}

/** Paisa's `springExpand` fade (180ms) and `springCollapse` fade (150ms), for the panel itself. */
export const EXPAND_IN = FadeIn.duration(180).reduceMotion(ReduceMotion.System);
export const COLLAPSE_OUT = FadeOut.duration(150).reduceMotion(ReduceMotion.System);

/** `AnimatedContent(fadeIn() togetherWith fadeOut())`: content swapping in place. */
export const SWAP_IN = FadeIn.duration(220).reduceMotion(ReduceMotion.System);
export const SWAP_OUT = FadeOut.duration(90).reduceMotion(ReduceMotion.System);

/**
 * The Material 3 Expressive motion scheme (m3.material.io/styles/motion): spatial
 * springs move things and may overshoot; effects springs fade and recolour and
 * never bounce. Compose's `MotionScheme.expressive()` values, converted.
 */
export const M3X = {
  spatialFast: ratio(0.6, 800),
  spatialDefault: ratio(0.8, 380),
  spatialSlow: ratio(0.8, 200),
  effectsFast: ratio(1, 3800),
  effectsDefault: ratio(1, 1600),
  effectsSlow: ratio(1, 800),
} as const;

type SideValues = { targetWidth: number };
type SideExitValues = { currentWidth: number };

/**
 * Content arriving from one side: the next week, month or onboarding page.
 * Like Paisa's AnimatedContent swaps (HiddenMoneyMask), it springs in from part of
 * the way over with a small overshoot, growing from 0.96 as it fades in, instead of
 * sliding the whole width. Pair it with `sideExit` on the same keyed view.
 */
export function sideEnter(direction: 1 | -1) {
  return (values: SideValues) => {
    'worklet';
    const shift = Math.min(140, values.targetWidth * 0.32) * direction;
    return {
      initialValues: { opacity: 0, transform: [{ translateX: shift }, { scale: 0.96 }] },
      animations: {
        opacity: withSpring(1, { ...M3X.effectsDefault, reduceMotion: ReduceMotion.System }),
        transform: [
          { translateX: withSpring(0, { ...M3X.spatialDefault, reduceMotion: ReduceMotion.System }) },
          { scale: withSpring(1, { ...PAISA.rise, reduceMotion: ReduceMotion.System }) },
        ],
      },
    };
  };
}

/** The spring an outgoing page leaves on (Paisa's HiddenMoneyMask exit). */
const SIDE_EXIT = ratio(0.78, 520);

/** What `sideEnter` replaces: it springs a short way out the other side as it fades. */
export function sideExit(direction: 1 | -1) {
  // Runs on the UI thread: only plain values may be captured here, never JS helpers.
  return (values: SideExitValues) => {
    'worklet';
    const shift = -Math.min(70, values.currentWidth * 0.16) * direction;
    return {
      initialValues: { opacity: 1, transform: [{ translateX: 0 }, { scale: 1 }] },
      animations: {
        opacity: withSpring(0, { ...M3X.effectsFast, reduceMotion: ReduceMotion.System }),
        transform: [
          { translateX: withSpring(shift, { ...SIDE_EXIT, reduceMotion: ReduceMotion.System }) },
          { scale: withSpring(0.96, { ...M3X.effectsDefault, reduceMotion: ReduceMotion.System }) },
        ],
      },
    };
  };
}
