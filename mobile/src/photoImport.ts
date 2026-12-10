import type { Cell, Dataset } from './analysis';
import { makeDataset } from './files';

export type PhotoAttachment = {
  fileName: string;
  mimeType: string;
  base64: string;
  firstDataRow: number;
  rowCount: number;
};

export type ScanCellWarning = {
  rowIndex: number;
  columnIndex: number;
  reason: 'empty' | 'low-confidence' | 'merged-cell';
};

export type PhotoScanResult = {
  dataset: Dataset;
  warnings: ScanCellWarning[];
};

export function createPhotoScanResult(
  dataset: Dataset,
  warnings: ScanCellWarning[] = [],
): PhotoScanResult {
  const warningByCell = new Map<string, ScanCellWarning>();
  for (const warning of warnings) {
    warningByCell.set(`${warning.rowIndex}:${warning.columnIndex}:${warning.reason}`, warning);
  }
  dataset.rows.forEach((row, rowIndex) => {
    row.forEach((cell, columnIndex) => {
      if (cell === null || cell === '') {
        warningByCell.set(`${rowIndex}:${columnIndex}:empty`, {
          rowIndex,
          columnIndex,
          reason: 'empty',
        });
      }
    });
  });
  return { dataset, warnings: [...warningByCell.values()] };
}

export type OcrWord = {
  text: string;
  bbox: { x0: number; x1: number; y0: number; y1: number };
  confidence?: number;
};

export type OcrLine = {
  text: string;
  words?: OcrWord[];
};

export type OcrBlock = {
  text: string;
  bbox: OcrWord['bbox'];
  confidence?: number;
};

export function groupOcrBlocksIntoLines(blocks: OcrBlock[]): OcrLine[] {
  const positionedWords = blocks.flatMap(({ text, bbox, confidence }) => {
    const segments = text.split(/\r?\n/).map((segment) => segment.trim()).filter(Boolean);
    if (!segments.length) return [];
    const lineHeight = (bbox.y1 - bbox.y0) / segments.length;
    return segments.map((segment, index) => {
      const y0 = bbox.y0 + index * lineHeight;
      return {
        text: segment,
        bbox: { ...bbox, y0, y1: y0 + lineHeight },
        confidence,
      };
    });
  }).sort((left, right) =>
    (left.bbox.y0 + left.bbox.y1) / 2 - (right.bbox.y0 + right.bbox.y1) / 2,
  );
  const rows: Array<{ words: OcrWord[]; centerY: number; height: number }> = [];

  for (const word of positionedWords) {
    const centerY = (word.bbox.y0 + word.bbox.y1) / 2;
    const wordHeight = word.bbox.y1 - word.bbox.y0;
    const currentRow = rows[rows.length - 1];

    if (currentRow && Math.abs(centerY - currentRow.centerY) <= Math.max(currentRow.height, wordHeight) * 0.55) {
      const count = currentRow.words.length;
      currentRow.centerY = (currentRow.centerY * count + centerY) / (count + 1);
      currentRow.height = (currentRow.height * count + wordHeight) / (count + 1);
      currentRow.words.push(word);
    } else {
      rows.push({ words: [word], centerY, height: wordHeight });
    }
  }

  return rows.map(({ words }) => {
    const sortedWords = words.sort((left, right) => left.bbox.x0 - right.bbox.x0);
    return { text: sortedWords.map((word) => word.text).join(' '), words: sortedWords };
  });
}

function groupPositionedLines(lines: OcrLine[]): OcrLine[] {
  const words = lines.flatMap((line) => line.words ?? []);
  return words.length
    ? groupOcrBlocksIntoLines(words.map(({ text, bbox, confidence }) => ({ text, bbox, confidence })))
    : lines;
}

