import React, { useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
} from 'react-native';
import { Ionicons, Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import { useStressCare } from '../context/StressCareContext';
import { LightColors, DarkColors, ThemeColors } from '../theme/colors';
import { SparklineChart } from '../components/SparklineChart';

function withFallback(series: number[], latest: number): number[] {
  if (series.length >= 2) return series;
  const v = Number.isFinite(latest) ? latest : 0;
  return [v, v];
}

export const MonitoringScreen: React.FC = () => {
  const { vitals, waveforms, isDarkMode, openOverlay, mlPrediction, mlWindowProgress, isLiveBle } =
    useStressCare();
  const colors = isDarkMode ? DarkColors : LightColors;
  const [sessionSeconds, setSessionSeconds] = useState(0);

  useEffect(() => {
    if (!vitals.isBandConnected) {
      setSessionSeconds(0);
      return;
    }
    const id = setInterval(() => setSessionSeconds((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, [vitals.isBandConnected]);

  const hrWave = useMemo(
    () => withFallback(waveforms.heartRate, vitals.heartRate || 70),
    [waveforms.heartRate, vitals.heartRate]
  );
  const gsrWave = useMemo(
    () => withFallback(waveforms.gsr, vitals.gsrMicrosiemens),
    [waveforms.gsr, vitals.gsrMicrosiemens]
  );
  const tempWave = useMemo(
    () => withFallback(waveforms.temp, vitals.skinTempCelsius),
    [waveforms.temp, vitals.skinTempCelsius]
  );
  const motionWave = useMemo(
    () => withFallback(waveforms.accel, vitals.accelMagnitude),
    [waveforms.accel, vitals.accelMagnitude]
  );

  const modelLabel = mlPrediction
    ? mlPrediction.labelText === 'Stress'
      ? 'Stress'
      : 'No Stress'
    : null;
  const stressColor =
    modelLabel === 'Stress' ? '#EF4444' : modelLabel === 'No Stress' ? '#16A34A' : colors.textMuted;

  const mins = Math.floor(sessionSeconds / 60);
  const secs = sessionSeconds % 60;
  const duration = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      {/* Session telemetry bar */}
      <View style={[styles.card, { backgroundColor: colors.cardBackground, borderColor: colors.cardBorder }]}>
        <View style={styles.sessionRow}>
          <View>
            <View style={styles.liveRow}>
              <View
                style={[
                  styles.liveDot,
                  { backgroundColor: vitals.isBandConnected ? '#22C55E' : colors.textMuted },
                ]}
              />
              <Text style={[styles.liveText, { color: colors.textPrimary }]}>
                {vitals.isBandConnected ? 'LIVE TELEMETRY' : 'BAND OFFLINE'}
              </Text>
            </View>
            <Text style={[styles.deviceName, { color: colors.textPrimary }]}>{vitals.deviceName}</Text>
            <Text style={[styles.deviceSub, { color: colors.textSecondary }]}>
              Session {duration}
              {modelLabel
                ? ` • ${modelLabel}`
                : isLiveBle
                  ? ` • Window ${Math.round(mlWindowProgress * 100)}%`
                  : ''}
            </Text>
          </View>
          <TouchableOpacity
            style={[styles.bleBtn, { backgroundColor: colors.surfaceSoft, borderColor: colors.cardBorder }]}
            onPress={() => openOverlay('BLE_PAIRING')}
          >
            <MaterialCommunityIcons name="bluetooth" size={16} color={colors.primary} />
            <Text style={[styles.bleBtnText, { color: colors.primary }]}>BLE</Text>
          </TouchableOpacity>
        </View>

        <View style={[styles.statsRow, { borderTopColor: colors.cardBorder }]}>
          <Stat
            label="Stress"
            value={modelLabel ?? (isLiveBle ? '…' : '--')}
            color={stressColor}
            muted={colors.textMuted}
          />
          <Stat label="HR" value={`${vitals.heartRate}`} color={colors.heartRate} muted={colors.textMuted} />
          <Stat label="Battery" value={`${vitals.batteryPercent}%`} color={colors.textPrimary} muted={colors.textMuted} />
          <Stat label="RSSI" value="-64" color={colors.textPrimary} muted={colors.textMuted} />
        </View>
      </View>

      <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>REAL-TIME SENSOR OSCILLOSCOPES</Text>

      <OscilloscopeCard
        title="Photoplethysmography (MAX30102 PPG)"
        reading={`${vitals.heartRate} BPM`}
        subtitle="Cardiac pulse waves with beat-to-beat variability extraction"
        accent={colors.heartRate}
        icon={<Ionicons name="heart" size={18} color={colors.heartRate} />}
        wave={hrWave}
        colors={colors}
      />

      <OscilloscopeCard
        title="Galvanic Skin Response (Grove GSR)"
        reading={`${Number(vitals.gsrMicrosiemens || 0).toFixed(1)} µS`}
        subtitle="Electrodermal sympathetic conductance & sweat gland activation"
        accent={colors.gsr}
        icon={<MaterialCommunityIcons name="waves" size={18} color={colors.gsr} />}
        wave={gsrWave}
        colors={colors}
      />

      <OscilloscopeCard
        title="Infrared Skin Temperature (MLX90614)"
        reading={`${Number(vitals.skinTempCelsius || 0).toFixed(1)} °C`}
        subtitle="Peripheral microvascular vasoconstriction tracking"
        accent={colors.skinTemp}
        icon={<MaterialCommunityIcons name="thermometer" size={18} color={colors.skinTemp} />}
        wave={tempWave}
        colors={colors}
      />

      <OscilloscopeCard
        title="6-Axis Motion / IMU (MPU6050)"
        reading={`${Number(vitals.accelMagnitude ?? 0.12).toFixed(2)} g`}
        subtitle="Body stillness & micro-tremor motion artifact compensation"
        accent={colors.motion}
        icon={<Feather name="trending-up" size={18} color={colors.motion} />}
        wave={motionWave}
        colors={colors}
      />

      {/* Action buttons */}
      <View style={styles.actions}>
        <TouchableOpacity
          style={[styles.outlineBtn, { borderColor: colors.cardBorder, backgroundColor: colors.cardBackground }]}
          onPress={() => openOverlay('CALIBRATION')}
        >
          <Feather name="sliders" size={18} color={colors.textPrimary} />
          <Text style={[styles.outlineBtnText, { color: colors.textPrimary }]}>Calibrate</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.primaryBtn, { backgroundColor: colors.primary }]}
          onPress={() => openOverlay('GUIDED_BREATHING')}
        >
          <MaterialCommunityIcons name="weather-windy" size={18} color="#fff" />
          <Text style={styles.primaryBtnText}>Box Breathing</Text>
        </TouchableOpacity>
      </View>
    </ScrollView>
  );
};

const Stat = ({
  label,
  value,
  color,
  muted,
}: {
  label: string;
  value: string;
  color: string;
  muted: string;
}) => (
  <View style={styles.statBox}>
    <Text style={[styles.statValue, { color }]}>{value}</Text>
    <Text style={[styles.statLabel, { color: muted }]}>{label}</Text>
  </View>
);

const OscilloscopeCard = ({
  title,
  reading,
  subtitle,
  accent,
  icon,
  wave,
  colors,
}: {
  title: string;
  reading: string;
  subtitle: string;
  accent: string;
  icon: React.ReactNode;
  wave: number[];
  colors: ThemeColors;
}) => (
  <View style={[styles.card, { backgroundColor: colors.cardBackground, borderColor: colors.cardBorder }]}>
    <View style={styles.oscHeader}>
      <View style={styles.oscTitleRow}>
        {icon}
        <Text style={[styles.oscTitle, { color: colors.textPrimary }]} numberOfLines={1}>
          {title}
        </Text>
      </View>
      <Text style={[styles.oscReading, { color: accent }]}>{reading}</Text>
    </View>
    <SparklineChart data={wave} color={accent} height={64} showArea={false} strokeWidth={3} />
    <Text style={[styles.oscSub, { color: colors.textSecondary }]}>{subtitle}</Text>
  </View>
);

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: {
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 24,
    gap: 12,
  },
  card: {
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
  },
  sessionRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  liveRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  liveDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  liveText: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.8,
  },
  deviceName: {
    fontSize: 16,
    fontWeight: '700',
    marginTop: 4,
  },
  deviceSub: {
    fontSize: 11,
    marginTop: 2,
  },
  bleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    borderWidth: 1,
  },
  bleBtnText: {
    fontSize: 12,
    fontWeight: '700',
  },
  statsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: 1,
  },
  statBox: { alignItems: 'center' },
  statValue: { fontSize: 14, fontWeight: '700' },
  statLabel: { fontSize: 10, marginTop: 2 },
  sectionLabel: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1,
    marginTop: 4,
  },
  oscHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
    gap: 8,
  },
  oscTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
  },
  oscTitle: {
    fontSize: 13,
    fontWeight: '600',
    flex: 1,
  },
  oscReading: {
    fontSize: 15,
    fontWeight: '700',
  },
  oscSub: {
    fontSize: 11,
    marginTop: 6,
  },
  actions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
  },
  outlineBtn: {
    flex: 1,
    height: 48,
    borderRadius: 12,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  outlineBtnText: {
    fontSize: 14,
    fontWeight: '600',
  },
  primaryBtn: {
    flex: 1.2,
    height: 48,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  primaryBtnText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '700',
  },
});
