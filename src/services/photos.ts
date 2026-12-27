import { Directory, File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { newId } from '@/utils/ids';

const MAX_SIDE = 1280;

/**
 * Makes a photo small enough for a slow connection and keeps it in the app's own
 * folder, because the phone may empty the cache before the photo is uploaded.
 */
export async function keepPhoto(uri: string): Promise<string> {
  const original = await ImageManipulator.manipulate(uri).renderAsync();
  const scaled = Math.max(original.width, original.height) > MAX_SIDE
    ? await ImageManipulator.manipulate(uri).resize(original.width >= original.height ? { width: MAX_SIDE } : { height: MAX_SIDE }).renderAsync()
    : original;
  const saved = await scaled.saveAsync({ compress: 0.72, format: SaveFormat.JPEG });
  const folder = new Directory(Paths.document, 'photos');
  if (!folder.exists) folder.create({ intermediates: true });
  const target = new File(folder, `${newId()}.jpg`);
  await new File(saved.uri).move(target);
  return target.uri;
}

/** Removes a picture that was only taken to read it. */
export function discard(uri: string): void {
  try { new File(uri).delete(); } catch { /* The phone clears its cache later. */ }
}

/** The unchanged picture, for reading text from it. */
export async function pickImage(): Promise<string | null> {
  const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });
  return result.canceled ? null : (result.assets[0]?.uri ?? null);
}
export async function pickPhoto(): Promise<string | null> {
  const uri = await pickImage();
  return uri ? keepPhoto(uri) : null;
}
export async function takePhoto(): Promise<string | null> {
  const permission = await ImagePicker.requestCameraPermissionsAsync();
  if (!permission.granted) throw new Error('Allow the camera in the phone settings to take photos');
  const result = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 1 });
  const uri = result.canceled ? null : result.assets[0]?.uri;
  return uri ? keepPhoto(uri) : null;
}
