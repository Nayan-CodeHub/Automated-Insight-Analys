import { createWorker } from 'tesseract.js';
import type { Dataset } from './analysis';
import { buildDatasetFromOcrLines, type OcrLine } from './photoImport';

export async function extractTableFromPhoto(
  base64: string,
  mimeType: string,
  _uri: string,
): Promise<Dataset> {
  const worker = await createWorker('eng');
  try {
    const result = await worker.recognize(
      `data:${mimeType};base64,${base64}`,
      {},
      { blocks: true },
    );
    const lines: OcrLine[] = result.data.blocks?.flatMap((block) =>
      block.paragraphs.flatMap((paragraph) =>
        paragraph.lines.map((line) => ({
          text: line.text,
          words: line.words.map((word) => ({ text: word.text, bbox: word.bbox })),
        })),
      ),
    ) ?? result.data.text.split(/\r?\n/).map((text) => ({ text }));

    return buildDatasetFromOcrLines(lines);
  } finally {
    await worker.terminate();
  }
}
