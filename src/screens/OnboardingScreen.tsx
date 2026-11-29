import React, { useState, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  Image,
  Dimensions,
  ScrollView,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Feather, Ionicons } from '@expo/vector-icons';
import { useStressCare } from '../context/StressCareContext';
import { LightColors, DarkColors } from '../theme/colors';

const { width } = Dimensions.get('window');

const steps = [
  {
    title: 'Track Your Stress\nin Real Time',
    description:
      'Monitor heart rate, GSR, skin temperature\nand motion using your wearable device.',
    image: require('../../assets/onboarding1.png'),
    floats: [
      { pos: 'tl', icon: 'heart' as const, value: '72', unit: 'bpm', color: '#EF4444', bg: '#FEE2E2' },
      { pos: 'tr', icon: 'water' as const, value: '4.2', unit: 'µS', color: '#0D9488', bg: '#CCFBF1' },
      { pos: 'bl', icon: 'thermometer' as const, value: '34.5', unit: '°C', color: '#7C3AED', bg: '#EDE9FE' },
      { pos: 'br', icon: 'walk' as const, value: '0.08', unit: 'g', color: '#2563EB', bg: '#DBEAFE' },
    ],
  },
  {
    title: 'Connect Your\nWearable Device',
    description:
      'Pair your smart band via Bluetooth to start\ncollecting live stress and biometric data.',
    image: require('../../assets/onboarding2.png'),
    floats: [],
    bleBadge: true,
    footerChip: 'ESP32-S3 Low-Latency BLE • 50 Hz',
  },
  {
    title: 'Get AI Stress\nInsights',
    description:
      'Understand stress patterns with on-device ML\npredictions every 60 seconds from your\nwearable sensors.',
    image: require('../../assets/onboarding3.png'),
    floats: [],
    insightBadges: [
      { label: 'Model', value: '60s', color: '#2563EB' },
      { label: 'Stress', value: 'Binary', color: '#16A34A' },
    ],
  },
];

export const OnboardingScreen: React.FC = () => {
  const { isDarkMode, completeOnboarding } = useStressCare();
  const colors = isDarkMode ? DarkColors : LightColors;
  const [currentStep, setCurrentStep] = useState(0);
  const step = steps[currentStep];

  const handleNext = useCallback(() => {
    if (currentStep < steps.length - 1) {
      setCurrentStep((s) => s + 1);
    } else {
      completeOnboarding();
    }
  }, [completeOnboarding, currentStep]);

  const handleSkip = useCallback(() => {
    completeOnboarding();
  }, [completeOnboarding]);

  const gradient = isDarkMode
    ? (['#0F172A', '#0B0F19', '#070B12'] as const)
    : (['#EAF3FF', '#F5FAFF', '#FFFFFF'] as const);

  return (
    <LinearGradient colors={gradient} style={styles.flex}>
      <SafeAreaView style={styles.flex} edges={['top', 'left', 'right', 'bottom']}>
        <View style={styles.header}>
          <Image source={require('../../assets/logo.png')} style={styles.logo} resizeMode="contain" />
          {currentStep < steps.length - 1 ? (
            <Pressable
              onPress={handleSkip}
              hitSlop={16}
              style={({ pressed }) => [styles.skipHit, pressed && { opacity: 0.6 }]}
            >
              <Text style={[styles.skipText, { color: colors.primary }]}>Skip</Text>
            </Pressable>
          ) : (
            <View style={{ width: 48 }} />
          )}
        </View>

        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          <Text style={[styles.title, { color: colors.textPrimary }]}>{step.title}</Text>
          <Text style={[styles.description, { color: colors.textSecondary }]}>{step.description}</Text>

          <View style={styles.heroWrap} pointerEvents="none">
            <Image source={step.image} style={styles.heroImage} resizeMode="contain" />

            {step.floats?.map((f) => (
              <View
                key={f.pos}
                style={[
                  styles.floatCard,
                  { backgroundColor: colors.cardBackground },
                  f.pos === 'tl' && styles.tl,
                  f.pos === 'tr' && styles.tr,
                  f.pos === 'bl' && styles.bl,
                  f.pos === 'br' && styles.br,
                ]}
              >
                <View style={[styles.floatIcon, { backgroundColor: f.bg }]}>
                  <Ionicons name={f.icon} size={12} color={f.color} />
                </View>
                <Text style={[styles.floatValue, { color: colors.textPrimary }]}>
                  {f.value}
                  <Text style={styles.floatUnit}> {f.unit}</Text>
                </Text>
              </View>
            ))}

            {step.bleBadge ? (
              <View style={[styles.bleBadge, { backgroundColor: isDarkMode ? '#1E3A8A' : '#EEF5FF' }]}>
                <Ionicons name="bluetooth" size={26} color={colors.primary} />
              </View>
            ) : null}

            {step.footerChip ? (
              <View style={[styles.footerChip, { backgroundColor: colors.cardBackground }]}>
                <Ionicons name="checkmark-circle" size={16} color="#22C55E" />
                <Text style={[styles.footerChipText, { color: colors.textPrimary }]}>{step.footerChip}</Text>
              </View>
            ) : null}

            {step.insightBadges ? (
              <View style={styles.insightRow}>
                {step.insightBadges.map((b) => (
                  <View key={b.label} style={[styles.insightBadge, { backgroundColor: colors.cardBackground }]}>
                    <Text style={[styles.insightLabel, { color: colors.textMuted }]}>{b.label}</Text>
                    <Text style={[styles.insightValue, { color: b.color }]}>{b.value}</Text>
                  </View>
                ))}
              </View>
            ) : null}
          </View>
        </ScrollView>

        <View style={styles.footer} pointerEvents="box-none">
          <View style={styles.dotsRow} pointerEvents="none">
            {steps.map((_, idx) => (
              <View
                key={idx}
                style={[
                  styles.dot,
                  {
                    width: idx === currentStep ? 24 : 9,
                    backgroundColor:
                      idx === currentStep ? colors.primary : isDarkMode ? '#334155' : '#CCD9EE',
                  },
                ]}
              />
            ))}
          </View>

          <Pressable
            onPress={handleNext}
            hitSlop={8}
            style={({ pressed }) => [
              styles.nextBtn,
              { backgroundColor: colors.primary, opacity: pressed ? 0.85 : 1 },
            ]}
          >
            <Text style={styles.nextBtnText}>
              {currentStep === steps.length - 1 ? 'Get Started' : 'Next'}
            </Text>
            <Feather name="chevron-right" size={18} color="#fff" />
          </Pressable>
        </View>
      </SafeAreaView>
    </LinearGradient>
  );
};

