import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { LightColors, DarkColors } from '../theme/colors';
import { useStressCare } from '../context/StressCareContext';

interface CircularGaugeProps {
  /** Binary model label shown in the center, e.g. "Stress" / "No Stress" / "Waiting" */
  label: string;
  /** true = Stress, false = No Stress, null = waiting for first 60s window */
  stressed: boolean | null;
  size?: number;
  strokeWidth?: number;
}

export const CircularGauge: React.FC<CircularGaugeProps> = ({
  label,
  stressed,
  size = 100,
  strokeWidth = 10,
}) => {
  const { isDarkMode } = useStressCare();
  const colors = isDarkMode ? DarkColors : LightColors;

  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  // Full ring for Stress, partial calm ring for No Stress / waiting
  const fillPct = stressed === true ? 100 : stressed === false ? 22 : 8;
  const progressLength = (fillPct / 100) * circumference;
  const strokeDashoffset = circumference - progressLength;

  const statusColor =
    stressed === true
      ? colors.gaugeFillHigh
      : stressed === false
        ? colors.gaugeFillNormal
        : colors.gaugeFillElevated;

  const labelSize = label.length > 8 ? 13 : label.length > 6 ? 15 : 18;

  return (
    <View style={[styles.container, { width: size, height: size }]}>
      <Svg width={size} height={size}>
        <Circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          stroke={colors.gaugeTrack}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          fill="none"
        />
        <Circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          stroke={statusColor}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={`${circumference} ${circumference}`}
          strokeDashoffset={strokeDashoffset}
          fill="none"
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </Svg>
      <View style={styles.contentOverlay}>
        <Text
          style={[styles.labelText, { color: statusColor, fontSize: labelSize }]}
          numberOfLines={2}
        >
          {label}
        </Text>
        <Text style={[styles.indexLabel, { color: colors.textSecondary }]}>60s ML</Text>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  contentOverlay: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  labelText: {
    fontWeight: '800',
    textAlign: 'center',
    lineHeight: 20,
  },
  indexLabel: {
    fontSize: 9,
    fontWeight: '600',
    marginTop: 4,
  },
});
