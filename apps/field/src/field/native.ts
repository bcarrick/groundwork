import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import type { Orientation } from './model';

export const isNativeField = Capacitor.isNativePlatform();

interface FieldMotionPlugin {
  start(location?: { lat: number; lon: number; alt: number; time: number }): Promise<void>;
  stop(): Promise<void>;
  addListener(event: 'pose', callback: (pose: Orientation) => void): Promise<PluginListenerHandle>;
}
export const fieldMotion = registerPlugin<FieldMotionPlugin>('FieldMotion');

export async function openExternal(url: string) {
  if (isNativeField) {
    const { Browser } = await import('@capacitor/browser');
    await Browser.open({ url });
  } else location.assign(url);
}

export async function shareZip(blob: Blob, name: string) {
  const [{ Directory, Filesystem }, { Share }] = await Promise.all([import('@capacitor/filesystem'), import('@capacitor/share')]);
  const path = `field-${crypto.randomUUID()}/${name}`;
  const bytesPerWrite = 384 * 1024;
  const base64 = (chunk: Blob) => new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Unable to share this ZIP.'));
    reader.onload = () => resolve(String(reader.result).split(',')[1]);
    reader.readAsDataURL(chunk);
  });
  try {
    await Filesystem.writeFile({ path, directory: Directory.Cache, data: await base64(blob.slice(0, bytesPerWrite)), recursive: true });
    for (let start = bytesPerWrite; start < blob.size; start += bytesPerWrite) {
      await Filesystem.appendFile({ directory: Directory.Cache, path, data: await base64(blob.slice(start, start + bytesPerWrite)) });
    }
    const { uri } = await Filesystem.getUri({ directory: Directory.Cache, path });
    await Share.share({ title: name, files: [uri], dialogTitle: 'Export Landscape Logics visit' });
  } catch (error) {
    await Filesystem.rmdir({ directory: Directory.Cache, path: path.split('/')[0], recursive: true }).catch(() => {});
    throw error;
  }
}

export async function takeNativePhoto() {
  const { Camera, CameraResultType, CameraSource } = await import('@capacitor/camera');
  const capture = await Camera.getPhoto({
    resultType: CameraResultType.Uri, source: CameraSource.Camera, quality: 88,
    width: 1800, height: 1800, correctOrientation: true, saveToGallery: false,
  });
  if (!capture.webPath) throw new Error('The native camera returned no photo.');
  const response = await fetch(capture.webPath);
  if (!response.ok) throw new Error('The native camera photo could not be opened.');
  return response.blob();
}