const styles = StyleSheet.create({
  flex: { flex: 1 },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingTop: 8,
    zIndex: 20,
  },
  logo: { height: 36, width: 120 },
  skipHit: { paddingVertical: 10, paddingHorizontal: 8 },
  skipText: { fontSize: 14, fontWeight: '600' },
  scroll: { flex: 1 },
  scrollContent: {
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 16,
    alignItems: 'center',
  },
  title: {
    fontSize: 28,
    fontWeight: '800',
    textAlign: 'center',
    lineHeight: 34,
    marginBottom: 10,
  },
  description: {
    fontSize: 14,
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: 20,
  },
  heroWrap: {
    width: width - 40,
    height: 280,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroImage: { width: 220, height: 220, borderRadius: 24 },
  floatCard: {
    position: 'absolute',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 14,
    elevation: 3,
    shadowColor: '#000',
    shadowOpacity: 0.1,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
  },
  tl: { top: 16, left: 0 },
  tr: { top: 16, right: 0 },
  bl: { bottom: 28, left: 0 },
  br: { bottom: 28, right: 0 },
  floatIcon: {
    width: 22,
    height: 22,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  floatValue: { fontSize: 13, fontWeight: '800' },
  floatUnit: { fontSize: 10, fontWeight: '600' },
  bleBadge: {
    position: 'absolute',
    right: 12,
    width: 54,
    height: 54,
    borderRadius: 27,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 4,
  },
  footerChip: {
    position: 'absolute',
    bottom: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 16,
    elevation: 4,
  },
  footerChipText: { fontSize: 12, fontWeight: '700' },
  insightRow: {
    position: 'absolute',
    bottom: 8,
    flexDirection: 'row',
    gap: 10,
  },
  insightBadge: {
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 8,
    elevation: 3,
  },
  insightLabel: { fontSize: 10, fontWeight: '600' },
  insightValue: { fontSize: 14, fontWeight: '800', marginTop: 2 },
  footer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingTop: 8,
    paddingBottom: 12,
    zIndex: 30,
    elevation: 12,
  },
  dotsRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  dot: { height: 9, borderRadius: 5 },
  nextBtn: {
    minHeight: 48,
    paddingHorizontal: 22,
    borderRadius: 50,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    elevation: 4,
  },
  nextBtnText: { color: '#fff', fontSize: 15, fontWeight: '700' },
});
