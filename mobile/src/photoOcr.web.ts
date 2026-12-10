import { createWorker, PSM } from 'tesseract.js';
import {
  buildDatasetFromOcrLines,
  createPhotoScanResult,
  findOcrAlignedTable,
  findOcrPipeTable,
  type OcrLine,
  type OcrWord,
  type PhotoScanResult,
  type ScanCellWarning,
} from './photoImport';
import { makeDataset } from './files';

type PixelTableGrid = {
  xLines: number[];
  yLines: number[];
};

function findPixelLineCenters(
  profile: number[],
  minimumCoverage: number,
  maximumThickness: number,
): number[] {
  const centers: number[] = [];
  let start = -1;
  for (let index = 0; index <= profile.length; index += 1) {
    if (index < profile.length && profile[index] >= minimumCoverage) {
      if (start < 0) start = index;
      continue;
    }
    if (start >= 0) {
      const end = index - 1;
      if (end - start + 1 <= maximumThickness) centers.push(Math.round((start + end) / 2));
      start = -1;
    }
  }
  return centers;
}

function detectPixelTableGrid(source: string): Promise<PixelTableGrid | null> {
  return new Promise((resolve, reject) => {
    const sourceImage = new Image();
    sourceImage.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = sourceImage.naturalWidth;
      canvas.height = sourceImage.naturalHeight;
      const context = canvas.getContext('2d', { willReadFrequently: true });
      if (!context) {
        reject(new Error('The image could not be prepared for table-boundary detection.'));
        return;
      }
      context.drawImage(sourceImage, 0, 0);
      const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
      const verticalCounts = new Uint32Array(canvas.width);
      const horizontalCounts = new Uint32Array(canvas.height);
      for (let y = 0; y < canvas.height; y += 1) {
        for (let x = 0; x < canvas.width; x += 1) {
          const pixel = (y * canvas.width + x) * 4;
          if ((data[pixel] + data[pixel + 1] + data[pixel + 2]) / 3 < 180) {
            verticalCounts[x] += 1;
            horizontalCounts[y] += 1;
          }
        }
      }
      const verticalCoverage = Array.from(verticalCounts, (count) => count / canvas.height);
      const horizontalCoverage = Array.from(horizontalCounts, (count) => count / canvas.width);
      const maximumThickness = Math.max(4, Math.min(12, Math.round(Math.min(canvas.width, canvas.height) * 0.01)));
      const xLines = findPixelLineCenters(verticalCoverage, 0.6, maximumThickness);
      const yLines = findPixelLineCenters(horizontalCoverage, 0.65, maximumThickness);
      const hasUsableSpacing = (lines: number[], minimumGap: number) =>
        lines.slice(1).every((line, index) => line - lines[index] >= minimumGap);
      if (
        xLines.length < 3 ||
        xLines.length > 41 ||
        yLines.length < 3 ||
        yLines.length > 502 ||
        xLines[xLines.length - 1] - xLines[0] < canvas.width * 0.3 ||
        yLines[yLines.length - 1] - yLines[0] < canvas.height * 0.15 ||
        !hasUsableSpacing(xLines, 4) ||
        !hasUsableSpacing(yLines, 4)
      ) {
        resolve(null);
        return;
      }
      resolve({ xLines, yLines });
    };
    sourceImage.onerror = () => reject(new Error('The image could not be prepared for table-boundary detection.'));
    sourceImage.src = source;
  });
}

