import { useCallback, useEffect, useState } from 'react';
import { useIdTokenAuthRequest } from 'expo-auth-session/providers/google';
import * as WebBrowser from 'expo-web-browser';
import {
  GoogleAuthProvider,
  getRedirectResult,
  onAuthStateChanged,
  signInWithCredential,
  signInWithPopup,
  signInWithRedirect,
  signOut as firebaseSignOut,
  type User,
} from 'firebase/auth';
import { Platform } from 'react-native';
import { firebaseAuth, firebaseConfigured, googleClientIds, missingFirebaseConfig } from './firebase';

WebBrowser.maybeCompleteAuthSession();

const redirectPendingKey = 'insight-analyst:google-redirect-pending';

const googleClientForPlatform = Platform.OS === 'ios'
  ? googleClientIds.ios
  : Platform.OS === 'android'
    ? googleClientIds.android
    : googleClientIds.web;

const googleClientVariable = Platform.OS === 'ios'
  ? 'EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID'
  : Platform.OS === 'android'
    ? 'EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID'
    : 'EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID';

export const authSetupError = [
  ...missingFirebaseConfig.map((key) => `EXPO_PUBLIC_FIREBASE_${key.replace(/[A-Z]/g, (letter) => `_${letter}`).toUpperCase()}`),
  ...(!googleClientForPlatform ? [googleClientVariable] : []),
].length
  ? `Complete Firebase setup by adding these values to mobile/.env: ${[
      ...missingFirebaseConfig.map((key) => `EXPO_PUBLIC_FIREBASE_${key.replace(/[A-Z]/g, (letter) => `_${letter}`).toUpperCase()}`),
      ...(!googleClientForPlatform ? [googleClientVariable] : []),
    ].join(', ')}`
  : '';

export function useGoogleAuth() {
  const [request, , promptAsync] = useIdTokenAuthRequest({
    webClientId: googleClientIds.web || 'not-configured',
    androidClientId: googleClientIds.android || 'not-configured',
    iosClientId: googleClientIds.ios || 'not-configured',
    selectAccount: true,
  }, { scheme: 'insightanalyst' });
  const [user, setUser] = useState<User | null>(firebaseAuth?.currentUser ?? null);
  const [loading, setLoading] = useState(firebaseAuth !== null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const auth = firebaseAuth;
    if (!auth) {
      setLoading(false);
      return;
    }

    let active = true;
    const unsubscribe = onAuthStateChanged(
      auth,
      (nextUser) => {
        setUser(nextUser);
        setLoading(false);
      },
      (authError) => {
        setError(authError.message);
        setLoading(false);
      },
    );

    if (Platform.OS === 'web') {
      const redirectWasPending = sessionStorage.getItem(redirectPendingKey) === 'true';
      if (redirectWasPending) sessionStorage.removeItem(redirectPendingKey);

      void getRedirectResult(auth)
        .then((result) => {
          if (active && redirectWasPending && !result && !auth.currentUser) {
            setError(
              'Google returned to the app, but Firebase did not complete sign-in. Confirm Google is enabled for this Firebase project and that your browser allows site storage, then try again.',
            );
          }
        })
        .catch((redirectError: unknown) => {
          if (active) {
            setError(redirectError instanceof Error ? redirectError.message : 'Google sign-in could not be completed.');
          }
        });
    }

    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  const signIn = useCallback(async () => {
    if (!firebaseConfigured || !firebaseAuth) {
      setError(authSetupError || 'Firebase authentication is not configured.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      if (Platform.OS === 'web') {
        const provider = new GoogleAuthProvider();
        provider.setCustomParameters({ prompt: 'select_account' });
        const isLocalPreview = typeof window !== 'undefined'
          && ['localhost', '127.0.0.1'].includes(window.location.hostname);
        if (isLocalPreview) {
          await signInWithPopup(firebaseAuth, provider);
          return;
        }
        sessionStorage.setItem(redirectPendingKey, 'true');
        await signInWithRedirect(firebaseAuth, provider);
        return;
      }

      if (!request) {
        throw new Error('Google sign-in is still initializing. Please try again.');
      }

      const result = await promptAsync();
      if (result.type === 'cancel' || result.type === 'dismiss') return;
      if (result.type === 'error') {
        throw new Error(result.error?.message ?? 'Google sign-in could not be completed.');
      }
      if (result.type !== 'success') {
        throw new Error('Google sign-in did not return a completed response.');
      }

      const idToken = result.params.id_token ?? result.authentication?.idToken;
      if (!idToken) throw new Error('Google did not return an ID token. Check the OAuth client configuration.');
      await signInWithCredential(firebaseAuth, GoogleAuthProvider.credential(idToken));
    } catch (signInError) {
      if (Platform.OS === 'web') sessionStorage.removeItem(redirectPendingKey);
      setError(signInError instanceof Error ? signInError.message : 'Google sign-in failed.');
    } finally {
      setBusy(false);
    }
  }, [promptAsync, request]);

  const signOut = useCallback(async () => {
    if (!firebaseAuth) throw new Error('Firebase authentication is not configured.');
    await firebaseSignOut(firebaseAuth);
  }, []);

  return { user, loading, busy, error, signIn, signOut };
}
