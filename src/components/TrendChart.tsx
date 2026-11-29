import React from 'react';
import { View, Text, StyleSheet, Dimensions } from 'react-native';
import Svg, { Line, Path, Circle } from 'react-native-svg';
import { useStressCare } from '../context/StressCareContext';
import { LightColors, DarkColors } from '../theme/colors';

const STRESS_LOW = '#16A34A';
const STRESS_MOD = '#F59E0B';
const STRESS_HIGH = '#EF4444';

export type TrendPoint = { label: string; value: number };

interface TrendChartProps {
  data: TrendPoint[];
  height?: number;
  avgLabel?: string;
}

function nodeColor(value: number) {
  if (value < 40) return STRESS_LOW;
  if (value < 70) return STRESS_MOD;
  return STRESS_HIGH;
}

export const TrendChart: React.FC<TrendChartProps> = ({
  data,
  height = 130,
  avgLabel,
}) => {
  const { isDarkMode } = useStressCare();
  const colors = isDarkMode ? DarkColors : LightColors;
  const chartWidth = Dimensions.get('window').width - 72;
  const gridColor = isDarkMode ? '#334155' : '#E2E8F0';
  const lineColor = '#2563EB';

  if (!data || data.length < 2) {
    return <View style={{ height, width: chartWidth }} />;
  }

  const padY = 8;
  const plotH = height - padY * 2;
  const stepX = chartWidth / (data.length - 1);

  const points = data.map((d, idx) => ({
    x: idx * stepX,
    y: padY + plotH * (1 - d.value / 100),
    value: d.value,
  }));

  const linePath = points.reduce((acc, p, idx) => {
    return idx === 0 ? `M ${p.x} ${p.y}` : `${acc} L ${p.x} ${p.y}`;
  }, '');

  const y40 = padY + plotH * (1 - 0.4);
  const y70 = padY + plotH * (1 - 0.7);

  return (
    <View>
      <View style={styles.header}>
        <Text style={[styles.headerLabel, { color: colors.textMuted }]}>7-DAY STRESS TREND</Text>
        <Text style={styles.avgLabel}>{avgLabel ?? 'Avg: 48%'}</Text>
      </View>
      <Svg width={chartWidth} height={height}>
        <Line x1={0} y1={y40} x2={chartWidth} y2={y40} stroke={gridColor} strokeWidth={1} />
        <Line x1={0} y1={y70} x2={chartWidth} y2={y70} stroke={gridColor} strokeWidth={1} />
        <Path d={linePath} fill="none" stroke={lineColor} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />
        {points.map((p, idx) => (
          <React.Fragment key={idx}>
            <Circle cx={p.x} cy={p.y} r={7} fill={colors.cardBackground} />
            <Circle cx={p.x} cy={p.y} r={4.5} fill={nodeColor(p.value)} />
          </React.Fragment>
        ))}
      </Svg>
      <View style={[styles.labels, { width: chartWidth }]}>
        {data.map((d) => (
          <Text key={d.label} style={[styles.dayLabel, { color: colors.textMuted }]}>
            {d.label}
          </Text>
        ))}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  headerLabel: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1,
  },
  avgLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: '#2563EB',
  },
  labels: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 6,
  },
  dayLabel: {
    fontSize: 11,
    fontWeight: '500',
  },
});