function createMagnifiedCellImage(source: string): Promise<{ image: string; scale: number }> {
  return new Promise((resolve, reject) => {
    const sourceImage = new Image();
    sourceImage.onload = () => {
      const maxDimension = Math.max(sourceImage.naturalWidth, sourceImage.naturalHeight);
      const scale = Math.max(1, Math.min(2, 2800 / maxDimension));
      if (scale === 1) {
        resolve({ image: source, scale });
        return;
      }

      const canvas = document.createElement('canvas');
      canvas.width = Math.round(sourceImage.naturalWidth * scale);
      canvas.height = Math.round(sourceImage.naturalHeight * scale);
      const context = canvas.getContext('2d');
      if (!context) {
        reject(new Error('The image could not be prepared for text recognition.'));
        return;
      }
      context.imageSmoothingEnabled = true;
      context.imageSmoothingQuality = 'high';
      context.filter = 'grayscale(1) contrast(1.15)';
      context.drawImage(sourceImage, 0, 0, canvas.width, canvas.height);
      context.filter = 'none';
      resolve({ image: canvas.toDataURL('image/png'), scale });
    };
    sourceImage.onerror = () => reject(new Error('The image could not be prepared for text recognition.'));
    sourceImage.src = source;
  });
}

export async function extractTableFromPhoto(
  base64: string,
  mimeType: string,
  _uri: string,
): Promise<PhotoScanResult> {
  const worker = await createWorker('eng');
  try {
    const image = `data:${mimeType};base64,${base64}`;
    let magnifiedImagePromise: Promise<{ image: string; scale: number }> | null = null;
    const getMagnifiedImage = () => {
      if (!magnifiedImagePromise) magnifiedImagePromise = createMagnifiedCellImage(image);
      return magnifiedImagePromise;
    };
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

    const detectedRotation = result.data.rotateRadians ?? 0;
    const pixelGrid = Math.abs(detectedRotation) < 0.01
      ? await detectPixelTableGrid(image)
      : null;
    if (pixelGrid) {
      const columnCount = pixelGrid.xLines.length - 1;
      const rowCount = pixelGrid.yLines.length - 1;
      if (columnCount > 40) throw new Error('The scan can contain no more than 40 columns per photo.');
      if (rowCount < 2) throw new Error('The detected table needs a header and at least one data row.');
      if (rowCount > 501) throw new Error('The scan can contain no more than 500 data rows per photo.');

      const magnifiedImage = await getMagnifiedImage();
      const readCell = async (rowIndex: number, columnIndex: number, numeric: boolean) => {
        const x0 = pixelGrid.xLines[columnIndex];
        const x1 = pixelGrid.xLines[columnIndex + 1];
        const y0 = pixelGrid.yLines[rowIndex];
        const y1 = pixelGrid.yLines[rowIndex + 1];
        const horizontalPadding = Math.max(1, Math.min(4, Math.round((x1 - x0) * 0.015)));
        const verticalPadding = Math.max(1, Math.min(4, Math.round((y1 - y0) * 0.08)));
        const left = Math.round((x0 + horizontalPadding) * magnifiedImage.scale);
        const top = Math.round((y0 + verticalPadding) * magnifiedImage.scale);
        const width = Math.round((x1 - x0 - horizontalPadding * 2) * magnifiedImage.scale);
        const height = Math.round((y1 - y0 - verticalPadding * 2) * magnifiedImage.scale);
        if (width <= 0 || height <= 0) return { text: '', confidence: 0 };

        await worker.setParameters({
          tessedit_pageseg_mode: PSM.SINGLE_LINE,
          preserve_interword_spaces: '1',
          tessedit_char_whitelist: numeric ? '0123456789.,/-' : '',
        });
        const cellResult = await worker.recognize(
          magnifiedImage.image,
          { rectangle: { left, top, width, height }, rotateRadians: 0 },
          { blocks: true },
        );
        const text = cellResult.data.text
          .replace(/\s+/g, numeric ? '' : ' ')
          .replace(/\s+([.,-])/g, '$1')
          .replace(/([.,-])\s+/g, '$1')
          .replace(/^[^A-Za-z0-9]+/, '')
          .trim();
        return { text, confidence: cellResult.data.confidence };
      };

      const headerReads = [];
      for (let columnIndex = 0; columnIndex < columnCount; columnIndex += 1) {
        headerReads.push(await readCell(0, columnIndex, false));
      }
      const headers = headerReads.map(({ text }, index) => text || `Column ${index + 1}`);
      const numericColumns = headers.map((header) =>
        /(?:\bdate\b|\btime\b|\bno\b|\bid\b|number|qty|quantity|units?|price|cost|amount|sales|total|score|mark)/i.test(header),
      );
      const dataRows: Array<Array<string | null>> = [];
      const warnings: ScanCellWarning[] = [];

      for (let rowIndex = 1; rowIndex < rowCount; rowIndex += 1) {
        const reads = [];
        for (let columnIndex = 0; columnIndex < columnCount; columnIndex += 1) {
          reads.push(await readCell(rowIndex, columnIndex, numericColumns[columnIndex]));
        }
        dataRows.push(reads.map(({ text, confidence }, columnIndex) => {
          const value = numericColumns[columnIndex]
            ? (/^[0-9][0-9,./-]*$/.test(text) ? text : '')
            : text;
          if (value && confidence < 70) {
            warnings.push({ rowIndex: rowIndex - 1, columnIndex, reason: 'low-confidence' });
          }
          return value || null;
        }));
      }

      return createPhotoScanResult(makeDataset([headers, ...dataRows]), warnings);
    }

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
      const warnings: ScanCellWarning[] = [];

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
          let cellConfidence = sourceConfidence;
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
                cellConfidence = cellResult.data.confidence;
              }
            }
          }

          if (rowIndex > 0 && cell && cellConfidence !== undefined && cellConfidence < 70) {
            warnings.push({ rowIndex: rowIndex - 1, columnIndex, reason: 'low-confidence' });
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

      return createPhotoScanResult(buildDatasetFromOcrLines(refinedLines), warnings);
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
        const warnings: ScanCellWarning[] = [];

        for (let dataRowIndex = 0; dataRowIndex < dataRows.length; dataRowIndex += 1) {
          const row = dataRows[dataRowIndex];
          const refinedCells: Array<string | null> = [];
          for (let columnIndex = 0; columnIndex < row.cells.length; columnIndex += 1) {
            const originalCell = row.cells[columnIndex] ?? '';
            const isNumericColumn = numericColumns[columnIndex];
            const words = row.wordsByColumn[columnIndex];
            let cell = originalCell;
            const sourceConfidences = words
              .map((word) => word.confidence)
              .filter((confidence): confidence is number => typeof confidence === 'number');
            let cellConfidence = sourceConfidences.length ? Math.min(...sourceConfidences) : undefined;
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
                const cropImage = cellConfidence !== undefined && cellConfidence < 80
                  ? await getMagnifiedImage()
                  : { image, scale: 1 };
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
                  cropImage.image,
                  {
                    rectangle: {
                      left: Math.round(left * cropImage.scale),
                      top: Math.round(top * cropImage.scale),
                      width: Math.round((right - left) * cropImage.scale),
                      height: Math.round(cropHeight * cropImage.scale),
                    },
                    rotateRadians: result.data.rotateRadians ?? 0,
                  },
                  { blocks: true },
                );
                const candidate = cellResult.data.text
                  .replace(/\s+/g, ' ')
                  .replace(/\s+([.,-])/g, '$1')
                  .replace(/([.,-])\s+/g, '$1')
                  .replace(/\|/g, '')
                  .replace(/^[^A-Za-z0-9]+/, '')
                  .trim();
                const isValid = isNumericColumn
                  ? /^[0-9][0-9.,/-]*$/.test(candidate)
                  : /[a-z]{2}/i.test(candidate) &&
                    candidate.split(/\s+/).length >= Math.max(1, originalCell.trim().split(/\s+/).length - 1);
                if (
                  isValid &&
                  (isNumericColumn ||
                    (cellResult.data.confidence >= 80 &&
                      (cellConfidence === undefined ||
                        (cellConfidence < 80 && cellResult.data.confidence > cellConfidence))))
                ) {
                  cell = candidate;
                  cellConfidence = cellResult.data.confidence;
                }
              }
            }
            if (isNumericColumn && !isNumericCell(cell)) {
              cell = '';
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
                  tessedit_pageseg_mode: PSM.SINGLE_LINE,
                  preserve_interword_spaces: '1',
                  tessedit_char_whitelist: '0123456789.,-/',
                });
                const cropLeft = columnIndex === row.cells.length - 1
                  ? Math.max(left, right - Math.round(medianHeight * 4))
                  : left;
                const previousCenter = dataRows[dataRowIndex - 1]?.centerY;
                const nextCenter = dataRows[dataRowIndex + 1]?.centerY;
                const rowTop = previousCenter === undefined
                  ? row.centerY - ((nextCenter ?? row.centerY) - row.centerY) / 2
                  : (previousCenter + row.centerY) / 2;
                const rowBottom = nextCenter === undefined
                  ? row.centerY + (row.centerY - (previousCenter ?? row.centerY)) / 2
                  : (row.centerY + nextCenter) / 2;
                const scanStart = Math.max(0, rowTop - medianHeight * 0.5);
                const scanEnd = rowBottom + medianHeight * 0.5;
                const step = Math.max(2, medianHeight * 0.25);
                const magnifiedImage = await getMagnifiedImage();
                for (
                  let centerY = scanStart + cropHeight / 2;
                  centerY <= scanEnd;
                  centerY += step
                ) {
                  const top = Math.max(0, Math.round(centerY - cropHeight / 2));
                  const cellResult = await worker.recognize(
                    magnifiedImage.image,
                    {
                      rectangle: {
                        left: Math.round(cropLeft * magnifiedImage.scale),
                        top: Math.round(top * magnifiedImage.scale),
                        width: Math.round((right - cropLeft) * magnifiedImage.scale),
                        height: Math.round(cropHeight * magnifiedImage.scale),
                      },
                      rotateRadians: result.data.rotateRadians ?? 0,
                    },
                    { blocks: true },
                  );
                  const candidate = cellResult.data.text
                    .replace(/\s+/g, '')
                    .trim();
                  if (
                    /^[0-9][0-9.,/-]*$/.test(candidate) &&
                    cellResult.data.confidence > bestConfidence
                  ) {
                    bestCandidate = candidate;
                    bestConfidence = cellResult.data.confidence;
                  }
                }
              }
              if (bestConfidence >= 80) {
                cell = bestCandidate;
                cellConfidence = bestConfidence;
              }
            }
            if (cell && cellConfidence !== undefined && cellConfidence < 70) {
              warnings.push({ rowIndex: dataRowIndex, columnIndex, reason: 'low-confidence' });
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
              warnings.push({ rowIndex: index, columnIndex: 0, reason: 'low-confidence' });
            }
          }
        }
        if (refinedRows.length > 500) {
          throw new Error('The scan can contain no more than 500 data rows per photo.');
        }
        return createPhotoScanResult(makeDataset([headers, ...refinedRows]), warnings);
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
      const headerRowCount = dataStartIndex >= 0 ? dataStartIndex : 1;
      const dataRows = alignedTable.rows.slice(headerRowCount);
      const numericColumns = alignedTable.positions.map((_, columnIndex) =>
        dataRows.filter(({ cells }) => /^[0-9][0-9.,\s/-]*$/.test((cells[columnIndex] ?? '').trim())).length >=
        Math.ceil(dataRows.length * 0.7),
      );
      const refinedLines: OcrLine[] = [];
      const warnings: ScanCellWarning[] = [];

      for (let rowIndex = 0; rowIndex < alignedTable.rows.length; rowIndex += 1) {
        const { line, cells } = alignedTable.rows[rowIndex];
        if (rowIndex < headerRowCount) {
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
          let cellConfidence = sourceConfidence;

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
              cellConfidence = bestResult.confidence;
            }
          }

          if (cell && cellConfidence !== undefined && cellConfidence < 70) {
            warnings.push({
              rowIndex: rowIndex - headerRowCount,
              columnIndex,
              reason: 'low-confidence',
            });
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

      return createPhotoScanResult(buildDatasetFromOcrLines(refinedLines), warnings);
    }

    return createPhotoScanResult(buildDatasetFromOcrLines(lines));
  } finally {
    await worker.terminate();
  }
}
