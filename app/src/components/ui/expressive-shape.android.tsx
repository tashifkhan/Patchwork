import { Box, Host } from '@expo/ui/jetpack-compose';
import { Shapes, background, clip, rotate, size } from '@expo/ui/jetpack-compose/modifiers';
import type { ReactNode } from 'react';
import { type StyleProp, type ViewStyle } from 'react-native';

import { View } from '@/tw';

import type { ExpressiveShapeName } from './expressive-shape-types';

const SHAPES = {
  circle: Shapes.Circle,
  cookie4: Shapes.Material.Cookie4Sided,
  cookie6: Shapes.Material.Cookie6Sided,
  cookie9: Shapes.Material.Cookie9Sided,
  cookie12: Shapes.Material.Cookie12Sided,
  clover4: Shapes.Material.Clover4Leaf,
  clover8: Shapes.Material.Clover8Leaf,
  sunny: Shapes.Material.Sunny,
  verySunny: Shapes.Material.VerySunny,
  softBurst: Shapes.Material.SoftBurst,
  pentagon: Shapes.Material.Pentagon,
  pill: Shapes.Material.Pill,
  arch: Shapes.Material.Arch,
  puffy: Shapes.Material.Puffy,
} as const;

/**
 * A Material 3 Expressive shape from the Compose shape library (cookie,
 * clover, sunny...) filled with one colour, with React Native content on top.
 * Use it for avatars and icon badges, where the shape carries identity.
 */
export function ExpressiveShape({
  shape,
  size: px,
  color,
  rotation = 0,
  children,
  style,
}: {
  shape: ExpressiveShapeName;
  size: number;
  color: string;
  /** Degrees; a slow turn reads as "working" on a sunny or cookie shape. */
  rotation?: number;
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View style={[{ width: px, height: px, alignItems: 'center', justifyContent: 'center' }, style]}>
      <Host style={{ position: 'absolute', width: px, height: px }} pointerEvents="none">
        <Box modifiers={[size(px, px), rotate(rotation), clip(SHAPES[shape]), background(color)]} />
      </Host>
      {children}
    </View>
  );
}
