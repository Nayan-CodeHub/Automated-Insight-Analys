import { getAuth } from 'firebase/auth';
import { firebaseApp, firebaseConfigured, firebaseDb } from './firebaseApp';

export * from './firebaseApp';

export const firebaseAuth = firebaseConfigured && firebaseApp ? getAuth(firebaseApp) : null;
export { firebaseDb };
