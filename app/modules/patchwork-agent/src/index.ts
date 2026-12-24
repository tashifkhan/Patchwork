import { requireOptionalNativeModule } from 'expo';

type NativeModule = {
  begin(title: string, text: string, path: string): void;
  update(text: string): void;
  end(): void;
};

// Optional so a dev client built before this module existed keeps running.
const native = requireOptionalNativeModule<NativeModule>('PatchworkAgent');

/** The headless JS task Android runs while the app is in the background. */
export const AGENT_TASK = 'PatchworkAgent';

/**
 * An assistant started working. From here until `endAgentRun`, leaving the
 * app keeps the run going: a foreground service on Android, a background
 * task (about 30 seconds) on iOS. `path` is the deep link the Android
 * notification opens, without the scheme.
 */
export function beginAgentRun(title: string, text: string, path: string) {
  native?.begin(title, text, path.replace(/^\/+/, ''));
}

/** Change what the Android notification says. */
export function updateAgentRun(text: string) {
  native?.update(text);
}

export function endAgentRun() {
  native?.end();
}
