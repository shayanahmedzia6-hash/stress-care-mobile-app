import { NativeModules, PermissionsAndroid, Platform } from 'react-native';
import { BleManager, Device, State, Subscription } from 'react-native-ble-plx';
import { Buffer } from 'buffer';
import type { DiscoveredDevice } from '../types';

/**
 * TEMP (Expo Go only): BlePlx is null in Expo Go. Keep as safety check, but when
 * building APK / `expo run:android`, native BLE must work — restore/verify full
 * scan-connect-notify path (.cursor/rules/ble-expo-go-temporary.mdc).
 */
function hasBleNativeModule(): boolean {
  return NativeModules?.BlePlx != null;
}

/** Must match sketch_jan9a.ino */
export const STRESSCARE_SERVICE_UUID = '4fafc201-1fb5-459e-8fcc-c5c9c331914b';
export const STRESSCARE_CHAR_UUID = 'beb5483e-36e1-4688-b7f5-ea07361b26aa';
/** Phone → band commands (STRESS:LOW|MODERATE|HIGH). Separate from notify char. */
export const STRESSCARE_CMD_CHAR_UUID = 'beb5483e-36e1-4688-b7f5-ea07361b26ab';
export const STRESSCARE_OTA_DATA_UUID = 'beb5483e-36e1-4688-b7f5-ea07361b26ac';
export const STRESSCARE_DEVICE_NAME = 'STRESSCARE_BAND';

export type BleTelemetry = {
  bpm: number;
  ir: number;
  /** Last beat-to-beat interval from ESP32 (ms). 0 = none this second. */
  rrMs: number | null;
  tempC: number | null;
  gsrUs: number | null;
  ax: number | null;
  ay: number | null;
  az: number | null;
  motion: string;
  /** Band battery percent 0–100 from BAT: field; null if missing */
  batteryPercent: number | null;
  /** Device RF label: STRESS | NOSTRESS | WAIT | INV */
  deviceMlLabel: string | null;
  /** Device RF stress probability 0–100; -1/null if unknown */
  deviceMlProbPct: number | null;
  raw: string;
};

type TelemetryListener = (data: BleTelemetry) => void;
type ConnectionListener = (connected: boolean, deviceName?: string) => void;
type OfflineListener = (evt: OfflineBleEvent) => void;

/** Feature+label row from ESP32 offline store (no raw vitals). */
export type OfflineFeatureRow = {
  index: number;
  total: number;
  captureTs: number;
  features: number[];
  label: number; // 0=NO_STRESS 1=STRESS 2=INVALID
  probability: number | null;
};

export type OfflineBleEvent =
  | { type: 'begin'; total: number }
  | { type: 'row'; row: OfflineFeatureRow }
  | { type: 'end' }
  | { type: 'cleared' };

function parseFloatField(raw: string, key: string): number | null {
  const re = new RegExp(`(?:^|[,\\s])${key}\\s*:\\s*(-?\\d+(?:\\.\\d+)?)`, 'i');
  const m = raw.match(re);
  if (!m) return null;
  const n = parseFloat(m[1]);
  return Number.isFinite(n) ? n : null;
}

function parseIntField(raw: string, key: string): number | null {
  const re = new RegExp(`(?:^|[,\\s])${key}\\s*:\\s*(-?\\d+)`, 'i');
  const m = raw.match(re);
  if (!m) return null;
  const n = parseInt(m[1], 10);
  return Number.isFinite(n) ? n : null;
}

function parseFloatAny(raw: string, keys: string[]): number | null {
  for (const key of keys) {
    const v = parseFloatField(raw, key);
    if (v !== null) return v;
  }
  return null;
}

const BLE_UNAVAILABLE_MSG =
  'Bluetooth native module missing. Use a development build (expo run:android), not Expo Go.';

class StressCareBleService {
  private manager: BleManager | null = null;
  private nativeUnavailable = false;
  private connectedDevice: Device | null = null;
  private notifySub: Subscription | null = null;
  private disconnectSub: Subscription | null = null;
  private telemetryListeners = new Set<TelemetryListener>();
  private connectionListeners = new Set<ConnectionListener>();
  private offlineListeners = new Set<OfflineListener>();
  private scanned = new Map<string, DiscoveredDevice>();
  private offlinePullResolve: ((ok: boolean) => void) | null = null;
  private offlinePullTimer: ReturnType<typeof setTimeout> | null = null;
  private offlineRowsReceived = 0;

