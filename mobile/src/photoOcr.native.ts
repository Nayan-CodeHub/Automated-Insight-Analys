import { recognizeText } from 'expo-ocr-kit';
import type { Dataset } from './analysis';
import { buildDatasetFromOcrLines, groupOcrBlocksIntoLines } from './photoImport';

export async function extractTableFromPhoto(
  _base64: string,
  _mimeType: string,
  uri: string,
): Promise<Dataset> {
  const result = await recognizeText(uri);
  if (result.blocks.length) {
    return buildDatasetFromOcrLines(groupOcrBlocksIntoLines(result.blocks.map(({ text, boundingBox }) => ({
      text,
      bbox: {
        x0: boundingBox.x,
        x1: boundingBox.x + boundingBox.width,
        y0: boundingBox.y,
        y1: boundingBox.y + boundingBox.height,
      },
    }))));
  }
  return buildDatasetFromOcrLines(result.text.split(/\r?\n/).map((text) => ({ text })));
}
