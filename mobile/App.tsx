import { StatusBar } from 'expo-status-bar';
import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import * as ImagePicker from 'expo-image-picker';
import {
  ActivityIndicator,
  Alert,
  Image,
  Pressable,
  Modal,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import type { User } from 'firebase/auth';
import Svg, { Circle, G, Line, Path, Rect, Text as SvgText } from 'react-native-svg';
import {
  analyzeDataset,
  answerQuestion,
  DEFAULT_CLEANING_OPTIONS,
  type Analysis,
  type ChartSpec,
  type CleaningOptions,
  type Dataset,
  type FillOption,
  detectColumnTypes,
} from './src/analysis';
import { exportExcelWorkbook, makeDataset, pickDataset, shareCleanedCsv } from './src/files';
import { type PhotoAttachment, type ScanCellWarning } from './src/photoImport';
import { extractTableFromPhoto } from './src/photoOcr';
import { extractPhotoTableWithOpenAi } from './src/photoAiExtraction';
import AuthScreen from './src/AuthScreen';
import { authSetupError, useGoogleAuth } from './src/auth';
import { loadSyncedWorkspace, saveUserSettings } from './src/cloudSync';

type Palette = {
  background: string;
  surface: string;
  surfaceRaised: string;
  border: string;
  text: string;
  muted: string;
  accent: string;
  accentSoft: string;
  blue: string;
  orange: string;
  red: string;
};

const LIGHT_COLORS: Palette = {
  background: '#F5F7FA',
  surface: '#FFFFFF',
  surfaceRaised: '#F1F5F7',
  border: '#E2E8EF',
  text: '#14283D',
  muted: '#64778A',
  accent: '#087F72',
  accentSoft: '#E6F4F1',
  blue: '#426FBA',
  orange: '#A9601C',
  red: '#B23E4B',
};

const DARK_COLORS: Palette = {
  background: '#0B1220',
  surface: '#111C2E',
  surfaceRaised: '#1A2A3D',
  border: '#29384C',
  text: '#E7EDF5',
  muted: '#9AAABD',
  accent: '#2DD4BF',
  accentSoft: '#123B3A',
  blue: '#7CB8FF',
  orange: '#FDBA74',
  red: '#FDA4AF',
};

const ThemeContext = createContext<Palette>(LIGHT_COLORS);
const authLoadingStyles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: LIGHT_COLORS.background, alignItems: 'center', justifyContent: 'center' },
  text: { color: LIGHT_COLORS.muted, fontSize: 13, marginTop: 14 },
});

function usePalette() {
  return useContext(ThemeContext);
}

function useStyles() {
  const palette = usePalette();
  return useMemo(() => createStyles(palette), [palette]);
}

const SAMPLE_DATA = makeDataset([
  ['Date', 'Region', 'Category', 'Sales', 'Units', 'Profit', 'Customer_Score'],
  ['2026-01-01', 'West', 'Electronics', 12500, 42, 2300, 4.6],
  ['2026-01-03', 'East', 'Furniture', 8300, 25, 1400, 4.1],
  ['2026-01-05', 'North', 'Electronics', 15400, 51, 3100, 4.8],
  ['2026-01-07', 'South', 'Clothing', 6200, 70, 1100, 3.9],
  ['2026-01-10', 'West', 'Furniture', 9800, 31, 1800, 4.3],
  ['2026-01-12', 'East', 'Clothing', 7100, 62, 1250, 4.0],
  ['2026-01-15', 'North', 'Electronics', 17800, 59, 3600, 4.9],
  ['2026-01-18', 'South', 'Furniture', 9200, 29, 1650, 4.2],
  ['2026-01-20', 'West', 'Clothing', 6800, 64, 1200, 4.0],
  ['2026-01-23', 'East', 'Electronics', 14300, 47, 2750, 4.7],
  ['2026-01-25', 'North', 'Furniture', 10500, 34, 1950, 4.4],
  ['2026-01-27', 'South', 'Electronics', 13100, 44, 2450, 4.5],
  ['2026-01-30', 'West', 'Electronics', 22000, 73, 5200, 4.9],
  ['2026-02-02', 'East', 'Furniture', 8700, 27, 1500, 4.2],
  ['2026-02-05', 'North', 'Clothing', 7600, 68, 1300, 4.1],
  ['2026-02-08', 'South', 'Electronics', 14900, 49, 2900, 4.6],
  ['2026-02-10', 'West', 'Furniture', 11200, 35, 2100, 4.4],
  ['2026-02-13', 'East', 'Clothing', 6900, 60, 1180, 3.8],
  ['2026-02-16', 'North', 'Electronics', 16200, 54, 3250, 4.8],
  ['2026-02-19', 'South', 'Furniture', 9500, 30, 1700, 4.3],
  ['2026-02-21', 'West', 'Clothing', 7200, 65, 1280, 4.0],
  ['2026-02-24', 'East', 'Electronics', 15100, 50, 3000, 4.7],
  ['2026-02-27', 'North', 'Furniture', 10900, 36, 2050, 4.5],
  ['2026-03-01', 'South', 'Electronics', 13500, 45, 2500, 4.5],
  ['2026-03-04', 'West', 'Electronics', 24500, 79, 5900, 4.9],
  ['2026-03-07', 'East', 'Furniture', 9100, 28, 1600, 4.2],
  ['2026-03-10', 'North', 'Clothing', 7800, 71, 1350, 4.1],
  ['2026-03-13', 'South', 'Electronics', 14100, 46, 2700, 4.6],
  ['2026-03-16', 'West', 'Furniture', 11800, 37, 2250, 4.5],
  ['2026-03-19', 'East', 'Clothing', 7300, 63, 1270, 3.9],
  ['2026-03-22', 'North', 'Electronics', 16900, 56, 3400, 4.8],
  ['2026-03-25', 'South', 'Furniture', 9700, 31, 1750, 4.3],
  ['2026-03-28', 'West', 'Clothing', 7500, 66, 1320, 4.0],
  ['2026-03-30', 'East', 'Electronics', 15800, 52, 3150, 4.7],
]);

const QUESTIONS = [
  'What is the dataset size?',
  'Which numeric column has the highest average?',
  'Which category appears most often?',
  'Where are the missing values?',
  'What should I investigate first?',
];

type Tab = 'overview' | 'insights' | 'data' | 'quality' | 'cleaning';
type PhotoScan = Pick<PhotoAttachment, 'fileName' | 'mimeType' | 'base64'>;

function ActionButton({
  label,
  onPress,
  secondary = false,
  disabled = false,
}: {
  label: string;
  onPress: () => void;
  secondary?: boolean;
  disabled?: boolean;
}) {
  const styles = useStyles();
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        secondary && styles.buttonSecondary,
        disabled && styles.buttonDisabled,
        pressed && !disabled && styles.buttonPressed,
      ]}
    >
      <Text style={[styles.buttonText, secondary && styles.buttonTextSecondary]}>{label}</Text>
    </Pressable>
  );
}

function PhotoAiFallbackPanel({
  consent,
  busy,
  apiKey,
  error,
  onConsentChange,
  onApiKeyChange,
  onRetry,
}: {
  consent: boolean;
  busy: boolean;
  apiKey: string;
  error: string;
  onConsentChange: (value: boolean) => void;
  onApiKeyChange: (value: string) => void;
  onRetry: () => void;
}) {
  const styles = useStyles();
  const palette = usePalette();
  return (
    <View style={styles.cloudScanPanel}>
      <Text style={styles.cloudScanTitle}>Optional OpenAI fallback</Text>
      <Text style={styles.cardDescription}>
        If the local scan fails or looks wrong, you can retry with image AI for tables or invoices. The photo is sent directly to OpenAI with your API key only after you consent and press the button. OpenAI may charge your account.
      </Text>
      <View style={styles.scanConsentRow}>
        <Switch
          value={consent}
          onValueChange={onConsentChange}
          trackColor={{ false: palette.border, true: palette.accent }}
          thumbColor={palette.surface}
          accessibilityLabel="Allow this photo to be sent to OpenAI for extraction"
        />
        <Text style={styles.scanConsentText}>
          I agree to send this photo to OpenAI for extraction.
        </Text>
      </View>
      <Text style={styles.scanReviewNote}>
        Your key stays in this app session and is not synced to Firebase.
      </Text>
      <TextInput
        value={apiKey}
        onChangeText={onApiKeyChange}
        placeholder="OpenAI API key"
        placeholderTextColor={palette.muted}
        secureTextEntry
        autoCapitalize="none"
        autoCorrect={false}
        style={styles.input}
      />
      <ActionButton
        label={busy ? 'Extracting with OpenAI…' : 'Retry with OpenAI (sends photo)'}
        onPress={onRetry}
        disabled={busy || !consent || !apiKey.trim()}
      />
      {error ? <Text style={styles.errorText}>{error}</Text> : null}
    </View>
  );
}

function SectionTitle({ eyebrow, title }: { eyebrow: string; title: string }) {
  const styles = useStyles();
  return (
    <View style={styles.sectionHeading}>
      <Text style={styles.eyebrow}>{eyebrow}</Text>
      <Text style={styles.sectionTitle}>{title}</Text>
    </View>
  );
}

