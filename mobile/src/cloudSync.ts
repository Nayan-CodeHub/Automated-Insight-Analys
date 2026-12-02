import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import type { CleaningOptions } from './analysis';
import { firebaseDb } from './firebase';

export type SyncedSettings = {
  isDarkMode: boolean;
  cleaningOptions: CleaningOptions;
  aiModel: string;
  attendanceThreshold: number;
};

export type SyncedWorkspace = {
  settings: Partial<SyncedSettings> | null;
};

function requireCloudDatabase(): NonNullable<typeof firebaseDb> {
  if (!firebaseDb) {
    throw new Error('Firebase Firestore is not configured.');
  }
  return firebaseDb;
}

function readSettings(value: unknown): Partial<SyncedSettings> | null {
  if (!value || typeof value !== 'object') return null;
  const candidate = value as Record<string, unknown>;
  const settings: Partial<SyncedSettings> = {};

  if (typeof candidate.isDarkMode === 'boolean') settings.isDarkMode = candidate.isDarkMode;
  if (typeof candidate.aiModel === 'string') settings.aiModel = candidate.aiModel;
  if (typeof candidate.attendanceThreshold === 'number' && Number.isFinite(candidate.attendanceThreshold)) {
    settings.attendanceThreshold = Math.max(0, Math.min(100, candidate.attendanceThreshold));
  }

  const cleaning = candidate.cleaningOptions;
  if (cleaning && typeof cleaning === 'object') {
    const options = cleaning as Record<string, unknown>;
    if (
      typeof options.removeDuplicates === 'boolean'
      && (options.numericFill === 'median' || options.numericFill === 'mean' || options.numericFill === 'unchanged')
      && (options.categoricalFill === 'mode' || options.categoricalFill === 'unknown')
      && (options.dateFill === 'median' || options.dateFill === 'unchanged')
    ) {
      settings.cleaningOptions = {
        removeDuplicates: options.removeDuplicates,
        numericFill: options.numericFill,
        categoricalFill: options.categoricalFill,
        dateFill: options.dateFill,
      };
    }
  }

  return Object.keys(settings).length ? settings : null;
}

export async function loadSyncedWorkspace(uid: string): Promise<SyncedWorkspace | null> {
  const db = requireCloudDatabase();
  const workspaceRef = doc(db, 'users', uid, 'workspace', 'current');
  const snapshot = await getDoc(workspaceRef);
  if (!snapshot.exists()) return null;

  const data = snapshot.data();
  return { settings: readSettings(data.settings) };
}

export async function saveUserSettings(uid: string, settings: SyncedSettings): Promise<void> {
  const db = requireCloudDatabase();
  await setDoc(
    doc(db, 'users', uid, 'workspace', 'current'),
    { settings, updatedAt: serverTimestamp() },
    { merge: true },
  );
}
