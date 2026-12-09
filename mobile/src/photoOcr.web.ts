import { createWorker, PSM } from 'tesseract.js';
import type { Dataset } from './analysis';
import { buildDatasetFromOcrLines, findOcrPipeTable, type OcrLine } from './photoImport';

export async function extractTableFromPhoto(
  base64: string,
  mimeType: string,
  _uri: string,
): Promise<Dataset> {
  const worker = await createWorker('eng');
  try {
    const image = `data:${mimeType};base64,${base64}`;
    await worker.setParameters({
      tessedit_pageseg_mode: PSM.SPARSE_TEXT,
      preserve_interword_spaces: '1',
    });
    const result = await worker.recognize(image, { rotateAuto: true }, { blocks: true });
    const lines: OcrLine[] = result.data.blocks?.flatMap((block) =>
      block.paragraphs.flatMap((paragraph) =>
        paragraph.lines.map((line) => ({
          text: line.text,
          words: line.words.map((word) => ({ text: word.text, bbox: word.bbox })),
        })),
      ),
    ) ?? result.data.text.split(/\r?\n/).map((text) => ({ text }));

    const pipeTable = findOcrPipeTable(lines);
    if (pipeTable && pipeTable.rows.length <= 51) {
      const dataRows = pipeTable.rows.slice(1);
      const isNumericCell = (value: string) => /^[0-9][0-9.,\s-]*$/.test(value.trim());
      const numericColumns = pipeTable.rows[0].cells.map((_, columnIndex) =>
        dataRows.filter(({ cells }) => isNumericCell(cells[columnIndex] ?? '')).length >=
        Math.ceil(dataRows.length * 0.7),
      );
      const wordHeights = pipeTable.rows.flatMap(({ line }) =>
        (line.words ?? []).map((word) => Math.max(1, word.bbox.y1 - word.bbox.y0)),
      ).sort((left, right) => left - right);
      const medianHeight = wordHeights[Math.floor(wordHeights.length / 2)];
      const cropHeight = Math.max(14, Math.round(medianHeight * 1.5));
      const allWords = pipeTable.rows.flatMap(({ line }) =>
        (line.words ?? []).filter((word) => !/^\|+$/.test(word.text)),
      );
      const firstColumnWords = allWords.filter((word) =>
        (word.bbox.x0 + word.bbox.x1) / 2 < pipeTable.boundaries[0],
      );
      const firstColumnLeft = firstColumnWords.length
        ? Math.max(0, Math.floor(Math.min(...firstColumnWords.map((word) => word.bbox.x0)) - medianHeight * 1.5))
        : Math.max(0, Math.floor(pipeTable.boundaries[0] - medianHeight * 4));
      const lastColumnRight = Math.ceil(Math.max(...allWords.map((word) => word.bbox.x1)) + medianHeight * 1.5);
      const refinedLines: OcrLine[] = [];

      for (let rowIndex = 0; rowIndex < pipeTable.rows.length; rowIndex += 1) {
        const { line, cells } = pipeTable.rows[rowIndex];
        const words = line.words ?? [];
        const topY = Math.min(...words.map((word) => word.bbox.y0));
        const bottomY = Math.max(...words.map((word) => word.bbox.y1));
        const top = Math.max(0, Math.round((topY + bottomY - cropHeight) / 2));
        const refinedCells: string[] = [];

        for (let columnIndex = 0; columnIndex < cells.length; columnIndex += 1) {
          const originalCell = cells[columnIndex] ?? '';
          let cell = originalCell;
          const isNumericColumn = numericColumns[columnIndex];
          const isMultiwordText = originalCell.trim().split(/\s+/).length >= 2 &&
            /[a-z]/i.test(originalCell);
          const isTextHeader = rowIndex === 0 && /[a-z]/i.test(originalCell);
          if (isTextHeader || (rowIndex > 0 && (isNumericColumn || isMultiwordText))) {
            const left = columnIndex === 0
              ? firstColumnLeft
              : Math.ceil(pipeTable.boundaries[columnIndex - 1] + 2);
            const right = columnIndex < pipeTable.boundaries.length
              ? Math.floor(pipeTable.boundaries[columnIndex] - 2)
              : lastColumnRight;
            if (right > left) {
              await worker.setParameters({
                tessedit_pageseg_mode: PSM.SINGLE_LINE,
                preserve_interword_spaces: '1',
                tessedit_char_whitelist: rowIndex > 0 && isNumericColumn ? '0123456789.,-' : '',
              });
              const cellResult = await worker.recognize(
                image,
                {
                  rectangle: { left, top, width: right - left, height: cropHeight },
                  rotateRadians: result.data.rotateRadians ?? 0,
                },
                { blocks: true },
              );
              const candidate = cellResult.data.text
                .replace(/\s+/g, ' ')
                .replace(/\s*_\s*/g, '_')
                .replace(/\s+([.,-])/g, '$1')
                .replace(/([.,-])\s+/g, '$1')
                .replace(/\|/g, '')
                .trim();
              const isValidCandidate = rowIndex > 0 && isNumericColumn
                ? /^[0-9][0-9.,-]*$/.test(candidate)
                : isTextHeader
                  ? /[a-z]{2}/i.test(candidate)
                : /[a-z]{2}/i.test(candidate) &&
                  candidate.split(/\s+/).length >= Math.max(2, originalCell.trim().split(/\s+/).length - 1);
              if (isValidCandidate) cell = candidate;
            }
          }

          refinedCells.push(cell);
        }

        const wordsForLine = refinedCells.flatMap((text, columnIndex) => {
          if (!text) return [];
          const left = columnIndex === 0
            ? firstColumnLeft
            : Math.ceil(pipeTable.boundaries[columnIndex - 1] + 2);
          return [{
            text,
            bbox: { x0: left, x1: left + 1, y0: top, y1: top + cropHeight },
          }];
        });
        refinedLines.push({ text: refinedCells.join(' '), words: wordsForLine });
      }

      const headerHasUnderscore = pipeTable.rows[0].cells.some((cell) => cell.includes('_'));
      if (headerHasUnderscore && refinedLines[0]) {
        const headerWords = refinedLines[0].words ?? [];
        const normalizedHeaders = headerWords.map(({ text }) => text.replace(/\s+/g, '_'));
        if (normalizedHeaders.every((header) => /^[A-Za-z][A-Za-z0-9_]*$/.test(header))) {
          refinedLines[0] = {
            text: normalizedHeaders.join(' '),
            words: headerWords.map((word, index) => ({ ...word, text: normalizedHeaders[index] })),
          };
        }
      }

      return buildDatasetFromOcrLines(refinedLines);
    }

    return buildDatasetFromOcrLines(lines);
  } finally {
    await worker.terminate();
  }
}
