import React, { useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
} from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { useStressCare } from '../context/StressCareContext';
import { LightColors, DarkColors } from '../theme/colors';
import { SparklineChart } from '../components/SparklineChart';

export const DashboardScreen: React.FC = () => {
  const {
    vitals,
    waveforms,
    isDarkMode,
    openOverlay,
    setCurrentTab,
    userName,
    toggleDarkMode,
    isLiveBle,
    mlPrediction,
    mlWindowProgress,
    isSuperAdmin,
    dualMlCompare,
    deviceMlPrediction,
    modelUpdateAvailable,
  } = useStressCare();
  const colors = isDarkMode ? DarkColors : LightColors;

  const firstName = userName.split(' ')[0] || 'Alex';
  const initials = userName
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('') || 'AM';

  const dateStr = useMemo(() => {
    return new Date().toLocaleDateString('en-US', {
      weekday: 'long',
      month: 'short',
      day: 'numeric',
    });
  }, []);

  const modelLabel = mlPrediction
    ? mlPrediction.labelText === 'Stress'
      ? 'Stress'
      : 'No Stress'
    : null;

  const statusLabel = modelLabel ?? 'Waiting';

  const statusBody = !modelLabel
    ? isLiveBle
      ? 'Collecting a 60-second window for the on-device model…'
      : 'Connect the band to start 60-second stress classification.'
    : modelLabel === 'Stress'
      ? 'Model classified this window as Stress. Consider a short breathing break.'
      : 'Model classified this window as No Stress. Autonomic state looks balanced.';

  const hrWave =
    waveforms.heartRate.length >= 2
      ? waveforms.heartRate.slice(-16)
      : [vitals.heartRate || 70, vitals.heartRate || 70];
  const gsrWave =
    waveforms.gsr.length >= 2
      ? waveforms.gsr.slice(-16)
      : [vitals.gsrMicrosiemens, vitals.gsrMicrosiemens];
  const tempWave =
    waveforms.temp.length >= 2
      ? waveforms.temp.slice(-16)
      : [vitals.skinTempCelsius, vitals.skinTempCelsius];
  const motionWave =
    waveforms.accel.length >= 2
      ? waveforms.accel.slice(-16)
      : [vitals.accelMagnitude, vitals.accelMagnitude];

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      {/* Greeting header */}
      <View style={styles.greetingRow}>
        <View>
          <Text style={[styles.dateText, { color: colors.textSecondary }]}>{dateStr}</Text>
          <Text style={[styles.helloText, { color: colors.textPrimary }]}>
            Hello, {firstName} 👋
          </Text>
        </View>
        <View style={styles.greetingActions}>
          <TouchableOpacity
            style={[styles.roundBtn, { backgroundColor: colors.cardBackground }]}
            onPress={toggleDarkMode}
          >
            <Ionicons
              name={isDarkMode ? 'sunny' : 'moon'}
              size={18}
              color={isDarkMode ? '#FBBF24' : colors.primary}
            />
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.roundBtn, { backgroundColor: colors.cardBackground }]}
            onPress={() => openOverlay('NOTIFICATIONS')}
          >
            <Ionicons name="notifications-outline" size={18} color={colors.textSecondary} />
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.avatar, { backgroundColor: colors.primary }]}
            onPress={() => setCurrentTab('PROFILE')}
          >
            <Text style={styles.avatarText}>{initials}</Text>
          </TouchableOpacity>
        </View>
      </View>

      {modelUpdateAvailable ? (
        <TouchableOpacity
          style={[
            styles.updateBanner,
            { backgroundColor: isDarkMode ? '#134e4a' : '#ccfbf1', borderColor: colors.primary },
          ]}
          onPress={() => openOverlay('MODEL_UPDATE')}
          activeOpacity={0.85}
        >
          <Ionicons name="cloud-download-outline" size={18} color={colors.primary} />
          <Text style={[styles.updateBannerText, { color: colors.textPrimary }]}>
            Stress detection update available
          </Text>
          <Text style={[styles.updateBannerCta, { color: colors.primary }]}>Open</Text>
        </TouchableOpacity>
      ) : null}

      {/* Wearable card */}
      <TouchableOpacity
        style={[styles.wearableCard, { backgroundColor: colors.cardBackground, borderColor: colors.cardBorder }]}
        onPress={() => openOverlay('BLE_PAIRING')}
        activeOpacity={0.85}
      >
        <View style={styles.wearableLeft}>
          <View style={[styles.bleIconBox, { backgroundColor: isDarkMode ? '#1E293B' : '#F0F4FA' }]}>
            <Ionicons name="bluetooth" size={22} color={colors.primary} />
          </View>
          <View>
            <View style={styles.bandNameRow}>
              <Text style={[styles.bandName, { color: colors.textPrimary }]}>
                {vitals.isBandConnected ? vitals.deviceName : 'StressCare Band 2.0'}
              </Text>
              <View
                style={[
                  styles.liveDot,
                  { backgroundColor: vitals.isBandConnected ? colors.statusOnline : '#9CA3AF' },
                ]}
              />
            </View>
            <Text style={[styles.bandSub, { color: vitals.isBandConnected ? colors.primary : colors.textSecondary }]}>
              {vitals.isBandConnected
                ? isLiveBle
                  ? 'Live Stream • ESP32-S3 BLE'
                  : 'Connected • Streaming'
                : 'Disconnected • Tap to scan'}
            </Text>
          </View>
        </View>
        <View style={styles.wearableRight}>
          <View style={styles.statChip}>
            <Ionicons name="battery-half" size={14} color={colors.statusOnline} />
            <Text style={[styles.statText, { color: colors.textPrimary }]}>{vitals.batteryPercent}%</Text>
          </View>
          <View style={styles.statChip}>
            <MaterialCommunityIcons name="signal" size={14} color={colors.primary} />
            <Text style={[styles.statMuted, { color: colors.textSecondary }]}>-62 dBm</Text>
          </View>
        </View>
      </TouchableOpacity>

      {/* Stress card — binary ML label only (no % / gauge) */}
      <TouchableOpacity
        style={[styles.stressCard, { backgroundColor: colors.stressCardBg }]}
        onPress={() => setCurrentTab('MONITORING')}
        activeOpacity={0.9}
      >
        <View style={styles.stressInfo}>
          <View style={styles.stressTitleRow}>
            <Ionicons name="water" size={16} color={colors.primary} />
            <Text
              style={[
                styles.stressTitle,
                {
                  color:
                    modelLabel === 'Stress'
                      ? '#EF4444'
                      : modelLabel === 'No Stress'
                        ? '#16A34A'
                        : colors.textPrimary,
                },
              ]}
            >
              {statusLabel}
            </Text>
          </View>
          <Text style={[styles.stressBody, { color: colors.textSecondary }]}>{statusBody}</Text>
          <Text style={[styles.predicted, { color: colors.primary }]}>
            {mlPrediction
              ? `Model: ${modelLabel}${mlPrediction.quality === 'PROVISIONAL' ? ' • provisional' : ''}`
              : isLiveBle
                ? `Window ${Math.round(mlWindowProgress * 100)}% — then Stress / No Stress`
                : 'Binary model: Stress or No Stress'}
          </Text>
          {isSuperAdmin && dualMlCompare ? (
            <View style={styles.dualCompareBox}>
              <Text style={[styles.dualTitle, { color: colors.textPrimary }]}>
                Dual ML Compare
              </Text>
              <Text style={[styles.dualLine, { color: colors.textSecondary }]}>
                Phone RF:{' '}
                {mlPrediction
                  ? `${modelLabel} (${Math.round(mlPrediction.probabilityStress * 100)}%)`
                  : 'waiting…'}
              </Text>
              <Text style={[styles.dualLine, { color: colors.textSecondary }]}>
                Band RF:{' '}
                {deviceMlPrediction
                  ? `${deviceMlPrediction.labelText}${
                      deviceMlPrediction.probabilityPct != null
                        ? ` (${deviceMlPrediction.probabilityPct}%)`
                        : ''
                    }`
                  : isLiveBle
                    ? 'waiting…'
                    : 'connect band'}
              </Text>
              {mlPrediction &&
              deviceMlPrediction &&
              (deviceMlPrediction.labelText === 'Stress' ||
                deviceMlPrediction.labelText === 'No Stress') ? (
                <Text
                  style={[
                    styles.dualMatch,
                    {
                      color:
                        (modelLabel === 'Stress' &&
                          deviceMlPrediction.labelText === 'Stress') ||
                        (modelLabel === 'No Stress' &&
                          deviceMlPrediction.labelText === 'No Stress')
                          ? '#16A34A'
                          : '#EF4444',
                    },
                  ]}
                >
                  {(modelLabel === 'Stress' &&
                    deviceMlPrediction.labelText === 'Stress') ||
                  (modelLabel === 'No Stress' &&
                    deviceMlPrediction.labelText === 'No Stress')
                    ? 'Labels MATCH'
                    : 'Labels DIFFER'}
                </Text>
              ) : null}
            </View>
          ) : null}
        </View>
      </TouchableOpacity>

      {/* 4 mini metrics */}
      <View style={styles.metricsRow}>
        <MiniMetric
          title="Heart Rate"
          value={`${vitals.heartRate || '--'}`}
          unit="BPM"
          sub="Resting: 60-100"
          icon="heart"
          iconColor={colors.heartRate}
          iconBg={colors.heartRateBg}
          wave={hrWave}
          waveColor={colors.heartRate}
          colors={colors}
        />
        <MiniMetric
          title="Skin Cond."
          value={vitals.gsrMicrosiemens.toFixed(1)}
          unit="µS"
          sub="Tonic: Mod"
          icon="pulse"
          iconColor={colors.gsr}
          iconBg={colors.gsrBg}
          wave={gsrWave}
          waveColor={colors.gsr}
          colors={colors}
        />
        <MiniMetric
          title="Skin Temp"
          value={vitals.skinTempCelsius.toFixed(1)}
          unit="°C"
          sub="Normal"
          icon="thermometer"
          iconColor={colors.skinTemp}
          iconBg={colors.skinTempBg}
          wave={tempWave}
          waveColor={colors.skinTemp}
          colors={colors}
        />
        <MiniMetric
          title="Motion"
          value={vitals.accelMagnitude.toFixed(2)}
          unit="g"
          sub="Stillness"
          icon="walk"
          iconColor={colors.motion}
          iconBg={colors.motionBg}
          wave={motionWave}
          waveColor={colors.motion}
          colors={colors}
        />
      </View>

      <Text style={[styles.quickHeading, { color: colors.textPrimary }]}>Quick Actions</Text>
      <View style={styles.quickRow}>
        <QuickAction
          title={'Live\nMonitor'}
          icon="heart"
          iconColor="#2563EB"
          bg={isDarkMode ? '#1E293B' : '#DBEAFE'}
          onPress={() => setCurrentTab('MONITORING')}
          textColor={colors.textPrimary}
        />
        <QuickAction
          title={'Box\nBreathing'}
          icon="leaf"
          iconColor="#0D9488"
          bg={isDarkMode ? '#1E293B' : '#CCFBF1'}
          onPress={() => openOverlay('GUIDED_BREATHING')}
          textColor={colors.textPrimary}
        />
        <QuickAction
          title={'History\nTrends'}
          icon="time"
          iconColor="#4F46E5"
          bg={isDarkMode ? '#1E293B' : '#E0E7FF'}
          onPress={() => setCurrentTab('ANALYTICS')}
          textColor={colors.textPrimary}
        />
        <QuickAction
          title={'Calibrate\nBand'}
          icon="options"
          iconColor="#CA8A04"
          bg={isDarkMode ? '#1E293B' : '#FEF9C3'}
          onPress={() => openOverlay('CALIBRATION')}
          textColor={colors.textPrimary}
        />
        <QuickAction
          title={'Weekly\nPSS'}
          icon="clipboard"
          iconColor="#DB2777"
          bg={isDarkMode ? '#1E293B' : '#FCE7F3'}
          onPress={() => openOverlay('PSS_QUESTIONNAIRE')}
          textColor={colors.textPrimary}
        />
      </View>
    </ScrollView>
  );
};

