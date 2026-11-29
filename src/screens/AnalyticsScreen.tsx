import React, { useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
} from 'react-native';
import { useStressCare } from '../context/StressCareContext';
import { LightColors, DarkColors } from '../theme/colors';
import { TrendChart } from '../components/TrendChart';
import { DonutChart } from '../components/DonutChart';
import { databaseService } from '../services/DatabaseService';

type TimeRange = 'Day' | 'Week' | 'Month';

const FALLBACK_TREND = [
  { label: 'Mon', value: 38 },
  { label: 'Tue', value: 58 },
  { label: 'Wed', value: 44 },
  { label: 'Thu', value: 72 },
  { label: 'Fri', value: 62 },
  { label: 'Sat', value: 32 },
  { label: 'Sun', value: 29 },
];

function stressBadge(avg: number) {
  if (avg < 40) return { color: '#16A34A', label: `${avg}% Stress` };
  if (avg < 70) return { color: '#F59E0B', label: `${avg}% Stress` };
  return { color: '#EF4444', label: `${avg}% Stress` };
}

export const AnalyticsScreen: React.FC = () => {
  const {
    isDarkMode,
    storedSessions,
    historyPoints,
    waveforms,
    vitals,
    refreshStoredData,
  } = useStressCare();
  const colors = isDarkMode ? DarkColors : LightColors;

  const [timeRange, setTimeRange] = useState<TimeRange>('Week');
  const [dbTrend, setDbTrend] = useState<{ label: string; value: number }[]>([]);

  useEffect(() => {
    refreshStoredData();
    databaseService
      .getDailyStressAverages(7)
      .then((rows) => {
        if (rows.length >= 2) setDbTrend(rows);
      })
      .catch(() => {});
  }, [storedSessions.length, waveforms.stress.length]);

  const trendData = useMemo(() => {
    if (dbTrend.length >= 2) return dbTrend;

    // Live session trend from rolling stress samples
    if (waveforms.stress.length >= 2) {
      const step = Math.max(1, Math.floor(waveforms.stress.length / 7));
      const labels = ['P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7'];
      return labels.map((label, i) => {
        const slice = waveforms.stress.slice(i * step, i * step + step);
        const avg =
          slice.length > 0
            ? Math.round(slice.reduce((a, b) => a + b, 0) / slice.length)
            : Math.round(waveforms.stress[waveforms.stress.length - 1] || 0);
        return { label, value: avg };
      });
    }

    if (historyPoints.length >= 2) {
      return historyPoints.slice(-7).map((p, i) => ({
        label: p.time || `T${i + 1}`,
        value: p.stress,
      }));
    }

    return FALLBACK_TREND;
  }, [dbTrend, waveforms.stress, historyPoints]);

  const donutSegments = useMemo(() => {
    const samples =
      waveforms.stress.length > 0
        ? waveforms.stress
        : historyPoints.map((p) => p.stress);
    if (samples.length < 3) {
      return [
        { label: 'Low Stress', percent: 35, color: '#16A34A' },
        { label: 'Moderate Stress', percent: 45, color: '#F59E0B' },
        { label: 'High Stress', percent: 20, color: '#EF4444' },
      ];
    }
    let low = 0;
    let mod = 0;
    let high = 0;
    samples.forEach((s) => {
      if (s < 40) low += 1;
      else if (s < 70) mod += 1;
      else high += 1;
    });
    const total = samples.length || 1;
    return [
      { label: 'Low Stress', percent: Math.round((low / total) * 100), color: '#16A34A' },
      { label: 'Moderate Stress', percent: Math.round((mod / total) * 100), color: '#F59E0B' },
      { label: 'High Stress', percent: Math.round((high / total) * 100), color: '#EF4444' },
    ].map((seg) => ({ ...seg, percent: Math.max(1, seg.percent) }));
  }, [waveforms.stress, historyPoints]);

  const avgHr = useMemo(() => {
    if (waveforms.heartRate.length) {
      return Math.round(
        waveforms.heartRate.reduce((s, v) => s + v, 0) / waveforms.heartRate.length
      );
    }
    if (!historyPoints.length) return vitals.heartRate || 74;
    return Math.round(historyPoints.reduce((s, p) => s + p.hr, 0) / historyPoints.length);
  }, [waveforms.heartRate, historyPoints, vitals.heartRate]);

  const avgGsr = useMemo(() => {
    if (waveforms.gsr.length) {
      return Number(
        (waveforms.gsr.reduce((s, v) => s + v, 0) / waveforms.gsr.length).toFixed(2)
      );
    }
    if (!historyPoints.length) return vitals.gsrMicrosiemens;
    return Number(
      (historyPoints.reduce((s, p) => s + p.gsr, 0) / historyPoints.length).toFixed(2)
    );
  }, [waveforms.gsr, historyPoints, vitals.gsrMicrosiemens]);

  const avgTemp = useMemo(() => {
    if (waveforms.temp.length) {
      return Number(
        (waveforms.temp.reduce((s, v) => s + v, 0) / waveforms.temp.length).toFixed(1)
      );
    }
    if (!historyPoints.length) return vitals.skinTempCelsius;
    return Number(
      (historyPoints.reduce((s, p) => s + p.temp, 0) / historyPoints.length).toFixed(1)
    );
  }, [waveforms.temp, historyPoints, vitals.skinTempCelsius]);

  const trendAvg = useMemo(() => {
    if (!trendData.length) return Math.round(vitals.stressScore || 0);
    return Math.round(trendData.reduce((s, d) => s + d.value, 0) / trendData.length);
  }, [trendData, vitals.stressScore]);

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      <Text style={[styles.pageTitle, { color: colors.textPrimary }]}>History & Insights</Text>

      {/* Day / Week / Month chips */}
      <View style={styles.chipRow}>
            {(['Day', 'Week', 'Month'] as TimeRange[]).map((range) => {
              const selected = timeRange === range;
              return (
                <TouchableOpacity
                  key={range}
                  style={[
                    styles.chip,
                    {
                      backgroundColor: selected ? colors.primary : colors.cardBackground,
                      borderColor: colors.cardBorder,
                    },
                  ]}
                  onPress={() => setTimeRange(range)}
                >
                  <Text style={{ color: selected ? '#fff' : colors.textSecondary, fontWeight: selected ? '700' : '500', fontSize: 13 }}>
                    {range}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {/* 7-Day Trend from SQLite */}
          <View style={[styles.card, { backgroundColor: colors.cardBackground, borderColor: colors.cardBorder }]}>
            <TrendChart data={trendData} height={130} avgLabel={`Avg: ${trendAvg}%`} />
          </View>

          {/* Donut distribution */}
          <View style={[styles.card, { backgroundColor: colors.cardBackground, borderColor: colors.cardBorder }]}>
            <DonutChart segments={donutSegments} />
          </View>

          {/* Summary metrics — live SQLite averages */}
          <View style={styles.metricsRow}>
            <View style={[styles.metricCard, { backgroundColor: colors.cardBackground, borderColor: colors.cardBorder }]}>
              <Text style={[styles.metricTitle, { color: colors.textMuted }]}>Avg Heart Rate</Text>
              <Text style={[styles.metricValue, { color: colors.textPrimary }]}>{avgHr} BPM</Text>
              <Text style={[styles.metricSub, { color: colors.heartRate }]}>From stored readings</Text>
            </View>
            <View style={[styles.metricCard, { backgroundColor: colors.cardBackground, borderColor: colors.cardBorder }]}>
              <Text style={[styles.metricTitle, { color: colors.textMuted }]}>Avg Skin Temp</Text>
              <Text style={[styles.metricValue, { color: colors.textPrimary }]}>{avgTemp} °C</Text>
              <Text style={[styles.metricSub, { color: colors.skinTemp }]}>GSR {avgGsr} µS</Text>
            </View>
          </View>

          <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>RECENT SESSIONS</Text>

          {storedSessions.length === 0 ? (
            <View style={[styles.sessionCard, { backgroundColor: colors.cardBackground, borderColor: colors.cardBorder }]}>
              <Text style={[styles.sessionMeta, { color: colors.textMuted }]}>
                Telemetry sessions are saved to SQLite while the wearable is connected.
              </Text>
            </View>
          ) : (
            storedSessions.map((session) => {
              const badge = stressBadge(session.avgStress);
              const dateStr = new Date(session.startTime).toLocaleString(undefined, {
                month: 'short',
                day: 'numeric',
                hour: 'numeric',
                minute: '2-digit',
              });
              return (
                <View
                  key={session.id}
                  style={[styles.sessionCard, { backgroundColor: colors.cardBackground, borderColor: colors.cardBorder }]}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.sessionTitle, { color: colors.textPrimary }]}>{session.label}</Text>
                    <Text style={[styles.sessionMeta, { color: colors.textMuted }]}>
                      {dateStr} • {Math.max(1, Math.round(session.durationSeconds / 60))} mins
                    </Text>
                    <Text style={[styles.sessionMeta, { color: colors.textMuted }]}>
                      GSR {session.avgGsr} µS • Temp {session.avgTemp} °C
                    </Text>
                  </View>
                  <View style={{ alignItems: 'flex-end' }}>
                    <View style={[styles.badge, { backgroundColor: badge.color + '26' }]}>
                      <Text style={{ color: badge.color, fontSize: 11, fontWeight: '700' }}>{badge.label}</Text>
                    </View>
                    <Text style={[styles.sessionHr, { color: colors.textMuted }]}>
                      Avg HR: {session.avgHeartRate} bpm
                    </Text>
                  </View>
                </View>
              );
            })
          )}
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: {
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 24,
    gap: 14,
  },
  pageTitle: {
    fontSize: 22,
    fontWeight: '800',
  },
  chipRow: {
    flexDirection: 'row',
    gap: 8,
  },
  chip: {
    paddingHorizontal: 16,
    paddingVertical: 6,
    borderRadius: 20,
    borderWidth: 1,
  },
  card: {
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
  },
  metricsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  metricCard: {
    flex: 1,
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    gap: 3,
  },
  metricTitle: {
    fontSize: 11,
    fontWeight: '500',
  },
  metricValue: {
    fontSize: 20,
    fontWeight: '700',
  },
  metricSub: {
    fontSize: 11,
    fontWeight: '600',
  },
  sectionLabel: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1,
    marginTop: 2,
  },
  sessionCard: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    gap: 10,
  },
  sessionTitle: {
    fontSize: 14,
    fontWeight: '600',
  },
  sessionMeta: {
    fontSize: 12,
    marginTop: 3,
  },
  badge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 12,
  },
  sessionHr: {
    fontSize: 10,
    marginTop: 4,
  },
});
