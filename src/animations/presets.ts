import { Easing, FadeIn, FadeInDown, FadeInUp, FadeOut, LinearTransition, useReducedMotion, ZoomIn } from 'react-native-reanimated';

/** `mass` is always given: Reanimated's own default is 4, which makes these values wobble for seconds. */
export const SPRING = {
  press: { damping: 20, stiffness: 420, mass: 0.6 },
  gentle: { damping: 24, stiffness: 190, mass: 1 },
  sheet: { damping: 34, stiffness: 280, mass: 1 },
} as const;
export const TIMING = { duration: 520, easing: Easing.out(Easing.cubic) } as const;

/** Fixed for the life of the app, so it is read once. It is a plain lookup despite its hook name. */
const readReducedMotion = useReducedMotion;
const still = readReducedMotion();

/**
 * Every entering, exiting and layout animation goes through here. With reduced motion on, Android can leave
 * a view with an `entering` animation invisible, so the animation must be left out, not only shortened.
 */
export const calm = <T,>(animation: T): T | undefined => (still ? undefined : animation);

export const enterFade = calm(FadeIn.duration(180));
export const exitFade = calm(FadeOut.duration(140));
/** Staggered, but capped so long lists never feel slow. */
export const enterItem = (index: number) => calm(FadeInDown.duration(260).delay(Math.min(index, 8) * 35));
export const listLayout = calm(LinearTransition.springify().mass(1).damping(28).stiffness(220));
/** For one thing that appears and matters: a photo, a dialog, a badge. */
export const enterPop = calm(ZoomIn.springify().mass(1).damping(26).stiffness(260));
/** For messages that come in from the top. */
export const enterDrop = calm(FadeInUp.springify().mass(1).damping(26).stiffness(260));
