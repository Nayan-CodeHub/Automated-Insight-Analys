import type { Dataset } from './analysis';
import { makeDataset } from './files';
import { createPhotoScanResult, type PhotoScanResult, type ScanCellWarning } from './photoImport';

type OpenAiResponse = {
  choices?: Array<{ message?: { content?: string | null } }>;
  error?: { message?: string };
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isIntegerInRange(value: unknown, minimum: number, maximum: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= minimum && value <= maximum;
}

export async function extractPhotoTableWithOpenAi(
  base64: string,
  mimeType: string,
  apiKey: string,
  model: string,
): Promise<PhotoScanResult> {
  if (!apiKey.trim()) throw new Error('Enter an OpenAI API key before using cloud extraction.');
  if (!model.trim()) throw new Error('Choose an OpenAI model before using cloud extraction.');

  const response = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey.trim()}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model,
      response_format: { type: 'json_object' },
      messages: [
        {
          role: 'system',
          content: 'Extract visible data faithfully. Never guess or complete unreadable values. Preserve empty cells and merged-cell spans. Return JSON only.',
        },
        {
          role: 'user',
          content: [
            {
              type: 'text',
              text: 'Extract this image into one editable table. Preserve detected table boundaries, headers, row order, column order, empty cells, and merged cells. For a general table, preserve every visible cell. For an invoice, include invoice-level fields and line items as columns, repeating invoice-level values for each line item; if there are no line items, return one row of invoice fields. Use null for unreadable or absent cells; never fill a merged cell by copying its neighboring value. Return exactly {"columns":["..."],"rows":[["...",null]],"uncertainCells":[{"row":0,"column":1,"reason":"low-confidence"}],"mergedCells":[{"row":0,"column":0,"rowSpan":1,"columnSpan":2}]}. Coordinates are zero-based in data rows. Include only cells whose text is uncertain, and only merged spans you can actually identify. Do not add explanations or infer values.',
            },
            {
              type: 'image_url',
              image_url: { url: `data:${mimeType};base64,${base64}`, detail: 'high' },
            },
          ],
        },
      ],
      temperature: 0,
      max_completion_tokens: 8000,
    }),
  });

  let result: OpenAiResponse;
  try {
    result = await response.json() as OpenAiResponse;
  } catch {
    throw new Error(`OpenAI returned an unreadable response (HTTP ${response.status}).`);
  }
  if (!response.ok) {
    throw new Error(result.error?.message ?? `OpenAI returned HTTP ${response.status}.`);
  }

  const content = result.choices?.[0]?.message?.content?.trim();
  if (!content) throw new Error('OpenAI returned no extracted table.');

  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    throw new Error('OpenAI did not return valid table JSON. Try the local scan or another photo.');
  }
  if (!isRecord(parsed) || !Array.isArray(parsed.columns) || !Array.isArray(parsed.rows)) {
    throw new Error('OpenAI returned an invalid table structure.');
  }

  const columns = parsed.columns;
  const rows = parsed.rows;
  if (
    columns.length === 0 ||
    columns.length > 40 ||
    !columns.every((column) => typeof column === 'string' && column.trim()) ||
    rows.length === 0 ||
    rows.length > 500
  ) {
    throw new Error('The extracted table must have 1 to 40 named columns and 1 to 500 data rows.');
  }
  if (!rows.every((row) =>
    Array.isArray(row) &&
    row.length === columns.length &&
    row.every((cell) =>
      cell === null || typeof cell === 'string' || typeof cell === 'number' || typeof cell === 'boolean',
    ),
  )) {
    throw new Error('OpenAI returned rows that do not match the extracted columns.');
  }

  const warnings: ScanCellWarning[] = [];
  const uncertainCells = parsed.uncertainCells;
  const mergedCells = parsed.mergedCells;
  if (!Array.isArray(uncertainCells) || !Array.isArray(mergedCells)) {
    throw new Error('OpenAI omitted or returned invalid cell review markers.');
  }
  for (const cell of uncertainCells) {
    if (
      !isRecord(cell) ||
      !isIntegerInRange(cell.row, 0, rows.length - 1) ||
      !isIntegerInRange(cell.column, 0, columns.length - 1) ||
      cell.reason !== 'low-confidence'
    ) {
      throw new Error('OpenAI returned an invalid uncertain-cell marker.');
    }
    warnings.push({
      rowIndex: cell.row,
      columnIndex: cell.column,
      reason: 'low-confidence',
    });
  }
  for (const span of mergedCells) {
    if (
      !isRecord(span) ||
      !isIntegerInRange(span.row, 0, rows.length - 1) ||
      !isIntegerInRange(span.column, 0, columns.length - 1) ||
      !isIntegerInRange(span.rowSpan, 1, rows.length) ||
      !isIntegerInRange(span.columnSpan, 1, columns.length) ||
      span.row + span.rowSpan > rows.length ||
      span.column + span.columnSpan > columns.length ||
      (span.rowSpan === 1 && span.columnSpan === 1)
    ) {
      throw new Error('OpenAI returned an invalid merged-cell marker.');
    }
    for (let rowOffset = 0; rowOffset < span.rowSpan; rowOffset += 1) {
      for (let columnOffset = 0; columnOffset < span.columnSpan; columnOffset += 1) {
        warnings.push({
          rowIndex: span.row + rowOffset,
          columnIndex: span.column + columnOffset,
          reason: 'merged-cell',
        });
      }
    }
  }
  const dataset: Dataset = makeDataset([columns, ...rows]);
  return createPhotoScanResult(dataset, warnings);
}
