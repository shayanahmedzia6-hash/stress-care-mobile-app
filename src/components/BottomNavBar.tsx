import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { MainTab } from '../types';
import { useStressCare } from '../context/StressCareContext';
import { LightColors, DarkColors } from '../theme/colors';

interface TabItem {
  key: MainTab;
  label: string;
  iconName: keyof typeof Ionicons.glyphMap;
}

const tabs: TabItem[] = [
  { key: 'DASHBOARD', label: 'Home', iconName: 'home' },
  { key: 'MONITORING', label: 'Monitoring', iconName: 'heart' },
  { key: 'ANALYTICS', label: 'History', iconName: 'time' },
  { key: 'INTERVENTIONS', label: 'Interventions', iconName: 'leaf' },
  { key: 'PROFILE', label: 'Profile', iconName: 'person' },
];

export const BottomNavBar: React.FC = () => {
  const { currentTab, setCurrentTab, isDarkMode, activeOverlay } = useStressCare();
  const colors = isDarkMode ? DarkColors : LightColors;

  if (activeOverlay !== 'NONE') return null;

  return (
    <View
      style={[
        styles.container,
        {
          backgroundColor: colors.navBackground,
          borderColor: colors.cardBorder,
          shadowColor: '#000',
        },
      ]}
    >
      {tabs.map((tab) => {
        const isActive = currentTab === tab.key;
        const color = isActive ? colors.navActive : colors.navInactive;

        return (
          <TouchableOpacity
            key={tab.key}
            style={styles.tabButton}
            onPress={() => setCurrentTab(tab.key)}
            activeOpacity={0.7}
          >
            <View
              style={[
                styles.iconWrap,
                isActive && { backgroundColor: colors.primary + '1F' },
              ]}
            >
              <Ionicons name={tab.iconName} size={20} color={color} />
            </View>
            <Text style={[styles.tabLabel, { color, fontWeight: isActive ? '700' : '500' }]}>
              {tab.label}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderWidth: 1,
    borderBottomWidth: 0,
    alignItems: 'center',
    justifyContent: 'space-around',
    paddingHorizontal: 8,
    paddingVertical: 6,
    elevation: 8,
    shadowOpacity: 0.08,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: -2 },
  },
  tabButton: {
    alignItems: 'center',
    justifyContent: 'center',
    flex: 1,
    paddingVertical: 4,
  },
  iconWrap: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabLabel: {
    fontSize: 10,
    marginTop: 2,
  },
});
