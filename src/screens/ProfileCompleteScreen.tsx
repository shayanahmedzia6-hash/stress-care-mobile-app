import React, { useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  Switch,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Feather } from '@expo/vector-icons';
import { useStressCare } from '../context/StressCareContext';
import { LightColors, DarkColors } from '../theme/colors';

const GENDERS = ['Male', 'Female', 'Other', 'Prefer not to say'] as const;

export const ProfileCompleteScreen: React.FC = () => {
  const { isDarkMode, userName, completeProfile, showToast } = useStressCare();
  const colors = isDarkMode ? DarkColors : LightColors;

  const nameParts = useMemo(() => {
    const parts = (userName || '').trim().split(/\s+/).filter(Boolean);
    return {
      first: parts[0] || '',
      last: parts.slice(1).join(' ') || '',
    };
  }, [userName]);

  const [firstName, setFirstName] = useState(nameParts.first);
  const [lastName, setLastName] = useState(nameParts.last);
  const [age, setAge] = useState('');
  const [gender, setGender] = useState<(typeof GENDERS)[number] | ''>('');
  const [phone, setPhone] = useState('');
  const [allowUseData, setAllowUseData] = useState(false);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const gradient = isDarkMode
    ? (['#0F172A', '#0B0F19'] as const)
    : (['#EAF3FF', '#F5FAFF', '#FFFFFF'] as const);

  const onSubmit = async () => {
    if (!firstName.trim() || !lastName.trim()) {
      const msg = 'Please enter first and last name';
      setFormError(msg);
      showToast(msg);
      return;
    }
    const ageNum = parseInt(age, 10);
    if (!Number.isFinite(ageNum) || ageNum < 13 || ageNum > 120) {
      const msg = 'Enter a valid age (13–120)';
      setFormError(msg);
      showToast(msg);
      return;
    }
    if (!gender) {
      const msg = 'Please select gender';
      setFormError(msg);
      showToast(msg);
      return;
    }
    if (busy) return;
    setBusy(true);
    setFormError(null);
    try {
      const result = await completeProfile({
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        age: ageNum,
        gender,
        phone: phone.trim() || undefined,
        allowUseData,
      });
      if (!result.ok) {
        const msg = result.error || 'Could not save profile';
        setFormError(msg);
        showToast(msg);
        return;
      }
      showToast('Profile saved');
    } finally {
      setBusy(false);
    }
  };

  return (
    <LinearGradient colors={gradient} style={styles.container}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          <Text style={[styles.title, { color: colors.textPrimary }]}>Complete your profile</Text>
          <Text style={[styles.sub, { color: colors.textSecondary }]}>
            Add a few details so we can personalize your StressCare experience.
          </Text>

          <View style={[styles.card, { backgroundColor: colors.cardBackground, borderColor: colors.cardBorder }]}>
            <Text style={[styles.label, { color: colors.textSecondary }]}>First name</Text>
            <TextInput
              style={[styles.input, { color: colors.textPrimary, borderColor: colors.cardBorder }]}
              value={firstName}
              onChangeText={setFirstName}
              placeholder="First name"
              placeholderTextColor={colors.textMuted}
              autoCapitalize="words"
            />

            <Text style={[styles.label, { color: colors.textSecondary }]}>Last name</Text>
            <TextInput
              style={[styles.input, { color: colors.textPrimary, borderColor: colors.cardBorder }]}
              value={lastName}
              onChangeText={setLastName}
              placeholder="Last name"
              placeholderTextColor={colors.textMuted}
              autoCapitalize="words"
            />

            <Text style={[styles.label, { color: colors.textSecondary }]}>Age</Text>
            <TextInput
              style={[styles.input, { color: colors.textPrimary, borderColor: colors.cardBorder }]}
              value={age}
              onChangeText={setAge}
              placeholder="e.g. 24"
              placeholderTextColor={colors.textMuted}
              keyboardType="number-pad"
              maxLength={3}
            />

            <Text style={[styles.label, { color: colors.textSecondary }]}>Gender</Text>
            <View style={styles.genderRow}>
              {GENDERS.map((g) => {
                const on = gender === g;
                return (
                  <TouchableOpacity
                    key={g}
                    style={[
                      styles.genderChip,
                      {
                        backgroundColor: on ? colors.primary : colors.surfaceSoft,
                        borderColor: on ? colors.primary : colors.cardBorder,
                      },
                    ]}
                    onPress={() => setGender(g)}
                  >
                    <Text style={{ color: on ? '#fff' : colors.textPrimary, fontSize: 12, fontWeight: '600' }}>
                      {g}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <Text style={[styles.label, { color: colors.textSecondary }]}>Phone (optional)</Text>
            <TextInput
              style={[styles.input, { color: colors.textPrimary, borderColor: colors.cardBorder }]}
              value={phone}
              onChangeText={setPhone}
              placeholder="+92…"
              placeholderTextColor={colors.textMuted}
              keyboardType="phone-pad"
            />

            <View style={styles.allowRow}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.allowTitle, { color: colors.textPrimary }]}>
                  Allow use of my data
                </Text>
                <Text style={[styles.allowSub, { color: colors.textMuted }]}>
                  Research / product improvement (you can change later)
                </Text>
              </View>
              <Switch
                value={allowUseData}
                onValueChange={setAllowUseData}
                thumbColor={allowUseData ? colors.primary : '#ccc'}
                trackColor={{ false: '#767577', true: colors.primaryLight }}
              />
            </View>

            {formError ? (
              <Text style={[styles.formError, { color: '#DC2626' }]}>{formError}</Text>
            ) : null}

            <TouchableOpacity
              style={[styles.primaryBtn, { backgroundColor: colors.primary, opacity: busy ? 0.7 : 1 }]}
              onPress={onSubmit}
              disabled={busy}
            >
              <Feather name="check" size={16} color="#fff" />
              <Text style={styles.primaryBtnText}>{busy ? 'Saving…' : 'Save & Continue'}</Text>
            </TouchableOpacity>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </LinearGradient>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  scroll: { paddingHorizontal: 20, paddingTop: 36, paddingBottom: 40 },
  title: { fontSize: 28, fontWeight: '800', marginBottom: 8 },
  sub: { fontSize: 13, lineHeight: 18, marginBottom: 18 },
  card: { borderRadius: 24, borderWidth: 1, padding: 18 },
  label: { fontSize: 12, fontWeight: '700', marginBottom: 6, marginTop: 10 },
  input: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
  },
  genderRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  genderChip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
  },
  allowRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginTop: 16,
    marginBottom: 8,
  },
  allowTitle: { fontSize: 14, fontWeight: '700' },
  allowSub: { fontSize: 11, marginTop: 2 },
  formError: { marginTop: 12, fontSize: 13, fontWeight: '600', textAlign: 'center' },
  primaryBtn: {
    marginTop: 16,
    borderRadius: 14,
    paddingVertical: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  primaryBtnText: { color: '#fff', fontSize: 15, fontWeight: '700' },
});
