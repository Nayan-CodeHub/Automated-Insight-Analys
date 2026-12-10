import { recognizeText } from 'expo-ocr-kit';
import {
  buildDatasetFromOcrLines,
  createPhotoScanResult,
  groupOcrBlocksIntoLines,
} from './photoImport';
import type { PhotoScanResult } from './photoImport';

export async function extractTableFromPhoto(
  _base64: string,
  _mimeType: string,
  uri: string,
): Promise<PhotoScanResult> {
  const result = await recognizeText(uri);
  if (result.blocks.length) {
    const dataset = buildDatasetFromOcrLines(groupOcrBlocksIntoLines(result.blocks.map(({ text, boundingBox }) => ({
      text,
      bbox: {
        x0: boundingBox.x,
        x1: boundingBox.x + boundingBox.width,
        y0: boundingBox.y,
        y1: boundingBox.y + boundingBox.height,
      },
    }))));
    return createPhotoScanResult(dataset);
  }
  return createPhotoScanResult(
    buildDatasetFromOcrLines(result.text.split(/\r?\n/).map((text) => ({ text }))),
  );
}
