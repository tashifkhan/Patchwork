import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';

import { ApiError } from '@/api/error';
import type { AttachmentUpload } from '@/api/types';

export async function pickDocuments(): Promise<AttachmentUpload[]> {
  const result = await DocumentPicker.getDocumentAsync({ multiple: true, copyToCacheDirectory: true });
  if (result.canceled) return [];
  return result.assets.map((asset) => ({
    uri: asset.uri,
    name: asset.name,
    mime: asset.mimeType ?? 'application/octet-stream',
  }));
}

export async function pickPhotos(source: 'library' | 'camera'): Promise<AttachmentUpload[]> {
  // The system photo picker grants access only to the selected items.
  if (source === 'camera' && !(await ImagePicker.requestCameraPermissionsAsync()).granted) {
    throw new ApiError(403, 'Allow camera access in Settings to attach a photo.');
  }
  const result = source === 'camera'
    ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.8 })
    : await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 0.8,
        allowsMultipleSelection: true,
        selectionLimit: 10,
      });
  return result.canceled ? [] : result.assets.map(uploadFromAsset);
}

const EXTENSION_MIME: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
  heic: 'image/heic',
  heif: 'image/heif',
};

/**
 * The picker may re-encode (HEIC to JPEG when it compresses), so the file
 * extension and type follow the file it hands back, not the original name.
 */
function uploadFromAsset(asset: ImagePicker.ImagePickerAsset): AttachmentUpload {
  const extension = /\.([a-z0-9]+)(?:[?#].*)?$/i.exec(asset.uri)?.[1]?.toLowerCase() ?? 'jpg';
  const mime = EXTENSION_MIME[extension] ?? asset.mimeType ?? 'image/jpeg';
  const stem = asset.fileName?.replace(/\.[^.]+$/, '') || `IMG_${new Date().toISOString().replace(/\D/g, '').slice(0, 14)}`;
  return { uri: asset.uri, name: `${stem}.${extension}`, mime };
}