function findColumnStarts(lines: OcrLine[]): { positions: number[]; tolerance: number } | null {
  if (lines.length < 5) return null;
  const words = lines.flatMap((line) => line.words ?? []);
  if (!words.length) return null;

  const heights = words.map((word) => Math.max(1, word.bbox.y1 - word.bbox.y0)).sort((a, b) => a - b);
  const tolerance = heights[Math.floor(heights.length / 2)] * 0.55;
  const clusters: Array<{ x: number; lineIndices: Set<number>; count: number }> = [];
  lines.forEach((line, lineIndex) => {
    for (const word of line.words ?? []) {
      const cluster = clusters.find((candidate) => Math.abs(candidate.x - word.bbox.x0) <= tolerance);
      if (cluster) {
        cluster.x = (cluster.x * cluster.count + word.bbox.x0) / (cluster.count + 1);
        cluster.count += 1;
        cluster.lineIndices.add(lineIndex);
      } else {
        clusters.push({ x: word.bbox.x0, lineIndices: new Set([lineIndex]), count: 1 });
      }
    }
  });

  const maxLineCount = Math.max(...clusters.map((cluster) => cluster.lineIndices.size));
  const minimumLineCount = Math.max(3, Math.ceil(maxLineCount * 0.7));
  const positions = clusters
    .filter((cluster) => cluster.lineIndices.size >= minimumLineCount)
    .map((cluster) => cluster.x)
    .sort((left, right) => left - right);
  return positions.length >= 2 ? { positions, tolerance } : null;
}

function findPipeBoundaries(lines: OcrLine[]): number[] | null {
  const pipeLines = lines
    .map((line, index) => ({
      index,
      words: (line.words ?? []).filter((word) => /^\|+$/.test(word.text)),
    }))
    .filter(({ words }) => words.length > 0);
  if (pipeLines.length < 2) return null;

  const words = pipeLines.flatMap(({ words }) => words);
  const heights = words.map((word) => Math.max(1, word.bbox.y1 - word.bbox.y0)).sort((a, b) => a - b);
  const tolerance = heights[Math.floor(heights.length / 2)] * 0.8;
  const clusters: Array<{ x: number; lineIndices: Set<number>; count: number }> = [];
  for (const { index, words: lineWords } of pipeLines) {
    for (const word of lineWords) {
      const x = (word.bbox.x0 + word.bbox.x1) / 2;
      const cluster = clusters.find((candidate) => Math.abs(candidate.x - x) <= tolerance);
      if (cluster) {
        cluster.x = (cluster.x * cluster.count + x) / (cluster.count + 1);
        cluster.count += 1;
        cluster.lineIndices.add(index);
      } else {
        clusters.push({ x, lineIndices: new Set([index]), count: 1 });
      }
    }
  }

  const minimumLineCount = Math.max(2, Math.ceil(pipeLines.length * 0.2));
  const boundaries = clusters
    .filter((cluster) => cluster.lineIndices.size >= minimumLineCount)
    .map((cluster) => cluster.x)
    .sort((left, right) => left - right);
  return boundaries.length ? boundaries : null;
}

function appendCellWord(cell: string, word: string): string {
  if (!cell) return word;
  const joinsNumber = /\d[.,_-]$/.test(cell) && /^\d/.test(word);
  return `${cell}${joinsNumber ? '' : ' '}${word}`;
}

function cellsFromPipeLayout(line: OcrLine, boundaries: number[]): string[] {
  const cells = Array.from({ length: boundaries.length + 1 }, () => '');
  for (const word of line.words ?? []) {
    const text = word.text.replace(/\|/g, '').trim();
    if (!text) continue;

    const centerX = (word.bbox.x0 + word.bbox.x1) / 2;
    const columnIndex = boundaries.filter((boundary) => centerX > boundary).length;
    cells[columnIndex] = appendCellWord(cells[columnIndex], text);
  }
  return cells.map((cell) => cell.trim());
}

function isMeaningfulTableRow(line: OcrLine, cells: string[]): boolean {
  const meaningfulCells = cells.filter((cell) => /[a-z0-9]{2}/i.test(cell));
  if (line.words?.some((word) => /^\|+$/.test(word.text))) return meaningfulCells.length > 0;
  const hasMultiDigitValue = line.words?.some((word) => /\d{2,}/.test(word.text)) ?? false;
  return hasMultiDigitValue && meaningfulCells.length >= Math.max(2, Math.ceil(cells.length * 0.6));
}

export type OcrPipeTable = {
  boundaries: number[];
  rows: Array<{ line: OcrLine; cells: string[] }>;
};