  /** Expo Go has no react-native-ble-plx native module. */
  isAvailable(): boolean {
    if (this.nativeUnavailable) return false;
    if (!hasBleNativeModule()) {
      this.nativeUnavailable = true;
      return false;
    }
    return true;
  }

  private getManager(): BleManager {
    if (!this.isAvailable()) {
      throw new Error(BLE_UNAVAILABLE_MSG);
    }
    if (!this.manager) {
      try {
        this.manager = new BleManager();
      } catch {
        this.nativeUnavailable = true;
        this.manager = null;
        throw new Error(BLE_UNAVAILABLE_MSG);
      }
    }
    return this.manager;
  }

  onTelemetry(listener: TelemetryListener) {
    this.telemetryListeners.add(listener);
    return () => this.telemetryListeners.delete(listener);
  }

  onConnectionChange(listener: ConnectionListener) {
    this.connectionListeners.add(listener);
    return () => this.connectionListeners.delete(listener);
  }

  onOfflineEvent(listener: OfflineListener) {
    this.offlineListeners.add(listener);
    return () => this.offlineListeners.delete(listener);
  }

  private emitTelemetry(data: BleTelemetry) {
    this.telemetryListeners.forEach((l) => l(data));
  }

  private emitOffline(evt: OfflineBleEvent) {
    this.offlineListeners.forEach((l) => l(evt));
  }

  private decodeNotifyValue(base64Value: string | null | undefined): string | null {
    if (!base64Value) return null;
    try {
      return Buffer.from(base64Value, 'base64').toString('utf8');
    } catch {
      return null;
    }
  }

  /** Parse OFF:… notify lines from band offline feature store. */
  handleOfflineNotify(raw: string): boolean {
    const u = raw.trim();
    if (!u.toUpperCase().startsWith('OFF:')) return false;
    const body = u.slice(4);

    if (/^BEGIN,/i.test(body)) {
      const total = parseInt(body.split(',')[1] || '0', 10) || 0;
      this.offlineRowsReceived = 0;
      this.emitOffline({ type: 'begin', total });
      return true;
    }
    if (/^END/i.test(body)) {
      this.emitOffline({ type: 'end' });
      if (this.offlinePullResolve) {
        this.offlinePullResolve(true);
        this.offlinePullResolve = null;
      }
      if (this.offlinePullTimer) {
        clearTimeout(this.offlinePullTimer);
        this.offlinePullTimer = null;
      }
      return true;
    }
    if (/^CLEARED/i.test(body)) {
      this.emitOffline({ type: 'cleared' });
      return true;
    }

    // OFF:i/n,ts,f0..f10,label,prob
    const slash = body.indexOf('/');
    const firstComma = body.indexOf(',');
    if (slash < 0 || firstComma < 0) return true;
    const index = parseInt(body.slice(0, slash), 10);
    const total = parseInt(body.slice(slash + 1, firstComma), 10);
    const rest = body.slice(firstComma + 1).split(',');
    if (rest.length < 13) return true;
    const captureTs = parseInt(rest[0], 10) || 0;
    const features: number[] = [];
    for (let i = 1; i <= 11; i++) features.push(parseFloat(rest[i]));
    const label = parseInt(rest[12], 10);
    const probability = rest.length > 13 ? parseFloat(rest[13]) : NaN;
    this.offlineRowsReceived += 1;
    this.emitOffline({
      type: 'row',
      row: {
        index: Number.isFinite(index) ? index : this.offlineRowsReceived,
        total: Number.isFinite(total) ? total : 0,
        captureTs,
        features,
        label: Number.isFinite(label) ? label : 2,
        probability: Number.isFinite(probability) ? probability : null,
      },
    });
    return true;
  }

  private emitConnection(connected: boolean, deviceName?: string) {
    this.connectionListeners.forEach((l) => l(connected, deviceName));
  }

  async ensurePermissions(): Promise<boolean> {
    if (Platform.OS !== 'android') return true;

    const api = Platform.Version;
    try {
      if (typeof api === 'number' && api >= 31) {
        const result = await PermissionsAndroid.requestMultiple([
          PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN,
          PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT,
          PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
        ]);
        return (
          result['android.permission.BLUETOOTH_SCAN'] === PermissionsAndroid.RESULTS.GRANTED &&
          result['android.permission.BLUETOOTH_CONNECT'] === PermissionsAndroid.RESULTS.GRANTED
        );
      }

      const granted = await PermissionsAndroid.request(
        PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION
      );
      return granted === PermissionsAndroid.RESULTS.GRANTED;
    } catch {
      return false;
    }
  }

