import type { Cell, Dataset } from './analysis';
import { makeDataset } from './files';

export type PhotoAttachment = {
  fileName: string;
  mimeType: string;
  base64: string;
  firstDataRow: number;
  rowCount: number;
};

export type OcrWord = {
  text: string;
  bbox: { x0: number; x1: number; y0: number; y1: number };
};

export type OcrLine = {
  text: string;
  words?: OcrWord[];
};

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
  const columnGap = medianHeight * 1.8;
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
      cell = cell ? `${cell} ${word.text}` : word.text;
    }
    previous = word;
  }
  if (cell) cells.push(cell.trim());
  return cells;
}

export function buildDatasetFromOcrLines(lines: OcrLine[]): Dataset {
  const recognizedRows = lines
    .map((line) => ({ line, cells: cellsFromLine(line) }))
    .filter(({ line }) =>
      /[a-z0-9]/i.test(line.text) || line.words?.some((word) => /[a-z0-9]/i.test(word.text)),
    )
    .filter(({ cells }) => cells.some((cell) => cell.length > 0));
  if (!recognizedRows.length) {
    throw new Error('No readable text was found. Try a clearer, closer photo with better lighting.');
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
    .filter(({ cells }) => cells.length > 1)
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
