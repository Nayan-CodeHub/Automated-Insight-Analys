import { StatusBar } from 'expo-status-bar';
import { ActivityIndicator, Pressable, SafeAreaView, StyleSheet, Text, View } from 'react-native';

type Props = {
  setupError: string;
  error: string;
  busy: boolean;
  onSignIn: () => void;
};

export default function AuthScreen({ setupError, error, busy, onSignIn }: Props) {
  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar style="dark" />
      <View style={styles.content}>
        <View style={styles.brandIcon}>
          <Text style={styles.brandIconText}>D</Text>
        </View>
        <Text style={styles.eyebrow}>YOUR PRIVATE ANALYTICS WORKSPACE</Text>
        <Text style={styles.title}>Welcome to Insight Analyst</Text>
        <Text style={styles.description}>
          Sign in with Google to keep your preferences available across your devices.
        </Text>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Sign in to continue</Text>
          <Text style={styles.cardDescription}>
            Datasets stay on this device. Your preferences sync to your private Firebase account.
          </Text>
          <Pressable
            accessibilityRole="button"
            disabled={busy || Boolean(setupError)}
            onPress={onSignIn}
            style={({ pressed }) => [
              styles.signInButton,
              (busy || setupError) && styles.disabledButton,
              pressed && !busy && !setupError && styles.pressedButton,
            ]}
          >
            {busy
              ? <ActivityIndicator color="#FFFFFF" />
              : <Text style={styles.signInButtonText}>Continue with Google</Text>}
          </Pressable>
          {setupError ? <Text style={styles.errorText}>{setupError}</Text> : null}
          {error ? <Text style={styles.errorText}>{error}</Text> : null}
          <Text style={styles.privacyNote}>Signing out does not delete your cloud-saved preferences.</Text>
        </View>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#F5F7FA' },
  content: { flex: 1, width: '100%', maxWidth: 480, alignSelf: 'center', justifyContent: 'center', padding: 24 },
  brandIcon: { width: 58, height: 58, borderRadius: 18, backgroundColor: '#087F72', alignItems: 'center', justifyContent: 'center', marginBottom: 28 },
  brandIconText: { color: '#FFFFFF', fontSize: 27, fontWeight: '900' },
  eyebrow: { color: '#087F72', fontSize: 10, fontWeight: '800', letterSpacing: 1.4, marginBottom: 10 },
  title: { color: '#14283D', fontSize: 32, lineHeight: 38, fontWeight: '800', letterSpacing: -0.8 },
  description: { color: '#64778A', fontSize: 15, lineHeight: 23, marginTop: 10, marginBottom: 28 },
  card: { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E2E8EF', borderRadius: 20, padding: 20 },
  cardTitle: { color: '#14283D', fontSize: 19, fontWeight: '800' },
  cardDescription: { color: '#64778A', fontSize: 13, lineHeight: 20, marginTop: 7, marginBottom: 18 },
  signInButton: { minHeight: 50, borderRadius: 13, backgroundColor: '#087F72', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  signInButtonText: { color: '#FFFFFF', fontSize: 14, fontWeight: '800' },
  disabledButton: { opacity: 0.55 },
  pressedButton: { opacity: 0.82 },
  errorText: { color: '#B23E4B', fontSize: 12, lineHeight: 18, marginTop: 12 },
  privacyNote: { color: '#64778A', fontSize: 11, lineHeight: 17, marginTop: 16 },
});
