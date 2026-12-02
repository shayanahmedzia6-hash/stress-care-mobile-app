import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  Image,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Feather, Ionicons } from '@expo/vector-icons';
import { useStressCare } from '../context/StressCareContext';
import { LightColors, DarkColors } from '../theme/colors';
import { SUPER_ADMIN, matchesSuperAdmin, isSuperAdminEmail } from '../config/superAdmin';
import { signInWithEmail, signInWithGoogle, signUpWithEmail } from '../services/AuthService';
import { getOAuthRedirectUri } from '../lib/supabase';

export const AuthScreen: React.FC = () => {
  const { isDarkMode, completeAuth, showToast } = useStressCare();
  const colors = isDarkMode ? DarkColors : LightColors;

  const [isRegister, setIsRegister] = useState(false);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [agreeToTerms, setAgreeToTerms] = useState(true);
  const [busy, setBusy] = useState(false);

  const gradient = isDarkMode
    ? (['#0F172A', '#0B0F19'] as const)
    : (['#EAF3FF', '#F5FAFF', '#FFFFFF'] as const);

  const handleSubmit = async () => {
    if (!email.trim() || !password.trim()) {
      showToast('Please enter email and password');
      return;
    }
    if (busy) return;
    setBusy(true);
    try {
      // Super admin: only known password; Sign In preferred (Sign Up allowed once to bootstrap)
      if (isSuperAdminEmail(email)) {
        if (!matchesSuperAdmin(email, password)) {
          showToast('Invalid super admin password');
          return;
        }
        let result = await signInWithEmail(SUPER_ADMIN.email, SUPER_ADMIN.password);
        if (!result.ok) {
          result = await signUpWithEmail({
            email: SUPER_ADMIN.email,
            password: SUPER_ADMIN.password,
            fullName: SUPER_ADMIN.displayName,
          });
        }
        if (!result.ok) {
          showToast(result.error || 'Super admin login failed');
          return;
        }
        await completeAuth({
          name: result.name || SUPER_ADMIN.displayName,
          email: SUPER_ADMIN.email,
          isSuperAdmin: true,
        });
        showToast('Welcome, Super Admin');
        return;
      }

      if (isRegister) {
        if (!fullName.trim()) {
          showToast('Please enter your full name');
          return;
        }
        if (password !== confirmPassword) {
          showToast('Passwords do not match');
          return;
        }
        if (!agreeToTerms) {
          showToast('Please agree to the terms to continue');
          return;
        }
        const result = await signUpWithEmail({
          email: email.trim(),
          password,
          fullName: fullName.trim(),
          phone: phone.trim() || undefined,
        });
        if (!result.ok) {
          showToast(result.error || 'Sign up failed');
          return;
        }
        // New email signup → always collect age/gender once
        await completeAuth({
          name: result.name || fullName.trim(),
          email: result.email || email.trim(),
          isSuperAdmin: false,
          profileComplete: false,
        });
        showToast('Account created — complete your profile');
        return;
      }

      const result = await signInWithEmail(email.trim(), password);
      if (!result.ok) {
        showToast(result.error || 'Sign in failed');
        return;
      }
      await completeAuth({
        name: result.name || fullName.trim() || 'User',
        email: result.email || email.trim(),
        isSuperAdmin: !!result.isSuperAdmin,
      });
      showToast(`Welcome back, ${(result.name || 'User').split(' ')[0]}!`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <LinearGradient colors={gradient} style={styles.container}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <Image source={require('../../assets/logo.png')} style={styles.logo} resizeMode="contain" />

          <View style={styles.heroRow}>
            <Text style={[styles.title, { color: colors.textPrimary }]}>
              {isRegister ? 'Create\nAccount' : 'Welcome\nBack'}
            </Text>
            <Image
              source={require('../../assets/onboarding3.png')}
              style={styles.heroArt}
              resizeMode="contain"
            />
          </View>

          <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
            {isRegister
              ? 'Track stress and live vitals with your wearable band.'
              : 'Sign in to continue monitoring stress and biometric insights.'}
          </Text>

          <View style={[styles.card, { backgroundColor: colors.cardBackground, borderColor: colors.cardBorder }]}>
            {isRegister ? (
              <>
                <Text style={[styles.label, { color: colors.textPrimary }]}>Full Name</Text>
                <View style={[styles.inputRow, { backgroundColor: colors.surfaceSoft, borderColor: colors.cardBorder }]}>
                  <Feather name="user" size={18} color={colors.primary} />
                  <TextInput
                    style={[styles.input, { color: colors.textPrimary }]}
                    value={fullName}
                    onChangeText={setFullName}
                    placeholder="Full name"
                    placeholderTextColor={colors.textMuted}
                  />
                </View>
              </>
            ) : null}

            <Text style={[styles.label, { color: colors.textPrimary }]}>Email Address</Text>
            <View style={[styles.inputRow, { backgroundColor: colors.surfaceSoft, borderColor: colors.cardBorder }]}>
              <Feather name="mail" size={18} color={colors.primary} />
              <TextInput
                style={[styles.input, { color: colors.textPrimary }]}
                value={email}
                onChangeText={setEmail}
                keyboardType="email-address"
                autoCapitalize="none"
                placeholder="Email"
                placeholderTextColor={colors.textMuted}
              />
            </View>

            {isRegister ? (
              <>
                <Text style={[styles.label, { color: colors.textPrimary }]}>Phone</Text>
                <View style={[styles.inputRow, { backgroundColor: colors.surfaceSoft, borderColor: colors.cardBorder }]}>
                  <Feather name="phone" size={18} color={colors.primary} />
                  <TextInput
                    style={[styles.input, { color: colors.textPrimary }]}
                    value={phone}
                    onChangeText={setPhone}
                    keyboardType="phone-pad"
                    placeholder="Phone"
                    placeholderTextColor={colors.textMuted}
                  />
                </View>
              </>
            ) : null}

            <View style={styles.passwordLabelRow}>
              <Text style={[styles.label, { color: colors.textPrimary, marginTop: 0 }]}>Password</Text>
              {!isRegister ? (
                <TouchableOpacity onPress={() => showToast('Password reset link sent (demo)')}>
                  <Text style={[styles.forgot, { color: colors.primary }]}>Forgot Password?</Text>
                </TouchableOpacity>
              ) : null}
            </View>
            <View style={[styles.inputRow, { backgroundColor: colors.surfaceSoft, borderColor: colors.cardBorder }]}>
              <Feather name="lock" size={18} color={colors.primary} />
              <TextInput
                style={[styles.input, { color: colors.textPrimary }]}
                value={password}
                onChangeText={setPassword}
                secureTextEntry={!passwordVisible}
                placeholder="Password"
                placeholderTextColor={colors.textMuted}
              />
              <TouchableOpacity onPress={() => setPasswordVisible((v) => !v)}>
                <Feather name={passwordVisible ? 'eye-off' : 'eye'} size={18} color={colors.textMuted} />
              </TouchableOpacity>
            </View>

            {isRegister ? (
              <>
                <Text style={[styles.label, { color: colors.textPrimary }]}>Confirm Password</Text>
                <View style={[styles.inputRow, { backgroundColor: colors.surfaceSoft, borderColor: colors.cardBorder }]}>
                  <Feather name="lock" size={18} color={colors.primary} />
                  <TextInput
                    style={[styles.input, { color: colors.textPrimary }]}
                    value={confirmPassword}
                    onChangeText={setConfirmPassword}
                    secureTextEntry={!passwordVisible}
                    placeholder="Confirm password"
                    placeholderTextColor={colors.textMuted}
                  />
                </View>
                <TouchableOpacity style={styles.termsRow} onPress={() => setAgreeToTerms((v) => !v)}>
                  <View
                    style={[
                      styles.checkbox,
                      {
                        borderColor: colors.primary,
                        backgroundColor: agreeToTerms ? colors.primary : 'transparent',
                      },
                    ]}
                  >
                    {agreeToTerms ? <Feather name="check" size={12} color="#fff" /> : null}
                  </View>
                  <Text style={[styles.termsText, { color: colors.textSecondary }]}>
                    I agree to the Terms of Service and Privacy Policy
                  </Text>
                </TouchableOpacity>
              </>
            ) : null}

            <TouchableOpacity
              style={[styles.primaryBtn, { backgroundColor: colors.primary, opacity: busy ? 0.7 : 1 }]}
              onPress={handleSubmit}
              activeOpacity={0.85}
              disabled={busy}
            >
              <Text style={styles.primaryBtnText}>
                {busy ? 'Please wait…' : isRegister ? 'Create Account' : 'Sign In'}
              </Text>
            </TouchableOpacity>

            <View style={styles.orRow}>
              <View style={[styles.orLine, { backgroundColor: colors.cardBorder }]} />
              <Text style={[styles.orText, { color: colors.textMuted }]}>or</Text>
              <View style={[styles.orLine, { backgroundColor: colors.cardBorder }]} />
            </View>

            <TouchableOpacity
              style={[
                styles.googleBtn,
                {
                  borderColor: colors.cardBorder,
                  backgroundColor: colors.surfaceSoft,
                  opacity: busy ? 0.7 : 1,
                },
              ]}
              disabled={busy}
              onPress={async () => {
                if (busy) return;
                setBusy(true);
                try {
                  const result = await signInWithGoogle();
                  if (!result.ok) {
                    showToast(result.error || 'Google sign-in failed');
                    console.log('[oauth] redirect URI =', getOAuthRedirectUri());
                    return;
                  }
                  await completeAuth({
                    name: result.name || 'User',
                    email: result.email || '',
                    isSuperAdmin: !!result.isSuperAdmin,
                  });
                  showToast(`Welcome, ${(result.name || 'User').split(' ')[0]}!`);
                } catch (e: any) {
                  showToast(e?.message || 'Google sign-in failed');
                  console.log('[oauth] redirect URI =', getOAuthRedirectUri());
                } finally {
                  setBusy(false);
                }
              }}
            >
              <Ionicons name="logo-google" size={18} color="#EA4335" />
              <Text style={[styles.googleText, { color: colors.textPrimary }]}>
                {busy ? 'Opening Google…' : 'Continue with Google'}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity style={styles.switchRow} onPress={() => setIsRegister((v) => !v)}>
              <Text style={[styles.switchText, { color: colors.textSecondary }]}>
                {isRegister ? 'Already have an account? ' : "Don't have an account? "}
                <Text style={{ color: colors.primary, fontWeight: '700' }}>
                  {isRegister ? 'Sign In' : 'Sign Up'}
                </Text>
              </Text>
            </TouchableOpacity>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </LinearGradient>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  scroll: { paddingHorizontal: 20, paddingTop: 20, paddingBottom: 40 },
  logo: { height: 36, width: 120, marginBottom: 16 },
  heroRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  title: { fontSize: 32, fontWeight: '800', lineHeight: 38, flex: 1 },
  heroArt: { width: 100, height: 100 },
  subtitle: { fontSize: 13, lineHeight: 18, marginBottom: 18 },
  card: { borderRadius: 24, borderWidth: 1, padding: 18 },
  label: { fontSize: 12, fontWeight: '700', marginBottom: 6, marginTop: 10 },
  passwordLabelRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 10,
    marginBottom: 6,
  },
  forgot: { fontSize: 12, fontWeight: '600' },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 12,
    gap: 10,
    minHeight: 50,
  },
  input: { flex: 1, paddingVertical: 12, fontSize: 14 },
  termsRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 14 },
  checkbox: {
    width: 20,
    height: 20,
    borderRadius: 6,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  termsText: { flex: 1, fontSize: 12, lineHeight: 16 },
  primaryBtn: {
    marginTop: 20,
    height: 50,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtnText: { color: '#fff', fontSize: 15, fontWeight: '700' },
  orRow: { flexDirection: 'row', alignItems: 'center', marginVertical: 16, gap: 10 },
  orLine: { flex: 1, height: 1 },
  orText: { fontSize: 12, fontWeight: '600' },
  googleBtn: {
    height: 48,
    borderRadius: 14,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  googleText: { fontSize: 14, fontWeight: '700' },
  switchRow: { alignItems: 'center', marginTop: 16 },
  switchText: { fontSize: 13 },
});