  async waitForPoweredOn(timeoutMs = 8000): Promise<boolean> {
    const manager = this.getManager();
    const current = await manager.state();
    if (current === State.PoweredOn) return true;

    return new Promise((resolve) => {
      const sub = manager.onStateChange((state) => {
        if (state === State.PoweredOn) {
          sub.remove();
          resolve(true);
        }
      }, true);
      setTimeout(() => {
        sub.remove();
        resolve(false);
      }, timeoutMs);
    });
  }

  async startScan(
    onDevice: (device: DiscoveredDevice) => void,
    durationMs = 10000
  ): Promise<void> {
    if (!this.isAvailable()) {
      throw new Error(BLE_UNAVAILABLE_MSG);
    }

    const ok = await this.ensurePermissions();
    if (!ok) {
      throw new Error('Bluetooth permissions were denied');
    }

    const powered = await this.waitForPoweredOn();
    if (!powered) {
      throw new Error('Please turn on Bluetooth');
    }

    const manager = this.getManager();
    this.scanned.clear();
    manager.stopDeviceScan();

    manager.startDeviceScan(
      null,
      { allowDuplicates: false },
      (error, device) => {
        if (error || !device) return;
        const name = device.name || device.localName || '';
        if (!name) return;

        const isTarget =
          name.toUpperCase().includes('STRESSCARE') ||
          name === STRESSCARE_DEVICE_NAME;

        const entry: DiscoveredDevice = {
          id: device.id,
          name: isTarget ? `${name}` : name,
          rssi: device.rssi ?? -100,
          batteryLevel: isTarget ? 100 : 0,
        };

        const prev = this.scanned.get(device.id);
        if (!prev || prev.rssi !== entry.rssi || prev.name !== entry.name) {
          this.scanned.set(device.id, entry);
          onDevice(entry);
        }
      }
    );

    setTimeout(() => {
      manager.stopDeviceScan();
    }, durationMs);
  }

  stopScan() {
    try {
      this.manager?.stopDeviceScan();
    } catch {
      // Expo Go / no native module — ignore
    }
  }

  /**
   * Payload from ESP32, e.g.:
   * BPM:72,TEMP:34.2,GSR:2.4,ACC:1.02,AX:0.1,AY:0.2,AZ:0.9,IR:45000,RR:820,MOV:LOW,BAT:87
   */
  parseTelemetry(base64Value: string | null | undefined): BleTelemetry | null {
    if (!base64Value) return null;
    try {
      const raw = Buffer.from(base64Value, 'base64').toString('utf8');
      const bpm = parseIntField(raw, 'BPM');
      if (bpm === null) return null;

      const ir = parseIntField(raw, 'IR') ?? 0;
      const rrRaw = parseIntField(raw, 'RR') ?? parseIntField(raw, 'RR_MS');
      const rrMs =
        rrRaw !== null && rrRaw >= 375 && rrRaw <= 1200 ? rrRaw : null;

      // TEMP:ERROR / truncated → null (UI keeps last good reading)
      let tempC: number | null = null;
      const tempRaw = raw.match(/(?:^|[,;\s])(?:TEMP|T)\s*:\s*([^\s,;]+)/i);
      if (tempRaw && !/^ERR/i.test(tempRaw[1])) {
        const n = parseFloat(tempRaw[1]);
        if (Number.isFinite(n) && n >= 25 && n <= 45) {
          tempC = n;
        }
      }

      const gsrUs = parseFloatAny(raw, ['GSR', 'G']);
      // Prefer explicit magnitude if present (survives better when packet is short)
      const mag = parseFloatAny(raw, ['ACC', 'MAG']);
      let ax = parseFloatAny(raw, ['AX', 'X']);
      let ay = parseFloatAny(raw, ['AY', 'Y']);
      let az = parseFloatAny(raw, ['AZ', 'Z']);
      // If only magnitude arrived, synthesize a Z-axis vector for UI magnitude
      if (mag !== null && ax === null && ay === null && az === null) {
        ax = 0;
        ay = 0;
        az = mag;
      }
      const movMatch = raw.match(/(?:^|[,;\s])MOV\s*:\s*([A-Za-z]+)/i);
      const batRaw = parseIntField(raw, 'BAT');
      const batteryPercent =
        batRaw !== null && batRaw >= 0 && batRaw <= 100 ? batRaw : null;
      const dmlMatch = raw.match(/(?:^|[,;\s])DML\s*:\s*([A-Za-z]+)/i);
      const dpRaw = parseIntField(raw, 'DP');
      const deviceMlProbPct =
        dpRaw !== null && dpRaw >= 0 && dpRaw <= 100 ? dpRaw : null;

      return {
        bpm: Math.max(0, bpm),
        ir,
        rrMs,
        tempC,
        gsrUs,
        ax,
        ay,
        az,
        motion: movMatch ? movMatch[1].toUpperCase() : 'LOW',
        batteryPercent,
        deviceMlLabel: dmlMatch ? dmlMatch[1].toUpperCase() : null,
        deviceMlProbPct,
        raw,
      };
    } catch {
      return null;
    }
  }

