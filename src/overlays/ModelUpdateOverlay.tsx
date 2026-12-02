import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useStressCare } from '../context/StressCareContext';
import { LightColors, DarkColors } from '../theme/colors';
import { restFetchActiveModelRelease } from '../lib/supabase';
import {
  downloadPairedModelPack,
  getActiveModelVersion,
  getPendingModelMeta,
  installPendingPairedUpdate,
  retryActivatePendingPhoneModel,
  type CloudModelRelease,
  type PendingModelMeta,
} from '../services/ModelUpdateService';

export const ModelUpdateOverlay: React.FC = () => {
  const {
    activeOverlay,
    closeOverlay,
    isDarkMode,
    showToast,
    isLiveBle,
    openOverlay,
    refreshModelUpdateStatus,
  } = useStressCare();
  const colors = isDarkMode ? DarkColors : LightColors;
  const visible = activeOverlay === 'MODEL_UPDATE';

  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState('');
  const [activeVersion, setActiveVersion] = useState('');
  const [cloud, setCloud] = useState<CloudModelRelease | null>(null);
  const [pending, setPending] = useState<PendingModelMeta | null>(null);
  const [loadError, setLoadError] = useState('');

  const refresh = useCallback(async () => {
    setLoadError('');
    try {
      const [av, pend, release] = await Promise.all([
        getActiveModelVersion(),
        getPendingModelMeta(),
        restFetchActiveModelRelease(),
      ]);
      setActiveVersion(av);
      setPending(pend);
      setCloud(release);
    } catch (e: any) {
      setLoadError(e?.message || 'Could not check for updates');
    }
  }, []);

  useEffect(() => {
    if (!visible) return;
    refresh();
  }, [visible, refresh]);

  const updateAvailable =
    !!cloud?.version &&
    cloud.version !== activeVersion &&
    !!cloud.mobile_download_url &&
    !!cloud.firmware_download_url;

  const pendingReady =
    !!pending &&
    (!cloud || pending.version === cloud.version) &&
    !!pending.jsonPath &&
    !!pending.binPath;

  const onDownload = async () => {
    if (!cloud) {
      Alert.alert('Update unavailable', 'No published stress detection update found.');
      return;
    }
    if (!cloud.firmware_download_url || !cloud.mobile_download_url) {
      Alert.alert(
        'Update incomplete',
        'This release is missing phone or band files. Try again later.'
      );
      return;
    }
    if (busy) return;
    setBusy(true);
    setProgress('Starting download…');
    try {
      const meta = await downloadPairedModelPack(cloud, setProgress);
      setPending(meta);
      showToast(`Downloaded ${meta.version}`);
      setProgress('');
    } catch (e: any) {
      Alert.alert('Download failed', e?.message || 'Could not download update');
      setProgress('');
    } finally {
      setBusy(false);
    }
  };

  const onInstall = async () => {
    if (!isLiveBle) {
      Alert.alert(
        'Connect your band',
        'Connect your band to finish this update on phone and band together.',
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Pair band',
            onPress: () => {
              closeOverlay();
              openOverlay('BLE_PAIRING');
            },
          },
        ]
      );
      return;
    }
    if (!pendingReady) {
      Alert.alert('Download first', 'Download the update before installing.');
      return;
    }
    if (busy) return;
    setBusy(true);
    setProgress('Updating band…');
    try {
      const { version } = await installPendingPairedUpdate({
        isBandConnected: isLiveBle,
        onProgress: setProgress,
      });
      setPending(null);
      setActiveVersion(version);
      await refreshModelUpdateStatus();
      showToast(`Installed ${version} on phone + band`);
      setProgress('');
      closeOverlay();
    } catch (e: any) {
      const msg = e?.message || 'Install failed';
      if (/Band updated, but phone/i.test(msg)) {
        Alert.alert('Phone activate failed', msg, [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Retry phone activate',
            onPress: async () => {
              try {
                const v = await retryActivatePendingPhoneModel();
                setPending(null);
                setActiveVersion(v);
                await refreshModelUpdateStatus();
                showToast(`Phone model activated (${v})`);
                closeOverlay();
              } catch (err: any) {
                Alert.alert('Retry failed', err?.message || 'Could not activate phone model');
              }
            },
          },
        ]);
      } else {
        Alert.alert('Install failed', msg);
      }
      setProgress('');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent
      onRequestClose={closeOverlay}
    >
      <View style={styles.backdrop}>
        <View
          style={[
            styles.modalCard,
            { backgroundColor: colors.cardBackground, borderColor: colors.cardBorder },
          ]}
        >
          <View style={styles.header}>
            <View style={styles.headerLeft}>
              <Feather name="cpu" size={20} color={colors.primary} />
              <Text style={[styles.title, { color: colors.textPrimary }]}>
                Stress detection update
              </Text>
            </View>
            <TouchableOpacity onPress={closeOverlay} disabled={busy}>
              <Feather name="x" size={22} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>

          <Text style={[styles.body, { color: colors.textSecondary }]}>
            Phone and band must stay on the same model version. Download anytime; install only
            when your band is connected.
          </Text>

          <Text style={[styles.meta, { color: colors.textMuted }]}>
            Phone model: {activeVersion || '—'}
          </Text>
          <Text style={[styles.meta, { color: colors.textMuted }]}>
            Cloud: {cloud?.version || (loadError ? '—' : 'Checking…')}
            {updateAvailable ? ' (update available)' : cloud ? ' (current)' : ''}
          </Text>
          {cloud?.changelog ? (
            <Text style={[styles.changelog, { color: colors.textSecondary }]}>
              {cloud.changelog}
            </Text>
          ) : null}
          {loadError ? (
            <Text style={[styles.error, { color: '#b91c1c' }]}>{loadError}</Text>
          ) : null}
          {pendingReady ? (
            <Text style={[styles.meta, { color: colors.primary }]}>
              Downloaded {pending?.version} — ready to install
            </Text>
          ) : null}
          {progress ? (
            <Text style={[styles.progress, { color: colors.textPrimary }]}>{progress}</Text>
          ) : null}

          <TouchableOpacity
            style={[
              styles.btn,
              {
                backgroundColor: colors.surfaceSoft,
                borderColor: colors.cardBorder,
                opacity: busy || !updateAvailable ? 0.55 : 1,
              },
            ]}
            onPress={onDownload}
            disabled={busy || !updateAvailable}
          >
            {busy && progress.toLowerCase().includes('download') ? (
              <ActivityIndicator size="small" color={colors.primary} />
            ) : (
              <Feather name="download" size={16} color={colors.primary} />
            )}
            <Text style={[styles.btnText, { color: colors.textPrimary }]}>Download</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[
              styles.btn,
              {
                backgroundColor: colors.primary,
                opacity: busy || !pendingReady ? 0.55 : 1,
              },
            ]}
            onPress={onInstall}
            disabled={busy || !pendingReady}
          >
            {busy && !progress.toLowerCase().includes('download') ? (
              <ActivityIndicator size="small" color="#fff" />
            ) : (
              <Feather name="smartphone" size={16} color="#fff" />
            )}
            <Text style={[styles.btnText, { color: '#fff' }]}>
              {isLiveBle
                ? 'Install on phone + band'
                : 'Connect your band to finish this update'}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity onPress={refresh} disabled={busy} style={styles.refresh}>
            <Text style={{ color: colors.primary, fontWeight: '600' }}>Refresh status</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'flex-end',
  },
  modalCard: {
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    borderWidth: 1,
    padding: 18,
    paddingBottom: 28,
    gap: 10,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  headerLeft: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { fontSize: 17, fontWeight: '700' },
  body: { fontSize: 13, lineHeight: 18 },
  meta: { fontSize: 12 },
  changelog: { fontSize: 12, lineHeight: 17 },
  error: { fontSize: 12 },
  progress: { fontSize: 13, fontWeight: '600' },
  btn: {
    marginTop: 4,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'transparent',
    paddingVertical: 12,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    justifyContent: 'center',
  },
  btnText: { fontSize: 14, fontWeight: '700' },
  refresh: { alignItems: 'center', paddingVertical: 6 },
});
