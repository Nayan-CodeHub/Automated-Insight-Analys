import type { PhotoScanResult } from './photoImport';

export async function extractTableFromPhoto(
  _base64: string,
  _mimeType: string,
  _uri: string,
): Promise<PhotoScanResult> {
  throw new Error('Photo scanning is not available on this platform.');
}