export type OcrAlignedTable = {
  positions: number[];
  tolerance: number;
  rows: Array<{ line: OcrLine; cells: string[] }>;
};

export function findOcrAlignedTable(lines: OcrLine[]): OcrAlignedTable | null {
  const positionedLines = groupPositionedLines(lines);
  const layout = findColumnStarts(positionedLines);
  if (!layout) return null;

  const rows = positionedLines
    .map((line) => ({
      line,
      cells: cellsFromAlignedLine(line, layout.positions, layout.tolerance),
    }))
    .filter(({ line }) =>
      /[a-z0-9]/i.test(line.text) || line.words?.some((word) => /[a-z0-9]/i.test(word.text)),
    )
    .filter(({ cells }) => cells.some((cell) => cell.length > 0));
  return { ...layout, rows };
}

export function findOcrPipeTable(lines: OcrLine[]): OcrPipeTable | null {
  const positionedLines = groupPositionedLines(lines);
  const boundaries = findPipeBoundaries(positionedLines);
  if (!boundaries) return null;

  const pipeLineIndices = positionedLines
    .map((line, index) => ({ index, hasPipe: line.words?.some((word) => /^\|+$/.test(word.text)) ?? false }))
    .filter(({ hasPipe }) => hasPipe)
    .map(({ index }) => index);
  const firstPipeLine = pipeLineIndices[0];
  const lastPipeLine = pipeLineIndices[pipeLineIndices.length - 1];
  const rows = positionedLines
    .slice(firstPipeLine, lastPipeLine + 1)
    .map((line) => ({ line, cells: cellsFromPipeLayout(line, boundaries) }))
    .filter(({ line, cells }) => isMeaningfulTableRow(line, cells));
  return rows.length >= 2 ? { boundaries, rows } : null;
}

function cellsFromAlignedLine(
  line: OcrLine,
  columnStarts: number[],
  tolerance: number,
): string[] {
  const cells = columnStarts.map(() => '');
  const words = line.words?.slice().sort((left, right) => left.bbox.x0 - right.bbox.x0) ?? [];
  for (const word of words) {
    let columnIndex = 0;
    for (let index = 1; index < columnStarts.length; index += 1) {
      if (word.bbox.x0 >= columnStarts[index] - tolerance) columnIndex = index;
      else break;
    }
    cells[columnIndex] = appendCellWord(cells[columnIndex], word.text);
  }
  return cells.map((cell) => cell.trim());
}

function splitCells(text: string): string[] {
  const trimmed = text.trim().replace(/^\|/, '').replace(/\|$/, '').trim();
  if (!trimmed) return [];
  if (trimmed.includes('|')) return trimmed.split('|').map((cell) => cell.trim());
  if (trimmed.includes('\t')) return trimmed.split('\t').map((cell) => cell.trim());
  return trimmed.split(/\s{2,}/).map((cell) => cell.trim());
}

function cellsFromLine(line: OcrLine): string[] {
  const words = line.words?.filter((word) => word.text.trim()).slice()
    .sort((left, right) => left.bbox.x0 - right.bbox.x0);
  if (!words?.length) return splitCells(line.text);

  const heights = words.map((word) => Math.max(1, word.bbox.y1 - word.bbox.y0)).sort((a, b) => a - b);
  const medianHeight = heights[Math.floor(heights.length / 2)];
  const columnGap = medianHeight * 1.1;
  const cells: string[] = [];
  let cell = '';
  let previous: OcrWord | undefined;

  for (const word of words) {
    if (/^\|+$/.test(word.text)) {
      if (cell) cells.push(cell.trim());
      cell = '';
      previous = undefined;
      continue;
    }

    if (cell && previous && word.bbox.x0 - previous.bbox.x1 > columnGap) {
      cells.push(cell.trim());
      cell = word.text;
    } else {
      cell = appendCellWord(cell, word.text);
    }
    previous = word;
  }
  if (cell) cells.push(cell.trim());
  return cells;
}