  /** Low-level phone → band text command (ML:… / TIME:…) */
  private async writeBandCommand(text: string): Promise<boolean> {
    const device = this.connectedDevice;
    if (!device) return false;

    const payload = Buffer.from(text, 'utf8').toString('base64');

    try {
      const services = await device.services();
      for (const service of services) {
        if (service.uuid.toLowerCase() !== STRESSCARE_SERVICE_UUID.toLowerCase()) continue;
        const chars = await service.characteristics();
        const ordered = [
          ...chars.filter((c) => c.uuid.toLowerCase() === STRESSCARE_CMD_CHAR_UUID.toLowerCase()),
          ...chars.filter((c) => c.uuid.toLowerCase() === STRESSCARE_CHAR_UUID.toLowerCase()),
        ];
        for (const c of ordered) {
          try {
            if (c.isWritableWithoutResponse) {
              await c.writeWithoutResponse(payload);
              return true;
            }
            if (c.isWritableWithResponse) {
              await c.writeWithResponse(payload);
              return true;
            }
          } catch {
            // try next char
          }
        }
      }
    } catch {
      // fall through
    }

    for (const charUuid of [STRESSCARE_CMD_CHAR_UUID, STRESSCARE_CHAR_UUID]) {
      try {
        await device.writeCharacteristicWithoutResponseForService(
          STRESSCARE_SERVICE_UUID,
          charUuid,
          payload
        );
        return true;
      } catch {
        // continue
      }
      try {
        await device.writeCharacteristicWithResponseForService(
          STRESSCARE_SERVICE_UUID,
          charUuid,
          payload
        );
        return true;
      } catch {
        // continue
      }
    }
    return false;
  }

  /**
   * Push phone ML result to band OLED.
   * Payload: ML:STRESSED | ML:NO_STRESS | ML:PLEASE_WAIT
   */
  async writeStressLabel(
    label: 'STRESS' | 'OK' | 'WAIT' | 'LOW' | 'MODERATE' | 'HIGH' | 'STRESSED' | 'NO_STRESS' | 'PLEASE_WAIT'
  ): Promise<boolean> {
    const mapped =
      label === 'STRESS' ||
      label === 'STRESSED' ||
      label === 'HIGH' ||
      label === 'MODERATE'
        ? 'STRESSED'
        : label === 'WAIT' || label === 'PLEASE_WAIT'
          ? 'PLEASE_WAIT'
          : 'NO_STRESS';
    return this.writeBandCommand(`ML:${mapped}`);
  }

  /** Sync phone local wall clock to band OLED (TIME:HH:MM:SS). */
  async writePhoneTime(date: Date = new Date()): Promise<boolean> {
    const hh = String(date.getHours()).padStart(2, '0');
    const mm = String(date.getMinutes()).padStart(2, '0');
    const ss = String(date.getSeconds()).padStart(2, '0');
    return this.writeBandCommand(`TIME:${hh}:${mm}:${ss}`);
  }

  /** Hold-to-test band motor: BUZZ:ON while pressed, BUZZ:OFF on release. */
  async writeHaptic(on: boolean): Promise<boolean> {
    return this.writeBandCommand(on ? 'BUZZ:ON' : 'BUZZ:OFF');
  }

  /** Super-admin: skip OLED sensor-alignment filters on band. */
  async writeBypassSensorFilters(on: boolean): Promise<boolean> {
    return this.writeBandCommand(on ? 'CFG:BYPASS:ON' : 'CFG:BYPASS:OFF');
  }

  async writeSyncStart(): Promise<boolean> {
    return this.writeBandCommand('SYNC:START');
  }

  async writeSyncDone(): Promise<boolean> {
    return this.writeBandCommand('SYNC:DONE');
  }

