import { recognizeText } from 'expo-ocr-kit';
import type { Dataset } from './analysis';
import { buildDatasetFromOcrLines } from './photoImport';

export async function extractTableFromPhoto(
  _base64: string,
  _mimeType: string,
  uri: string,
): Promise<Dataset> {
  const result = await recognizeText(uri);
  return buildDatasetFromOcrLines(result.text.split(/\r?\n/).map((text) => ({ text })));
}
