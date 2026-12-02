export type Cell = string | number | null;
export type Dataset = { columns: string[]; rows: Cell[][] };
export type ColumnType = 'numeric' | 'categorical' | 'date';
export type FillOption = 'median' | 'mean' | 'unchanged';
export type ChartSpec = {
  kind: 'line' | 'bar' | 'scatter' | 'hist' | 'box' | 'heatmap';
  title: string;
  x?: number;
  y?: number;
  columns?: number[];
};

export type CleaningOptions = {
  removeDuplicates: boolean;
  numericFill: FillOption;
  categoricalFill: 'mode' | 'unknown';
  dateFill: 'median' | 'unchanged';
};

export type Analysis = {
  types: ColumnType[];
  cleaned: Dataset;
  cleaningLog: string[];
  profile: Array<{
    column: string;
    type: ColumnType;
    unique: number;
    missing: number;
    example: string;
  }>;
  insights: string[];
  correlations: Array<{ first: string; second: string; value: number }>;
  outliers: Array<{ column: string; count: number; percentage: number }>;
  clusters: {
    available: boolean;
    count: number;
    sizes: number[];
    columns: string[];
    summary: number[][];
    reason?: string;
  };
  charts: ChartSpec[];
  missingBefore: number;
  missingAfter: number;
  duplicatesBefore: number;
  duplicatesAfter: number;
};

export const DEFAULT_CLEANING_OPTIONS: CleaningOptions = {
  removeDuplicates: true,
  numericFill: 'median',
  categoricalFill: 'mode',
  dateFill: 'median',
};

export function parseNumeric(value: Cell): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string' || !value.trim()) return null;
  const parsed = Number(value.trim().replace(/[$€£₹]/g, '').replace(/,/g, '').replace(/%/g, ''));
  return Number.isFinite(parsed) ? parsed : null;
}

function parseDate(value: Cell): Date | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  const timestamp = Date.parse(value);
  return Number.isNaN(timestamp) ? null : new Date(timestamp);
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function quantile(values: number[], probability: number): number {
  const position = (values.length - 1) * probability;
  const lower = Math.floor(position);
  const fraction = position - lower;
  return values[lower] + (values[Math.min(lower + 1, values.length - 1)] - values[lower]) * fraction;
}

function missingCount(dataset: Dataset): number {
  return dataset.rows.reduce((total, row) => total + row.filter((cell) => cell === null).length, 0);
}

function duplicateCount(dataset: Dataset): number {
  const seen = new Set<string>();
  let duplicates = 0;
  for (const row of dataset.rows) {
    const key = JSON.stringify(row);
    if (seen.has(key)) duplicates += 1;
    seen.add(key);
  }
  return duplicates;
}

export function detectColumnTypes(dataset: Dataset): ColumnType[] {
  return dataset.columns.map((_, columnIndex) => {
    const values = dataset.rows.map((row) => row[columnIndex]).filter((value) => value !== null);
    if (values.length === 0) return 'categorical';

    const numericRatio = values.filter((value) => parseNumeric(value) !== null).length / values.length;
    if (numericRatio >= 0.8) return 'numeric';

    const dateRatio = values.filter((value) => parseDate(value) !== null).length / values.length;
    return dateRatio >= 0.8 ? 'date' : 'categorical';
  });
}

