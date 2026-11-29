import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Switch,
  ActivityIndicator,
  TextInput,
} from 'react-native';
import { Ionicons, Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import { useStressCare } from '../context/StressCareContext';
import { LightColors, DarkColors } from '../theme/colors';
import { bleService } from '../services/BleService';
import {
  compareSemverLike,
  crc32Bytes,
  downloadFirmwareBin,
} from '../services/FirmwareOtaService';
import {
  restFetchActiveFirmware,
  restPublishFirmware,
} from '../lib/supabase';

export const ProfileScreen: React.FC = () => {
  const {
    isDarkMode,
    toggleDarkMode,
    vitals,
    openOverlay,
    isSyncing,
    triggerSync,
    showToast,
    userName,
    userEmail,
    logout,
    isLiveBle,
    startBandHapticTest,
    stopBandHapticTest,
    isSuperAdmin,
    dualMlCompare,
    setDualMlCompare,
    bypassSensorFilters,
    setBypassSensorFilters,
    bleState,
  } = useStressCare();
  const colors = isDarkMode ? DarkColors : LightColors;

  const [notifEnabled, setNotifEnabled] = useState(true);
  const [hapticEnabled, setHapticEnabled] = useState(true);
  const [hapticTesting, setHapticTesting] = useState(false);
  const [otaBusy, setOtaBusy] = useState(false);
  const [otaProgress, setOtaProgress] = useState('');
  const [fwVersionInput, setFwVersionInput] = useState('');
  const [fwUrlInput, setFwUrlInput] = useState('');
  const [fwNotesInput, setFwNotesInput] = useState('');
  const bandFwMatch = bleState.lastRawPacket?.match(/(?:^|[,;\s])FW\s*:\s*([^\s,;]+)/i);
  const bandFw = bandFwMatch?.[1] || '—';

  const checkAndPushOta = async () => {
    if (!isLiveBle) {
      showToast('Connect the band first (needs native BLE build)');
      return;
    }
    if (otaBusy) return;
    setOtaBusy(true);
    setOtaProgress('Checking cloud…');
    try {
      const release = await restFetchActiveFirmware();
      if (!release) {
        showToast('No active firmware release in cloud');
        return;
      }
      setOtaProgress(`Downloading ${release.version}…`);
      const bin = await downloadFirmwareBin(release.download_url);
      const crc = crc32Bytes(bin);
      setOtaProgress(`Pushing ${bin.byteLength} bytes…`);
      await bleService.pushFirmwareOta(bin, crc, (sent, total) => {
        setOtaProgress(`OTA ${Math.round((sent / total) * 100)}%`);
      });
      showToast('OTA sent — band should reboot');
      setOtaProgress('Done — wait for reboot');
    } catch (e: any) {
      showToast(e?.message || 'OTA failed');
      setOtaProgress('');
    } finally {
      setOtaBusy(false);
    }
  };

  const publishFirmware = async () => {
    if (!fwVersionInput.trim() || !fwUrlInput.trim()) {
      showToast('Version and download URL required');
      return;
    }
    setOtaBusy(true);
    try {
      await restPublishFirmware({
        version: fwVersionInput.trim(),
        download_url: fwUrlInput.trim(),
        notes: fwNotesInput.trim() || undefined,
      });
      showToast(`Published firmware ${fwVersionInput.trim()} as active`);
    } catch (e: any) {
      showToast(e?.message || 'Publish failed');
    } finally {
      setOtaBusy(false);
    }
  };
  const initials = userName
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('') || 'SC';

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.contentContainer}
      showsVerticalScrollIndicator={false}
    >
      {/* Profile Card */}
      <View style={[styles.card, { backgroundColor: colors.cardBackground, borderColor: colors.cardBorder }]}>
        <View style={styles.profileRow}>
          <View style={[styles.avatarBox, { backgroundColor: colors.primary }]}>
            <Text style={styles.avatarInitials}>{initials}</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[styles.userName, { color: colors.textPrimary }]}>{userName}</Text>
            <Text style={[styles.userRole, { color: colors.textSecondary }]}>
              {isSuperAdmin
                ? 'Super Admin • full settings access'
                : userEmail
                  ? userEmail
                  : 'Premium Health Tier'}
            </Text>
          </View>
          <TouchableOpacity
            style={[styles.accountBtn, { backgroundColor: colors.surfaceSoft, borderColor: colors.cardBorder }]}
            onPress={() => openOverlay('AUTH')}
          >
            <Text style={[styles.accountBtnText, { color: colors.primary }]}>Account</Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Paired Device Card */}
      <View style={[styles.card, { backgroundColor: colors.cardBackground, borderColor: colors.cardBorder }]}>
        <View style={styles.deviceHeader}>
          <View style={styles.deviceHeaderLeft}>
            <MaterialCommunityIcons name="watch" size={24} color={colors.primary} />
            <View>
              <Text style={[styles.deviceTitle, { color: colors.textPrimary }]}>
                {vitals.deviceName}
              </Text>
              <Text style={[styles.deviceStatus, { color: colors.accent }]}>
                ● {vitals.isBandConnected ? 'Connected & Active' : 'Offline'}
              </Text>
            </View>
          </View>
          <View style={styles.batteryBadge}>
            <Ionicons name="battery-charging" size={16} color={colors.accent} />
            <Text style={[styles.batteryText, { color: colors.textPrimary }]}>
              {vitals.batteryPercent}%
            </Text>
          </View>
        </View>

        <View style={styles.deviceSpecsRow}>
          <Text style={[styles.specText, { color: colors.textMuted }]}>
            Firmware: {bandFw}
          </Text>
          <Text style={[styles.specText, { color: colors.textMuted }]}>
            MAC: C4:7F:51:8A:1E:09
          </Text>
        </View>

        <View style={styles.deviceButtonsRow}>
          <TouchableOpacity
            style={[styles.deviceActionBtn, { backgroundColor: colors.surfaceSoft, borderColor: colors.cardBorder }]}
            onPress={() => openOverlay('BLE_PAIRING')}
          >
            <Feather name="bluetooth" size={14} color={colors.primary} />
            <Text style={[styles.deviceActionText, { color: colors.primary }]}>
              Pair New Device
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.deviceActionBtn, { backgroundColor: colors.surfaceSoft, borderColor: colors.cardBorder }]}
            onPress={() => openOverlay('CALIBRATION')}
          >
            <Feather name="sliders" size={14} color={colors.primary} />
            <Text style={[styles.deviceActionText, { color: colors.primary }]}>
              Calibrate Baseline
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* App Preferences */}
      <View style={[styles.card, { backgroundColor: colors.cardBackground, borderColor: colors.cardBorder }]}>
        <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>Preferences & System</Text>

        {/* Dark Mode Switch */}
        <View style={styles.prefRow}>
          <View style={styles.prefLeft}>
            <Feather name={isDarkMode ? 'moon' : 'sun'} size={18} color={colors.primary} />
            <View>
              <Text style={[styles.prefLabel, { color: colors.textPrimary }]}>Dark Mode</Text>
              <Text style={[styles.prefSub, { color: colors.textMuted }]}>
                {isDarkMode ? 'Dark Navy Blue theme' : 'Crisp Pastel Sky Blue theme'}
              </Text>
            </View>
          </View>
          <Switch
            value={isDarkMode}
            onValueChange={toggleDarkMode}
            thumbColor={isDarkMode ? colors.primary : '#ccc'}
            trackColor={{ false: '#767577', true: colors.primaryLight }}
          />
        </View>

        {/* Real-time Notifications */}
        <View style={styles.prefRow}>
          <View style={styles.prefLeft}>
            <Feather name="bell" size={18} color={colors.primary} />
            <View>
              <Text style={[styles.prefLabel, { color: colors.textPrimary }]}>Stress Spike Alerts</Text>
              <Text style={[styles.prefSub, { color: colors.textMuted }]}>
                Instant notifications when stress exceeds 70
              </Text>
            </View>
          </View>
          <Switch
            value={notifEnabled}
            onValueChange={setNotifEnabled}
            thumbColor={notifEnabled ? colors.primary : '#ccc'}
            trackColor={{ false: '#767577', true: colors.primaryLight }}
          />
        </View>

        {/* Haptic Breathing Feedback */}
        <View style={styles.prefRow}>
          <View style={styles.prefLeft}>
            <MaterialCommunityIcons name="vibrate" size={18} color={colors.primary} />
            <View>
              <Text style={[styles.prefLabel, { color: colors.textPrimary }]}>Haptic Breathing Cues</Text>
              <Text style={[styles.prefSub, { color: colors.textMuted }]}>
                Gentle vibration pacing during box breathing
              </Text>
            </View>
          </View>
          <Switch
            value={hapticEnabled}
            onValueChange={setHapticEnabled}
            thumbColor={hapticEnabled ? colors.primary : '#ccc'}
            trackColor={{ false: '#767577', true: colors.primaryLight }}
          />
        </View>

        {/* Hold to test band vibration motor */}
        <TouchableOpacity
          style={[
            styles.hapticTestBtn,
            {
              backgroundColor: hapticTesting ? colors.primary : colors.surfaceSoft,
              borderColor: colors.cardBorder,
              opacity: isLiveBle ? 1 : 0.55,
            },
          ]}
          activeOpacity={0.85}
          delayPressIn={0}
          onPressIn={() => {
            if (!isLiveBle) {
              showToast('Connect the band first to test vibration');
              return;
            }
            setHapticTesting(true);
            startBandHapticTest();
          }}
          onPressOut={() => {
            setHapticTesting(false);
            stopBandHapticTest();
          }}
        >
          <MaterialCommunityIcons
            name="vibrate"
            size={18}
            color={hapticTesting ? '#ffffff' : colors.primary}
          />
          <View style={{ flex: 1 }}>
            <Text
              style={[
                styles.prefLabel,
                { color: hapticTesting ? '#ffffff' : colors.textPrimary },
              ]}
            >
              Test Band Vibration
            </Text>
            <Text
              style={[
                styles.prefSub,
                { color: hapticTesting ? 'rgba(255,255,255,0.85)' : colors.textMuted },
              ]}
            >
              {isLiveBle
                ? hapticTesting
                  ? 'Motor ON — release to stop'
                  : 'Press & hold to vibrate the band'
                : 'Connect STRESSCARE_BAND first'}
            </Text>
          </View>
        </TouchableOpacity>

        {/* Cloud Sync Button */}
        <TouchableOpacity
          style={[styles.syncButton, { backgroundColor: colors.primary }]}
          onPress={triggerSync}
          disabled={isSyncing}
        >
          {isSyncing ? (
            <ActivityIndicator size="small" color="#ffffff" />
          ) : (
            <Feather name="cloud" size={16} color="#ffffff" />
          )}
          <Text style={styles.syncButtonText}>
            {isSyncing ? 'Uploading feature windows…' : 'Sync Features + Labels to Cloud'}
          </Text>
        </TouchableOpacity>
      </View>

      {/* Super Admin only */}
      {isSuperAdmin ? (
        <View style={[styles.card, { backgroundColor: colors.cardBackground, borderColor: colors.cardBorder }]}>
          <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>Super Admin</Text>
          <Text style={[styles.adminHint, { color: colors.textMuted }]}>
            Visible only for superadmin@stresscare.app. Synced to Supabase profile.
          </Text>

          <View style={styles.prefRow}>
            <View style={styles.prefLeft}>
              <MaterialCommunityIcons name="compare-horizontal" size={18} color={colors.primary} />
              <View style={{ flex: 1 }}>
                <Text style={[styles.prefLabel, { color: colors.textPrimary }]}>
                  Dual ML Compare
                </Text>
                <Text style={[styles.prefSub, { color: colors.textMuted }]}>
                  Phone model + band RF together; Dashboard shows both labels
                </Text>
              </View>
            </View>
            <Switch
              value={dualMlCompare}
              onValueChange={setDualMlCompare}
              thumbColor={dualMlCompare ? colors.primary : '#ccc'}
              trackColor={{ false: '#767577', true: colors.primaryLight }}
            />
          </View>

          <View style={styles.prefRow}>
            <View style={styles.prefLeft}>
              <Feather name="eye-off" size={18} color={colors.primary} />
              <View style={{ flex: 1 }}>
                <Text style={[styles.prefLabel, { color: colors.textPrimary }]}>
                  Bypass Sensor Filters
                </Text>
                <Text style={[styles.prefSub, { color: colors.textMuted }]}>
                  Skip OLED “sensor not aligned” screens; show main vitals
                </Text>
              </View>
            </View>
            <Switch
              value={bypassSensorFilters}
              onValueChange={setBypassSensorFilters}
              thumbColor={bypassSensorFilters ? colors.primary : '#ccc'}
              trackColor={{ false: '#767577', true: colors.primaryLight }}
            />
          </View>

          <Text style={[styles.sectionTitle, { color: colors.textPrimary, marginTop: 8 }]}>
            Firmware OTA
          </Text>
          <Text style={[styles.adminHint, { color: colors.textMuted }]}>
            Upload .bin to Supabase Storage, paste public URL + version, Publish, then Push to band
            (native BLE build required).
          </Text>
          <TextInput
            style={[styles.otaInput, { color: colors.textPrimary, borderColor: colors.cardBorder }]}
            placeholder="Version e.g. 1.4.1"
            placeholderTextColor={colors.textMuted}
            value={fwVersionInput}
            onChangeText={setFwVersionInput}
          />
          <TextInput
            style={[styles.otaInput, { color: colors.textPrimary, borderColor: colors.cardBorder }]}
            placeholder="https://…/firmware.bin"
            placeholderTextColor={colors.textMuted}
            autoCapitalize="none"
            value={fwUrlInput}
            onChangeText={setFwUrlInput}
          />
          <TextInput
            style={[styles.otaInput, { color: colors.textPrimary, borderColor: colors.cardBorder }]}
            placeholder="Notes (optional)"
            placeholderTextColor={colors.textMuted}
            value={fwNotesInput}
            onChangeText={setFwNotesInput}
          />
          <TouchableOpacity
            style={[styles.syncButton, { backgroundColor: colors.primary, opacity: otaBusy ? 0.7 : 1 }]}
            onPress={publishFirmware}
            disabled={otaBusy}
          >
            <Feather name="upload-cloud" size={16} color="#fff" />
            <Text style={styles.syncButtonText}>Publish Active Release</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[
              styles.syncButton,
              { backgroundColor: colors.accent, opacity: otaBusy || !isLiveBle ? 0.55 : 1 },
            ]}
            onPress={checkAndPushOta}
            disabled={otaBusy || !isLiveBle}
          >
            {otaBusy ? (
              <ActivityIndicator size="small" color="#fff" />
            ) : (
              <Feather name="download" size={16} color="#fff" />
            )}
            <Text style={styles.syncButtonText}>
              {otaProgress || 'Download & Push OTA to Band'}
            </Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {/* Firmware check for all users */}
      <View style={[styles.card, { backgroundColor: colors.cardBackground, borderColor: colors.cardBorder }]}>
        <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>Band Firmware</Text>
        <Text style={[styles.prefSub, { color: colors.textMuted, marginBottom: 8 }]}>
          Connected band reports: {bandFw}
        </Text>
        <TouchableOpacity
          style={[
            styles.syncButton,
            { backgroundColor: colors.primary, opacity: otaBusy || !isLiveBle ? 0.55 : 1 },
          ]}
          onPress={async () => {
            try {
              const release = await restFetchActiveFirmware();
              if (!release) {
                showToast('No cloud firmware release');
                return;
              }
              if (bandFw !== '—' && compareSemverLike(release.version, bandFw) <= 0) {
                showToast(`Band is up to date (${bandFw})`);
                return;
              }
              showToast(`Update available: ${release.version}`);
              if (isLiveBle) await checkAndPushOta();
            } catch (e: any) {
              showToast(e?.message || 'Check failed');
            }
          }}
          disabled={otaBusy}
        >
          <Feather name="refresh-cw" size={16} color="#fff" />
          <Text style={styles.syncButtonText}>Check for Firmware Update</Text>
        </TouchableOpacity>
      </View>

      {/* Quick Links & Feedback */}
      <View style={[styles.card, { backgroundColor: colors.cardBackground, borderColor: colors.cardBorder }]}>
        <TouchableOpacity
          style={styles.linkRow}
          onPress={() => openOverlay('NOTIFICATIONS')}
        >
          <Feather name="inbox" size={18} color={colors.primary} />
          <Text style={[styles.linkTitle, { color: colors.textPrimary }]}>Notification Center</Text>
          <Feather name="chevron-right" size={18} color={colors.textMuted} />
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.linkRow}
          onPress={() => openOverlay('FEEDBACK')}
        >
          <Feather name="message-square" size={18} color={colors.primary} />
          <Text style={[styles.linkTitle, { color: colors.textPrimary }]}>Submit Clinical Feedback</Text>
          <Feather name="chevron-right" size={18} color={colors.textMuted} />
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.linkRow}
          onPress={() => openOverlay('ONBOARDING')}
        >
          <Feather name="help-circle" size={18} color={colors.primary} />
          <Text style={[styles.linkTitle, { color: colors.textPrimary }]}>View App Tour & Tutorials</Text>
          <Feather name="chevron-right" size={18} color={colors.textMuted} />
        </TouchableOpacity>

        <TouchableOpacity style={styles.linkRow} onPress={logout}>
          <Feather name="log-out" size={18} color={colors.danger} />
          <Text style={[styles.linkTitle, { color: colors.danger }]}>Sign Out</Text>
          <Feather name="chevron-right" size={18} color={colors.textMuted} />
        </TouchableOpacity>
      </View>

      {/* Medical Disclaimer */}
      <View style={[styles.disclaimerCard, { backgroundColor: colors.surfaceSoft, borderColor: colors.cardBorder }]}>
        <Feather name="shield" size={16} color={colors.textMuted} />
        <Text style={[styles.disclaimerText, { color: colors.textSecondary }]}>
          StressCare is an investigational bio-telemetry application designed for wellness and stress biofeedback. It is not intended to diagnose, cure, mitigate, treat, or prevent any medical disease or psychological condition.
        </Text>
      </View>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  contentContainer: {
    padding: 16,
    paddingBottom: 28,
    gap: 16,
  },
  card: {
    borderRadius: 18,
    padding: 18,
    borderWidth: 1,
  },
  profileRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  avatarBox: {
    width: 48,
    height: 48,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarInitials: {
    color: '#ffffff',
    fontSize: 18,
    fontWeight: '800',
  },
  userName: {
    fontSize: 16,
    fontWeight: '700',
  },
  userRole: {
    fontSize: 11,
    marginTop: 2,
  },
  accountBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 10,
    borderWidth: 1,
  },
  accountBtnText: {
    fontSize: 12,
    fontWeight: '600',
  },
  deviceHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  deviceHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  deviceTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  deviceStatus: {
    fontSize: 11,
    fontWeight: '600',
    marginTop: 2,
  },
  batteryBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(16, 185, 129, 0.1)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 10,
  },
  batteryText: {
    fontSize: 12,
    fontWeight: '700',
  },
  deviceSpecsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginVertical: 8,
  },
  specText: {
    fontSize: 11,
  },
  deviceButtonsRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 10,
  },
  deviceActionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
  },
  deviceActionText: {
    fontSize: 12,
    fontWeight: '600',
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '700',
    marginBottom: 12,
  },
  adminHint: {
    fontSize: 11,
    marginBottom: 4,
    marginTop: -6,
  },
  otaInput: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13,
    marginTop: 8,
  },
  prefRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 12,
    borderTopWidth: 1,
    borderTopColor: 'rgba(0,0,0,0.05)',
  },
  prefLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    flex: 1,
  },
  prefLabel: {
    fontSize: 14,
    fontWeight: '600',
  },
  prefSub: {
    fontSize: 11,
    marginTop: 2,
  },
  hapticTestBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 14,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    marginTop: 4,
  },
  syncButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
    borderRadius: 12,
    marginTop: 16,
  },
  syncButtonText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '700',
  },
  linkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    gap: 12,
    borderTopWidth: 1,
    borderTopColor: 'rgba(0,0,0,0.05)',
  },
  linkTitle: {
    flex: 1,
    fontSize: 14,
    fontWeight: '600',
  },
  disclaimerCard: {
    flexDirection: 'row',
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
    gap: 10,
  },
  disclaimerText: {
    flex: 1,
    fontSize: 10,
    lineHeight: 14,
  },
});
