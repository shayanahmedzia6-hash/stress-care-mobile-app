/**
 * Paired stress-model updates: download anytime; install only when band connected
 * (band .bin first, then activate phone JSON).
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Buffer } from 'buffer';
import * as FileSystem from 'expo-file-system';
import { bleService } from './BleService';
import { crc32Bytes } from './FirmwareOtaService';
import {
  getActiveRfModel,
  resetActiveRfModelToBundled,
  setActiveRfModel,
  validateRfModelJson,
  RF_MODEL_VERSION,
} from '../ml/RfPredictor';

const KEYS = {
  activeVersion: '@stresscare/active_model_version',
  pendingMeta: '@stresscare/pending_model_meta',
};

const DIR = `${FileSystem.documentDirectory || ''}stresscare_models/`;

export type CloudModelRelease = {
  id: string;
  version: string;
  status: string;
  active: boolean;
  changelog: string | null;
  mobile_download_url: string | null;
  mobile_model_sha256: string | null;
  firmware_download_url: string | null;
  firmware_bin_sha256: string | null;
  published_at: string | null;
};

export type PendingModelMeta = {
  version: string;
  releaseId: string;
  changelog: string | null;
  jsonPath: string;
  binPath: string;
  jsonSha256: string | null;
  binSha256: string | null;
  downloadedAt: number;
};

async function ensureDir() {
  if (!FileSystem.documentDirectory) {
    throw new Error('Local storage unavailable on this device');
  }
  const info = await FileSystem.getInfoAsync(DIR);
  if (!info.exists) {
    await FileSystem.makeDirectoryAsync(DIR, { intermediates: true });
  }
}

export async function getActiveModelVersion(): Promise<string> {
  const v = await AsyncStorage.getItem(KEYS.activeVersion);
  return v || RF_MODEL_VERSION;
}

export async function getPendingModelMeta(): Promise<PendingModelMeta | null> {
  const raw = await AsyncStorage.getItem(KEYS.pendingMeta);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as PendingModelMeta;
  } catch {
    return null;
  }
}

/** Hydrate active RF from disk override if present. */
export async function hydrateActiveRfModelFromDisk(): Promise<void> {
  try {
    const version = await getActiveModelVersion();
    const path = `${DIR}active_${version}.json`;
    const info = await FileSystem.getInfoAsync(path);
    if (!info.exists) {
      resetActiveRfModelToBundled();
      return;
    }
    const text = await FileSystem.readAsStringAsync(path);
    const model = validateRfModelJson(JSON.parse(text));
    setActiveRfModel(model);
  } catch {
    resetActiveRfModelToBundled();
  }
}

export async function downloadPairedModelPack(
  release: CloudModelRelease,
  onProgress?: (msg: string) => void
): Promise<PendingModelMeta> {
  if (!release?.version) throw new Error('Invalid model release');
  if (!release?.mobile_download_url) {
    throw new Error('Phone model file missing in this release');
  }
  if (!release?.firmware_download_url) {
    throw new Error('Band software (.bin) missing — cannot install without both packages');
  }

  await ensureDir();
  onProgress?.('Downloading phone model…');
  const jsonRes = await fetch(release.mobile_download_url);
  if (!jsonRes.ok) throw new Error(`Phone model download failed (${jsonRes.status})`);
  const jsonText = await jsonRes.text();
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error('Downloaded phone model is not valid JSON');
  }
  validateRfModelJson(parsed);

  const jsonPath = `${DIR}pending_${release.version}.json`;
  await FileSystem.writeAsStringAsync(jsonPath, jsonText);

  onProgress?.('Downloading band software…');
  const binPath = `${DIR}pending_${release.version}.bin`;
  const dl = await FileSystem.downloadAsync(release.firmware_download_url, binPath);
  if (dl.status < 200 || dl.status >= 300) {
    throw new Error(`Band software download failed (${dl.status})`);
  }
  const binInfo = await FileSystem.getInfoAsync(binPath);
  if (!binInfo.exists || !('size' in binInfo) || !binInfo.size) {
    throw new Error('Band software download empty');
  }

  const meta: PendingModelMeta = {
    version: release.version,
    releaseId: release.id,
    changelog: release.changelog,
    jsonPath,
    binPath,
    jsonSha256: release.mobile_model_sha256,
    binSha256: release.firmware_bin_sha256,
    downloadedAt: Date.now(),
  };
  await AsyncStorage.setItem(KEYS.pendingMeta, JSON.stringify(meta));
  return meta;
}

async function readPendingBin(path: string): Promise<Uint8Array> {
  const b64 = await FileSystem.readAsStringAsync(path, {
    encoding: FileSystem.EncodingType.Base64,
  });
  return new Uint8Array(Buffer.from(b64, 'base64'));
}

/**
 * Install: requires BLE connected. Band first, then activate phone JSON.
 */
export async function installPendingPairedUpdate(opts: {
  isBandConnected: boolean;
  onProgress?: (msg: string) => void;
}): Promise<{ version: string }> {
  if (!opts.isBandConnected) {
    throw new Error('Connect your band to install this update on phone and band together');
  }
  const pending = await getPendingModelMeta();
  if (!pending) throw new Error('Download the update first');

  const jsonInfo = await FileSystem.getInfoAsync(pending.jsonPath);
  const binInfo = await FileSystem.getInfoAsync(pending.binPath);
  if (!jsonInfo.exists || !binInfo.exists) {
    throw new Error('Cached update files missing — download again');
  }

  opts.onProgress?.('Updating band…');
  const bin = await readPendingBin(pending.binPath);
  if (!bin.byteLength) throw new Error('Cached band software is empty');
  const crc = crc32Bytes(bin);
  await bleService.pushFirmwareOta(bin, crc, (sent, total) => {
    opts.onProgress?.(
      `Updating band… ${Math.round((sent / Math.max(1, total)) * 100)}%`
    );
  });

  opts.onProgress?.('Updating phone…');
  try {
    const text = await FileSystem.readAsStringAsync(pending.jsonPath);
    const model = validateRfModelJson(JSON.parse(text));
    const activePath = `${DIR}active_${pending.version}.json`;
    await FileSystem.writeAsStringAsync(activePath, text);
    setActiveRfModel(model);
    await AsyncStorage.setItem(KEYS.activeVersion, pending.version);
    await AsyncStorage.removeItem(KEYS.pendingMeta);
  } catch (e: any) {
    throw new Error(
      e?.message
        ? `Band updated, but phone model failed: ${e.message}. Reconnect and tap Retry phone activate.`
        : 'Band updated, but phone model failed. Retry phone activate.'
    );
  }

  return { version: pending.version };
}

/** Retry activating phone JSON after band already updated. */
export async function retryActivatePendingPhoneModel(): Promise<string> {
  const pending = await getPendingModelMeta();
  if (!pending) {
    throw new Error('No pending phone model to activate');
  }
  const text = await FileSystem.readAsStringAsync(pending.jsonPath);
  const model = validateRfModelJson(JSON.parse(text));
  const activePath = `${DIR}active_${pending.version}.json`;
  await FileSystem.writeAsStringAsync(activePath, text);
  setActiveRfModel(model);
  await AsyncStorage.setItem(KEYS.activeVersion, pending.version);
  await AsyncStorage.removeItem(KEYS.pendingMeta);
  return pending.version;
}

export function currentLoadedModelVersion(): string {
  return getActiveRfModel().version || RF_MODEL_VERSION;
}