const MiniMetric = ({
  title,
  value,
  unit,
  sub,
  icon,
  iconColor,
  iconBg,
  wave,
  waveColor,
  colors,
}: any) => (
  <View style={[styles.miniCard, { backgroundColor: colors.cardBackground, borderColor: colors.cardBorder }]}>
    <View style={[styles.miniIcon, { backgroundColor: iconBg }]}>
      <Ionicons name={icon} size={12} color={iconColor} />
    </View>
    <Text style={[styles.miniTitle, { color: colors.textMuted }]} numberOfLines={1}>
      {title}
    </Text>
    <View style={styles.miniValueRow}>
      <Text style={[styles.miniValue, { color: colors.textPrimary }]}>{value}</Text>
      <Text style={[styles.miniUnit, { color: colors.textMuted }]}>{unit}</Text>
    </View>
    <Text style={[styles.miniSub, { color: colors.textMuted }]} numberOfLines={1}>
      {sub}
    </Text>
    <SparklineChart data={wave} color={waveColor} width={56} height={18} showArea={false} />
  </View>
);

const QuickAction = ({ title, icon, iconColor, bg, onPress, textColor }: any) => (
  <TouchableOpacity style={[styles.quickCard, { backgroundColor: bg }]} onPress={onPress} activeOpacity={0.85}>
    <Ionicons name={icon} size={18} color={iconColor} />
    <Text style={[styles.quickTitle, { color: textColor }]}>{title}</Text>
  </TouchableOpacity>
);

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: {
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 24,
    gap: 10,
  },
  greetingRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 2,
  },
  dateText: { fontSize: 11.5, fontWeight: '600' },
  helloText: { fontSize: 22, fontWeight: '800', marginTop: 2 },
  greetingActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  roundBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 1,
  },
  avatar: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { color: '#fff', fontWeight: '700', fontSize: 13 },
  updateBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 10,
  },
  updateBannerText: { flex: 1, fontSize: 13, fontWeight: '600' },
  updateBannerCta: { fontSize: 13, fontWeight: '700' },
  wearableCard: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderRadius: 16,
    borderWidth: 1,
    padding: 12,
    elevation: 2,
  },
  wearableLeft: { flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 },
  bleIconBox: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bandNameRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  bandName: { fontSize: 14, fontWeight: '700' },
  liveDot: { width: 8, height: 8, borderRadius: 4 },
  bandSub: { fontSize: 10.5, marginTop: 2, fontWeight: '600' },
  wearableRight: { alignItems: 'flex-end', gap: 4 },
  statChip: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  statText: { fontSize: 11, fontWeight: '700' },
  statMuted: { fontSize: 10 },
  stressCard: {
    borderRadius: 20,
    padding: 16,
    elevation: 2,
  },
  stressInfo: { flex: 1 },
  stressTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  stressTitle: { fontSize: 22, fontWeight: '800' },
  stressBody: { fontSize: 12, lineHeight: 16, marginTop: 4 },
  predicted: { fontSize: 10.5, fontWeight: '700', marginTop: 6 },
  dualCompareBox: {
    marginTop: 10,
    paddingTop: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(0,0,0,0.08)',
    gap: 2,
  },
  dualTitle: { fontSize: 11, fontWeight: '800', marginBottom: 2 },
  dualLine: { fontSize: 11, fontWeight: '600' },
  dualMatch: { fontSize: 11, fontWeight: '800', marginTop: 4 },
  metricsRow: { flexDirection: 'row', gap: 6 },
  miniCard: {
    flex: 1,
    borderRadius: 14,
    borderWidth: 1,
    padding: 8,
    alignItems: 'flex-start',
    gap: 2,
  },
  miniIcon: {
    width: 22,
    height: 22,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 2,
  },
  miniTitle: { fontSize: 9.5, fontWeight: '600' },
  miniValueRow: { flexDirection: 'row', alignItems: 'baseline', gap: 2 },
  miniValue: { fontSize: 14, fontWeight: '800' },
  miniUnit: { fontSize: 9, fontWeight: '600' },
  miniSub: { fontSize: 8.5, marginBottom: 2 },
  quickHeading: { fontSize: 16, fontWeight: '700', marginTop: 4 },
  quickRow: { flexDirection: 'row', gap: 6 },
  quickCard: {
    flex: 1,
    borderRadius: 14,
    paddingVertical: 12,
    paddingHorizontal: 6,
    alignItems: 'center',
    gap: 6,
    minHeight: 78,
  },
  quickTitle: {
    fontSize: 10,
    fontWeight: '700',
    textAlign: 'center',
    lineHeight: 13,
  },
});
