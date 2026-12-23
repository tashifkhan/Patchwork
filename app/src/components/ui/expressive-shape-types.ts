export type ExpressiveShapeName =
  | 'circle'
  | 'square'
  | 'cookie4'
  | 'cookie6'
  | 'cookie7'
  | 'cookie9'
  | 'cookie12'
  | 'clover4'
  | 'clover8'
  | 'sunny'
  | 'verySunny'
  | 'softBurst'
  | 'boom'
  | 'pentagon'
  | 'pill'
  | 'arch'
  | 'puffy'
  | 'puffyDiamond'
  | 'pixelCircle'
  | 'ghostish'
  | 'heart'
  | 'gem'
  | 'oval'
  | 'bun'
  | 'slanted'
  | 'fan';

/** Shapes offered for the floating AI button, in the order Appearance shows them. */
export type FabShapeId =
  | 'square'
  | 'circle'
  | 'cookie4'
  | 'cookie6'
  | 'cookie9'
  | 'clover4'
  | 'clover8'
  | 'sunny'
  | 'softBurst'
  | 'puffyDiamond'
  | 'pentagon'
  | 'pixelCircle'
  | 'ghostish'
  | 'heart';

export const DEFAULT_FAB_SHAPE: FabShapeId = 'cookie6';

/**
 * `spin` is the turn, in degrees, that lands the shape back on its own outline
 * (360 / number of lobes), so opening the menu reads as one notch of a dial.
 * Shapes with no rotational symmetry don't spin.
 */
export const FAB_SHAPES: { id: FabShapeId; label: string; spin: number }[] = [
  { id: 'square', label: 'Standard', spin: 0 },
  { id: 'circle', label: 'Circle', spin: 0 },
  { id: 'cookie4', label: 'Soft square', spin: 90 },
  { id: 'cookie6', label: 'Cookie', spin: 60 },
  { id: 'cookie9', label: 'Scallop', spin: 40 },
  { id: 'clover4', label: 'Clover', spin: 90 },
  { id: 'clover8', label: 'Flower', spin: 45 },
  { id: 'sunny', label: 'Sunny', spin: 45 },
  { id: 'softBurst', label: 'Burst', spin: 36 },
  { id: 'puffyDiamond', label: 'Gem', spin: 90 },
  { id: 'pentagon', label: 'Pentagon', spin: 72 },
  { id: 'pixelCircle', label: 'Pixel', spin: 90 },
  { id: 'ghostish', label: 'Ghost', spin: 0 },
  { id: 'heart', label: 'Heart', spin: 0 },
];

export function fabShapeSpin(id: FabShapeId): number {
  return FAB_SHAPES.find((shape) => shape.id === id)?.spin ?? 0;
}

export function isFabShape(value: unknown): value is FabShapeId {
  return typeof value === 'string' && FAB_SHAPES.some((shape) => shape.id === value);
}

export type FabSizeId = 'regular' | 'medium' | 'large';

export const DEFAULT_FAB_SIZE: FabSizeId = 'medium';

/** FAB sizes: container, resting corner radius and icon, in dp. Kept compact so the button covers less of the list. */
export const FAB_SIZES: Record<FabSizeId, { label: string; size: number; corner: number; icon: number }> = {
  regular: { label: 'Regular', size: 56, corner: 16, icon: 24 },
  medium: { label: 'Medium', size: 64, corner: 18, icon: 26 },
  large: { label: 'Large', size: 80, corner: 20, icon: 28 },
};

export function fabSize(value: unknown) {
  return FAB_SIZES[value === 'regular' || value === 'large' || value === 'medium' ? value : DEFAULT_FAB_SIZE];
}

