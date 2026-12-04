import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import Papa from 'papaparse';
import * as XLSX from '@keep-lts/xlsx';
import JSZip from 'jszip';
import { Platform } from 'react-native';
import type { Cell, Dataset } from './analysis';
import type { PhotoAttachment } from './photoImport';

function cellValue(value: unknown): Cell {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string') return value.trim() || null;
  if (typeof value === 'boolean') return String(value);
  return String(value);
}

export function makeDataset(inputRows: unknown[][]): Dataset {
  if (inputRows.length < 2) throw new Error('The selected file needs a header row and at least one data row.');

  const rawHeaders = inputRows[0].map((value, index) => {
    const header = String(value ?? '').trim();
    return header || `Column ${index + 1}`;
  });
  const seen = new Map<string, number>();
  const columns = rawHeaders.map((header) => {
    const count = (seen.get(header) ?? 0) + 1;
    seen.set(header, count);
    return count === 1 ? header : `${header} (${count})`;
  });

  const rows = inputRows.slice(1)
    .map((row) => columns.map((_, index) => cellValue(row[index])))
    .filter((row) => row.some((value) => value !== null));
  if (!rows.length) throw new Error('No data rows were found in the selected file.');

  return { columns, rows };
}

export async function pickDataset(): Promise<{ dataset: Dataset; name: string; size: number | null } | null> {
  const selection = await DocumentPicker.getDocumentAsync({
    type: ['text/csv', 'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
    copyToCacheDirectory: true,
    multiple: false,
  });
  if (selection.canceled) return null;

  const file = selection.assets[0];
  const lowerName = file.name.toLowerCase();
  let inputRows: unknown[][];
  if (lowerName.endsWith('.csv')) {
    const text = file.file
      ? await file.file.text()
      : await FileSystem.readAsStringAsync(file.uri);
    const parsed = Papa.parse<string[]>(text, { skipEmptyLines: 'greedy' });
    if (parsed.errors.length) throw new Error(parsed.errors[0].message);
    inputRows = parsed.data;
  } else if (lowerName.endsWith('.xlsx') || lowerName.endsWith('.xls')) {
    const workbook = file.file
      ? XLSX.read(await file.file.arrayBuffer(), { type: 'array', cellDates: false })
      : XLSX.read(
          await FileSystem.readAsStringAsync(file.uri, { encoding: FileSystem.EncodingType.Base64 }),
          { type: 'base64', cellDates: false },
        );
    const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
    if (!firstSheet) throw new Error('The workbook does not contain a readable sheet.');
    inputRows = XLSX.utils.sheet_to_json<unknown[]>(firstSheet, { header: 1, defval: null, raw: false });
  } else {
    throw new Error('Choose a CSV, XLS, or XLSX file.');
  }

  return {
    dataset: makeDataset(inputRows),
    name: file.name,
    size: typeof file.size === 'number' ? file.size : null,
  };
}

function escapeCsv(value: Cell): string {
  const text = value === null ? '' : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export async function shareCleanedCsv(dataset: Dataset): Promise<void> {
  const csv = [
    dataset.columns.map(escapeCsv).join(','),
    ...dataset.rows.map((row) => row.map(escapeCsv).join(',')),
  ].join('\r\n');
  if (Platform.OS === 'web') {
    if (typeof document === 'undefined' || typeof URL.createObjectURL !== 'function') {
      throw new Error('CSV download is not available in this browser.');
    }
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'cleaned_dataset.csv';
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return;
  }

  const directory = FileSystem.cacheDirectory ?? FileSystem.documentDirectory;
  if (!directory) throw new Error('No writable storage location is available.');
  const fileUri = `${directory}cleaned_dataset.csv`;
  await FileSystem.writeAsStringAsync(fileUri, csv);
  if (!await Sharing.isAvailableAsync()) {
    throw new Error('File sharing is not available on this device.');
  }
  await Sharing.shareAsync(fileUri, {
    mimeType: 'text/csv',
    dialogTitle: 'Share cleaned dataset',
    UTI: 'public.comma-separated-values-text',
  });
}

function downloadBase64(base64: string, fileName: string, mimeType: string): void {
  if (typeof document === 'undefined' || typeof URL.createObjectURL !== 'function' || typeof atob !== 'function') {
    throw new Error('File download is not available in this browser.');
  }
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  const url = URL.createObjectURL(new Blob([bytes], { type: mimeType }));
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function shareBase64File(base64: string, fileName: string, mimeType: string): Promise<void> {
  const directory = FileSystem.cacheDirectory ?? FileSystem.documentDirectory;
  if (!directory) throw new Error('No writable storage location is available.');
  const fileUri = `${directory}${fileName}`;
  await FileSystem.writeAsStringAsync(fileUri, base64, { encoding: FileSystem.EncodingType.Base64 });
  if (!await Sharing.isAvailableAsync()) throw new Error('File sharing is not available on this device.');
  await Sharing.shareAsync(fileUri, { mimeType, dialogTitle: `Share ${fileName}` });
}

function safeFileName(fileName: string): string {
  return fileName.replace(/[^\w.-]/g, '_').replace(/^\.+/, '') || 'scanned_page.jpg';
}

export async function exportExcelWorkbook(
  source: Dataset,
  cleaned: Dataset,
  sourceName: string,
  photos: PhotoAttachment[],
  includePhotos = false,
): Promise<void> {
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(
    workbook,
    XLSX.utils.aoa_to_sheet([source.columns, ...source.rows]),
    'Source data',
  );
  XLSX.utils.book_append_sheet(
    workbook,
    XLSX.utils.aoa_to_sheet([cleaned.columns, ...cleaned.rows]),
    'Cleaned data',
  );
  if (photos.length) {
    XLSX.utils.book_append_sheet(
      workbook,
      XLSX.utils.aoa_to_sheet([
        ['Source photo', 'Photo file', 'First data row', 'Rows transcribed'],
        ...photos.map((photo, index) => [
          photo.fileName,
          includePhotos ? `source_photos/${index + 1}-${safeFileName(photo.fileName)}` : 'See photo ZIP export',
          photo.firstDataRow,
          photo.rowCount,
        ]),
      ]),
      'Photo sources',
    );
  }

  const baseName = safeFileName(sourceName.replace(/\.[^.]+$/, '')) || 'insight_analyst_data';
  const workbookBase64 = XLSX.write(workbook, { bookType: 'xlsx', type: 'base64' });
  if (!photos.length || !includePhotos) {
    const fileName = `${baseName}.xlsx`;
    if (Platform.OS === 'web') downloadBase64(workbookBase64, fileName, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    else await shareBase64File(workbookBase64, fileName, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    return;
  }

  const zip = new JSZip();
  zip.file(`${baseName}.xlsx`, workbookBase64, { base64: true });
  photos.forEach((photo, index) => {
    zip.file(`source_photos/${index + 1}-${safeFileName(photo.fileName)}`, photo.base64, { base64: true });
  });
  if (Platform.OS === 'web') {
    const blob = await zip.generateAsync({ type: 'blob' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${baseName}_with_source_photos.zip`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } else {
    const zipBase64 = await zip.generateAsync({ type: 'base64' });
    await shareBase64File(zipBase64, `${baseName}_with_source_photos.zip`, 'application/zip');
  }
}