export function cleanDataset(
  dataset: Dataset,
  types: ColumnType[],
  options: CleaningOptions,
): { dataset: Dataset; log: string[] } {
  let rows = dataset.rows.map((row) => [...row]);
  const log: string[] = [];

  if (options.removeDuplicates) {
    const seen = new Set<string>();
    rows = rows.filter((row) => {
      const key = JSON.stringify(row);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    const removed = dataset.rows.length - rows.length;
    if (removed > 0) log.push(`Removed ${removed.toLocaleString()} duplicate row(s).`);
  } else {
    log.push('Duplicate rows were preserved.');
  }

  for (let columnIndex = 0; columnIndex < dataset.columns.length; columnIndex += 1) {
    const column = dataset.columns[columnIndex];
    const kind = types[columnIndex];
    const values = rows.map((row) => row[columnIndex]);
    if (kind === 'numeric') {
      const parsed = values.map(parseNumeric);
      const missing = parsed.filter((value) => value === null).length;
      const available = parsed.filter((value): value is number => value !== null);
      const fillValue = options.numericFill === 'mean'
        ? available.reduce((sum, value) => sum + value, 0) / (available.length || 1)
        : median(available);
      rows.forEach((row, rowIndex) => {
        row[columnIndex] = parsed[rowIndex] ?? (
          options.numericFill !== 'unchanged' && available.length ? fillValue : null
        );
      });
      if (missing > 0) {
        if (options.numericFill !== 'unchanged' && available.length) {
          log.push(`${column}: filled ${missing} missing value(s) with ${options.numericFill}.`);
        } else {
          log.push(`${column}: left ${missing} missing numeric value(s) unchanged.`);
        }
      }
    } else if (kind === 'date') {
      const dates = values.map(parseDate);
      const missing = dates.filter((value) => value === null).length;
      const timestamps = dates.flatMap((date) => date ? [date.getTime()] : []);
      const fillDate = timestamps.length ? new Date(median(timestamps)).toISOString().slice(0, 10) : null;
      rows.forEach((row, rowIndex) => {
        const date = dates[rowIndex];
        row[columnIndex] = date
          ? date.toISOString().slice(0, 10)
          : options.dateFill === 'median' && fillDate ? fillDate : null;
      });
      if (missing > 0) {
        log.push(options.dateFill === 'median' && fillDate
          ? `${column}: parsed dates and filled ${missing} missing value(s) with the median date.`
          : `${column}: left ${missing} missing date value(s) unchanged.`);
      }
    } else {
      const normalized = values.map((value) => typeof value === 'string' ? value.trim() : value);
      const missing = normalized.filter((value) => value === null).length;
      const counts = new Map<string, number>();
      normalized.forEach((value) => {
        if (value !== null) counts.set(String(value), (counts.get(String(value)) ?? 0) + 1);
      });
      const mode = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'Unknown';
      rows.forEach((row, rowIndex) => {
        const value = normalized[rowIndex];
        row[columnIndex] = value ?? (options.categoricalFill === 'mode' ? mode : 'Unknown');
      });
      if (missing > 0) {
        log.push(options.categoricalFill === 'mode'
          ? `${column}: filled ${missing} missing value(s) with the most common value.`
          : `${column}: filled ${missing} missing value(s) with "Unknown".`);
      }
    }
  }

  return { dataset: { columns: dataset.columns, rows }, log };
}

function numericColumn(dataset: Dataset, index: number): number[] {
  return dataset.rows.map((row) => parseNumeric(row[index])).filter((value): value is number => value !== null);
}

function pearson(first: number[], second: number[]): number | null {
  const length = Math.min(first.length, second.length);
  if (length < 2) return null;
  const firstMean = first.slice(0, length).reduce((sum, value) => sum + value, 0) / length;
  const secondMean = second.slice(0, length).reduce((sum, value) => sum + value, 0) / length;
  let numerator = 0;
  let firstSquare = 0;
  let secondSquare = 0;
  for (let index = 0; index < length; index += 1) {
    const firstDiff = first[index] - firstMean;
    const secondDiff = second[index] - secondMean;
    numerator += firstDiff * secondDiff;
    firstSquare += firstDiff ** 2;
    secondSquare += secondDiff ** 2;
  }
  const denominator = Math.sqrt(firstSquare * secondSquare);
  return denominator ? numerator / denominator : null;
}

function findClusters(dataset: Dataset, numericIndices: number[]): Analysis['clusters'] {
  const rows = dataset.rows
    .map((row) => numericIndices.map((index) => parseNumeric(row[index])))
    .filter((row): row is number[] => row.every((value): value is number => value !== null));
  if (numericIndices.length < 2 || rows.length < 10) {
    return {
      available: false,
      count: 0,
      sizes: [],
      columns: [],
      summary: [],
      reason: 'Clustering needs at least 10 complete rows and 2 numeric columns.',
    };
  }

  const selected = numericIndices.slice(0, 8);
  const selectedRows = dataset.rows
    .map((row) => selected.map((index) => parseNumeric(row[index])))
    .filter((row): row is number[] => row.every((value): value is number => value !== null));
  const means = selected.map((_, index) =>
    selectedRows.reduce((sum, row) => sum + row[index], 0) / selectedRows.length,
  );
  const scales = selected.map((_, index) => {
    const variance = selectedRows.reduce((sum, row) => sum + (row[index] - means[index]) ** 2, 0) / selectedRows.length;
    return Math.sqrt(variance) || 1;
  });
  const points = selectedRows.map((row) => row.map((value, index) => (value - means[index]) / scales[index]));
  const count = Math.min(4, Math.max(2, Math.floor(Math.sqrt(points.length / 2))));
  let centroids = Array.from({ length: count }, (_, cluster) => [...points[Math.floor(cluster * points.length / count)]]);
  let labels = points.map(() => 0);

  for (let iteration = 0; iteration < 20; iteration += 1) {
    labels = points.map((point) => {
      let closest = 0;
      let closestDistance = Number.POSITIVE_INFINITY;
      centroids.forEach((centroid, cluster) => {
        const distance = point.reduce((sum, value, index) => sum + (value - centroid[index]) ** 2, 0);
        if (distance < closestDistance) {
          closest = cluster;
          closestDistance = distance;
        }
      });
      return closest;
    });
    centroids = centroids.map((centroid, cluster) => {
      const members = points.filter((_, index) => labels[index] === cluster);
      return members.length
        ? centroid.map((_, index) => members.reduce((sum, row) => sum + row[index], 0) / members.length)
        : centroid;
    });
  }

  const sizes = Array.from({ length: count }, (_, cluster) => labels.filter((label) => label === cluster).length);
  const summary = Array.from({ length: count }, (_, cluster) => selected.map((_, column) => {
    const members = selectedRows.filter((_, index) => labels[index] === cluster);
    return members.length
      ? members.reduce((sum, row) => sum + row[column], 0) / members.length
      : 0;
  }));
  return {
    available: true,
    count,
    sizes,
    columns: selected.map((index) => dataset.columns[index]),
    summary,
  };
}

function buildChartSpecs(dataset: Dataset, types: ColumnType[]): ChartSpec[] {
  const numeric = types.flatMap((type, index) => type === 'numeric' ? [index] : []);
  const categorical = types.flatMap((type, index) => type === 'categorical' ? [index] : []);
  const dates = types.flatMap((type, index) => type === 'date' ? [index] : []);
  const specs: ChartSpec[] = [];

  if (dates.length && numeric.length) {
    specs.push({
      kind: 'line',
      x: dates[0],
      y: numeric[0],
      title: `${dataset.columns[numeric[0]]} over ${dataset.columns[dates[0]]}`,
    });
  }
  for (const category of categorical.slice(0, 3)) {
    if (numeric.length) {
      specs.push({
        kind: 'bar',
        x: category,
        y: numeric[0],
        title: `${dataset.columns[numeric[0]]} by ${dataset.columns[category]}`,
      });
    }
  }
  if (numeric.length >= 2) {
    specs.push({
      kind: 'scatter',
      x: numeric[0],
      y: numeric[1],
      title: `${dataset.columns[numeric[1]]} vs ${dataset.columns[numeric[0]]}`,
    });
  }
  if (numeric.length) {
    specs.push({ kind: 'hist', x: numeric[0], title: `Distribution of ${dataset.columns[numeric[0]]}` });
    specs.push({ kind: 'box', x: numeric[0], title: `Outlier view: ${dataset.columns[numeric[0]]}` });
  }
  if (numeric.length >= 3) {
    specs.push({ kind: 'heatmap', columns: numeric.slice(0, 10), title: 'Numeric correlation heatmap' });
  }
  return specs.slice(0, 8);
}

export function analyzeDataset(
  dataset: Dataset,
  options: CleaningOptions,
  detectedTypes: ColumnType[] = detectColumnTypes(dataset),
): Analysis {
  const types = detectedTypes;
  const { dataset: cleaned, log: cleaningLog } = cleanDataset(dataset, types, options);
  const numericIndices = types.flatMap((type, index) => type === 'numeric' ? [index] : []);
  const categoricalIndices = types.flatMap((type, index) => type === 'categorical' ? [index] : []);
  const dateIndices = types.flatMap((type, index) => type === 'date' ? [index] : []);

  const profile = cleaned.columns.map((column, index) => {
    const values = cleaned.rows.map((row) => row[index]).filter((value) => value !== null);
    return {
      column,
      type: types[index],
      unique: new Set(values.map(String)).size,
      missing: cleaned.rows.length - values.length,
      example: values.length ? String(values[0]).slice(0, 60) : '',
    };
  });

  const correlations: Analysis['correlations'] = [];
  for (let first = 0; first < numericIndices.length; first += 1) {
    for (let second = first + 1; second < numericIndices.length; second += 1) {
      const firstIndex = numericIndices[first];
      const secondIndex = numericIndices[second];
      const pairs = cleaned.rows.flatMap((row) => {
        const left = parseNumeric(row[firstIndex]);
        const right = parseNumeric(row[secondIndex]);
        return left === null || right === null ? [] : [[left, right] as const];
      });
      const left = pairs.map(([value]) => value);
      const right = pairs.map(([, value]) => value);
      const value = pearson(left, right);
      if (value !== null) correlations.push({
        first: cleaned.columns[firstIndex],
        second: cleaned.columns[secondIndex],
        value: Number(value.toFixed(3)),
      });
    }
  }
  correlations.sort((a, b) => Math.abs(b.value) - Math.abs(a.value));

  const outliers = numericIndices.flatMap((index) => {
    const values = numericColumn(cleaned, index).sort((a, b) => a - b);
    if (values.length < 5 || new Set(values).size < 3) return [];
    const q1 = quantile(values, 0.25);
    const q3 = quantile(values, 0.75);
    const spread = q3 - q1;
    if (!spread) return [];
    const count = values.filter((value) => value < q1 - 1.5 * spread || value > q3 + 1.5 * spread).length;
    return [{ column: cleaned.columns[index], count, percentage: Number((count / values.length * 100).toFixed(1)) }];
  }).sort((a, b) => b.count - a.count);

  const clusters = findClusters(cleaned, numericIndices);
  const insights: string[] = [];
  if (dateIndices.length) {
    insights.push(`"${cleaned.columns[dateIndices[0]]}" was detected as a date column for time-based analysis.`);
  }
  if (numericIndices.length) {
    const index = numericIndices[0];
    const values = numericColumn(cleaned, index);
    if (values.length) {
      const minimum = values.reduce((current, value) => Math.min(current, value), Number.POSITIVE_INFINITY);
      const maximum = values.reduce((current, value) => Math.max(current, value), Number.NEGATIVE_INFINITY);
      insights.push(`"${cleaned.columns[index]}" ranges from ${minimum.toLocaleString()} to ${maximum.toLocaleString()}, averaging ${(values.reduce((sum, value) => sum + value, 0) / values.length).toLocaleString(undefined, { maximumFractionDigits: 2 })}.`);
    }
  }
  if (correlations.length) {
    const strongest = correlations[0];
    insights.push(`Strongest numeric relationship: ${strongest.first} vs ${strongest.second} (correlation ${strongest.value.toFixed(2)}).`);
  }
  if (categoricalIndices.length && numericIndices.length) {
    const categoryIndex = categoricalIndices[0];
    const numericIndex = numericIndices[0];
    const groups = new Map<string, { sum: number; count: number }>();
    cleaned.rows.forEach((row) => {
      const value = parseNumeric(row[numericIndex]);
      if (value === null) return;
      const key = String(row[categoryIndex] ?? 'Unknown');
      const current = groups.get(key) ?? { sum: 0, count: 0 };
      groups.set(key, { sum: current.sum + value, count: current.count + 1 });
    });
    const top = [...groups.entries()].sort((a, b) => b[1].sum / b[1].count - a[1].sum / a[1].count)[0];
    if (top) insights.push(`Highest average ${cleaned.columns[numericIndex]} is in "${top[0]}".`);
  }
  if (outliers.length) {
    const top = outliers[0];
    insights.push(`${top.column} has ${top.count} IQR outlier(s) (${top.percentage}% of usable values).`);
  }
  if (clusters.available) {
    insights.push(`K-means found ${clusters.count} groups across the numeric data.`);
  }

  return {
    types,
    cleaned,
    cleaningLog,
    profile,
    insights,
    correlations,
    outliers,
    clusters,
    charts: buildChartSpecs(cleaned, types),
    missingBefore: missingCount(dataset),
    missingAfter: missingCount(cleaned),
    duplicatesBefore: duplicateCount(dataset),
    duplicatesAfter: duplicateCount(cleaned),
  };
}

export function answerQuestion(dataset: Dataset, analysis: Analysis, question: string): string {
  const numericIndices = analysis.types.flatMap((type, index) => type === 'numeric' ? [index] : []);
  const categoricalIndices = analysis.types.flatMap((type, index) => type === 'categorical' ? [index] : []);
  if (question === 'What is the dataset size?') {
    return `Your dataset contains ${analysis.cleaned.rows.length.toLocaleString()} rows and ${dataset.columns.length} columns.`;
  }
  if (question === 'Which numeric column has the highest average?') {
    const averages = numericIndices.map((index) => {
      const values = numericColumn(analysis.cleaned, index);
      return { index, average: values.reduce((sum, value) => sum + value, 0) / (values.length || 1) };
    }).sort((a, b) => b.average - a.average);
    if (!averages.length) return 'There are no numeric columns available.';
    const top = averages[0];
    return `${dataset.columns[top.index]} has the highest average (${top.average.toLocaleString(undefined, { maximumFractionDigits: 2 })}).`;
  }
  if (question === 'Which category appears most often?') {
    if (!categoricalIndices.length) return 'There are no categorical columns available.';
    const index = categoricalIndices[0];
    const counts = new Map<string, number>();
    analysis.cleaned.rows.forEach((row) => {
      const value = String(row[index] ?? 'Unknown');
      counts.set(value, (counts.get(value) ?? 0) + 1);
    });
    const top = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
    return top ? `"${top[0]}" appears most often in ${dataset.columns[index]} (${top[1]} rows).` : 'No categories were found.';
  }
  if (question === 'Where are the missing values?') {
    const missing = analysis.profile.filter((column) => column.missing > 0);
    return missing.length
      ? `Missing values remain in: ${missing.map((column) => `${column.column} (${column.missing})`).join(', ')}.`
      : 'There are no missing values in the cleaned dataset.';
  }
  if (analysis.missingAfter) return `Start with missing values. There are ${analysis.missingAfter} missing cell(s) in the current dataset.`;
  if (analysis.duplicatesAfter) return `Review the ${analysis.duplicatesAfter} duplicate row(s) in the current dataset.`;
  if (numericIndices.length) return `Explore the distribution and outliers in "${dataset.columns[numericIndices[0]]}" first.`;
  return 'Start by comparing the most frequent categories.';
}
