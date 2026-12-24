import { router, type Href } from 'expo-router';
import { Platform } from 'react-native';

/**
 * Open a full screen from inside a sheet route. On Android the sheet is a
 * window of its own, so a screen pushed from it opens underneath, out of
 * sight. The sheet has to go first.
 */
export function openFromSheet(href: Href) {
  if (Platform.OS === 'android') router.back();
  router.push(href);
}