export function buildDatasetFromOcrLines(lines: OcrLine[]): Dataset {
  const positionedLines = groupPositionedLines(lines);
  const pipeTable = findOcrPipeTable(positionedLines);
  if (pipeTable) {
    const columnCount = pipeTable.boundaries.length + 1;
    if (columnCount > 40) throw new Error('The scan can contain no more than 40 columns per photo.');
    const headers = pipeTable.rows[0].cells.map((cell, index) => cell || `Column ${index + 1}`);
    const dataRows = pipeTable.rows.slice(1).map(({ cells }) =>
      headers.map((_, index) => cells[index] || null),
    );
    if (dataRows.length > 500) throw new Error('The scan can contain no more than 500 data rows per photo.');
    return makeDataset([headers, ...dataRows]);
  }

  const alignedTable = findOcrAlignedTable(positionedLines);
  const recognizedRows = alignedTable?.rows ?? positionedLines
    .map((line) => ({ line, cells: cellsFromLine(line) }))
    .filter(({ line }) =>
      /[a-z0-9]/i.test(line.text) || line.words?.some((word) => /[a-z0-9]/i.test(word.text)),
    )
    .filter(({ cells }) => cells.some((cell) => cell.length > 0));
  if (!recognizedRows.length) {
    throw new Error('No readable text was found. Try a clearer, closer photo with better lighting.');
  }

  if (alignedTable) {
    const dataStartIndex = recognizedRows.findIndex((_, index) =>
      recognizedRows.slice(index, index + 3).length === 3 &&
      recognizedRows.slice(index, index + 3).every(({ cells }) => /^\d{4,6}$/.test(cells[0] ?? '')),
    );
    if (dataStartIndex >= 0) {
      const headerRows = recognizedRows.slice(Math.max(0, dataStartIndex - 2), dataStartIndex);
      const headers = alignedTable.positions.map((_, columnIndex) => {
        const labels = [...new Set(headerRows
          .map(({ cells }) => cells[columnIndex])
          .filter((cell): cell is string => Boolean(cell)))];
        return labels.join(' ') || `Column ${columnIndex + 1}`;
      });
      const dataRows = recognizedRows.slice(dataStartIndex)
        .map(({ cells }) => headers.map((_, index) => cells[index] || null));
      if (dataRows.length > 500) throw new Error('The scan can contain no more than 500 data rows per photo.');
      return makeDataset([headers, ...dataRows]);
    }
  }

  if (recognizedRows.length >= 3 && recognizedRows.every(({ cells }) => cells.length === 1)) {
    const tokenRows = recognizedRows.map(({ line }) => line.text.trim().split(/\s+/).filter(Boolean));
    const tokenCount = tokenRows[0].length;
    if (tokenCount >= 4 && tokenRows.every((cells) => cells.length === tokenCount)) {
      recognizedRows.forEach((row, index) => {
        row.cells = tokenRows[index];
      });
    }
  }

  const columnCount = Math.max(...recognizedRows.map(({ cells }) => cells.length));
  if (columnCount > 40) throw new Error('The scan can contain no more than 40 columns per photo.');

  if (columnCount === 1) {
    if (recognizedRows.length > 501) throw new Error('The scan can contain no more than 500 data rows per photo.');
    return makeDataset([['Transcribed text'], ...recognizedRows.map(({ cells }) => [cells[0]])]);
  }

  const headerIndex = recognizedRows.findIndex(({ cells }) => cells.length === columnCount);
  const headers = recognizedRows[headerIndex].cells.map((cell, index) => cell || `Column ${index + 1}`);
  const dataRows = recognizedRows.slice(headerIndex + 1)
    .map(({ cells }) => headers.map((_, index) => cells[index] ?? null));
  if (dataRows.length > 500) throw new Error('The scan can contain no more than 500 data rows per photo.');
  return makeDataset([headers, ...dataRows]);
}

export function mergeDatasets(existing: Dataset, incoming: Dataset): Dataset {
  const columns = [...existing.columns, ...incoming.columns.filter((column) => !existing.columns.includes(column))];
  const toMergedRow = (dataset: Dataset, row: Cell[]) =>
    columns.map((column) => {
      const sourceIndex = dataset.columns.indexOf(column);
      return sourceIndex < 0 ? null : row[sourceIndex];
    });
  return {
    columns,
    rows: [
      ...existing.rows.map((row) => toMergedRow(existing, row)),
      ...incoming.rows.map((row) => toMergedRow(incoming, row)),
    ],
  };
}