  /**
   * Pull offline feature+label rows from band, then clear store.
   * Rows are delivered via onOfflineEvent; also returns collected rows.
   */
  /**
   * Push firmware binary to band over BLE OTA characteristic.
   * Protocol: OTA:BEGIN,size,crcHex → raw chunks → OTA:END (band reboots on OK).
   */
  async pushFirmwareOta(
    data: Uint8Array,
    crc32: number,
    onProgress?: (sent: number, total: number) => void
  ): Promise<void> {
    if (!this.isConnected()) throw new Error('Band not connected');
    const device = this.connectedDevice!;
    const total = data.byteLength;
    const beginCmd = `OTA:BEGIN,${total},${crc32.toString(16)}`;
    const ok = await this.writeBandCommand(beginCmd);
    if (!ok) throw new Error('OTA:BEGIN failed');

    // Brief wait for OTA:READY
    await new Promise((r) => setTimeout(r, 400));

    const chunkSize = 120;
    for (let offset = 0; offset < total; offset += chunkSize) {
      const end = Math.min(offset + chunkSize, total);
      const slice = data.subarray(offset, end);
      const b64 = Buffer.from(slice).toString('base64');
      try {
        await device.writeCharacteristicWithoutResponseForService(
          STRESSCARE_SERVICE_UUID,
          STRESSCARE_OTA_DATA_UUID,
          b64
        );
      } catch {
        await device.writeCharacteristicWithResponseForService(
          STRESSCARE_SERVICE_UUID,
          STRESSCARE_OTA_DATA_UUID,
          b64
        );
      }
      onProgress?.(end, total);
      // yield so notify / UI can breathe
      if (offset % (chunkSize * 8) === 0) {
        await new Promise((r) => setTimeout(r, 20));
      }
    }

    const endOk = await this.writeBandCommand('OTA:END');
    if (!endOk) throw new Error('OTA:END failed');
  }

  async pullOfflineFeatures(timeoutMs = 20000): Promise<OfflineFeatureRow[]> {
    if (!this.isConnected()) return [];
    const collected: OfflineFeatureRow[] = [];
    const unsub = this.onOfflineEvent((evt) => {
      if (evt.type === 'row') collected.push(evt.row);
    });

    const done = new Promise<boolean>((resolve) => {
      this.offlinePullResolve = resolve;
      this.offlinePullTimer = setTimeout(() => {
        this.offlinePullTimer = null;
        if (this.offlinePullResolve === resolve) {
          this.offlinePullResolve = null;
          resolve(collected.length > 0);
        }
      }, timeoutMs);
    });

    await this.writeSyncStart();
    await done;
    unsub();
    await this.writeSyncDone().catch(() => false);
    return collected;
  }

  async connect(deviceId: string): Promise<string> {
    this.stopScan();
    await this.disconnect();

    const manager = this.getManager();
    const device = await manager.connectToDevice(deviceId, {
      autoConnect: false,
      timeout: 15000,
    });
    await device.discoverAllServicesAndCharacteristics();

    // Default BLE ATT payload is ~20 bytes — our packet is longer.
    // Request larger MTU so TEMP / GSR / AX,AY,AZ are not truncated.
    try {
      await device.requestMTU(185);
    } catch {
      // Some stacks ignore MTU; ESP compact packet is the fallback.
    }

    this.connectedDevice = device;

    this.disconnectSub = device.onDisconnected(() => {
      this.cleanupConnection(false);
      this.emitConnection(false);
    });

    this.notifySub = device.monitorCharacteristicForService(
      STRESSCARE_SERVICE_UUID,
      STRESSCARE_CHAR_UUID,
      (error, characteristic) => {
        if (error || !characteristic) return;
        const raw = this.decodeNotifyValue(characteristic.value);
        if (raw && this.handleOfflineNotify(raw)) return;
        const parsed = this.parseTelemetry(characteristic.value);
        if (parsed) this.emitTelemetry(parsed);
      }
    );

    const displayName = device.name || device.localName || STRESSCARE_DEVICE_NAME;
    this.emitConnection(true, displayName);
    return displayName;
  }

  async disconnect(): Promise<void> {
    const device = this.connectedDevice;
    this.cleanupConnection(true);
    if (device) {
      try {
        await device.cancelConnection();
      } catch {
        // already disconnected
      }
    }
    this.emitConnection(false);
  }

  private cleanupConnection(clearDevice: boolean) {
    this.notifySub?.remove();
    this.notifySub = null;
    this.disconnectSub?.remove();
    this.disconnectSub = null;
    if (clearDevice) this.connectedDevice = null;
  }

  isConnected() {
    return !!this.connectedDevice;
  }

  destroy() {
    this.stopScan();
    this.cleanupConnection(true);
    this.manager?.destroy();
    this.manager = null;
  }
}

export const bleService = new StressCareBleService();
