/**
 * Drop null-valued keys before a snapshot crosses to native: expo-widgets' Android bridge
 * rejects some nulls ("Value is null, expected an Object"). Widget layouts read a missing
 * key the same as null.
 */
export function withoutNulls<T>(value: T): T {
  if (Array.isArray(value)) return value.map(withoutNulls) as T;
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).filter(([, v]) => v !== null).map(([k, v]) => [k, withoutNulls(v)])
    ) as T;
  }
  return value;
}
