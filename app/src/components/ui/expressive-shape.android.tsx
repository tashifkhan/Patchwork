import { Box, Host } from '@expo/ui/jetpack-compose';
import { Shapes, background, clip, dropShadow, padding, rotate, size } from '@expo/ui/jetpack-compose/modifiers';
import type { ReactNode } from 'react';
import { type StyleProp, type ViewStyle } from 'react-native';

import { View } from '@/tw';

import type { ExpressiveShapeName } from './expressive-shape-types';

const SHAPES = {
  circle: Shapes.Circle,
  // The M3 FAB's own container: 16dp corners on 56dp.
  square: Shapes.RoundedCorner(16),
  cookie4: Shapes.Material.Cookie4Sided,
  cookie6: Shapes.Material.Cookie6Sided,
  cookie7: Shapes.Material.Cookie7Sided,
  cookie9: Shapes.Material.Cookie9Sided,
  cookie12: Shapes.Material.Cookie12Sided,
  clover4: Shapes.Material.Clover4Leaf,
  clover8: Shapes.Material.Clover8Leaf,
  sunny: Shapes.Material.Sunny,
  verySunny: Shapes.Material.VerySunny,
  softBurst: Shapes.Material.SoftBurst,
  boom: Shapes.Material.Boom,
  pentagon: Shapes.Material.Pentagon,
  pill: Shapes.Material.Pill,
  arch: Shapes.Material.Arch,
  puffy: Shapes.Material.Puffy,
  puffyDiamond: Shapes.Material.PuffyDiamond,
  pixelCircle: Shapes.Material.PixelCircle,
  ghostish: Shapes.Material.Ghostish,
  heart: Shapes.Material.Heart,
  gem: Shapes.Material.Diamond,
  oval: Shapes.Material.Oval,
  bun: Shapes.Material.Bun,
  slanted: Shapes.Material.Slanted,
  fan: Shapes.Material.Fan,
} as const;

/**
 * A Material 3 Expressive shape from the Compose shape library (cookie,
 * clover, sunny...) filled with one colour, with React Native content on top.
 * Use it for avatars, icon badges and shaped FABs, where the shape carries identity.
 */
export function ExpressiveShape({
  shape,
  size: px,
  color,
  rotation = 0,
  shadow = false,
  children,
  style,
}: {
  shape: ExpressiveShapeName;
  size: number;
  color: string;
  /** Degrees; a slow turn reads as "working" on a sunny or cookie shape. */
  rotation?: number;
  /** A soft drop shadow that follows the outline, for floating buttons. */
  shadow?: boolean;
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const outline = SHAPES[shape];
  // The shadow spills past the shape, so its canvas gets a margin that the
  // Compose view would otherwise clip.
  const pad = shadow ? 14 : 0;
  return (
    <View style={[{ width: px, height: px, alignItems: 'center', justifyContent: 'center' }, style]}>
      <Host
        style={{ position: 'absolute', left: -pad, top: -pad, width: px + pad * 2, height: px + pad * 2 }}
        pointerEvents="none">
        <Box
          modifiers={[
            padding(pad, pad, pad, pad),
            size(px, px),
            rotate(rotation),
            ...(shadow ? [dropShadow(outline, { radius: 12, offsetY: 2, alpha: 0.26 })] : []),
            clip(outline),
            background(color),
          ]}
        />
      </Host>
      {children}
    </View>
  );
}
