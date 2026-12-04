import type { Dataset } from './analysis';

export async function extractTableFromPhoto(
  _base64: string,
  _mimeType: string,
  _uri: string,
): Promise<Dataset> {
  throw new Error('Photo scanning is not available on this platform.');
}
