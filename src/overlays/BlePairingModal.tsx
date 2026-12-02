import React, { useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  FlatList,
  ActivityIndicator,
} from 'react-native';
import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import { useStressCare } from '../context/StressCareContext';
import { LightColors, DarkColors } from '../theme/colors';
import { bleService, STRESSCARE_DEVICE_NAME } from '../services/BleService';

export const BlePairingModal: React.FC = () => {
  const {
    activeOverlay,
    closeOverlay,
    isDarkMode,
    vitals,
    bleState,
    discoveredDevices,
    startBleScan,
    stopBleScan,
    connectBleDevice,
    disconnectBleDevice,
    isLiveBle,
    showToast,
  } = useStressCare();
  const colors = isDarkMode ? DarkColors : LightColors;
  const visible = activeOverlay === 'BLE_PAIRING';
  const bleReady = bleService.isAvailable();

  useEffect(() => {
    if (!visible) return;
    if (!bleService.isAvailable()) {
      showToast('Bluetooth native module missing — install the StressCare APK (not Expo Go)');
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        if (!cancelled) await startBleScan();
      } catch {
        // startBleScan already toasts
      }
    })();
    return () => {
      cancelled = true;
      stopBleScan();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const isStressCare = (name: string) =>
    name.toUpperCase().includes('STRESSCARE') || name === STRESSCARE_DEVICE_NAME;

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent
      onRequestClose={closeOverlay}
    >
      <View style={styles.backdrop}>
        <View style={[styles.modalCard, { backgroundColor: colors.cardBackground, borderColor: colors.cardBorder }]}>
          <View style={styles.modalHeader}>
            <View style={styles.headerTitleRow}>
              <MaterialCommunityIcons name="bluetooth" size={22} color={colors.primary} />
              <Text style={[styles.modalTitle, { color: colors.textPrimary }]}>
                Bluetooth Device Pairing
              </Text>
            </View>
            <TouchableOpacity onPress={closeOverlay}>
              <Feather name="x" size={20} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>

          <Text style={[styles.modalSub, { color: colors.textSecondary }]}>
            Power on your ESP32 band ({STRESSCARE_DEVICE_NAME}). Place finger on MAX30102 for live BPM.
          </Text>

          {!bleReady ? (
            <View style={[styles.connectedBanner, { backgroundColor: colors.surfaceSoft, borderColor: colors.danger }]}>
              <Feather name="alert-circle" size={16} color={colors.danger} />
              <View style={{ flex: 1 }}>
                <Text style={[styles.connectedTitle, { color: colors.textPrimary }]}>
                  Bluetooth misconfigured
                </Text>
                <Text style={[styles.connectedMeta, { color: colors.textMuted }]}>
                  Native BLE module not loaded. Use the StressCare APK / `expo run:android` build — Expo Go cannot pair the band.
                </Text>
              </View>
            </View>
          ) : null}

          {isLiveBle || vitals.isBandConnected ? (
            <View style={[styles.connectedBanner, { backgroundColor: colors.surfaceSoft, borderColor: colors.accent }]}>
              <Feather name="check-circle" size={16} color={colors.accent} />
              <View style={{ flex: 1 }}>
                <Text style={[styles.connectedTitle, { color: colors.textPrimary }]}>
                  {vitals.deviceName}
                </Text>
                <Text style={[styles.connectedMeta, { color: colors.textMuted }]}>
                  Live BPM: {vitals.heartRate || '--'}
                  {bleState.irValue ? `  •  IR: ${bleState.irValue}` : ''}
                </Text>
              </View>
              <TouchableOpacity
                style={[styles.connectBtn, { backgroundColor: colors.danger }]}
                onPress={disconnectBleDevice}
              >
                <Text style={styles.connectBtnText}>Disconnect</Text>
              </TouchableOpacity>
            </View>
          ) : null}

          <TouchableOpacity
            style={[styles.scanButton, { backgroundColor: colors.surfaceSoft, borderColor: colors.cardBorder }]}
            onPress={startBleScan}
            disabled={bleState.isScanning || bleState.isConnecting}
          >
            {bleState.isScanning ? (
              <ActivityIndicator size="small" color={colors.primary} />
            ) : (
              <Feather name="refresh-cw" size={16} color={colors.primary} />
            )}
            <Text style={[styles.scanButtonText, { color: colors.primary }]}>
              {bleState.isScanning ? 'Scanning for STRESSCARE_BAND...' : 'Scan Nearby BLE Devices'}
            </Text>
          </TouchableOpacity>

          {bleState.lastError ? (
            <Text style={[styles.errorText, { color: colors.danger }]}>{bleState.lastError}</Text>
          ) : null}

          <Text style={[styles.listHeading, { color: colors.textMuted }]}>
            AVAILABLE DEVICES ({discoveredDevices.length})
          </Text>

          <FlatList
            data={discoveredDevices}
            keyExtractor={(item) => item.id}
            style={styles.deviceList}
            ListEmptyComponent={
              <Text style={[styles.emptyText, { color: colors.textMuted }]}>
                {bleState.isScanning
                  ? 'Looking for ESP32 advertisements...'
                  : 'No devices yet. Tap Scan and keep the band nearby.'}
              </Text>
            }
            renderItem={({ item }) => {
              const target = isStressCare(item.name);
              const isCurrent = bleState.connectedDeviceId === item.id;
              return (
                <View
                  style={[
                    styles.deviceItem,
                    {
                      borderColor: target ? colors.primary : colors.cardBorder,
                      backgroundColor: target ? colors.surfaceSoft : 'transparent',
                    },
                  ]}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.deviceItemName, { color: colors.textPrimary }]}>
                      {item.name}
                      {target ? '  ★' : ''}
                    </Text>
                    <Text style={[styles.deviceItemSpecs, { color: colors.textMuted }]}>
                      RSSI: {item.rssi} dBm
                      {target ? ' • StressCare ESP32' : ''}
                    </Text>
                  </View>

                  <TouchableOpacity
                    style={[
                      styles.connectBtn,
                      {
                        backgroundColor: isCurrent ? colors.accent : colors.primary,
                        opacity: bleState.isConnecting ? 0.6 : 1,
                      },
                    ]}
                    disabled={bleState.isConnecting}
                    onPress={() => connectBleDevice(item.id)}
                  >
                    {bleState.isConnecting && bleState.connectedDeviceId === item.id ? (
                      <ActivityIndicator size="small" color="#fff" />
                    ) : (
                      <Text style={styles.connectBtnText}>
                        {isCurrent ? 'Connected' : 'Connect'}
                      </Text>
                    )}
                  </TouchableOpacity>
                </View>
              );
            }}
          />

          {bleState.lastRawPacket ? (
            <Text style={[styles.rawPacket, { color: colors.textMuted }]}>
              Last packet: {bleState.lastRawPacket}
            </Text>
          ) : null}

          <TouchableOpacity
            style={[styles.closeDoneBtn, { backgroundColor: colors.primary }]}
            onPress={closeOverlay}
          >
            <Text style={styles.closeDoneText}>Done</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
  },
  modalCard: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    maxHeight: '85%',
    borderWidth: 1,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  headerTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '700',
  },
  modalSub: {
    fontSize: 12,
    marginBottom: 14,
    lineHeight: 16,
  },
  connectedBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderRadius: 14,
    padding: 12,
    marginBottom: 12,
  },
  connectedTitle: {
    fontSize: 14,
    fontWeight: '700',
  },
  connectedMeta: {
    fontSize: 11,
    marginTop: 2,
  },
  scanButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
    borderRadius: 14,
    borderWidth: 1,
    marginBottom: 12,
  },
  scanButtonText: {
    fontSize: 13,
    fontWeight: '600',
  },
  errorText: {
    fontSize: 12,
    marginBottom: 8,
  },
  listHeading: {
    fontSize: 11,
    fontWeight: '700',
    marginBottom: 8,
    letterSpacing: 0.5,
  },
  deviceList: {
    maxHeight: 240,
  },
  emptyText: {
    fontSize: 12,
    textAlign: 'center',
    paddingVertical: 20,
  },
  deviceItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 8,
  },
  deviceItemName: {
    fontSize: 14,
    fontWeight: '600',
  },
  deviceItemSpecs: {
    fontSize: 11,
    marginTop: 2,
  },
  connectBtn: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
    minWidth: 88,
    alignItems: 'center',
  },
  connectBtnText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '700',
  },
  rawPacket: {
    fontSize: 11,
    marginTop: 8,
    fontFamily: 'monospace',
  },
  closeDoneBtn: {
    paddingVertical: 14,
    borderRadius: 14,
    alignItems: 'center',
    marginTop: 16,
  },
  closeDoneText: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '700',
  },
});
