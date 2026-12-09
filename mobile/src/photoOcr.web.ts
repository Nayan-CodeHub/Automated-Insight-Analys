import { createWorker, PSM } from 'tesseract.js';
import type { Dataset } from './analysis';
import {
  buildDatasetFromOcrLines,
  findOcrAlignedTable,
  findOcrPipeTable,
  type OcrLine,
  type OcrWord,
} from './photoImport';
import { makeDataset } from './files';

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
          words: line.words.map((word) => ({
            text: word.text,
            bbox: word.bbox,
            confidence: word.confidence,
          })),
        })),
      ),
    ) ?? result.data.text.split(/\r?\n/).map((text) => ({ text }));

    const alignedTable = findOcrAlignedTable(lines);
    const pipeTable = findOcrPipeTable(lines);
    if (
      pipeTable &&
      pipeTable.rows.length <= 51 &&
      (!alignedTable || alignedTable.rows.length <= pipeTable.rows.length + 2)
    ) {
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
          const sourceConfidences = words
            .filter((word) => {
              if (/^\|+$/.test(word.text)) return false;
              const centerX = (word.bbox.x0 + word.bbox.x1) / 2;
              return pipeTable.boundaries.filter((boundary) => centerX > boundary).length === columnIndex;
            })
            .map((word) => word.confidence)
            .filter((confidence): confidence is number => typeof confidence === 'number');
          const sourceConfidence = sourceConfidences.length
            ? Math.min(...sourceConfidences)
            : undefined;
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
              if (
                isValidCandidate &&
                (rowIndex === 0 ||
                  isNumericColumn ||
                  (cellResult.data.confidence >= 80 &&
                    (sourceConfidence === undefined ||
                      (sourceConfidence < 80 && cellResult.data.confidence > sourceConfidence))))
              ) {
                cell = candidate;
              }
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

    if (alignedTable && alignedTable.rows.length <= 51) {
      const firstDataRowIndex = alignedTable.rows.findIndex(({ cells }) =>
        /^\d{4,6}$/.test(cells[0] ?? ''),
      );
      if (firstDataRowIndex >= 0) {
        const anchorRows = alignedTable.rows
          .slice(firstDataRowIndex)
          .filter(({ cells }) => /^\d{4,6}$/.test(cells[0] ?? ''));
        const wordHeights = anchorRows.flatMap(({ line }) =>
          (line.words ?? []).map((word) => Math.max(1, word.bbox.y1 - word.bbox.y0)),
        ).sort((left, right) => left - right);
        const medianHeight = wordHeights[Math.floor(wordHeights.length / 2)];
        const cropHeight = Math.max(14, Math.round(medianHeight * 1.5));
        const columnWords = alignedTable.positions.map(() => [] as OcrWord[]);

        for (const { line } of anchorRows) {
          for (const word of line.words ?? []) {
            let columnIndex = 0;
            for (let index = 1; index < alignedTable.positions.length; index += 1) {
              if (word.bbox.x0 >= alignedTable.positions[index] - alignedTable.tolerance) {
                columnIndex = index;
              } else {
                break;
              }
            }
            columnWords[columnIndex].push(word);
          }
        }

        const boundaries = alignedTable.positions.slice(0, -1).map((position, index) => {
          const wordsBefore = columnWords[index];
          const wordsAfter = columnWords[index + 1];
          if (!wordsBefore.length || !wordsAfter.length) {
            return (position + alignedTable.positions[index + 1]) / 2;
          }
          const rightEdge = Math.max(...wordsBefore.map((word) => word.bbox.x1));
          const nextLeftEdge = Math.min(...wordsAfter.map((word) => word.bbox.x0));
          return rightEdge < nextLeftEdge
            ? (rightEdge + nextLeftEdge) / 2
            : (position + alignedTable.positions[index + 1]) / 2;
        });
        const getColumnIndex = (word: OcrWord, isHeader = false) =>
          boundaries.filter((boundary) =>
            (word.bbox.x0 + word.bbox.x1) / 2 >
              boundary - (isHeader ? medianHeight * 2 : 0),
          ).length;
        const getCellText = (words: OcrWord[]) => words
          .map((word) => word.text.replace(/^\|+|\|+$/g, '').trim())
          .filter(Boolean)
          .reduce((cell, word) => {
            if (!cell) return word;
            const joinsNumber = /\d[.,_-]$/.test(cell) && /^\d/.test(word);
            return `${cell}${joinsNumber ? '' : ' '}${word}`;
          }, '');
        const getRowData = (line: OcrLine) => {
          const wordsByColumn = alignedTable.positions.map(() => [] as OcrWord[]);
          for (const word of line.words ?? []) {
            wordsByColumn[getColumnIndex(word)].push(word);
          }
          const cells = wordsByColumn.map(getCellText);
          const rowWords = [...wordsByColumn[0], ...wordsByColumn[1]];
          const centers = rowWords
            .map((word) => (word.bbox.y0 + word.bbox.y1) / 2)
            .sort((left, right) => left - right);
          return {
            cells,
            wordsByColumn,
            centerY: centers.length ? centers[Math.floor(centers.length / 2)] : 0,
          };
        };
        const headerRows = alignedTable.rows.slice(0, firstDataRowIndex);
        const headerWords = alignedTable.positions.map(() => [] as OcrWord[]);
        for (const { line } of headerRows) {
          for (const word of line.words ?? []) {
            headerWords[getColumnIndex(word, true)].push(word);
          }
        }
        const headers = headerWords.map((words, index) =>
          getCellText(words) || `Column ${index + 1}`,
        );
        const dataRows = anchorRows.map(({ line }) => getRowData(line));

        for (const { line } of alignedTable.rows.slice(firstDataRowIndex + 1)) {
          const extraRow = getRowData(line);
          if (extraRow.cells[0] || extraRow.cells[1] || !extraRow.cells[2]) continue;
          const extraCenter = (line.words ?? []).flatMap((word) =>
            getColumnIndex(word) === 2 ? [(word.bbox.y0 + word.bbox.y1) / 2] : [],
          ).sort((left, right) => left - right);
          if (!extraCenter.length) continue;
          const centerY = extraCenter[Math.floor(extraCenter.length / 2)];
          const closestRow = dataRows.reduce((closest, row, index) =>
            Math.abs(row.centerY - centerY) < Math.abs(dataRows[closest].centerY - centerY)
              ? index
              : closest,
          0);
          if (!dataRows[closestRow].cells[2]) {
            dataRows[closestRow].cells[2] = extraRow.cells[2];
            dataRows[closestRow].wordsByColumn[2].push(...extraRow.wordsByColumn[2]);
          }
        }

        const isNumericCell = (value: string) => /^[0-9][0-9.,/-]*$/.test(value.trim());
        const numericColumns = headers.map((header, columnIndex) =>
          /(?:\bno\b|\bid\b|mark|score)/i.test(header) ||
          dataRows.filter(({ cells }) => isNumericCell(cells[columnIndex] ?? '')).length >=
            Math.ceil(dataRows.length * 0.6),
        );
        const firstColumnLeft = Math.max(
          0,
          Math.floor(Math.min(...columnWords[0].map((word) => word.bbox.x0)) - medianHeight * 1.5),
        );
        const lastColumnRight = Math.ceil(
          Math.max(...columnWords[columnWords.length - 1].map((word) => word.bbox.x1)) + medianHeight * 1.5,
        );
        const refinedRows: Array<Array<string | null>> = [];

        for (const row of dataRows) {
          const refinedCells: Array<string | null> = [];
          for (let columnIndex = 0; columnIndex < row.cells.length; columnIndex += 1) {
            const originalCell = row.cells[columnIndex] ?? '';
            const isNumericColumn = numericColumns[columnIndex];
            const words = row.wordsByColumn[columnIndex];
            let cell = originalCell;
            if (words.length) {
              const centerValues = words
                .map((word) => (word.bbox.y0 + word.bbox.y1) / 2)
                .sort((left, right) => left - right);
              const centerY = centerValues[Math.floor(centerValues.length / 2)];
              const top = Math.max(0, Math.round(centerY - cropHeight / 2 + medianHeight * 0.1));
              const left = columnIndex === 0
                ? firstColumnLeft
                : Math.floor(boundaries[columnIndex - 1] + 2);
              const right = columnIndex < boundaries.length
                ? Math.floor(boundaries[columnIndex] - 2)
                : lastColumnRight;
              if (right > left) {
                const uppercaseText = /[A-Z]/.test(originalCell) &&
                  originalCell === originalCell.toLocaleUpperCase();
                await worker.setParameters({
                  tessedit_pageseg_mode: PSM.SINGLE_LINE,
                  preserve_interword_spaces: '1',
                  tessedit_char_whitelist: isNumericColumn
                    ? '0123456789.,-/'
                    : uppercaseText ? 'ABCDEFGHIJKLMNOPQRSTUVWXYZ ' : '',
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
                  .replace(/\s+([.,-])/g, '$1')
                  .replace(/([.,-])\s+/g, '$1')
                  .replace(/^[^A-Za-z0-9]+/, '')
                  .trim();
                const isValid = isNumericColumn
                  ? /^[0-9][0-9.,/-]*$/.test(candidate)
                  : /[a-z]{2}/i.test(candidate) &&
                    candidate.split(/\s+/).length >= Math.max(1, originalCell.trim().split(/\s+/).length - 1);
                const sourceConfidences = words
                  .map((word) => word.confidence)
                  .filter((confidence): confidence is number => typeof confidence === 'number');
                const sourceConfidence = sourceConfidences.length
                  ? Math.min(...sourceConfidences)
                  : undefined;
                if (
                  isValid &&
                  (isNumericColumn ||
                    (cellResult.data.confidence >= 80 &&
                      (sourceConfidence === undefined ||
                        (sourceConfidence < 80 && cellResult.data.confidence > sourceConfidence))))
                ) {
                  cell = candidate;
                }
              }
            }
            if (!words.length && isNumericColumn) {
              const left = columnIndex === 0
                ? firstColumnLeft
                : Math.floor(boundaries[columnIndex - 1] + 2);
              const right = columnIndex < boundaries.length
                ? Math.floor(boundaries[columnIndex] - 2)
                : lastColumnRight;
              let bestCandidate = '';
              let bestConfidence = 0;
              if (right > left) {
                await worker.setParameters({
                  tessedit_pageseg_mode: PSM.SINGLE_WORD,
                  preserve_interword_spaces: '1',
                  tessedit_char_whitelist: '0123456789.,-/',
                });
                const cropLeft = columnIndex === row.cells.length - 1
                  ? Math.max(left, right - Math.round(medianHeight * 4))
                  : left;
                for (const offset of [1, 2, 3]) {
                  const centerY = row.centerY + medianHeight * offset;
                  const top = Math.max(0, Math.round(centerY - cropHeight / 2));
                  const cellResult = await worker.recognize(
                    image,
                    {
                      rectangle: { left: cropLeft, top, width: right - cropLeft, height: cropHeight },
                      rotateRadians: result.data.rotateRadians ?? 0,
                    },
                    { blocks: true },
                  );
                  const candidate = cellResult.data.text.trim();
                  if (
                    /^[0-9][0-9.,/-]*$/.test(candidate) &&
                    cellResult.data.confidence > bestConfidence
                  ) {
                    bestCandidate = candidate;
                    bestConfidence = cellResult.data.confidence;
                  }
                }
              }
              if (bestConfidence >= 80) cell = bestCandidate;
            }
            refinedCells.push(cell || null);
          }
          refinedRows.push(refinedCells);
        }
        if (/(?:seat|serial|student).*(?:no|number|id)|^(?:no|number|id)$/i.test(headers[0])) {
          const ids = refinedRows.map((row) => Number(row[0]));
          const sequenceSteps = ids.slice(1).filter((value, index) => value - ids[index] === 1).length;
          if (sequenceSteps >= Math.ceil((ids.length - 1) * 0.7)) {
            for (let index = 1; index < ids.length - 1; index += 1) {
              if (ids[index + 1] - ids[index - 1] !== 2 || ids[index] === ids[index - 1] + 1) continue;
              refinedRows[index][0] = String(ids[index - 1] + 1).padStart(
                String(refinedRows[index][0] ?? '').length,
                '0',
              );
            }
          }
        }
        if (refinedRows.length > 500) {
          throw new Error('The scan can contain no more than 500 data rows per photo.');
        }
        return makeDataset([headers, ...refinedRows]);
      }

      const wordHeights = alignedTable.rows.flatMap(({ line }) =>
        (line.words ?? []).map((word) => Math.max(1, word.bbox.y1 - word.bbox.y0)),
      ).sort((left, right) => left - right);
      const medianHeight = wordHeights[Math.floor(wordHeights.length / 2)];
      const cropHeight = Math.max(14, Math.round(medianHeight * 1.5));
      const columnWords = alignedTable.positions.map(() => [] as NonNullable<OcrLine['words']>);

      for (const { line } of alignedTable.rows) {
        for (const word of line.words ?? []) {
          let columnIndex = 0;
          for (let index = 1; index < alignedTable.positions.length; index += 1) {
            if (word.bbox.x0 >= alignedTable.positions[index] - alignedTable.tolerance) columnIndex = index;
            else break;
          }
          columnWords[columnIndex].push(word);
        }
      }

      const boundaries = alignedTable.positions.slice(0, -1).map((position, index) => {
        const wordsBefore = columnWords[index];
        const wordsAfter = columnWords[index + 1];
        const nextPosition = alignedTable.positions[index + 1];
        if (nextPosition - position > medianHeight * 1.5) {
          return nextPosition - medianHeight * 0.5;
        }
        if (!wordsBefore.length || !wordsAfter.length) {
          return (position + nextPosition) / 2;
        }
        const rightEdge = Math.max(...wordsBefore.map((word) => word.bbox.x1));
        const nextLeftEdge = Math.min(...wordsAfter.map((word) => word.bbox.x0));
        return rightEdge < nextLeftEdge
          ? (rightEdge + nextLeftEdge) / 2
          : (position + nextPosition) / 2;
      });
      const firstColumnLeft = Math.max(
        0,
        Math.floor(alignedTable.positions[0] - medianHeight * 1.5),
      );
      const lastColumnRight = Math.ceil(
        Math.max(...columnWords[columnWords.length - 1].map((word) => word.bbox.x1)) + medianHeight * 1.5,
      );
      const dataStartIndex = alignedTable.rows.findIndex((_, index) =>
        alignedTable.rows.slice(index, index + 3).length === 3 &&
        alignedTable.rows.slice(index, index + 3).every(({ cells }) => /^\d{4,6}$/.test(cells[0] ?? '')),
      );
      const dataRows = alignedTable.rows.slice(dataStartIndex >= 0 ? dataStartIndex : 1);
      const numericColumns = alignedTable.positions.map((_, columnIndex) =>
        dataRows.filter(({ cells }) => /^[0-9][0-9.,\s/-]*$/.test((cells[columnIndex] ?? '').trim())).length >=
        Math.ceil(dataRows.length * 0.7),
      );
      const refinedLines: OcrLine[] = [];

      for (let rowIndex = 0; rowIndex < alignedTable.rows.length; rowIndex += 1) {
        const { line, cells } = alignedTable.rows[rowIndex];
        if (rowIndex < (dataStartIndex >= 0 ? dataStartIndex : 1)) {
          refinedLines.push(line);
          continue;
        }

        const words = line.words ?? [];
        const rowCenters = words
          .map((word) => (word.bbox.y0 + word.bbox.y1) / 2)
          .sort((left, right) => left - right);
        const rowCenter = rowCenters[Math.floor(rowCenters.length / 2)];
        const top = Math.max(0, Math.round(rowCenter - cropHeight / 2 + medianHeight * 0.1));
        const refinedCells: string[] = [];

        for (let columnIndex = 0; columnIndex < cells.length; columnIndex += 1) {
          const originalCell = cells[columnIndex] ?? '';
          const isNumericColumn = numericColumns[columnIndex];
          const sourceConfidences = words
            .filter((word) => {
              let wordColumnIndex = 0;
              for (let index = 1; index < alignedTable.positions.length; index += 1) {
                if (word.bbox.x0 >= alignedTable.positions[index] - alignedTable.tolerance) {
                  wordColumnIndex = index;
                } else {
                  break;
                }
              }
              return wordColumnIndex === columnIndex;
            })
            .map((word) => word.confidence)
            .filter((confidence): confidence is number => typeof confidence === 'number');
          const sourceConfidence = sourceConfidences.length
            ? Math.min(...sourceConfidences)
            : undefined;
          const left = columnIndex === 0
            ? firstColumnLeft
            : Math.max(
              0,
              Math.floor(alignedTable.positions[columnIndex] - medianHeight * (isNumericColumn ? 0.35 : 0.2)),
            );
          const right = columnIndex < boundaries.length
            ? Math.floor(boundaries[columnIndex] - 2)
            : lastColumnRight;
          let cell = originalCell;

          if (right > left) {
            const uppercaseText = /[A-Z]/.test(originalCell) &&
              originalCell === originalCell.toLocaleUpperCase();
            await worker.setParameters({
              tessedit_pageseg_mode: PSM.SINGLE_LINE,
              preserve_interword_spaces: '1',
              tessedit_char_whitelist: isNumericColumn
                ? '0123456789.,-/'
                : uppercaseText ? 'ABCDEFGHIJKLMNOPQRSTUVWXYZ ' : '',
            });
            const readCell = async (cropTop: number) => {
              const cellResult = await worker.recognize(
                image,
                {
                  rectangle: { left, top: cropTop, width: right - left, height: cropHeight },
                  rotateRadians: result.data.rotateRadians ?? 0,
                },
                { blocks: true },
              );
              const candidate = cellResult.data.text
                .replace(/\s+/g, ' ')
                .replace(/\s*_\s*/g, '_')
                .replace(/\s+([.,-])/g, '$1')
                .replace(/([.,-])\s+/g, '$1')
                .replace(/^[^A-Za-z0-9]+/, '')
                .trim();
              const isValid = isNumericColumn
                ? /^[0-9][0-9.,/-]*$/.test(candidate)
                : /[a-z]{2}/i.test(candidate) &&
                  candidate.split(/\s+/).length >= Math.max(1, originalCell.trim().split(/\s+/).length - 1);
              return { candidate, confidence: cellResult.data.confidence, isValid };
            };

            let bestResult = await readCell(top);
            if (!isNumericColumn && (!bestResult.isValid || bestResult.confidence < 85)) {
              for (const offset of [-1, 1]) {
                const alternative = await readCell(Math.max(0, top + offset));
                if (
                  alternative.isValid &&
                  (!bestResult.isValid || alternative.confidence > bestResult.confidence)
                ) {
                  bestResult = alternative;
                }
              }
            }
            if (
              bestResult.isValid &&
              (isNumericColumn ||
                (bestResult.confidence >= 80 &&
                (sourceConfidence === undefined ||
                  (sourceConfidence < 80 && bestResult.confidence > sourceConfidence))))
            ) {
              cell = bestResult.candidate;
            }
          }

          refinedCells.push(cell);
        }

        const wordsForLine = refinedCells.flatMap((text, columnIndex) => {
          if (!text) return [];
          const left = alignedTable.positions[columnIndex];
          return [{
            text,
            bbox: { x0: left, x1: left + 1, y0: top, y1: top + cropHeight },
          }];
        });
        refinedLines.push({ text: refinedCells.join(' '), words: wordsForLine });
      }

      return buildDatasetFromOcrLines(refinedLines);
    }

    return buildDatasetFromOcrLines(lines);
  } finally {
    await worker.terminate();
  }
}
