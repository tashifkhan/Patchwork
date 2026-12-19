import type { ReactNode } from 'react';
import { type StyleProp, type ViewStyle } from 'react-native';

import { View } from '@/tw';

import type { ExpressiveShapeName } from './expressive-shape-types';

/**
 * iOS and web: the Material shape library is Android only, so every shape is
 * a continuous rounded square here, which suits the iOS design.
 */
export function ExpressiveShape({
  size: px,
  color,
  children,
  style,
}: {
  shape: ExpressiveShapeName;
  size: number;
  color: string;
  rotation?: number;
  shadow?: boolean;
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View
      style={[
        {
          width: px,
          height: px,
          borderRadius: Math.round(px * 0.3),
          borderCurve: 'continuous',
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: color,
        },
        style,
      ]}>
      {children}
    </View>
  );
}
