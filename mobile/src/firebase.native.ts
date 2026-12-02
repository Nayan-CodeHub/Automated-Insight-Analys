import AsyncStorage from '@react-native-async-storage/async-storage';
import { FirebaseError } from 'firebase/app';
import {
  getAuth,
  getReactNativePersistence,
  initializeAuth,
} from 'firebase/auth';
import { firebaseApp, firebaseConfigured, firebaseDb } from './firebaseApp';

export * from './firebaseApp';

let firebaseAuth = null;
if (firebaseConfigured && firebaseApp) {
  try {
    firebaseAuth = initializeAuth(firebaseApp, {
      persistence: getReactNativePersistence(AsyncStorage),
    });
  } catch (error) {
    if (!(error instanceof FirebaseError) || error.code !== 'auth/already-initialized') {
      throw error;
    }
    firebaseAuth = getAuth(firebaseApp);
  }
}

export { firebaseAuth, firebaseDb };
