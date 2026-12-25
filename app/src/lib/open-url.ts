import { Linking } from 'react-native';

/** Open a link found in a note or an issue. Only web, mail and phone links are allowed. */
export async function openSafeUrl(rawUrl: string) {
  let scheme: string;
  try {
    scheme = new URL(rawUrl).protocol.toLowerCase();
  } catch {
    return;
  }
  if (!['https:', 'http:', 'mailto:', 'tel:'].includes(scheme)) return;
  if (await Linking.canOpenURL(rawUrl)) await Linking.openURL(rawUrl);
}
