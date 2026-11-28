import type { ReactNode } from 'react';
import type { SharedValue } from 'react-native-reanimated';

/**
 * iOS and web keep the platform's own pull-to-refresh (`RefreshControl`), so this
 * passes the list straight through. Android draws the Material 3 Expressive one;
 * see expressive-refresh.android.tsx.
 */
export function ExpressiveRefresh({
  children,
}: {
  refreshing: boolean;
  onRefresh: () => void;
  scrollY: SharedValue<number>;
  topOffset?: number;
  children: ReactNode;
}) {
  return <>{children}</>;
}
