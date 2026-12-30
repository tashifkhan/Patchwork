import { requireOptionalNativeModule } from 'expo';
import { BackHandler, Platform, processColor } from 'react-native';

type NativeModule = {
  setIntercept(enabled: boolean, previewNavigation: boolean): void;
  // Optional: dev clients built before it was added lack it.
  setBackgroundColor?(color: number): void;
  systemBack(): void;
  screenSettled(): void;
};

// Optional so a dev client built before this module existed keeps running
// with React Native's stock back handling.
const native = Platform.OS === 'android' ? requireOptionalNativeModule<NativeModule>('PatchworkBack') : null;

export const predictiveBackAvailable = native != null;

// BackHandler calls exitApp when no listener takes a press, and apps call it
// directly. Stock exitApp runs the default back through the activity's
// dispatcher, where our callback would catch it and send it back to JS.
// systemBack runs the same default with the callback off.
if (native) {
  (BackHandler as { exitApp: () => void }).exitApp = () => native.systemBack();
}

/**
 * Tell Android whether the app consumes back right now; false hands it to the
 * system, which plays back-to-home. `previewNavigation` says the press will
 * pop a stack screen or go back to the home tab, so the gesture previews the
 * screen it lands on.
 */
export function setBackIntercept(enabled: boolean, previewNavigation: boolean) {
  native?.setIntercept(enabled, previewNavigation);
}

/**
 * The theme's screen background. The preview shows it when it has no picture
 * of the screen underneath, and drops pictures taken in the old theme.
 */
export function setBackBackground(color: string) {
  const value = processColor(color);
  if (typeof value === 'number') native?.setBackgroundColor?.(value);
}

/**
 * Tell native that JS has rendered the current route. After a previewed pop
 * the revealed screen stays hidden until then, so its header never shows the
 * route it came from.
 */
export function notifyScreenSettled() {
  native?.screenSettled();
}
