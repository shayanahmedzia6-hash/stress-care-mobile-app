import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { useStressCare } from '../context/StressCareContext';
import { LightColors, DarkColors } from '../theme/colors';

const STRESS_LOW = '#16A34A';
const STRESS_MOD = '#F59E0B';
const STRESS_HIGH = '#EF4444';

export type DonutSegment = { label: string; percent: number; color: string };

interface DonutChartProps {
  segments?: DonutSegment[];
  size?: number;
  strokeWidth?: number;
}

const DEFAULT_SEGMENTS: DonutSegment[] = [
  { label: 'Low Stress', percent: 35, color: STRESS_LOW },
  { label: 'Moderate Stress', percent: 45, color: STRESS_MOD },
  { label: 'High Stress', percent: 20, color: STRESS_HIGH },
];

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function describeArc(cx: number, cy: number, r: number, startAngle: number, endAngle: number) {
  const start = polarToCartesian(cx, cy, r, endAngle);
  const end = polarToCartesian(cx, cy, r, startAngle);
  const largeArc = endAngle - startAngle <= 180 ? '0' : '1';
  return `M ${start.x} ${start.y} A ${r} ${r} 0 ${largeArc} 0 ${end.x} ${end.y}`;
}

export const DonutChart: React.FC<DonutChartProps> = ({
  segments = DEFAULT_SEGMENTS,
  size = 100,
  strokeWidth = 16,
}) => {
  const { isDarkMode } = useStressCare();
  const colors = isDarkMode ? DarkColors : LightColors;

  const cx = size / 2;
  const cy = size / 2;
  const r = (size - strokeWidth) / 2;

  // Kotlin: Low 126°, Mod 162°, High 72° (approx 35/45/20) with small visual gaps
  let angle = 0;
  const arcs = segments.map((seg) => {
    const sweep = (seg.percent / 100) * 360 - 4; // tiny gap between segments
    const start = angle + 2;
    const end = start + Math.max(sweep, 1);
    angle += (seg.percent / 100) * 360;
    return { ...seg, start, end };
  });

  return (
    <View>
      <Text style={[styles.title, { color: colors.textMuted }]}>STRESS DISTRIBUTION (LAST 7 DAYS)</Text>
      <View style={styles.row}>
        <Svg width={size} height={size}>
          {arcs.map((arc) => (
            <Path
              key={arc.label}
              d={describeArc(cx, cy, r, arc.start, arc.end)}
              stroke={arc.color}
              strokeWidth={strokeWidth}
              fill="none"
              strokeLinecap="round"
            />
          ))}
        </Svg>

        <View style={styles.legend}>
          {segments.map((seg) => (
            <View key={seg.label} style={styles.legendRow}>
              <View style={[styles.dot, { backgroundColor: seg.color }]} />
              <Text style={[styles.legendLabel, { color: colors.textPrimary }]}>{seg.label}</Text>
              <Text style={[styles.legendPct, { color: colors.textMuted }]}>{seg.percent}%</Text>
            </View>
          ))}
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  title: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1,
    marginBottom: 14,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 20,
  },
  legend: {
    flex: 1,
    gap: 8,
  },
  legendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  dot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  legendLabel: {
    flex: 1,
    fontSize: 13,
    fontWeight: '500',
  },
  legendPct: {
    fontSize: 12,
    fontWeight: '700',
  },
});