function TabIcon({ tab, active }: { tab: Tab; active: boolean }) {
  const palette = usePalette();
  const color = active ? palette.accent : palette.muted;
  const paths: Record<Tab, string> = {
    overview: 'M3.5 10.5 12 3.8l8.5 6.7v9.2h-6v-6h-5v6h-6z',
    insights: 'M4 19V12m5 7V5m5 14v-9m5 9V8',
    data: 'M4 5.5h16v13H4zM4 10h16M9 10v8.5m6-8.5v8.5',
    quality: 'M12 3.5 19 6v5.1c0 4.1-2.8 7.7-7 9.4-4.2-1.7-7-5.3-7-9.4V6zm-3.1 8.3 2 2 4.2-4.4',
    cleaning: 'm4 18 9-9m-6 12 9-9M14 5l5 5m-4-7 5 5',
  };
  return (
    <Svg width={21} height={21} viewBox="0 0 24 24" fill="none">
      <Path d={paths[tab]} stroke={color} strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

function AppLogo({ size = 44 }: { size?: number }) {
  return (
    <Image
      source={require('./assets/auto-insights-logo.png')}
      resizeMode="contain"
      style={{ width: size, height: size }}
      accessibilityLabel="Auto Insights Analytics logo"
    />
  );
}

function SourceDataEditor({
  dataset,
  onCellChange,
  onColumnChange,
  rowLimit,
  warnings = [],
}: {
  dataset: Dataset;
  onCellChange: (rowIndex: number, columnIndex: number, value: string) => void;
  onColumnChange?: (columnIndex: number, value: string) => void;
  rowLimit: number;
  warnings?: ScanCellWarning[];
}) {
  const styles = useStyles();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator>
      <View>
        <View style={[styles.tableRow, styles.tableHeader]}>
          {dataset.columns.map((column, columnIndex) => (
            onColumnChange ? (
              <TextInput
                key={`source-column-${columnIndex}`}
                accessibilityLabel={`Edit column ${columnIndex + 1} name`}
                value={column}
                onChangeText={(value) => onColumnChange(columnIndex, value)}
                style={[styles.tableEditCell, styles.tableHeaderText]}
              />
            ) : (
              <Text key={column} style={[styles.tableCell, styles.tableHeaderText]} numberOfLines={1}>{column}</Text>
            )
          ))}
        </View>
        {dataset.rows.slice(0, rowLimit).map((row, rowIndex) => (
          <View key={`source-row-${rowIndex}`} style={[styles.tableRow, rowIndex % 2 === 1 && styles.tableRowAlternate]}>
            {row.map((cell, columnIndex) => (
              <TextInput
                key={`${rowIndex}-${columnIndex}`}
                accessibilityLabel={`Edit row ${rowIndex + 1}, column ${columnIndex + 1}`}
                accessibilityHint={warnings
                  .filter((warning) => warning.rowIndex === rowIndex && warning.columnIndex === columnIndex)
                  .map((warning) => warning.reason === 'empty'
                    ? 'This cell was not recognized.'
                    : warning.reason === 'merged-cell'
                      ? 'This cell is part of a detected merged-cell span. Verify it against the source image.'
                      : 'OCR confidence is low. Verify this value against the source image.')
                  .join(' ')}
                value={cell === null ? '' : String(cell)}
                onChangeText={(value) => onCellChange(rowIndex, columnIndex, value)}
                style={[
                  styles.tableEditCell,
                  warnings.some((warning) =>
                    warning.rowIndex === rowIndex &&
                    warning.columnIndex === columnIndex &&
                    warning.reason !== 'merged-cell',
                  ) && styles.scanUncertainCell,
                  warnings.some((warning) =>
                    warning.rowIndex === rowIndex &&
                    warning.columnIndex === columnIndex &&
                    warning.reason === 'merged-cell',
                  ) && styles.scanMergedCell,
                ]}
              />
            ))}
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

function ScanIcon() {
  const palette = usePalette();
  return (
    <Svg width={17} height={17} viewBox="0 0 24 24" fill="none">
      <Path
        d="M4 8h3l1.5-2h7L17 8h3v11H4z"
        stroke={palette.accent}
        strokeWidth={1.7}
        strokeLinejoin="round"
      />
      <Circle cx={12} cy={13} r={3.2} stroke={palette.accent} strokeWidth={1.7} />
    </Svg>
  );
}

function StatCard({ label, value, note, color }: {
  label: string;
  value: string;
  note?: string;
  color?: string;
}) {
  const palette = usePalette();
  const styles = useStyles();
  return (
    <View style={styles.statCard}>
      <View style={styles.statHeading}>
        <Text style={styles.statLabel}>{label}</Text>
        <View style={[styles.statMarker, { backgroundColor: color ?? palette.accent }]} />
      </View>
      <Text style={[styles.statValue, { color: color ?? palette.accent }]}>{value}</Text>
      {note ? <Text style={styles.statNote}>{note}</Text> : null}
    </View>
  );
}

function ChoiceGroup<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: Array<{ value: T; label: string }>;
  onChange: (value: T) => void;
}) {
  const styles = useStyles();
  return (
    <View style={styles.choiceBlock}>
      <Text style={styles.settingLabel}>{label}</Text>
      <View style={styles.choiceRow}>
        {options.map((option) => (
          <Pressable
            key={option.value}
            accessibilityRole="button"
            onPress={() => onChange(option.value)}
            style={[styles.choice, value === option.value && styles.choiceSelected]}
          >
            <Text style={[styles.choiceText, value === option.value && styles.choiceTextSelected]}>
              {option.label}
            </Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

function quantile(values: number[], probability: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  if (!sorted.length) return 0;
  const position = (sorted.length - 1) * probability;
  const lower = Math.floor(position);
  const fraction = position - lower;
  return sorted[lower] + (sorted[Math.min(lower + 1, sorted.length - 1)] - sorted[lower]) * fraction;
}

function DatasetChart({ dataset, analysis, spec }: {
  dataset: Dataset;
  analysis: Analysis;
  spec: ChartSpec;
}) {
  const palette = usePalette();
  const styles = useStyles();
  const x = spec.x ?? -1;
  const y = spec.y ?? -1;
  const chartWidth = 320;
  const chartHeight = 150;
  const points = dataset.rows.flatMap((row) => {
    const first = x >= 0 ? row[x] : null;
    const second = y >= 0 ? row[y] : null;
    const xValue = first === null ? Number.NaN : analysis.types[x] === 'date' ? Date.parse(String(first)) : Number(first);
    const yValue = second === null ? Number.NaN : Number(second);
    return Number.isFinite(xValue) && Number.isFinite(yValue)
      ? [{ x: xValue, y: yValue, label: String(first ?? '') }]
      : [];
  });
  const values = x >= 0
    ? dataset.rows.map((row) => {
      const value = row[x];
      return value === null ? Number.NaN : Number(value);
    }).filter(Number.isFinite)
    : [];
  const description = spec.kind === 'line' && x >= 0 && y >= 0
    ? `${dataset.columns[y]} over ${dataset.columns[x]}`
    : spec.kind === 'bar' && x >= 0 && y >= 0
      ? `${dataset.columns[y]} by ${dataset.columns[x]}`
      : spec.kind === 'scatter' && x >= 0 && y >= 0
        ? `${dataset.columns[y]} vs ${dataset.columns[x]}`
        : spec.kind === 'heatmap'
          ? 'Pairwise numeric correlations'
          : x >= 0 ? `${dataset.columns[x]}` : spec.title;

  if (!dataset.rows.length) return <Text style={styles.mutedText}>No rows match the current filters.</Text>;

  if (spec.kind === 'bar' && x >= 0 && y >= 0) {
    const grouped = new Map<string, { sum: number; count: number }>();
    dataset.rows.forEach((row) => {
      const raw = row[y];
      if (raw === null) return;
      const value = typeof raw === 'number' ? raw : Number(raw);
      if (!Number.isFinite(value)) return;
      const label = String(row[x] ?? 'Unknown');
      const current = grouped.get(label) ?? { sum: 0, count: 0 };
      grouped.set(label, { sum: current.sum + value, count: current.count + 1 });
    });
    const bars = [...grouped.entries()]
      .map(([label, item]) => ({ label, value: item.sum / item.count }))
      .sort((first, second) => second.value - first.value)
      .slice(0, 15);
    const max = Math.max(...bars.map((bar) => Math.abs(bar.value)), 1);
    return (
      <View>
        <Text style={styles.chartSubtitle}>{description} · average</Text>
        {bars.map((bar, index) => (
          <View key={bar.label} style={styles.horizontalBarRow}>
            <Text style={styles.horizontalBarLabel} numberOfLines={1}>{bar.label}</Text>
            <View style={styles.horizontalBarTrack}>
              <View style={[styles.horizontalBarFill, {
                width: `${Math.max(2, Math.abs(bar.value) / max * 100)}%`,
                backgroundColor: index === 0 ? palette.accent : palette.blue,
              }]} />
            </View>
            <Text style={styles.horizontalBarValue}>{bar.value.toLocaleString(undefined, { maximumFractionDigits: 1 })}</Text>
          </View>
        ))}
        {!bars.length ? <Text style={styles.mutedText}>No chartable values were found.</Text> : null}
      </View>
    );
  }

  if (spec.kind === 'heatmap') {
    const columns = spec.columns ?? [];
    const cell = 30;
    const labelWidth = 88;
    const width = labelWidth + columns.length * cell;
    const correlations = columns.map((first) => columns.map((second) => {
      if (first === second) return 1;
      const paired = dataset.rows.flatMap((row) => {
        const left = row[first] === null ? Number.NaN : Number(row[first]);
        const right = row[second] === null ? Number.NaN : Number(row[second]);
        return Number.isFinite(left) && Number.isFinite(right) ? [[left, right] as const] : [];
      });
      if (paired.length < 2) return 0;
      const leftMean = paired.reduce((sum, pair) => sum + pair[0], 0) / paired.length;
      const rightMean = paired.reduce((sum, pair) => sum + pair[1], 0) / paired.length;
      const numerator = paired.reduce((sum, pair) => sum + (pair[0] - leftMean) * (pair[1] - rightMean), 0);
      const leftVariance = paired.reduce((sum, pair) => sum + (pair[0] - leftMean) ** 2, 0);
      const rightVariance = paired.reduce((sum, pair) => sum + (pair[1] - rightMean) ** 2, 0);
      return leftVariance && rightVariance ? numerator / Math.sqrt(leftVariance * rightVariance) : 0;
    }));
    return (
      <View>
        <Text style={styles.chartSubtitle}>{description}</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator>
          <Svg width={width} height={columns.length * cell + 10} viewBox={`0 0 ${width} ${columns.length * cell + 10}`}>
            {columns.map((column, rowIndex) => (
              <G key={`heatmap-${column}`}>
                <SvgText x={labelWidth - 5} y={rowIndex * cell + 20} fill={palette.muted} fontSize="8" textAnchor="end">
                  {dataset.columns[column].slice(0, 13)}
                </SvgText>
                {columns.map((_, columnIndex) => {
                  const value = correlations[rowIndex][columnIndex];
                  const intensity = Math.round(55 + Math.abs(value) * 145);
                  const fill = value < 0 ? `rgb(${intensity}, ${Math.max(80, 190 - intensity / 2)}, 160)` : `rgb(${Math.max(30, 180 - intensity / 2)}, ${intensity}, 145)`;
                  const cellX = labelWidth + columnIndex * cell;
                  const cellY = rowIndex * cell + 5;
                  return (
                    <G key={`${column}-${columnIndex}`}>
                      <Rect x={cellX} y={cellY} width={cell - 2} height={cell - 2} rx="4" fill={fill} />
                      <SvgText x={cellX + (cell - 2) / 2} y={cellY + 18} fill="#FFFFFF" fontSize="7" textAnchor="middle">
                        {value.toFixed(1)}
                      </SvgText>
                    </G>
                  );
                })}
              </G>
            ))}
          </Svg>
        </ScrollView>
      </View>
    );
  }

  if (spec.kind === 'hist' && values.length) {
    const binCount = 30;
    const minimum = values.reduce((current, value) => Math.min(current, value), Number.POSITIVE_INFINITY);
    const maximum = values.reduce((current, value) => Math.max(current, value), Number.NEGATIVE_INFINITY);
    const spread = Math.max(maximum - minimum, 1);
    const bins = Array.from({ length: binCount }, () => 0);
    values.forEach((value) => {
      const index = Math.min(binCount - 1, Math.floor((value - minimum) / spread * binCount));
      bins[index] += 1;
    });
    const max = Math.max(...bins, 1);
    const barWidth = (chartWidth - 32) / binCount;
    return (
      <View>
        <Text style={styles.chartSubtitle}>Distribution of {description}</Text>
        <Svg width="100%" height={chartHeight} viewBox={`0 0 ${chartWidth} ${chartHeight}`}>
          <Line x1="16" y1="126" x2="310" y2="126" stroke={palette.border} />
          {bins.map((count, index) => {
            const height = count / max * 104;
            return <Rect key={`bin-${index}`} x={16 + index * barWidth} y={126 - height} width={Math.max(2, barWidth - 2)} height={height} rx="2" fill={palette.accent} opacity={0.85} />;
          })}
        </Svg>
        <Text style={styles.chartFootnote}>{minimum.toLocaleString()} to {maximum.toLocaleString()} · {values.length} values</Text>
      </View>
    );
  }

  if (spec.kind === 'box' && values.length) {
    const minimum = values.reduce((current, value) => Math.min(current, value), Number.POSITIVE_INFINITY);
    const maximum = values.reduce((current, value) => Math.max(current, value), Number.NEGATIVE_INFINITY);
    const q1 = quantile(values, 0.25);
    const median = quantile(values, 0.5);
    const q3 = quantile(values, 0.75);
    const scale = (value: number) => 18 + (value - minimum) / Math.max(maximum - minimum, 1) * 284;
    const lowFence = q1 - 1.5 * (q3 - q1);
    const highFence = q3 + 1.5 * (q3 - q1);
    const lowWhisker = values.filter((value) => value >= lowFence).reduce((current, value) => Math.min(current, value), maximum);
    const highWhisker = values.filter((value) => value <= highFence).reduce((current, value) => Math.max(current, value), minimum);
    return (
      <View>
        <Text style={styles.chartSubtitle}>Outlier view of {description}</Text>
        <Svg width="100%" height={110} viewBox={`0 0 ${chartWidth} 110`}>
          <Line x1={scale(lowWhisker)} y1="53" x2={scale(highWhisker)} y2="53" stroke={palette.muted} strokeWidth="2" />
          <Line x1={scale(lowWhisker)} y1="42" x2={scale(lowWhisker)} y2="64" stroke={palette.muted} />
          <Line x1={scale(highWhisker)} y1="42" x2={scale(highWhisker)} y2="64" stroke={palette.muted} />
          <Rect x={scale(q1)} y="35" width={Math.max(2, scale(q3) - scale(q1))} height="36" rx="4" fill={palette.surfaceRaised} stroke={palette.accent} />
          <Line x1={scale(median)} y1="35" x2={scale(median)} y2="71" stroke={palette.accent} strokeWidth="3" />
          {values.filter((value) => value < lowFence || value > highFence).slice(0, 50).map((value, index) => (
            <Circle key={`outlier-${index}`} cx={scale(value)} cy={53 + (index % 3 - 1) * 7} r="3" fill={palette.orange} />
          ))}
          <SvgText x="18" y="95" fill={palette.muted} fontSize="9">{minimum.toLocaleString()}</SvgText>
          <SvgText x="302" y="95" fill={palette.muted} fontSize="9" textAnchor="end">{maximum.toLocaleString()}</SvgText>
        </Svg>
      </View>
    );
  }

  if ((spec.kind === 'line' || spec.kind === 'scatter') && points.length) {
    const orderedPoints = spec.kind === 'line' ? [...points].sort((first, second) => first.x - second.x) : points;
    const maximumPoints = spec.kind === 'line' ? 100 : 250;
    const plotted = orderedPoints.length <= maximumPoints
      ? orderedPoints
      : Array.from({ length: maximumPoints }, (_, index) =>
        orderedPoints[Math.floor(index * (orderedPoints.length - 1) / (maximumPoints - 1))],
      );
    const minX = Math.min(...plotted.map((point) => point.x));
    const maxX = Math.max(...plotted.map((point) => point.x));
    const minY = Math.min(...plotted.map((point) => point.y));
    const maxY = Math.max(...plotted.map((point) => point.y));
    const xScale = (value: number) => 18 + (value - minX) / Math.max(maxX - minX, 1) * 284;
    const yScale = (value: number) => 124 - (value - minY) / Math.max(maxY - minY, 1) * 104;
    const path = plotted.map((point, index) => `${index ? 'L' : 'M'}${xScale(point.x)},${yScale(point.y)}`).join(' ');
    const meanX = plotted.reduce((sum, point) => sum + point.x, 0) / plotted.length;
    const meanY = plotted.reduce((sum, point) => sum + point.y, 0) / plotted.length;
    const varianceX = plotted.reduce((sum, point) => sum + (point.x - meanX) ** 2, 0);
    const slope = varianceX
      ? plotted.reduce((sum, point) => sum + (point.x - meanX) * (point.y - meanY), 0) / varianceX
      : 0;
    const intercept = meanY - slope * meanX;
    const trend = `M${xScale(minX)},${yScale(intercept + slope * minX)} L${xScale(maxX)},${yScale(intercept + slope * maxX)}`;
    const subtitle = spec.kind === 'line' && x >= 0 && y >= 0
      ? `${dataset.columns[y]} over ${dataset.columns[x]}`
      : description;
    return (
      <View>
        <Text style={styles.chartSubtitle}>{subtitle}</Text>
        <Svg width="100%" height={chartHeight} viewBox={`0 0 ${chartWidth} ${chartHeight}`}>
          <Line x1="18" y1="124" x2="302" y2="124" stroke={palette.border} />
          <Line x1="18" y1="18" x2="18" y2="124" stroke={palette.border} />
          {spec.kind === 'line'
            ? <>
              <Path d={path} fill="none" stroke={palette.accent} strokeWidth="2.5" />
              {plotted.map((point, index) => <Circle key={`line-marker-${index}`} cx={xScale(point.x)} cy={yScale(point.y)} r="2" fill={palette.accent} />)}
            </>
            : <>
              <Path d={trend} fill="none" stroke={palette.accent} strokeWidth="1.5" strokeDasharray="4 3" />
              {plotted.map((point, index) => <Circle key={`scatter-${index}`} cx={xScale(point.x)} cy={yScale(point.y)} r="2.6" fill={palette.blue} opacity={0.65} />)}
            </>}
        </Svg>
        <Text style={styles.chartFootnote}>{plotted.length} of {points.length} points</Text>
      </View>
    );
  }

  return <Text style={styles.mutedText}>No chartable values were found for {description}.</Text>;
}

function App() {
  const auth = useGoogleAuth();

  if (auth.loading) {
    return (
      <SafeAreaView style={authLoadingStyles.safeArea}>
        <StatusBar style="dark" />
        <ActivityIndicator size="large" color={LIGHT_COLORS.accent} />
        <Text style={authLoadingStyles.text}>Checking your Google account…</Text>
      </SafeAreaView>
    );
  }

  if (!auth.user) {
    return (
      <AuthScreen
        setupError={authSetupError}
        error={auth.error}
        busy={auth.busy}
        onSignIn={() => { void auth.signIn(); }}
      />
    );
  }

  return <Workspace key={auth.user.uid} user={auth.user} onSignOut={auth.signOut} />;
}

function Workspace({ user, onSignOut }: { user: User; onSignOut: () => Promise<void> }) {
  const { width: windowWidth } = useWindowDimensions();
  const wideScanReview = windowWidth >= 900;
  const [isDarkMode, setIsDarkMode] = useState(false);
  const palette = isDarkMode ? DARK_COLORS : LIGHT_COLORS;
  const styles = useMemo(() => createStyles(palette), [palette]);
  const [rawDataset, setRawDataset] = useState<Dataset>(SAMPLE_DATA);
  const [originalDataset, setOriginalDataset] = useState<Dataset>(SAMPLE_DATA);
  const [sourceName, setSourceName] = useState('sales_demo.csv');
  const [activeTab, setActiveTab] = useState<Tab>('overview');
  const [cleaningOptions, setCleaningOptions] = useState<CleaningOptions>(DEFAULT_CLEANING_OPTIONS);
  const [busy, setBusy] = useState(false);
  const [fileError, setFileError] = useState('');
  const [syncError, setSyncError] = useState('');
  const [settingsSyncError, setSettingsSyncError] = useState('');
  const [workspaceReady, setWorkspaceReady] = useState(false);
  const [apiKey, setApiKey] = useState('');
  const [aiModel, setAiModel] = useState('gpt-4o-mini');
  const [questionIndex, setQuestionIndex] = useState(0);
  const [aiSummary, setAiSummary] = useState('');
  const [aiError, setAiError] = useState('');
  const [filtersExpanded, setFiltersExpanded] = useState(true);
  const [filterStart, setFilterStart] = useState('');
  const [filterEnd, setFilterEnd] = useState('');
  const [categoryFilters, setCategoryFilters] = useState<Record<string, string[]>>({});
  const [filterModalColumn, setFilterModalColumn] = useState<string | null>(null);
  const [filterSearch, setFilterSearch] = useState('');
  const [aboutVisible, setAboutVisible] = useState(false);
  const [scanModalVisible, setScanModalVisible] = useState(false);
  const [scanPhoto, setScanPhoto] = useState<PhotoScan | null>(null);
  const [scanReviewDataset, setScanReviewDataset] = useState<Dataset | null>(null);
  const [scanCellWarnings, setScanCellWarnings] = useState<ScanCellWarning[]>([]);
  const [scanConsent, setScanConsent] = useState(false);
  const [scanError, setScanError] = useState('');
  const [scanAiConsent, setScanAiConsent] = useState(false);
  const [scanAiError, setScanAiError] = useState('');
  const [isSourceDataEditing, setIsSourceDataEditing] = useState(false);
  const [sourceEditRowLimit, setSourceEditRowLimit] = useState(100);
  const [sourcePhotos, setSourcePhotos] = useState<PhotoAttachment[]>([]);
  const [attendanceThreshold, setAttendanceThreshold] = useState(75);

  useEffect(() => {
    let active = true;
    loadSyncedWorkspace(user.uid)
      .then((workspace) => {
        if (!active || !workspace) return;
        if (workspace.settings?.isDarkMode !== undefined) setIsDarkMode(workspace.settings.isDarkMode);
        if (workspace.settings?.cleaningOptions) setCleaningOptions(workspace.settings.cleaningOptions);
        if (workspace.settings?.aiModel) setAiModel(workspace.settings.aiModel);
        if (workspace.settings?.attendanceThreshold !== undefined) {
          setAttendanceThreshold(workspace.settings.attendanceThreshold);
        }
      })
      .catch((error) => {
        if (active) setSyncError(error instanceof Error ? error.message : 'Your saved workspace could not be loaded.');
      })
      .finally(() => {
        if (active) setWorkspaceReady(true);
      });

    return () => { active = false; };
  }, [user.uid]);

  useEffect(() => {
    if (!workspaceReady) return;
    const timer = setTimeout(() => {
      saveUserSettings(user.uid, { isDarkMode, cleaningOptions, aiModel, attendanceThreshold })
        .then(() => setSettingsSyncError(''))
        .catch((error) => {
          setSettingsSyncError(error instanceof Error ? error.message : 'Your settings could not be synced.');
        });
    }, 500);
    return () => clearTimeout(timer);
  }, [workspaceReady, user.uid, isDarkMode, cleaningOptions, aiModel, attendanceThreshold]);
  const rawTypes = useMemo(() => detectColumnTypes(rawDataset), [rawDataset]);
  const dateIndex = rawTypes.indexOf('date');
  const dateColumn = dateIndex >= 0 ? rawDataset.columns[dateIndex] : null;
  const categoryColumns = useMemo(
    () => rawDataset.columns.filter((_, index) => rawTypes[index] === 'categorical').slice(0, 4),
    [rawDataset, rawTypes],
  );
  const filterError = useMemo(() => {
    const validate = (value: string) => {
      if (!value) return true;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
      const timestamp = Date.parse(`${value}T00:00:00Z`);
      return Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === value;
    };
    if (!validate(filterStart) || !validate(filterEnd)) return 'Enter dates in YYYY-MM-DD format.';
    if (filterStart && filterEnd && filterStart > filterEnd) return 'The start date must be on or before the end date.';
    return '';
  }, [filterStart, filterEnd]);
  const filteredDataset = useMemo(() => {
    if (filterError) return rawDataset;
    const rows = rawDataset.rows.filter((row) => {
      if (dateIndex >= 0 && (filterStart || filterEnd)) {
        const value = row[dateIndex];
        const timestamp = value === null ? Number.NaN : Date.parse(String(value));
        if (!Number.isFinite(timestamp)) return false;
        if (filterStart && timestamp < Date.parse(`${filterStart}T00:00:00Z`)) return false;
        if (filterEnd && timestamp >= Date.parse(`${filterEnd}T00:00:00Z`) + 24 * 60 * 60 * 1000) return false;
      }
      return categoryColumns.every((column) => {
        const selected = categoryFilters[column];
        if (!selected) return true;
        const index = rawDataset.columns.indexOf(column);
        return selected.includes(String(row[index] ?? ''));
      });
    });
    return { columns: rawDataset.columns, rows };
  }, [rawDataset, dateIndex, filterStart, filterEnd, filterError, categoryColumns, categoryFilters]);
  const originalFilteredDataset = useMemo(() => {
    if (filterError) return originalDataset;
    const rows = originalDataset.rows.filter((row) => {
      if (dateIndex >= 0 && (filterStart || filterEnd)) {
        const value = row[dateIndex];
        const timestamp = value === null ? Number.NaN : Date.parse(String(value));
        if (!Number.isFinite(timestamp)) return false;
        if (filterStart && timestamp < Date.parse(`${filterStart}T00:00:00Z`)) return false;
        if (filterEnd && timestamp >= Date.parse(`${filterEnd}T00:00:00Z`) + 24 * 60 * 60 * 1000) return false;
      }
      return categoryColumns.every((column) => {
        const selected = categoryFilters[column];
        if (!selected) return true;
        const index = originalDataset.columns.indexOf(column);
        return selected.includes(String(row[index] ?? ''));
      });
    });
    return { columns: originalDataset.columns, rows };
  }, [originalDataset, dateIndex, filterStart, filterEnd, filterError, categoryColumns, categoryFilters]);
  const analysis = useMemo(
    () => analyzeDataset(filteredDataset, cleaningOptions, rawTypes),
    [filteredDataset, cleaningOptions, rawTypes],
  );
  const overviewCharts = useMemo(() => {
    const primary = analysis.charts
      .filter((spec) => spec.kind === 'line' || spec.kind === 'bar')
      .slice(0, 2);
    return primary.length ? primary : analysis.charts.slice(0, 1);
  }, [analysis.charts]);
  const filterOptions = filterModalColumn
    ? [...new Set(rawDataset.rows.map((row) => String(row[rawDataset.columns.indexOf(filterModalColumn)] ?? '')))].sort((a, b) => a.localeCompare(b))
    : [];
  const visibleFilterOptions = filterOptions.filter((value) => value.toLocaleLowerCase().includes(filterSearch.toLocaleLowerCase()));

  const openPhotoScan = () => {
    setScanError('');
    setScanAiError('');
    setScanPhoto(null);
    setScanReviewDataset(null);
    setScanCellWarnings([]);
    setScanConsent(false);
    setScanAiConsent(false);
    setScanModalVisible(true);
  };

  const closePhotoScan = () => {
    setScanModalVisible(false);
    setScanPhoto(null);
    setScanReviewDataset(null);
    setScanCellWarnings([]);
    setScanConsent(false);
    setScanAiConsent(false);
    setScanError('');
    setScanAiError('');
  };

  const chooseScanPhoto = async (source: 'camera' | 'library') => {
    if (!scanConsent) {
      setScanError('Confirm that you understand on-device OCR can make mistakes and that you will review the results.');
      return;
    }
    setBusy(true);
    try {
      setScanError('');
      let selection: ImagePicker.ImagePickerResult;
      if (source === 'camera') {
        const permission = await ImagePicker.requestCameraPermissionsAsync();
        if (!permission.granted) {
          setScanError('Allow camera access to take a photo, or choose an existing image instead.');
          return;
        }
        selection = await ImagePicker.launchCameraAsync({
          mediaTypes: ['images'],
          base64: true,
          quality: 1,
        });
      } else {
        selection = await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ['images'],
          base64: true,
          quality: 1,
        });
      }
      if (selection.canceled) return;
      const asset = selection.assets[0];
      if (!asset.base64) throw new Error('The image could not be read. Try another image.');
      const mimeType = asset.mimeType ?? 'image/jpeg';
      if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(mimeType)) {
        throw new Error('Use a JPG, PNG, WEBP, or GIF image for table scanning.');
      }
      const imageSize = asset.fileSize ?? Math.floor(asset.base64.length * 0.75);
      if (imageSize > 6 * 1024 * 1024) {
        throw new Error('This image is larger than 6 MB. Choose a smaller or lower-resolution photo.');
      }
      const extension = mimeType.split('/')[1] === 'jpeg' ? 'jpg' : mimeType.split('/')[1];
      const photo: PhotoScan = {
        fileName: asset.fileName ?? `table_scan_${Date.now()}.${extension}`,
        mimeType,
        base64: asset.base64,
      };
      setScanPhoto(photo);
      setScanReviewDataset(null);
      setScanCellWarnings([]);
      setScanError('');
      setScanAiError('');
      setScanAiConsent(false);
      const scanResult = await extractTableFromPhoto(photo.base64, photo.mimeType, asset.uri);
      setScanReviewDataset(scanResult.dataset);
      setScanCellWarnings(scanResult.warnings);
      setSourceEditRowLimit(100);
    } catch (error) {
      setScanError(error instanceof Error ? error.message : 'The selected photo could not be opened.');
    } finally {
      setBusy(false);
    }
  };

  const updateScanReviewCell = (rowIndex: number, columnIndex: number, value: string) => {
    setScanReviewDataset((current) => current ? ({
      ...current,
      rows: current.rows.map((row, index) => index === rowIndex
        ? row.map((cell, cellIndex) => cellIndex === columnIndex ? value || null : cell)
        : row),
    }) : current);
    setScanCellWarnings((current) => [
      ...current.filter((warning) =>
        warning.rowIndex !== rowIndex ||
        warning.columnIndex !== columnIndex ||
        warning.reason === 'merged-cell',
      ),
      ...(value.trim() ? [] : [{ rowIndex, columnIndex, reason: 'empty' as const }]),
    ]);
  };

  const updateScanReviewColumn = (columnIndex: number, value: string) => {
    setScanReviewDataset((current) => current ? ({
      ...current,
      columns: current.columns.map((column, index) => index === columnIndex ? value : column),
    }) : current);
  };

  const retryPhotoScanWithAi = async () => {
    if (!scanPhoto) return;
    if (!scanAiConsent) {
      setScanAiError('Confirm that you want to send this photo to OpenAI before continuing.');
      return;
    }
    if (!apiKey.trim()) {
      setScanAiError('Enter your OpenAI API key in ML Insights before using cloud extraction.');
      return;
    }

    setBusy(true);
    setScanAiError('');
    try {
      const scanResult = await extractPhotoTableWithOpenAi(
        scanPhoto.base64,
        scanPhoto.mimeType,
        apiKey,
        aiModel,
      );
      setScanReviewDataset(scanResult.dataset);
      setScanCellWarnings(scanResult.warnings);
    } catch (error) {
      setScanAiError(error instanceof Error ? error.message : 'OpenAI could not extract this image.');
    } finally {
      setBusy(false);
    }
  };

  const confirmPhotoScan = () => {
    if (!scanPhoto || !scanReviewDataset) return;
    setRawDataset(scanReviewDataset);
    setOriginalDataset(scanReviewDataset);
    setSourceName(`scanned_${scanPhoto.fileName.replace(/\.[^.]+$/, '')}.xlsx`);
    setSourcePhotos([{ ...scanPhoto, firstDataRow: 2, rowCount: scanReviewDataset.rows.length }]);
    setFilterStart('');
    setFilterEnd('');
    setCategoryFilters({});
    setAiSummary('');
    setAiError('');
    setSyncError('');
    setIsSourceDataEditing(true);
    setActiveTab('overview');
    closePhotoScan();
  };

  const importFile = async () => {
    try {
      setFileError('');
      setBusy(true);
      const selected = await pickDataset();
      if (selected) {
        setRawDataset(selected.dataset);
        setOriginalDataset(selected.dataset);
        setSourceName(selected.name);
        setSourcePhotos([]);
        setIsSourceDataEditing(false);
        setSourceEditRowLimit(100);
        setFilterStart('');
        setFilterEnd('');
        setCategoryFilters({});
        setAiSummary('');
        setAiError('');
        setSyncError('');
        setActiveTab('overview');
      }
    } catch (error) {
      setFileError(error instanceof Error ? error.message : 'The selected file could not be read.');
    } finally {
      setBusy(false);
    }
  };

  const updateSourceCell = (rowIndex: number, columnIndex: number, value: string) => {
    setRawDataset((current) => ({
      ...current,
      rows: current.rows.map((row, index) => index === rowIndex
        ? row.map((cell, cellIndex) => cellIndex === columnIndex ? value || null : cell)
        : row),
    }));
  };

  const exportFile = async () => {
    try {
      await shareCleanedCsv(analysis.cleaned);
    } catch (error) {
      Alert.alert('Could not export file', error instanceof Error ? error.message : 'The cleaned data could not be shared.');
    }
  };

  const exportWorkbook = async (includePhotos = false) => {
    try {
      setBusy(true);
      await exportExcelWorkbook(rawDataset, analysis.cleaned, sourceName, sourcePhotos, includePhotos);
    } catch (error) {
      Alert.alert('Could not export Excel file', error instanceof Error ? error.message : 'The workbook could not be exported.');
    } finally {
      setBusy(false);
    }
  };

  const signOutAccount = async () => {
    try {
      await onSignOut();
    } catch (error) {
      setSyncError(error instanceof Error ? error.message : 'Could not sign out of your account.');
    }
  };

  const generateSummary = async () => {
    if (!apiKey.trim()) {
      setAiError('Enter an OpenAI API key to generate a summary.');
      return;
    }
    setBusy(true);
    setAiError('');
    try {
      const response = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey.trim()}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: aiModel,
          messages: [
            { role: 'system', content: 'You are a careful data analyst. Use only supplied facts.' },
            {
              role: 'user',
              content: JSON.stringify({
                dataset: {
                  rows: analysis.cleaned.rows.length,
                  columns: rawDataset.columns,
                  types: Object.fromEntries(rawDataset.columns.map((column, index) => [column, analysis.types[index]])),
                  missingCells: analysis.missingAfter,
                  duplicateRows: analysis.duplicatesAfter,
                },
                insights: analysis.insights,
                cleaningActions: analysis.cleaningLog,
                instructions: 'Write a concise summary with headings What stands out, Data quality, Recommended next steps. Do not invent causes or facts.',
              }),
            },
          ],
          temperature: 0.2,
          max_tokens: 500,
        }),
      });
      const result = await response.json() as {
        choices?: Array<{ message?: { content?: string } }>;
        error?: { message?: string };
      };
      if (!response.ok) throw new Error(result.error?.message ?? `AI provider returned HTTP ${response.status}.`);
      const summary = result.choices?.[0]?.message?.content?.trim();
      if (!summary) throw new Error('The AI provider returned an empty summary.');
      setAiSummary(summary);
    } catch (error) {
      setAiError(error instanceof Error ? error.message : 'The AI summary could not be generated.');
    } finally {
      setBusy(false);
    }
  };

  const updateOption = <K extends keyof CleaningOptions>(key: K, value: CleaningOptions[K]) => {
    setCleaningOptions((current) => ({ ...current, [key]: value }));
  };

  const tabs: Array<{ key: Tab; label: string }> = [
    { key: 'overview', label: 'Dashboard' },
    { key: 'insights', label: 'ML Insights' },
    { key: 'data', label: 'Preview' },
    { key: 'quality', label: 'Quality' },
    { key: 'cleaning', label: 'Clean Data' },
  ];
  const pageInfo: Record<Tab, { eyebrow: string; title: string; description: string }> = {
    overview: { eyebrow: 'DASHBOARD', title: 'Dashboard', description: 'Turn your dataset into a living dashboard and clear story.' },
    insights: { eyebrow: 'ANALYSIS', title: 'ML Insights', description: 'Ask questions, review patterns, and find anomalies.' },
    data: { eyebrow: 'DATA PREVIEW', title: 'Cleaned data', description: 'Inspect cleaned rows and export your dataset.' },
    quality: { eyebrow: 'DATA QUALITY', title: 'Quality', description: 'Profile columns and configure cleaning.' },
    cleaning: { eyebrow: 'CLEAN DATA', title: 'Cleaning report', description: 'Review how the source data was cleaned.' },
  };
  const attendanceIndex = analysis.types.findIndex((type, index) =>
    type === 'numeric' && /(attendance|present)/i.test(rawDataset.columns[index]),
  );
  const studentIndex = analysis.types.findIndex((type, index) =>
    type === 'categorical' && /(student|name)/i.test(rawDataset.columns[index]),
  );
  const attendanceRanking = attendanceIndex >= 0 && studentIndex >= 0
    ? [...analysis.cleaned.rows.reduce((groups, row) => {
      const rawValue = row[attendanceIndex];
      const value = rawValue === null ? Number.NaN : Number(rawValue);
      if (!Number.isFinite(value)) return groups;
      const name = String(row[studentIndex] ?? 'Unknown');
      const current = groups.get(name) ?? { sum: 0, count: 0 };
      groups.set(name, { sum: current.sum + value, count: current.count + 1 });
      return groups;
    }, new Map<string, { sum: number; count: number }>()).entries()]
      .map(([name, values]) => ({ name, average: values.sum / values.count }))
      .sort((first, second) => second.average - first.average)
    : [];
  const cleaningColumnReport = filteredDataset.columns.map((column, index) => {
    const rawMissing = filteredDataset.rows.filter((row) => row[index] === null).length;
    const cleanedMissing = analysis.cleaned.rows.filter((row) => row[index] === null).length;
    const normalized = analysis.types[index] === 'numeric'
      ? filteredDataset.rows.some((row) => row[index] !== null && typeof row[index] !== 'number')
      : analysis.types[index] === 'date'
        ? filteredDataset.rows.some((row) => row[index] !== null)
        : false;
    return {
      column,
      type: analysis.types[index],
      rawMissing,
      cleanedMissing,
      filled: Math.max(0, rawMissing - cleanedMissing),
      normalized,
    };
  });

  return (
    <ThemeContext.Provider value={palette}>
    <SafeAreaView style={styles.safeArea}>
      <StatusBar style={isDarkMode ? 'light' : 'dark'} />
      <View style={styles.appFrame}>
        <View style={styles.topBar}>
          <View style={styles.brandMark}><AppLogo /></View>
          <View style={styles.brandCopy}>
            <Text style={styles.brandTitle}>Insight Analyst</Text>
            <Text style={styles.brandSubtitle} numberOfLines={1}>{user.email ?? 'GOOGLE ACCOUNT'}</Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Switch to ${isDarkMode ? 'light' : 'dark'} mode`}
            onPress={() => setIsDarkMode((current) => !current)}
            style={styles.themeAction}
          >
            <Text style={styles.themeActionText}>{isDarkMode ? 'Light' : 'Dark'}</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            disabled={busy || !workspaceReady}
            onPress={importFile}
            style={[styles.headerAction, (busy || !workspaceReady) && styles.buttonDisabled]}
          >
            <Text style={styles.headerActionText}>
              {!workspaceReady ? 'Loading…' : busy ? 'Opening…' : '+ Import'}
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Scan a table photo"
            accessibilityHint="Scan a table photo, review and correct the extracted cells, then import it into the dashboard."
            disabled={busy || !workspaceReady}
            onPress={openPhotoScan}
            style={[styles.scanHeaderAction, (busy || !workspaceReady) && styles.buttonDisabled]}
          >
            <ScanIcon />
            <Text style={styles.scanHeaderActionText}>Scan</Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={() => { void signOutAccount(); }} style={styles.signOutAction}>
            <Text style={styles.signOutActionText}>Sign out</Text>
          </Pressable>
        </View>

        <ScrollView contentContainerStyle={styles.screen} keyboardShouldPersistTaps="handled">
          <View style={styles.pageHeading}>
            <View style={styles.pageHeadingRow}>
              <View style={styles.pageHeadingCopy}>
                <Text style={styles.eyebrow}>{pageInfo[activeTab].eyebrow}</Text>
                <Text style={styles.pageTitle}>{pageInfo[activeTab].title}</Text>
                <Text style={styles.pageDescription}>{pageInfo[activeTab].description}</Text>
              </View>
              {busy || !workspaceReady
                ? <ActivityIndicator color={palette.accent} />
                : null}
            </View>
          </View>

          <View style={styles.datasetStrip}>
            <View style={styles.datasetIcon}><Text style={styles.datasetIconText}>DATA</Text></View>
            <View style={styles.datasetCopy}>
              <Text style={styles.datasetName} numberOfLines={1}>{sourceName}</Text>
              <Text style={styles.datasetMeta}>
                {filteredDataset.rows.length.toLocaleString()} of {rawDataset.rows.length.toLocaleString()} rows  ·  {rawDataset.columns.length} columns  ·  {
                  !workspaceReady ? 'Loading account settings'
                    : 'Dataset on this device · preferences sync to your account'
                }
              </Text>
            </View>
            <Pressable accessibilityRole="button" onPress={exportFile} style={styles.exportSmall}>
              <Text style={styles.exportSmallText}>Export</Text>
            </Pressable>
          </View>
          {fileError ? <Text style={styles.errorText}>{fileError}</Text> : null}
          {syncError ? <Text style={styles.errorText}>{syncError}</Text> : null}
          {settingsSyncError ? <Text style={styles.errorText}>{settingsSyncError}</Text> : null}

          <View style={styles.card}>
            <Pressable onPress={() => setFiltersExpanded((expanded) => !expanded)} style={styles.filterToggle}>
              <View>
                <Text style={styles.cardEyebrow}>DASHBOARD FILTERS</Text>
                <Text style={styles.cardTitle}>Filter the source data</Text>
              </View>
              <Text style={styles.textLinkLabel}>{filtersExpanded ? 'Hide' : 'Show'}</Text>
            </Pressable>
            {filtersExpanded ? (
              <>
                {dateColumn ? (
                  <View style={styles.filterField}>
                    <Text style={styles.filterLabel}>{dateColumn} range (YYYY-MM-DD)</Text>
                    <View style={styles.filterDateRow}>
                      <TextInput
                        accessibilityLabel="Filter start date"
                        value={filterStart}
                        onChangeText={setFilterStart}
                        placeholder="Start date"
                        placeholderTextColor={palette.muted}
                        keyboardType="numbers-and-punctuation"
                        maxLength={10}
                        style={styles.filterDateInput}
                      />
                      <TextInput
                        accessibilityLabel="Filter end date"
                        value={filterEnd}
                        onChangeText={setFilterEnd}
                        placeholder="End date"
                        placeholderTextColor={palette.muted}
                        keyboardType="numbers-and-punctuation"
                        maxLength={10}
                        style={styles.filterDateInput}
                      />
                    </View>
                  </View>
                ) : null}
                {categoryColumns.map((column) => {
                  const selected = categoryFilters[column];
                  const total = new Set(rawDataset.rows.map((row) => String(row[rawDataset.columns.indexOf(column)] ?? ''))).size;
                  return (
                    <View key={column} style={styles.filterField}>
                      <Text style={styles.filterLabel}>{column}</Text>
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => { setFilterModalColumn(column); setFilterSearch(''); }}
                        style={styles.filterOptionButton}
                      >
                        <Text style={styles.filterOptionText}>
                          {selected ? `${selected.length} of ${total} selected` : `All ${total} values`}
                        </Text>
                      </Pressable>
                    </View>
                  );
                })}
                <View style={styles.filterActions}>
                  <Pressable onPress={() => { setFilterStart(''); setFilterEnd(''); setCategoryFilters({}); }} style={styles.smallAction}>
                    <Text style={styles.smallActionText}>Clear filters</Text>
                  </Pressable>
                  <Text style={[styles.filterCount, { alignSelf: 'center' }]}>
                    {filteredDataset.rows.length.toLocaleString()} rows included
                  </Text>
                </View>
                {filterError ? <Text style={styles.errorText}>{filterError}</Text> : null}
                {!filterError && !filteredDataset.rows.length ? <Text style={styles.errorText}>The selected filters contain no rows.</Text> : null}
              </>
            ) : null}
          </View>

          <Modal
            visible={filterModalColumn !== null}
            transparent
            animationType="slide"
            onRequestClose={() => setFilterModalColumn(null)}
          >
            <View style={styles.modalBackdrop}>
              <View style={styles.modalCard}>
                <Text style={styles.modalTitle}>Filter {filterModalColumn}</Text>
                <TextInput
                  value={filterSearch}
                  onChangeText={setFilterSearch}
                  placeholder="Search values"
                  placeholderTextColor={palette.muted}
                  style={styles.input}
                />
                <View style={styles.filterActions}>
                  <Pressable
                    onPress={() => {
                      if (filterModalColumn) {
                        setCategoryFilters((current) => {
                          const next = { ...current };
                          delete next[filterModalColumn];
                          return next;
                        });
                      }
                    }}
                    style={styles.smallAction}
                  >
                    <Text style={styles.smallActionText}>Select all</Text>
                  </Pressable>
                  <Pressable
                    onPress={() => {
                      if (filterModalColumn) setCategoryFilters((current) => ({ ...current, [filterModalColumn]: [] }));
                    }}
                    style={styles.smallAction}
                  >
                    <Text style={styles.smallActionText}>Clear</Text>
                  </Pressable>
                </View>
                <ScrollView keyboardShouldPersistTaps="handled">
                  {visibleFilterOptions.map((value) => {
                    const selected = categoryFilters[filterModalColumn ?? ''];
                    const isSelected = !selected || selected.includes(value);
                    return (
                      <Pressable
                        key={value}
                        onPress={() => {
                          if (!filterModalColumn) return;
                          setCategoryFilters((current) => {
                            const all = filterOptions;
                            const currentValues = current[filterModalColumn] ?? all;
                            const nextValues = currentValues.includes(value)
                              ? currentValues.filter((item) => item !== value)
                              : [...currentValues, value];
                            return { ...current, [filterModalColumn]: nextValues };
                          });
                        }}
                        style={styles.dataRow}
                      >
                        <Text style={styles.dataPrimary}>{value || '(blank)'}</Text>
                        <Text style={styles.dataValue}>{isSelected ? 'Selected' : 'Hidden'}</Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>
                <ActionButton label="Done" onPress={() => setFilterModalColumn(null)} />
              </View>
            </View>
          </Modal>

        {activeTab === 'overview' ? (
          <View style={styles.content}>
            <SectionTitle eyebrow="SNAPSHOT" title="Dataset health" />
            <View style={styles.card}>
              <Text style={styles.cardEyebrow}>PHOTO TO TABLE</Text>
              <Text style={styles.cardTitle}>Scan a table photo</Text>
              <Text style={styles.cardDescription}>
                Photograph or upload a page. On-device OCR transcribes it; the extracted table replaces the current dataset and opens in the dashboard editor for review, cleaning, and export.
              </Text>
              <ActionButton label="Scan or upload a photo" onPress={openPhotoScan} secondary />
              {sourcePhotos.length ? (
                <Text style={styles.scanSourceNote}>
                  {sourcePhotos.length} source {sourcePhotos.length === 1 ? 'photo is' : 'photos are'} attached for Excel + photo export.
                </Text>
              ) : null}
            </View>
            <View style={styles.statsGrid}>
              <StatCard label="ROWS ANALYZED" value={analysis.cleaned.rows.length.toLocaleString()} note={`${filteredDataset.rows.length.toLocaleString()} filtered · ${rawDataset.rows.length.toLocaleString()} source`} />
              <StatCard label="COLUMNS" value={String(rawDataset.columns.length)} color={palette.blue} />
              <StatCard label="MISSING CELLS" value={analysis.missingAfter.toLocaleString()} note={analysis.missingAfter ? 'review data quality' : 'looking good'} color={analysis.missingAfter ? palette.orange : palette.accent} />
              <StatCard label="DUPLICATE ROWS" value={analysis.duplicatesAfter.toLocaleString()} note="in cleaned data" color={palette.blue} />
            </View>
            {isSourceDataEditing ? (
              <View style={styles.card}>
                <SectionTitle eyebrow="EDIT SCANNED DATA" title="Correct extracted rows" />
                <Text style={styles.cardDescription}>Edit source cells here. Dashboard charts, insights, and quality metrics update as you make changes.</Text>
                <SourceDataEditor dataset={rawDataset} onCellChange={updateSourceCell} rowLimit={sourceEditRowLimit} />
                {rawDataset.rows.length > sourceEditRowLimit ? (
                  <ActionButton
                    label={`Show next ${Math.min(100, rawDataset.rows.length - sourceEditRowLimit)} rows to edit`}
                    onPress={() => setSourceEditRowLimit((limit) => Math.min(limit + 100, rawDataset.rows.length))}
                    secondary
                  />
                ) : null}
                <ActionButton label="Done editing" onPress={() => setIsSourceDataEditing(false)} secondary />
              </View>
            ) : null}

            <View style={styles.card}>
              <SectionTitle eyebrow="KEY VISUALS" title="Trends & comparisons" />
              {overviewCharts.length ? overviewCharts.map((spec, index) => (
                <View key={`${spec.kind}-${index}`} style={styles.chartBlock}>
                  <Text style={styles.chartTitle}>{spec.title}</Text>
                  <DatasetChart dataset={analysis.cleaned} analysis={analysis} spec={spec} />
                </View>
              )) : <Text style={styles.mutedText}>Add a date or category column with numeric values to generate a chart.</Text>}
            </View>

            <View style={styles.card}>
              <SectionTitle eyebrow="WHAT STANDS OUT" title="Key findings" />
              {analysis.insights.length ? analysis.insights.slice(0, 4).map((insight, index) => (
                <View key={insight} style={styles.findingRow}>
                  <Text style={styles.findingIndex}>0{index + 1}</Text>
                  <Text style={styles.findingText}>{insight}</Text>
                </View>
              )) : <Text style={styles.mutedText}>Not enough information to generate findings.</Text>}
              <Pressable onPress={() => setActiveTab('insights')} style={styles.textLink}>
                <Text style={styles.textLinkLabel}>Explore all insights  ›</Text>
              </Pressable>
            </View>

            <View style={styles.card}>
              <SectionTitle eyebrow="CLEANED DATA" title="Export dataset" />
              <Text style={styles.cardDescription}>Export a cleaned CSV or an Excel workbook with source and cleaned data.</Text>
              <ActionButton label="Share cleaned CSV" onPress={exportFile} secondary />
              <ActionButton label="Export Excel workbook" onPress={() => { void exportWorkbook(); }} secondary />
              {sourcePhotos.length ? (
                <>
                  <ActionButton label="Export Excel + source photos (.ZIP)" onPress={() => { void exportWorkbook(true); }} secondary />
                  <Text style={styles.scanSourceNote}>The ZIP contains the Excel workbook and original scan images. The workbook is also available on its own above.</Text>
                </>
              ) : null}
            </View>
          </View>
        ) : null}

        {activeTab === 'insights' ? (
          <View style={styles.content}>
            <SectionTitle eyebrow="ANALYSIS" title="Explore your data" />
            <View style={styles.card}>
              <Text style={styles.cardEyebrow}>DATA ASSISTANT</Text>
              <Text style={styles.cardTitle}>Ask a quick question</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.questionList}>
                {QUESTIONS.map((question, index) => (
                  <Pressable
                    key={question}
                    onPress={() => setQuestionIndex(index)}
                    style={[styles.questionChip, questionIndex === index && styles.questionChipActive]}
                  >
                    <Text style={[styles.questionText, questionIndex === index && styles.questionTextActive]}>{question}</Text>
                  </Pressable>
                ))}
              </ScrollView>
              <View style={styles.answerBox}>
                <Text style={styles.answerLabel}>ANALYST ANSWER</Text>
                <Text style={styles.answerText}>{answerQuestion(filteredDataset, analysis, QUESTIONS[questionIndex])}</Text>
              </View>
            </View>

            <View style={styles.card}>
              <Text style={styles.cardEyebrow}>AI EXECUTIVE SUMMARY</Text>
              <Text style={styles.cardTitle}>A concise narrative</Text>
              <Text style={styles.cardDescription}>Optional. Only calculated statistics and findings are sent; uploaded rows stay on this device.</Text>
              <ChoiceGroup
                label="AI model"
                value={aiModel}
                options={[
                  { value: 'gpt-4o-mini', label: 'GPT-4o mini' },
                  { value: 'gpt-4.1-mini', label: 'GPT-4.1 mini' },
                ]}
                onChange={setAiModel}
              />
              <Text style={styles.filterLabel}>OpenAI API key (optional; summaries and photo extraction)</Text>
              <TextInput
                value={apiKey}
                onChangeText={setApiKey}
                placeholder="OpenAI API key"
                placeholderTextColor={palette.muted}
                secureTextEntry
                autoCapitalize="none"
                style={styles.input}
              />
              <ActionButton label={busy ? 'Generating...' : 'Generate summary'} onPress={generateSummary} disabled={busy} />
              {aiError ? <Text style={styles.errorText}>{aiError}</Text> : null}
              {aiSummary ? <Text style={styles.summaryText}>{aiSummary}</Text> : null}
            </View>

            <View style={styles.card}>
              <SectionTitle eyebrow="FINDINGS" title="Key findings" />
              {analysis.insights.length ? analysis.insights.map((insight, index) => (
                <View key={insight} style={styles.findingRow}>
                  <Text style={styles.findingIndex}>{String(index + 1).padStart(2, '0')}</Text>
                  <Text style={styles.findingText}>{insight}</Text>
                </View>
              )) : <Text style={styles.mutedText}>Not enough information to generate strong findings.</Text>}
            </View>

            {attendanceIndex >= 0 && studentIndex >= 0 ? (
              <View style={styles.card}>
                <SectionTitle eyebrow="STUDENT ATTENDANCE" title="Attendance watchlist" />
                <Text style={styles.cardDescription}>
                  Flag students whose average {rawDataset.columns[attendanceIndex]} is below the selected threshold.
                </Text>
                <View style={styles.thresholdRow}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Lower attendance threshold"
                    onPress={() => setAttendanceThreshold((value) => Math.max(0, value - 5))}
                    style={styles.smallAction}
                  >
                    <Text style={styles.smallActionText}>−</Text>
                  </Pressable>
                  <Text style={styles.thresholdValue}>{attendanceThreshold}%</Text>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Raise attendance threshold"
                    onPress={() => setAttendanceThreshold((value) => Math.min(100, value + 5))}
                    style={styles.smallAction}
                  >
                    <Text style={styles.smallActionText}>+</Text>
                  </Pressable>
                </View>
                {attendanceRanking.filter((item) => item.average < attendanceThreshold).length
                  ? <Text style={styles.errorText}>
                    {attendanceRanking.filter((item) => item.average < attendanceThreshold).length} student(s) are below the {attendanceThreshold}% threshold.
                  </Text>
                  : <Text style={styles.mutedText}>Everyone is at or above the {attendanceThreshold}% threshold.</Text>}
                {attendanceRanking.map((item) => (
                  <View key={item.name} style={styles.dataRow}>
                    <Text style={styles.dataPrimary}>{item.name}</Text>
                    <Text style={[styles.dataValue, item.average < attendanceThreshold && { color: palette.orange }]}>
                      {item.average.toFixed(2)}% · {item.average < attendanceThreshold ? 'Needs attention' : 'On track'}
                    </Text>
                  </View>
                ))}
              </View>
            ) : null}

            <View style={styles.card}>
              <SectionTitle eyebrow="PATTERNS" title="Correlations" />
              {analysis.correlations.length ? analysis.correlations.map((item) => (
                <View key={`${item.first}-${item.second}`} style={styles.dataRow}>
                  <Text style={styles.dataPrimary}>{item.first} / {item.second}</Text>
                  <Text style={[styles.dataValue, { color: item.value < 0 ? palette.orange : palette.accent }]}>{item.value.toFixed(2)}</Text>
                </View>
              )) : <Text style={styles.mutedText}>At least two numeric columns are needed.</Text>}
            </View>

            <View style={styles.card}>
              <SectionTitle eyebrow="ANOMALIES" title="Outlier detection" />
              {analysis.outliers.length ? analysis.outliers.map((item) => (
                <View key={item.column} style={styles.dataRow}>
                  <Text style={styles.dataPrimary}>{item.column}</Text>
                  <Text style={styles.dataValue}>{item.count}  ·  {item.percentage}%</Text>
                </View>
              )) : <Text style={styles.mutedText}>No suitable numeric outliers detected.</Text>}
            </View>

            <View style={styles.card}>
              <SectionTitle eyebrow="SEGMENTS" title="Clustering" />
              {analysis.clusters.available ? (
                <>
                  <Text style={styles.cardDescription}>K-means found {analysis.clusters.count} groups in the numeric data.</Text>
                  {analysis.clusters.sizes.map((size, index) => (
                    <View key={index} style={styles.dataRow}>
                      <Text style={styles.dataPrimary}>Group {index + 1}</Text>
                      <Text style={styles.dataValue}>{size} rows · {analysis.clusters.columns.map((column, columnIndex) =>
                        `${column}: ${analysis.clusters.summary[index][columnIndex].toLocaleString(undefined, { maximumFractionDigits: 2 })}`,
                      ).join(' · ')}</Text>
                    </View>
                  ))}
                </>
              ) : <Text style={styles.mutedText}>{analysis.clusters.reason}</Text>}
            </View>
          </View>
        ) : null}

        {activeTab === 'data' ? (
          <View style={styles.content}>
            <SectionTitle
              eyebrow={isSourceDataEditing ? 'EDIT SOURCE DATA' : 'CLEANED PREVIEW'}
              title={isSourceDataEditing ? 'Edit your rows' : 'Your rows'}
            />
            <View style={styles.card}>
              <Text style={styles.cardDescription}>
                {isSourceDataEditing
                  ? 'Edit source cells below. Dashboard charts, insights, and quality metrics update as you make changes.'
                  : 'Showing up to 100 rows after cleaning. Scroll sideways to see every column.'}
              </Text>
              <ActionButton
                label={isSourceDataEditing ? 'Done editing' : 'Edit source rows'}
                onPress={() => setIsSourceDataEditing((editing) => !editing)}
                secondary
              />
              {isSourceDataEditing ? (
                <SourceDataEditor dataset={rawDataset} onCellChange={updateSourceCell} rowLimit={sourceEditRowLimit} />
              ) : (
                <ScrollView horizontal showsHorizontalScrollIndicator>
                  <View>
                    <View style={[styles.tableRow, styles.tableHeader]}>
                      {analysis.cleaned.columns.map((column) => (
                        <Text key={column} style={[styles.tableCell, styles.tableHeaderText]} numberOfLines={1}>{column}</Text>
                      ))}
                    </View>
                    {analysis.cleaned.rows.slice(0, 100).map((row, rowIndex) => (
                      <View key={`row-${rowIndex}`} style={[styles.tableRow, rowIndex % 2 === 1 && styles.tableRowAlternate]}>
                        {row.map((cell, columnIndex) => (
                          <Text key={`${rowIndex}-${columnIndex}`} style={styles.tableCell} numberOfLines={1}>
                            {cell === null ? '—' : String(cell)}
                          </Text>
                        ))}
                      </View>
                    ))}
                  </View>
                </ScrollView>
              )}
              {(isSourceDataEditing ? rawDataset.rows.length : analysis.cleaned.rows.length) > 100 ? (
                <Text style={styles.chartFootnote}>
                  Showing {isSourceDataEditing
                    ? `${Math.min(sourceEditRowLimit, rawDataset.rows.length)} of ${rawDataset.rows.length.toLocaleString()}`
                    : `the first 100 of ${analysis.cleaned.rows.length.toLocaleString()}`} rows.
                </Text>
              ) : null}
              {isSourceDataEditing && rawDataset.rows.length > sourceEditRowLimit ? (
                <ActionButton
                  label={`Show next ${Math.min(100, rawDataset.rows.length - sourceEditRowLimit)} rows to edit`}
                  onPress={() => setSourceEditRowLimit((limit) => Math.min(limit + 100, rawDataset.rows.length))}
                  secondary
                />
              ) : null}
              <ActionButton label="Share cleaned CSV" onPress={exportFile} />
            </View>
          </View>
        ) : null}

        {activeTab === 'cleaning' ? (
          <View style={styles.content}>
            <SectionTitle eyebrow="CLEAN DATA" title="Where your data was cleaned" />
            <Text style={styles.cardDescription}>The report compares filtered source rows with the version used for analysis.</Text>
            <View style={styles.statsGrid}>
              <StatCard label="SOURCE ROWS" value={filteredDataset.rows.length.toLocaleString()} />
              <StatCard label="ROWS REMOVED" value={Math.max(0, filteredDataset.rows.length - analysis.cleaned.rows.length).toLocaleString()} color={palette.orange} />
              <StatCard label="MISSING CELLS FILLED" value={Math.max(0, analysis.missingBefore - analysis.missingAfter).toLocaleString()} color={palette.blue} />
              <StatCard label="CLEANED ROWS" value={analysis.cleaned.rows.length.toLocaleString()} />
            </View>

            <View style={styles.card}>
              <SectionTitle eyebrow="CLEANING REPORT" title="Column-level changes" />
              <Text style={styles.cardDescription}>Compare missing values and type normalization before and after cleaning.</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator>
                <View>
                  <View style={[styles.reportRow, styles.tableHeader]}>
                    {['Column', 'Type', 'Missing before', 'Missing after', 'Filled', 'Normalized'].map((label) => (
                      <Text key={label} style={[styles.reportCell, styles.tableHeaderText]}>{label}</Text>
                    ))}
                  </View>
                  {cleaningColumnReport.map((item, index) => (
                    <View key={item.column} style={[styles.reportRow, index % 2 === 1 && styles.tableRowAlternate]}>
                      {[item.column, item.type, String(item.rawMissing), String(item.cleanedMissing), String(item.filled), item.normalized ? 'Yes' : 'No'].map((value, cellIndex) => (
                        <Text key={`${item.column}-${cellIndex}`} style={[styles.reportCell, cellIndex === 0 && styles.tableCellEmphasis]} numberOfLines={1}>
                          {value}
                        </Text>
                      ))}
                    </View>
                  ))}
                </View>
              </ScrollView>
            </View>

            <View style={styles.card}>
              <SectionTitle eyebrow="CLEANING ACTIONS" title="Actions applied" />
              {analysis.cleaningLog.length ? analysis.cleaningLog.map((line) => (
                <View key={line} style={styles.logRow}>
                  <Text style={styles.logDot}>•</Text>
                  <Text style={styles.findingText}>{line}</Text>
                </View>
              )) : <Text style={styles.mutedText}>No cleaning changes were necessary.</Text>}
            </View>

            <View style={styles.card}>
              <SectionTitle eyebrow="BEFORE / AFTER" title="Cleaning comparison" />
              <Text style={styles.cardDescription}>The original source stays unchanged; edits appear in the cleaned result. Showing the first 20 filtered rows.</Text>
              {[{ label: 'Before cleaning', dataset: originalFilteredDataset }, { label: 'After cleaning', dataset: analysis.cleaned }].map((section) => (
                <View key={section.label} style={styles.comparisonSection}>
                  <Text style={styles.filterLabel}>{section.label}</Text>
                  <ScrollView horizontal showsHorizontalScrollIndicator>
                    <View>
                      <View style={[styles.tableRow, styles.tableHeader]}>
                        {section.dataset.columns.map((column) => (
                          <Text key={column} style={[styles.tableCell, styles.tableHeaderText]} numberOfLines={1}>{column}</Text>
                        ))}
                      </View>
                      {section.dataset.rows.slice(0, 20).map((row, rowIndex) => (
                        <View key={`${section.label}-${rowIndex}`} style={[styles.tableRow, rowIndex % 2 === 1 && styles.tableRowAlternate]}>
                          {row.map((cell, columnIndex) => (
                            <Text key={`${rowIndex}-${columnIndex}`} style={styles.tableCell} numberOfLines={1}>
                              {cell === null ? '—' : String(cell)}
                            </Text>
                          ))}
                        </View>
                      ))}
                    </View>
                  </ScrollView>
                </View>
              ))}
              <ActionButton label="Share cleaned CSV" onPress={exportFile} secondary />
            </View>
          </View>
        ) : null}

        {activeTab === 'quality' ? (
          <View style={styles.content}>
            <SectionTitle eyebrow="DATA QUALITY" title="Cleaning controls" />
            <View style={styles.card}>
              <Text style={styles.cardDescription}>Changes are applied locally and the analysis updates automatically.</Text>
              <View style={styles.switchRow}>
                <View style={styles.switchCopy}>
                  <Text style={styles.settingLabel}>Remove duplicate rows</Text>
                  <Text style={styles.settingHint}>Keep the first occurrence of each row.</Text>
                </View>
                <Switch
                  value={cleaningOptions.removeDuplicates}
                  onValueChange={(value) => updateOption('removeDuplicates', value)}
                  trackColor={{ false: palette.border, true: palette.accent }}
                  thumbColor={cleaningOptions.removeDuplicates ? palette.accent : palette.muted}
                />
              </View>
              <ChoiceGroup<FillOption>
                label="Numeric missing values"
                value={cleaningOptions.numericFill}
                options={[
                  { value: 'median', label: 'Median' },
                  { value: 'mean', label: 'Mean' },
                  { value: 'unchanged', label: 'Leave' },
                ]}
                onChange={(value) => updateOption('numericFill', value)}
              />
              <ChoiceGroup
                label="Categorical missing values"
                value={cleaningOptions.categoricalFill}
                options={[
                  { value: 'mode', label: 'Most common' },
                  { value: 'unknown', label: 'Unknown' },
                ]}
                onChange={(value) => updateOption('categoricalFill', value)}
              />
              <ChoiceGroup
                label="Date missing values"
                value={cleaningOptions.dateFill}
                options={[
                  { value: 'median', label: 'Median date' },
                  { value: 'unchanged', label: 'Leave' },
                ]}
                onChange={(value) => updateOption('dateFill', value)}
              />
            </View>

            <View style={styles.card}>
              <SectionTitle eyebrow="COLUMN PROFILE" title="Detected structure" />
              {analysis.profile.map((item) => (
                <View key={item.column} style={styles.profileRow}>
                  <View style={styles.profileHeading}>
                    <Text style={styles.dataPrimary}>{item.column}</Text>
                    <Text style={styles.typePill}>{item.type}</Text>
                  </View>
                  <Text style={styles.profileDetails}>{item.unique} unique  ·  {item.missing} missing</Text>
                  <Text style={styles.profileExample} numberOfLines={1}>Example: {item.example || 'No values'}</Text>
                </View>
              ))}
            </View>

            <View style={styles.card}>
              <SectionTitle eyebrow="CLEANING LOG" title="Actions applied" />
              {analysis.cleaningLog.length ? analysis.cleaningLog.map((line) => (
                <View key={line} style={styles.logRow}>
                  <Text style={styles.logDot}>•</Text>
                  <Text style={styles.findingText}>{line}</Text>
                </View>
              )) : <Text style={styles.mutedText}>No cleaning changes were necessary.</Text>}
              <ActionButton label="Share cleaned CSV" onPress={exportFile} secondary />
            </View>
          </View>
        ) : null}

          <View style={styles.appFooter}>
            <View style={styles.footerIdentity}>
              <AppLogo size={60} />
              <View style={styles.footerBrandCopy}>
                <Text style={styles.footerAppName}>Insight Analyst</Text>
                <Text style={styles.footerCredit}>
                  Built by <Text style={styles.footerName}>Nayan Gharat</Text>
                </Text>
              </View>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="About Insight Analyst"
              onPress={() => setAboutVisible(true)}
              style={styles.footerAboutButton}
            >
              <Text style={styles.footerAboutText}>About the app</Text>
              <Text style={styles.footerAboutArrow}>›</Text>
            </Pressable>
          </View>
        </ScrollView>
        <Modal
          visible={scanModalVisible}
          transparent
          animationType="slide"
          onRequestClose={closePhotoScan}
        >
          <View style={[styles.modalBackdrop, wideScanReview && styles.modalBackdropWide]}>
            <View style={[
              styles.modalCard,
              styles.scanModalCard,
              wideScanReview && styles.scanModalCardWide,
            ]}>
              <ScrollView keyboardShouldPersistTaps="handled">
                {scanReviewDataset && scanPhoto ? (
                  <>
                    <Text style={styles.cardEyebrow}>CHECK BEFORE IMPORT</Text>
                    <Text style={styles.modalTitle}>Review scanned table</Text>
                    <Text style={styles.cardDescription}>
                      Compare the cells with the photo and tap any value to correct it. Your current dataset will not change until you import this table.
                    </Text>
                    <View style={[styles.scanReviewLayout, wideScanReview && styles.scanReviewLayoutWide]}>
                      <View style={[styles.scanReviewPane, wideScanReview && styles.scanReviewImagePaneWide]}>
                        <Text style={styles.scanReviewPaneTitle}>Original image</Text>
                        <Image
                          source={{ uri: `data:${scanPhoto.mimeType};base64,${scanPhoto.base64}` }}
                          resizeMode="contain"
                          style={[styles.scanPreview, wideScanReview && styles.scanPreviewWide]}
                          accessibilityLabel={`Source image to compare with extracted table: ${scanPhoto.fileName}`}
                        />
                        <Text style={styles.scanReviewNote}>{scanPhoto.fileName}</Text>
                      </View>
                      <View style={[styles.scanReviewPane, wideScanReview && styles.scanReviewTablePaneWide]}>
                        <Text style={styles.scanReviewPaneTitle}>Editable extraction</Text>
                        <Text style={styles.scanReviewNote}>
                          {scanReviewDataset.rows.length} rows · {scanReviewDataset.columns.length} columns · {
                            scanReviewDataset.rows.reduce(
                              (count, row) => count + row.filter((cell) => cell === null || cell === '').length,
                              0,
                            )
                          } blank cells · {
                            scanCellWarnings.filter((warning) => warning.reason === 'low-confidence').length
                          } low-confidence cells · {
                            scanCellWarnings.filter((warning) => warning.reason === 'merged-cell').length
                          } cells in detected merged spans.
                        </Text>
                        <Text style={styles.scanReviewLegend}>
                          Amber marks blank or low-confidence cells; blue marks detected merged cells. Not every OCR path provides confidence, so unmarked values still need review.
                        </Text>
                        <SourceDataEditor
                          dataset={scanReviewDataset}
                          onCellChange={updateScanReviewCell}
                          onColumnChange={updateScanReviewColumn}
                          rowLimit={sourceEditRowLimit}
                          warnings={scanCellWarnings}
                        />
                        {scanReviewDataset.rows.length > sourceEditRowLimit ? (
                          <ActionButton
                            label={`Show next ${Math.min(100, scanReviewDataset.rows.length - sourceEditRowLimit)} rows`}
                            onPress={() => setSourceEditRowLimit((limit) => Math.min(limit + 100, scanReviewDataset.rows.length))}
                            secondary
                          />
                        ) : null}
                      </View>
                    </View>
                    <PhotoAiFallbackPanel
                      consent={scanAiConsent}
                      busy={busy}
                      apiKey={apiKey}
                      error={scanAiError}
                      onConsentChange={(value) => {
                        setScanAiConsent(value);
                        setScanAiError('');
                      }}
                      onApiKeyChange={setApiKey}
                      onRetry={() => { void retryPhotoScanWithAi(); }}
                    />
                    <ActionButton label="Import table into dashboard" onPress={confirmPhotoScan} disabled={busy} />
                    <ActionButton
                      label="Scan a different photo"
                      onPress={() => {
                        setScanReviewDataset(null);
                        setScanCellWarnings([]);
                        setScanPhoto(null);
                        setScanAiConsent(false);
                        setScanAiError('');
                        setScanError('');
                      }}
                      secondary
                      disabled={busy}
                    />
                    <ActionButton label="Cancel scan" onPress={closePhotoScan} secondary disabled={busy} />
                  </>
                ) : (
                  <>
                    <Text style={styles.cardEyebrow}>PHOTO TO TABLE</Text>
                    <Text style={styles.modalTitle}>Scan a table photo</Text>
                    <Text style={styles.cardDescription}>
                      Choose or take a clear photo. Review and correct the extracted table before importing it into your dashboard.
                    </Text>
                    <View style={styles.scanConsentRow}>
                      <Switch
                        value={scanConsent}
                        onValueChange={setScanConsent}
                        trackColor={{ false: palette.border, true: palette.accent }}
                        thumbColor={palette.surface}
                        accessibilityLabel="Confirm that I will review the on-device OCR transcription"
                      />
                      <Text style={styles.scanConsentText}>
                        I understand text recognition can misread printed text or handwriting, and I will check the extracted table before importing it.
                      </Text>
                    </View>
                    <Text style={styles.scanPrivacyNote}>
                      Local OCR runs on this device. The optional OpenAI fallback on the review screen sends the photo directly to OpenAI only after separate consent and may incur API charges. Keep the image clear, straight, and well lit for better results.
                    </Text>
                    <View style={styles.scanSourceActions}>
                      <ActionButton
                        label={busy ? 'Scanning…' : 'Take photo & scan'}
                        onPress={() => { void chooseScanPhoto('camera'); }}
                        secondary
                        disabled={busy || !scanConsent}
                      />
                      <ActionButton
                        label={busy ? 'Scanning…' : 'Upload photo & scan'}
                        onPress={() => { void chooseScanPhoto('library'); }}
                        secondary
                        disabled={busy || !scanConsent}
                      />
                    </View>
                    {busy ? (
                      <View style={styles.scanProgress}>
                        <ActivityIndicator color={palette.accent} />
                        <Text style={styles.scanReviewNote}>Reading the photo and preparing a table to review…</Text>
                      </View>
                    ) : null}
                    {scanPhoto ? (
                      <>
                        <Image
                          source={{ uri: `data:${scanPhoto.mimeType};base64,${scanPhoto.base64}` }}
                          resizeMode="contain"
                          style={styles.scanPreview}
                          accessibilityLabel={`Selected source image: ${scanPhoto.fileName}`}
                        />
                        <Text style={styles.scanFileName}>{scanPhoto.fileName}</Text>
                        <PhotoAiFallbackPanel
                          consent={scanAiConsent}
                          busy={busy}
                          apiKey={apiKey}
                          error={scanAiError}
                          onConsentChange={(value) => {
                            setScanAiConsent(value);
                            setScanAiError('');
                          }}
                          onApiKeyChange={setApiKey}
                          onRetry={() => { void retryPhotoScanWithAi(); }}
                        />
                      </>
                    ) : null}
                    {scanError ? <Text style={styles.errorText}>{scanError}</Text> : null}
                    <ActionButton label="Cancel" onPress={closePhotoScan} secondary disabled={busy} />
                  </>
                )}
              </ScrollView>
            </View>
          </View>
        </Modal>
        <Modal
          visible={aboutVisible}
          transparent
          animationType="slide"
          onRequestClose={() => setAboutVisible(false)}
        >
          <View style={styles.modalBackdrop}>
            <View style={styles.modalCard}>
              <View style={styles.aboutBrand}>
                <AppLogo size={108} />
                <View style={styles.aboutBrandCopy}>
                  <Text style={styles.cardEyebrow}>ABOUT THE APP</Text>
                  <Text style={[styles.modalTitle, styles.aboutBrandTitle]}>Insight Analyst</Text>
                </View>
              </View>
              <Text style={styles.aboutTagline}>A clearer view of your data</Text>
              <Text style={styles.cardDescription}>
                Insight Analyst turns spreadsheets and table photos into useful summaries, visual insights, and cleaned exports.
              </Text>
              <View style={styles.aboutFeatureList}>
                {[
                  'Import CSV and Excel files, then automatically detect column types.',
                  'Review data quality, apply cleaning options, and explore charts and patterns.',
                  'Filter your data and export a cleaned CSV whenever you need it.',
                ].map((feature) => (
                  <View key={feature} style={styles.aboutFeatureRow}>
                    <Text style={styles.aboutFeatureMarker}>•</Text>
                    <Text style={styles.aboutFeatureText}>{feature}</Text>
                  </View>
                ))}
              </View>
              <Text style={styles.aboutPrivacyNote}>
                Datasets and local photo transcription stay on your device; preferences sync to Firebase. The optional OpenAI photo retry sends an image only after per-scan consent and may incur API charges. AI summaries send calculated statistics and findings, not original dataset rows. Source photos stay in the current session and can be exported with the workbook.
              </Text>
              <Text style={styles.aboutCredit}>Built by Nayan Gharat</Text>
              <ActionButton label="Close" onPress={() => setAboutVisible(false)} secondary />
            </View>
          </View>
        </Modal>
        <View style={styles.bottomBar}>
          {tabs.map((tab) => {
            const active = activeTab === tab.key;
            return (
              <Pressable
                key={tab.key}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                onPress={() => setActiveTab(tab.key)}
                style={styles.bottomTab}
              >
                <View style={[styles.bottomTabIcon, active && styles.bottomTabIconActive]}>
                  <TabIcon tab={tab.key} active={active} />
                </View>
                <Text style={[styles.bottomTabText, active && styles.bottomTabTextActive]}>{tab.label}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>
    </SafeAreaView>
    </ThemeContext.Provider>
  );
}

export default App;

function createStyles(palette: Palette) {
  return StyleSheet.create({
    safeArea: { flex: 1, backgroundColor: palette.background },
    appFrame: { flex: 1, backgroundColor: palette.background },
    screen: { alignSelf: 'center', width: '100%', maxWidth: 1040, paddingHorizontal: 20, paddingTop: 18, paddingBottom: 36 },
    appFooter: { marginTop: 26, paddingTop: 16, borderTopWidth: 1, borderTopColor: palette.border, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 },
    footerIdentity: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    footerBrandCopy: { gap: 3 },
    footerAppName: { color: palette.text, fontSize: 13, fontWeight: '800' },
    footerCredit: { color: palette.muted, fontSize: 11 },
    footerName: { color: palette.text, fontWeight: '700' },
    footerAboutButton: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingVertical: 7, paddingHorizontal: 10, borderRadius: 10, backgroundColor: palette.accentSoft },
    footerAboutText: { color: palette.accent, fontSize: 11, fontWeight: '700' },
    footerAboutArrow: { color: palette.accent, fontSize: 16, lineHeight: 16 },
    aboutBrand: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 12 },
    aboutBrandCopy: { flex: 1 },
    aboutBrandTitle: { marginBottom: 0 },
    aboutTagline: { color: palette.text, fontSize: 16, fontWeight: '800', marginBottom: 4 },
    aboutFeatureList: { gap: 10, marginBottom: 14 },
    aboutFeatureRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 9 },
    aboutFeatureMarker: { color: palette.accent, fontSize: 14, lineHeight: 20 },
    aboutFeatureText: { flex: 1, color: palette.text, fontSize: 12, lineHeight: 19 },
    aboutPrivacyNote: { color: palette.muted, backgroundColor: palette.accentSoft, borderRadius: 12, padding: 12, fontSize: 11, lineHeight: 17, marginBottom: 12 },
    aboutCredit: { color: palette.muted, fontSize: 11, fontWeight: '700', marginBottom: 14 },
    scanModalCard: { maxHeight: '92%' },
    scanModalCardWide: { width: '96%', maxWidth: 1500, alignSelf: 'center', borderRadius: 20 },
    modalBackdropWide: { justifyContent: 'center', paddingHorizontal: 12 },
    scanReviewLayout: { gap: 12, marginBottom: 14 },
    scanReviewLayoutWide: { flexDirection: 'row', alignItems: 'flex-start' },
    scanReviewPane: { gap: 6 },
    scanReviewImagePaneWide: { flex: 1, minWidth: 0 },
    scanReviewTablePaneWide: { flex: 1.5, minWidth: 0 },
    scanReviewPaneTitle: { color: palette.text, fontSize: 12, fontWeight: '800' },
    scanSourceActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 9, marginBottom: 12 },
    scanProgress: { flexDirection: 'row', alignItems: 'center', gap: 9, paddingVertical: 12 },
    scanPreview: { width: '100%', height: 190, backgroundColor: palette.surfaceRaised, borderRadius: 12, marginBottom: 8 },
    scanPreviewWide: { height: 460 },
    scanFileName: { color: palette.muted, fontSize: 11, marginBottom: 12 },
    scanConsentRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginVertical: 8 },
    scanConsentText: { flex: 1, color: palette.text, fontSize: 11, lineHeight: 16 },
    scanPrivacyNote: { color: palette.orange, fontSize: 11, lineHeight: 16, marginBottom: 12 },
    scanReviewNote: { color: palette.muted, fontSize: 11, lineHeight: 16 },
    scanReviewLegend: { color: palette.muted, fontSize: 10, lineHeight: 15, marginBottom: 4 },
    cloudScanPanel: { backgroundColor: palette.surfaceRaised, borderWidth: 1, borderColor: palette.border, borderRadius: 14, padding: 14, marginBottom: 14 },
    cloudScanTitle: { color: palette.text, fontSize: 14, fontWeight: '800', marginBottom: 5 },
    scanSourceNote: { color: palette.muted, fontSize: 10, lineHeight: 15, marginTop: 9 },
    topBar: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: palette.border, backgroundColor: palette.surface },
    brandMark: { width: 44, height: 44 },
    brandCopy: { marginLeft: 12, flex: 1 },
    brandTitle: { color: palette.text, fontSize: 18, fontWeight: '800', letterSpacing: -0.4 },
    brandSubtitle: { color: palette.muted, fontSize: 8, letterSpacing: 1, marginTop: 4, fontWeight: '800' },
    headerAction: { paddingVertical: 11, paddingHorizontal: 14, borderRadius: 12, backgroundColor: palette.accent, minWidth: 82, alignItems: 'center' },
    headerActionText: { color: palette.background, fontSize: 12, fontWeight: '800' },
    scanHeaderAction: { minHeight: 40, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, paddingHorizontal: 9, borderRadius: 11, borderWidth: 1, borderColor: palette.border, backgroundColor: palette.accentSoft },
    scanHeaderActionText: { color: palette.accent, fontSize: 11, fontWeight: '800' },
    signOutAction: { paddingVertical: 9, paddingHorizontal: 8, marginLeft: 5 },
    signOutActionText: { color: palette.muted, fontSize: 10, fontWeight: '700' },
    themeAction: { paddingVertical: 10, paddingHorizontal: 10, borderRadius: 11, borderWidth: 1, borderColor: palette.border, marginRight: 8, backgroundColor: palette.surfaceRaised },
    themeActionText: { color: palette.text, fontSize: 11, fontWeight: '700' },
    pageHeading: { marginBottom: 20 },
    pageHeadingRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    pageHeadingCopy: { flex: 1 },
    pageTitle: { color: palette.text, fontSize: 32, lineHeight: 38, fontWeight: '800', letterSpacing: -0.9 },
    pageDescription: { color: palette.muted, fontSize: 14, lineHeight: 21, marginTop: 6 },
    datasetIcon: { width: 44, height: 44, borderRadius: 13, backgroundColor: palette.accentSoft, alignItems: 'center', justifyContent: 'center' },
    datasetIconText: { color: palette.accent, fontSize: 9, fontWeight: '900', letterSpacing: 0.4 },
    eyebrow: { color: palette.accent, fontSize: 10, letterSpacing: 1.35, fontWeight: '800', marginBottom: 6 },
    button: { minHeight: 48, borderRadius: 13, paddingVertical: 13, paddingHorizontal: 16, backgroundColor: palette.accent, alignItems: 'center', justifyContent: 'center', flexGrow: 1 },
    buttonSecondary: { backgroundColor: palette.surfaceRaised, borderWidth: 1, borderColor: palette.border },
    buttonDisabled: { opacity: 0.58 },
    buttonPressed: { opacity: 0.8 },
    buttonText: { color: palette.background, fontSize: 13, fontWeight: '800' },
    buttonTextSecondary: { color: palette.text },
    datasetStrip: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: palette.surface, borderRadius: 17, borderWidth: 1, borderColor: palette.border, padding: 15, marginBottom: 14, shadowColor: '#183246', shadowOpacity: 0.045, shadowRadius: 14, shadowOffset: { width: 0, height: 4 }, elevation: 2 },
    datasetCopy: { flex: 1 },
    datasetName: { color: palette.text, fontWeight: '800', fontSize: 14 },
    datasetMeta: { color: palette.muted, fontSize: 10, marginTop: 5 },
    exportSmall: { paddingVertical: 10, paddingHorizontal: 14, borderRadius: 11, backgroundColor: palette.accentSoft },
    exportSmallText: { color: palette.accent, fontSize: 11, fontWeight: '800' },
    content: { gap: 16 },
    sectionHeading: { marginBottom: 10 },
    sectionTitle: { color: palette.text, fontSize: 21, fontWeight: '800', letterSpacing: -0.4 },
    statsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
    statCard: { width: '48%', flexGrow: 1, minHeight: 112, backgroundColor: palette.surface, borderWidth: 1, borderColor: palette.border, borderRadius: 18, padding: 17, shadowColor: '#183246', shadowOpacity: 0.045, shadowRadius: 14, shadowOffset: { width: 0, height: 4 }, elevation: 2 },
    statHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6 },
    statLabel: { color: palette.muted, fontSize: 9, fontWeight: '800', letterSpacing: 0.85 },
    statMarker: { width: 7, height: 7, borderRadius: 4 },
    statValue: { fontSize: 28, fontWeight: '800', marginTop: 10, letterSpacing: -0.7 },
    statNote: { color: palette.muted, fontSize: 10, marginTop: 4 },
    card: { backgroundColor: palette.surface, borderWidth: 1, borderColor: palette.border, borderRadius: 19, padding: 19, shadowColor: '#183246', shadowOpacity: 0.045, shadowRadius: 14, shadowOffset: { width: 0, height: 4 }, elevation: 2 },
    cardEyebrow: { color: palette.accent, fontSize: 10, letterSpacing: 1.15, fontWeight: '800', marginBottom: 7 },
    cardTitle: { color: palette.text, fontSize: 18, fontWeight: '800' },
    cardDescription: { color: palette.muted, fontSize: 13, lineHeight: 19, marginTop: 5, marginBottom: 14 },
    chartSubtitle: { color: palette.muted, fontSize: 11, marginTop: 1, marginBottom: 3 },
    chartFootnote: { color: palette.muted, fontSize: 10, marginTop: 8 },
    chartBlock: { borderTopWidth: 1, borderTopColor: palette.border, paddingTop: 15, marginTop: 10 },
    chartTitle: { color: palette.text, fontSize: 14, fontWeight: '700', marginBottom: 5 },
    mutedText: { color: palette.muted, fontSize: 13, lineHeight: 20 },
    findingRow: { flexDirection: 'row', gap: 11, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: palette.border },
    findingIndex: { color: palette.accent, fontSize: 10, fontWeight: '800', paddingTop: 2 },
    findingText: { flex: 1, color: palette.text, fontSize: 13, lineHeight: 19 },
    textLink: { marginTop: 12, alignSelf: 'flex-start' },
    textLinkLabel: { color: palette.accent, fontSize: 11, fontWeight: '700' },
    questionList: { gap: 7, paddingVertical: 12 },
    questionChip: { maxWidth: 190, borderRadius: 11, borderWidth: 1, borderColor: palette.border, paddingVertical: 9, paddingHorizontal: 12, backgroundColor: palette.surfaceRaised },
    questionChipActive: { borderColor: palette.accent, backgroundColor: palette.accentSoft },
    questionText: { color: palette.muted, fontSize: 11 },
    questionTextActive: { color: palette.accent },
    answerBox: { backgroundColor: palette.accentSoft, borderRadius: 14, padding: 15, borderLeftWidth: 3, borderLeftColor: palette.accent },
    answerLabel: { color: palette.accent, fontSize: 9, fontWeight: '800', letterSpacing: 1, marginBottom: 7 },
    answerText: { color: palette.text, fontSize: 13, lineHeight: 20 },
    input: { backgroundColor: palette.surfaceRaised, borderWidth: 1, borderColor: palette.border, borderRadius: 12, color: palette.text, fontSize: 14, paddingHorizontal: 14, paddingVertical: 13, marginBottom: 10 },
    errorText: { color: palette.red, fontSize: 12, lineHeight: 18, marginTop: 8 },
    summaryText: { color: palette.text, fontSize: 13, lineHeight: 20, marginTop: 14 },
    dataRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderTopWidth: 1, borderTopColor: palette.border, paddingVertical: 12, gap: 10 },
    dataPrimary: { color: palette.text, fontSize: 13, fontWeight: '600', flexShrink: 1 },
    dataValue: { color: palette.accent, fontSize: 12, fontWeight: '700', textAlign: 'right' },
    tableRow: { flexDirection: 'row', minHeight: 38, alignItems: 'center' },
    tableHeader: { backgroundColor: palette.surfaceRaised, borderTopLeftRadius: 8, borderTopRightRadius: 8 },
    tableRowAlternate: { backgroundColor: palette.surfaceRaised },
    tableCell: { color: palette.text, width: 112, paddingHorizontal: 9, fontSize: 11 },
    tableEditCell: { color: palette.text, width: 112, minHeight: 38, borderWidth: 1, borderColor: palette.border, borderRadius: 6, backgroundColor: palette.surface, paddingHorizontal: 8, paddingVertical: 6, fontSize: 11 },
    scanUncertainCell: { borderColor: palette.orange, borderWidth: 2, backgroundColor: palette.orange + '18' },
    scanMergedCell: { borderColor: palette.blue, borderWidth: 2 },
    tableHeaderText: { color: palette.accent, fontWeight: '800' },
    switchRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderTopWidth: 1, borderTopColor: palette.border, paddingVertical: 13 },
    switchCopy: { flex: 1, paddingRight: 10 },
    settingLabel: { color: palette.text, fontSize: 13, fontWeight: '700' },
    settingHint: { color: palette.muted, fontSize: 11, marginTop: 4 },
    choiceBlock: { borderTopWidth: 1, borderTopColor: palette.border, paddingVertical: 14 },
    choiceRow: { flexDirection: 'row', gap: 7, marginTop: 10 },
    choice: { flexGrow: 1, alignItems: 'center', borderRadius: 9, borderWidth: 1, borderColor: palette.border, backgroundColor: palette.surfaceRaised, paddingVertical: 10, paddingHorizontal: 9 },
    choiceSelected: { borderColor: palette.accent, backgroundColor: palette.surfaceRaised },
    choiceText: { color: palette.muted, fontSize: 10, fontWeight: '600' },
    choiceTextSelected: { color: palette.accent },
    profileRow: { borderTopWidth: 1, borderTopColor: palette.border, paddingVertical: 11 },
    profileHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
    typePill: { color: palette.blue, backgroundColor: palette.surfaceRaised, borderRadius: 8, overflow: 'hidden', paddingVertical: 5, paddingHorizontal: 8, fontSize: 9, fontWeight: '700' },
    profileDetails: { color: palette.muted, fontSize: 11, marginTop: 5 },
    profileExample: { color: palette.text, fontSize: 11, marginTop: 5 },
    logRow: { flexDirection: 'row', gap: 8, paddingVertical: 7 },
    logDot: { color: palette.accent, fontSize: 12 },
    bottomBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around', backgroundColor: palette.surface, borderTopWidth: 1, borderTopColor: palette.border, paddingTop: 9, paddingBottom: 6, shadowColor: '#183246', shadowOpacity: 0.035, shadowRadius: 12, shadowOffset: { width: 0, height: -3 }, elevation: 8 },
    bottomTab: { minWidth: 70, alignItems: 'center', justifyContent: 'center', gap: 4, paddingHorizontal: 7, paddingVertical: 3 },
    bottomTabIcon: { width: 38, height: 29, alignItems: 'center', justifyContent: 'center', borderRadius: 11 },
    bottomTabIconActive: { backgroundColor: palette.accentSoft },
    bottomTabText: { color: palette.muted, fontSize: 10, fontWeight: '600' },
    bottomTabTextActive: { color: palette.accent, fontWeight: '800' },
    filterHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    filterToggle: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    filterField: { marginTop: 12 },
    filterLabel: { color: palette.text, fontSize: 12, fontWeight: '700', marginBottom: 7 },
    filterDateRow: { gap: 8 },
    filterDateInput: { width: '100%', backgroundColor: palette.surfaceRaised, borderWidth: 1, borderColor: palette.border, borderRadius: 11, color: palette.text, paddingHorizontal: 12, paddingVertical: 11, fontSize: 12 },
    filterOptionButton: { backgroundColor: palette.surfaceRaised, borderRadius: 11, borderWidth: 1, borderColor: palette.border, padding: 12, marginTop: 7 },
    filterOptionText: { color: palette.text, fontSize: 12, fontWeight: '600' },
    filterCount: { color: palette.muted, fontSize: 10, marginTop: 3 },
    filterActions: { flexDirection: 'row', gap: 8, marginTop: 12 },
    smallAction: { paddingHorizontal: 13, paddingVertical: 10, borderRadius: 11, borderWidth: 1, borderColor: palette.border, backgroundColor: palette.surfaceRaised },
    smallActionText: { color: palette.accent, fontSize: 11, fontWeight: '700' },
    modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end' },
    modalCard: { maxHeight: '85%', backgroundColor: palette.surface, borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 20 },
    modalTitle: { color: palette.text, fontSize: 18, fontWeight: '800', marginBottom: 12 },
    horizontalBarRow: { flexDirection: 'row', alignItems: 'center', gap: 7, marginTop: 8 },
    horizontalBarLabel: { width: 76, color: palette.text, fontSize: 10 },
    horizontalBarTrack: { flex: 1, height: 9, borderRadius: 5, backgroundColor: palette.surfaceRaised, overflow: 'hidden' },
    horizontalBarFill: { height: '100%', borderRadius: 5 },
    horizontalBarValue: { width: 55, color: palette.muted, fontSize: 9, textAlign: 'right' },
    thresholdRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginVertical: 10 },
    thresholdValue: { color: palette.accent, fontWeight: '800', fontSize: 16 },
    reportLabel: { color: palette.muted, fontSize: 9, fontWeight: '700', letterSpacing: 0.4 },
    reportRow: { flexDirection: 'row', minHeight: 38, alignItems: 'center' },
    reportCell: { color: palette.text, width: 106, paddingHorizontal: 8, fontSize: 10 },
    tableCellEmphasis: { fontWeight: '700' },
    comparisonSection: { marginTop: 14 },
  });
}
