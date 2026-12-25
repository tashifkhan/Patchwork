/**
 * Drops null and undefined fields before a snapshot crosses to native. Android's expo-widgets
 * bridge rejects some nulls ("Value is null, expected an Object"), and iOS keeps widget props in
 * UserDefaults, which rejects NSNull. The layouts read a missing field the same as null.
 */
export function withoutNulls<T>(value: T): T {
  if (Array.isArray(value)) return value.map(withoutNulls) as T;
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).filter(([, v]) => v != null).map(([k, v]) => [k, withoutNulls(v)])
    ) as T;
  }
  return value;
}
