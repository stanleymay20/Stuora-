// Listing photos go through the trusted listing-photo-intake Edge Function,
// never directly to Storage. The client first shrinks and re-encodes the photo
// (long edge <= 1600 px, JPEG): this keeps uploads small on mobile data and
// keeps the server's decode cost bounded. The server remains the authority:
// it re-checks ownership, quotas, headers and dimensions, decodes, strips all
// metadata (EXIF/GPS, XMP, ICC) and re-encodes before anything is stored.
import { Platform } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { supabase } from '../backend/supabase';

export const PREPARED_MAX_SIDE = 1600;
export const PREPARED_QUALITY = 0.82;
/** Must stay <= the Edge Function's MAX_INPUT_BYTES. */
export const PREPARED_MAX_BYTES = 2 * 1024 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type UploadedPhoto = { id: string; listing_id: string; object_path: string; sort_order: number; created_at: string };

export function listingPhotoRequest(listingId: string, token: string, apiUrl: string, key: string) {
  if (!UUID.test(listingId) || !token || !key || !/^https:\/\/[a-z0-9.-]+$/i.test(apiUrl))
    throw new Error('Photo uploads are unavailable.');
  const endpoint = new URL('/functions/v1/listing-photo-intake', apiUrl);
  endpoint.searchParams.set('listingId', listingId);
  return { url: endpoint.toString(), headers: { Authorization: `Bearer ${token}`, apikey: key } };
}

/** Scale so the long edge is at most PREPARED_MAX_SIDE; never upscale. */
export function preparedSize(width: number, height: number): { width: number; height: number } | null {
  if (!(width > 0 && height > 0)) return null;
  const scale = Math.min(1, PREPARED_MAX_SIDE / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

const MESSAGES: Record<string, string> = {
  PHOTO_LIMIT: 'This listing already has 6 photos.',
  UPLOAD_RATE_LIMIT: 'Too many photo uploads. Try again later.',
  SIZE_LIMIT: 'This photo is too large. Choose a smaller one.',
  DIMENSIONS: 'This photo has unsupported dimensions.',
  FEATURE_DISABLED: 'Photo uploads are not available yet.',
  CAPACITY_BUSY: 'Photo processing is busy. Try again in a minute.',
  DECODE_FAILED: 'This photo could not be processed. Try another photo.',
};

export async function pickPrepareAndUpload(listingId: string, userId: string): Promise<UploadedPhoto | null> {
  if (Platform.OS !== 'web') {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) throw new Error('Allow photo access in your device settings to add photos.');
  }
  const pick = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1, allowsMultipleSelection: false, exif: false });
  if (pick.canceled || !pick.assets.length) return null;
  const asset = pick.assets[0];
  const size = preparedSize(asset.width, asset.height);
  if (!size) throw new Error('This photo could not be read.');
  // Re-encoding drops the original's metadata on the device as well.
  const context = ImageManipulator.manipulate(asset.uri);
  if (size.width !== asset.width || size.height !== asset.height) context.resize(size);
  const rendered = await context.renderAsync();
  const prepared = await rendered.saveAsync({ format: SaveFormat.JPEG, compress: PREPARED_QUALITY });

  const { data: { session }, error } = await supabase.auth.getSession();
  if (error || !session || session.user.id !== userId) throw new Error('Sign in again before adding photos.');
  const { url, headers } = listingPhotoRequest(listingId, session.access_token,
    process.env.EXPO_PUBLIC_SUPABASE_URL ?? '', process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? '');
  const body = new FormData();
  body.append('listingId', listingId);
  if (Platform.OS === 'web') {
    const blob = await (await fetch(prepared.uri)).blob();
    if (blob.size > PREPARED_MAX_BYTES) throw new Error(MESSAGES.SIZE_LIMIT);
    body.append('file', blob, 'listing-photo.jpg');
  } else {
    body.append('file', { uri: prepared.uri, name: 'listing-photo.jpg', type: 'image/jpeg' } as unknown as Blob);
  }
  const response = await fetch(url, { method: 'POST', headers, body });
  let json: unknown = null;
  try { json = await response.json(); } catch { /* handled below */ }
  const payload = (json ?? {}) as { code?: string; photo?: UploadedPhoto };
  if (!response.ok) throw new Error((payload.code && MESSAGES[payload.code]) || 'The photo could not be added. Try again.');
  const photo = payload.photo;
  if (!photo || photo.listing_id !== listingId || typeof photo.object_path !== 'string')
    throw new Error('The photo was processed but could not be confirmed. Refresh the listing.');
  return photo;
}
