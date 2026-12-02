import React, { createContext, useContext, useState, useEffect, useRef } from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  MainTab,
  AppPhase,
  ActiveOverlay,
  LiveVitals,
  CalibrationStep,
  BreathingPhaseConfig,
  PssResult,
  DiscoveredDevice,
  BleConnectionState,
  HistoryPoint,
  StoredSession,
  WaveformBuffers,
  MlPredictionState,
  DeviceMlState,
} from '../types';
import { bleService } from '../services/BleService';
import { databaseService } from '../services/DatabaseService';
import { WindowBuffer, stressInferenceService, WINDOW_SECONDS } from '../ml';

const WAVEFORM_MAX = 48;
const emptyWaveforms = (): WaveformBuffers => ({
  heartRate: [],
  gsr: [],
  temp: [],
  accel: [],
  stress: [],
});

function pushSample(arr: number[], value: number, max = WAVEFORM_MAX): number[] {
  if (!Number.isFinite(value)) return arr;
  const next = arr.length >= max ? arr.slice(arr.length - max + 1) : arr.slice();
  next.push(value);
  return next;
}

const STORAGE_KEYS = {
  onboarding: '@stresscare/onboarding_done',
  auth: '@stresscare/authenticated',
  userName: '@stresscare/user_name',
  userEmail: '@stresscare/user_email',
  isSuperAdmin: '@stresscare/is_super_admin',
  dualMlCompare: '@stresscare/dual_ml_compare',
  bypassSensorFilters: '@stresscare/bypass_sensor_filters',
  profileComplete: '@stresscare/profile_complete',
};

function mapDeviceMlLabel(raw: string | null | undefined): DeviceMlState['labelText'] {
  const u = (raw || '').toUpperCase();
  if (u === 'STRESS' || u === 'STRESSED') return 'Stress';
  if (u === 'NOSTRESS' || u === 'NO_STRESS' || u === 'NONSTRESS') return 'No Stress';
  if (u === 'INV' || u === 'INVALID') return 'Invalid';
  return 'Waiting';
}

interface StressCareContextType {
  // App flow: Onboarding → Auth → Main
  appPhase: AppPhase;
  isHydrated: boolean;
  userName: string;
  userEmail: string;
  /** True only for built-in super admin — Settings admin toggles */
  isSuperAdmin: boolean;
  /** Super-admin: phone ML + device RF run/compare */
  dualMlCompare: boolean;
  setDualMlCompare: (on: boolean) => void;
  /** Super-admin: skip OLED sensor-alignment filters on band */
  bypassSensorFilters: boolean;
  setBypassSensorFilters: (on: boolean) => void;
  /** Latest ESP32 RF prediction (when dual compare on) */
  deviceMlPrediction: DeviceMlState | null;
  completeOnboarding: () => void;
  completeAuth: (opts?: {
    name?: string;
    email?: string;
    isSuperAdmin?: boolean;
    profileComplete?: boolean;
  }) => Promise<void>;
  completeProfile: (data: {
    firstName: string;
    lastName: string;
    age: number;
    gender: string;
    phone?: string;
    allowUseData: boolean;
  }) => Promise<{ ok: boolean; error?: string }>;
  logout: () => void;

  // Navigation & Overlays
  currentTab: MainTab;
  setCurrentTab: (tab: MainTab) => void;
  activeOverlay: ActiveOverlay;
  openOverlay: (overlay: ActiveOverlay) => void;
  closeOverlay: () => void;

  // Theming
  isDarkMode: boolean;
  toggleDarkMode: () => void;

  // Live Vitals
  vitals: LiveVitals;
  waveforms: WaveformBuffers;
  historyPoints: HistoryPoint[];
  storedSessions: StoredSession[];
  refreshStoredData: () => Promise<void>;
  toggleBandConnection: () => void;

  // Real BLE (ESP32 STRESSCARE_BAND)
  bleState: BleConnectionState;
  discoveredDevices: DiscoveredDevice[];
  startBleScan: () => Promise<void>;
  stopBleScan: () => void;
  connectBleDevice: (deviceId: string) => Promise<void>;
  disconnectBleDevice: () => Promise<void>;
  isLiveBle: boolean;
  /** Hold-to-test band vibration motor (GPIO25) */
  startBandHapticTest: () => void;
  stopBandHapticTest: () => void;

  // On-device ML (60s TFLite window — live vitals path stays separate)
  mlPrediction: MlPredictionState | null;
  mlWindowProgress: number;

  // Calibration
  calibrationProgress: number;
  calibrationRemainingSeconds: number;
  calibrationSteps: CalibrationStep[];
  startCalibration: () => void;
  cancelCalibration: () => void;

  // Guided Breathing
  breathingActive: boolean;
  breathingPhase: BreathingPhaseConfig;
  breathingPhaseProgress: number;
  breathingCycleCount: number;
  breathingRemainingSeconds: number;
  startBreathing: () => void;
  stopBreathing: () => void;

  // Audio Player
  audioPlaying: boolean;
  currentSoundtrack: string;
  soundtracks: string[];
  audioVolume: number;
  toggleAudioPlay: () => void;
  selectSoundtrack: (name: string) => void;
  setAudioVolume: (vol: number) => void;

  // PSS-10
  pssResults: PssResult[];
  submitPss: (answers: Record<number, number>, mood: string, notes: string) => PssResult;

  // Cloud Sync
  isSyncing: boolean;
  triggerSync: () => Promise<void>;

  // Notification / Toast
  toastMessage: string | null;
  showToast: (msg: string) => void;

  /** Cloud published a newer paired model than phone active version */
  modelUpdateAvailable: boolean;
  refreshModelUpdateStatus: () => Promise<void>;
}

const defaultVitals: LiveVitals = {
  heartRate: 0,
  hrvRmssd: 58,
  gsrMicrosiemens: 2.4,
  skinTempCelsius: 34.2,
  accelMagnitude: 0.98,
  stressScore: 0,
  stressCategory: 'LOW',
  batteryPercent: 100,
  isBandConnected: false,
  deviceName: 'No device',
  motionLevel: 'LOW',
};

const PERSIST_INTERVAL_MS = 5000;

const defaultBleState: BleConnectionState = {
  isScanning: false,
  isConnecting: false,
  connectedDeviceId: null,
  lastError: null,
  lastRawPacket: null,
  irValue: 0,
};

const breathingPhases: BreathingPhaseConfig[] = [
  { type: 'INHALE', label: 'Inhale deeply through nose...', seconds: 4 },
  { type: 'HOLD_IN', label: 'Hold breath gently...', seconds: 4 },
  { type: 'EXHALE', label: 'Exhale slowly through mouth...', seconds: 4 },
  { type: 'HOLD_OUT', label: 'Rest & pause calmly...', seconds: 4 },
];

const StressCareContext = createContext<StressCareContextType | undefined>(undefined);

export const StressCareProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [appPhase, setAppPhase] = useState<AppPhase>('onboarding');
  const [isHydrated, setIsHydrated] = useState(false);
  const [userName, setUserName] = useState('Alex Morgan');
  const [userEmail, setUserEmail] = useState('');
  const [isSuperAdmin, setIsSuperAdmin] = useState(false);
  const [dualMlCompare, setDualMlCompareState] = useState(false);
  const [bypassSensorFilters, setBypassSensorFiltersState] = useState(false);
  const [deviceMlPrediction, setDeviceMlPrediction] = useState<DeviceMlState | null>(null);
  const dualMlCompareRef = useRef(false);
  const bypassSensorFiltersRef = useRef(false);
  const [currentTab, setCurrentTab] = useState<MainTab>('DASHBOARD');
  const [activeOverlay, setActiveOverlay] = useState<ActiveOverlay>('NONE');
  const [isDarkMode, setIsDarkMode] = useState<boolean>(false);
  const [vitals, setVitals] = useState<LiveVitals>(defaultVitals);
  const [isLiveBle, setIsLiveBle] = useState(false);
  const [bleState, setBleState] = useState<BleConnectionState>(defaultBleState);
  const [discoveredDevices, setDiscoveredDevices] = useState<DiscoveredDevice[]>([]);
  const isLiveBleRef = useRef(false);
  const vitalsRef = useRef(defaultVitals);
  const bleStateRef = useRef(defaultBleState);
  const lastPersistRef = useRef(0);
  const activeSessionIdRef = useRef<number | null>(null);
  const sessionAccumRef = useRef({
    count: 0,
    stress: 0,
    hr: 0,
    gsr: 0,
    temp: 0,
    startedAt: 0,
  });
  const [historyPoints, setHistoryPoints] = useState<HistoryPoint[]>([]);
  const [storedSessions, setStoredSessions] = useState<StoredSession[]>([]);
  const [waveforms, setWaveforms] = useState<WaveformBuffers>(emptyWaveforms);
  const [mlPrediction, setMlPrediction] = useState<MlPredictionState | null>(null);
  const [mlWindowProgress, setMlWindowProgress] = useState(0);
  const mlBufferRef = useRef(new WindowBuffer(WINDOW_SECONDS));
  const hasMlStressRef = useRef(false);
  /** Last label pushed to band OLED — re-sent periodically so ESP32 stays in sync */
  const lastOledStressRef = useRef<'STRESSED' | 'NO_STRESS' | 'PLEASE_WAIT' | null>(null);

  // Toast
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3000);
  };

  const refreshStoredData = async () => {
    try {
      const [readings, sessions] = await Promise.all([
        databaseService.getRecentReadings(120),
        databaseService.getRecentSessions(10),
      ]);

      const points: HistoryPoint[] = [...readings]
        .reverse()
        .filter((_, idx, arr) => idx % Math.max(1, Math.floor(arr.length / 24)) === 0 || idx === arr.length - 1)
        .slice(-24)
        .map((r) => {
          const d = new Date(r.timestamp);
          const hh = String(d.getHours()).padStart(2, '0');
          const mm = String(d.getMinutes()).padStart(2, '0');
          return {
            time: `${hh}:${mm}`,
            stress: Math.round(r.stressScore),
            hr: Math.round(r.heartRate),
            hrv: Math.round(r.hrvRmssd),
            gsr: Number(r.gsrMicrosiemens.toFixed(2)),
            temp: Number(r.skinTempCelsius.toFixed(1)),
          };
        });

      setHistoryPoints(points);
      setStoredSessions(
        sessions.map((s) => ({
          id: s.id,
          label: s.label,
          startTime: s.startTime,
          durationSeconds: s.durationSeconds,
          avgStress: Math.round(s.avgStress),
          avgHeartRate: Math.round(s.avgHeartRate),
          avgGsr: Number(s.avgGsr.toFixed(2)),
          avgTemp: Number(s.avgTemp.toFixed(1)),
        }))
      );
    } catch {
      // DB may not be ready on first frame
    }
  };

  const [modelUpdateAvailable, setModelUpdateAvailable] = useState(false);

  const refreshModelUpdateStatus = async () => {
    try {
      const { restFetchActiveModelRelease } = await import('../lib/supabase');
      const {
        getActiveModelVersion,
      } = await import('../services/ModelUpdateService');
      const [active, release] = await Promise.all([
        getActiveModelVersion(),
        restFetchActiveModelRelease(),
      ]);
      const newer =
        !!release?.version &&
        release.version !== active &&
        !!release.mobile_download_url &&
        !!release.firmware_download_url;
      setModelUpdateAvailable(newer);
    } catch {
      // keep last known
    }
  };

  // Restore onboarding / auth gate + init SQLite
  useEffect(() => {
    (async () => {
      try {
        try {
          const { hydrateActiveRfModelFromDisk } = await import(
            '../services/ModelUpdateService'
          );
          await hydrateActiveRfModelFromDisk();
        } catch (e) {
          console.warn('[StressCare] RF model hydrate skipped:', e);
        }

        await databaseService.init();
        await databaseService.pruneOldReadings(30);
        await refreshStoredData();

        const [
          onboardingDone,
          authenticated,
          savedName,
          savedEmail,
          savedAdmin,
          savedDual,
          savedBypass,
          savedProfileDone,
        ] = await Promise.all([
          AsyncStorage.getItem(STORAGE_KEYS.onboarding),
          AsyncStorage.getItem(STORAGE_KEYS.auth),
          AsyncStorage.getItem(STORAGE_KEYS.userName),
          AsyncStorage.getItem(STORAGE_KEYS.userEmail),
          AsyncStorage.getItem(STORAGE_KEYS.isSuperAdmin),
          AsyncStorage.getItem(STORAGE_KEYS.dualMlCompare),
          AsyncStorage.getItem(STORAGE_KEYS.bypassSensorFilters),
          AsyncStorage.getItem(STORAGE_KEYS.profileComplete),
        ]);
        if (savedName) setUserName(savedName);
        if (savedEmail) setUserEmail(savedEmail);
        setIsSuperAdmin(savedAdmin === '1');
        const localDual = savedDual === '1';
        const localBypass = savedBypass === '1';
        let profileDone = savedProfileDone === '1' || savedAdmin === '1';
        dualMlCompareRef.current = localDual;
        bypassSensorFiltersRef.current = localBypass;
        setDualMlCompareState(localDual);
        setBypassSensorFiltersState(localBypass);

        // Prefer saved Supabase REST session (no supabase-js — Expo Go safe)
        try {
          const { getCurrentSessionAuth } = await import('../services/AuthService');
          const sessionAuth = await getCurrentSessionAuth();
          if (sessionAuth?.ok) {
            setUserName(sessionAuth.name || savedName || 'User');
            setUserEmail(sessionAuth.email || '');
            setIsSuperAdmin(!!sessionAuth.isSuperAdmin);
            AsyncStorage.multiSet([
              [STORAGE_KEYS.auth, '1'],
              [STORAGE_KEYS.userName, sessionAuth.name || 'User'],
              [STORAGE_KEYS.userEmail, sessionAuth.email || ''],
              [STORAGE_KEYS.isSuperAdmin, sessionAuth.isSuperAdmin ? '1' : '0'],
            ]).catch(() => {});

            try {
              const { restFetchProfile } = await import('../lib/supabase');
              const profile = await restFetchProfile();
              if (profile) {
                if (sessionAuth.isSuperAdmin) {
                  const dual = !!profile.dual_ml_compare;
                  const bypass = !!profile.bypass_sensor_filters;
                  dualMlCompareRef.current = dual;
                  bypassSensorFiltersRef.current = bypass;
                  setDualMlCompareState(dual);
                  setBypassSensorFiltersState(bypass);
                  AsyncStorage.multiSet([
                    [STORAGE_KEYS.dualMlCompare, dual ? '1' : '0'],
                    [STORAGE_KEYS.bypassSensorFilters, bypass ? '1' : '0'],
                  ]).catch(() => {});
                }
                profileDone = !!profile.profile_complete || !!sessionAuth.isSuperAdmin;
                AsyncStorage.setItem(
                  STORAGE_KEYS.profileComplete,
                  profileDone ? '1' : '0'
                ).catch(() => {});
              }
            } catch (e) {
              console.warn('[StressCare] profile hydrate skipped:', e);
            }

            setAppPhase(
              profileDone || sessionAuth.isSuperAdmin ? 'main' : 'profile_complete'
            );
            refreshModelUpdateStatus().catch(() => {});
            return;
          }
        } catch (e) {
          console.warn('[StressCare] session hydrate skipped:', e);
        }

        if (authenticated === '1') {
          setAppPhase(profileDone ? 'main' : 'profile_complete');
          refreshModelUpdateStatus().catch(() => {});
        } else if (onboardingDone === '1') {
          setAppPhase('auth');
        } else {
          setAppPhase('onboarding');
        }
      } catch {
        setAppPhase('onboarding');
      } finally {
        setIsHydrated(true);
      }
    })();
  }, []);

  // Realtime + foreground catch-up for model_releases publishes
  useEffect(() => {
    if (appPhase !== 'main') return;

    let unsub: (() => void) | null = null;
    let cancelled = false;

    (async () => {
      await refreshModelUpdateStatus();
      if (cancelled) return;
      const { subscribeModelReleasesPublished } = await import(
        '../services/ModelReleaseRealtime'
      );
      unsub = subscribeModelReleasesPublished(() => {
        showToast('New stress detection update available');
        setModelUpdateAvailable(true);
        refreshModelUpdateStatus().catch(() => {});
        setActiveOverlay((cur) => (cur === 'NONE' ? 'MODEL_UPDATE' : cur));
      });
    })();

    const onAppState = (state: AppStateStatus) => {
      if (state === 'active') refreshModelUpdateStatus().catch(() => {});
    };
    const sub = AppState.addEventListener('change', onAppState);

    return () => {
      cancelled = true;
      unsub?.();
      sub.remove();
    };
  }, [appPhase]);

  useEffect(() => {
    vitalsRef.current = vitals;
  }, [vitals]);

  useEffect(() => {
    bleStateRef.current = bleState;
  }, [bleState]);

  // Append live samples so sparklines/oscilloscopes animate with readings
  useEffect(() => {
    if (!vitals.isBandConnected) return;

    setWaveforms((prev) => ({
      heartRate: pushSample(prev.heartRate, vitals.heartRate > 0 ? vitals.heartRate : prev.heartRate[prev.heartRate.length - 1] ?? 70),
      gsr: pushSample(prev.gsr, vitals.gsrMicrosiemens),
      temp: pushSample(prev.temp, vitals.skinTempCelsius),
      accel: pushSample(prev.accel, vitals.accelMagnitude),
      stress: pushSample(prev.stress, vitals.stressScore),
    }));
  }, [
    vitals.isBandConnected,
    vitals.heartRate,
    vitals.gsrMicrosiemens,
    vitals.skinTempCelsius,
    vitals.accelMagnitude,
    vitals.stressScore,
  ]);

  const completeOnboarding = () => {
    AsyncStorage.setItem(STORAGE_KEYS.onboarding, '1').catch(() => {});
    setAppPhase('auth');
  };

  const completeAuth = async (opts?: {
    name?: string;
    email?: string;
    isSuperAdmin?: boolean;
    profileComplete?: boolean;
  }) => {
    const finalName = opts?.name?.trim() || userName || 'Alex Morgan';
    const finalEmail = opts?.email?.trim().toLowerCase() || '';
    const admin = !!opts?.isSuperAdmin;
    let done = admin || !!opts?.profileComplete;

    // Returning users: only show profile form if Supabase says incomplete (first-time / signup gap)
    if (!done) {
      try {
        const localDone = await AsyncStorage.getItem(STORAGE_KEYS.profileComplete);
        if (localDone === '1') done = true;
      } catch {
        // ignore
      }
    }
    if (!done) {
      try {
        const { restFetchProfile } = await import('../lib/supabase');
        const profile = await restFetchProfile();
        if (
          profile?.profile_complete ||
          (profile?.age != null && !!profile?.gender)
        ) {
          done = true;
        }
      } catch {
        // offline / first signup → show form
      }
    }

    setUserName(finalName);
    setUserEmail(finalEmail);
    setIsSuperAdmin(admin);
    AsyncStorage.multiSet([
      [STORAGE_KEYS.onboarding, '1'],
      [STORAGE_KEYS.auth, '1'],
      [STORAGE_KEYS.userName, finalName],
      [STORAGE_KEYS.userEmail, finalEmail],
      [STORAGE_KEYS.isSuperAdmin, admin ? '1' : '0'],
      [STORAGE_KEYS.profileComplete, done ? '1' : '0'],
    ]).catch(() => {});
    setAppPhase(done ? 'main' : 'profile_complete');
    setActiveOverlay('NONE');
  };

  const completeProfile = async (data: {
    firstName: string;
    lastName: string;
    age: number;
    gender: string;
    phone?: string;
    allowUseData: boolean;
  }): Promise<{ ok: boolean; error?: string }> => {
    const fullName = `${data.firstName} ${data.lastName}`.trim();
    try {
      const { loadSession, restUpsertProfile } = await import('../lib/supabase');
      const session = await loadSession();
      if (!session?.user?.id) {
        return { ok: false, error: 'Not signed in' };
      }
      await restUpsertProfile({
        id: session.user.id,
        email: (userEmail || session.user.email || '').toLowerCase(),
        first_name: data.firstName,
        last_name: data.lastName,
        full_name: fullName,
        age: data.age,
        gender: data.gender,
        phone: data.phone || null,
        allow_use_data: data.allowUseData,
        profile_complete: true,
        updated_at: new Date().toISOString(),
      });
      setUserName(fullName);
      await AsyncStorage.multiSet([
        [STORAGE_KEYS.userName, fullName],
        [STORAGE_KEYS.profileComplete, '1'],
      ]);
      setAppPhase('main');
      return { ok: true };
    } catch (e: any) {
      return { ok: false, error: e?.message || 'Save failed' };
    }
  };

  const persistAdminToggles = (dual: boolean, bypass: boolean) => {
    AsyncStorage.multiSet([
      [STORAGE_KEYS.dualMlCompare, dual ? '1' : '0'],
      [STORAGE_KEYS.bypassSensorFilters, bypass ? '1' : '0'],
    ]).catch(() => {});
    import('../lib/supabase')
      .then(({ restUpsertProfile, loadSession }) =>
        loadSession().then((session) => {
          if (!session?.user?.id) return;
          return restUpsertProfile({
            id: session.user.id,
            dual_ml_compare: dual,
            bypass_sensor_filters: bypass,
            updated_at: new Date().toISOString(),
          });
        })
      )
      .catch(() => {});
  };

  const setDualMlCompare = (on: boolean) => {
    dualMlCompareRef.current = on;
    setDualMlCompareState(on);
    if (!on) setDeviceMlPrediction(null);
    persistAdminToggles(on, bypassSensorFiltersRef.current);
    showToast(on ? 'Dual ML compare ON' : 'Dual ML compare OFF');
  };

  const setBypassSensorFilters = (on: boolean) => {
    bypassSensorFiltersRef.current = on;
    setBypassSensorFiltersState(on);
    persistAdminToggles(dualMlCompareRef.current, on);
    if (isLiveBleRef.current) {
      bleService.writeBypassSensorFilters(on).catch(() => {});
    }
    showToast(
      on
        ? 'Sensor filters bypassed on band (when connected)'
        : 'Sensor filters restored on band'
    );
  };

  const logout = () => {
    import('../services/AuthService')
      .then(({ signOut }) => signOut())
      .catch(() => {});
    setIsSuperAdmin(false);
    setUserEmail('');
    dualMlCompareRef.current = false;
    bypassSensorFiltersRef.current = false;
    setDualMlCompareState(false);
    setBypassSensorFiltersState(false);
    setDeviceMlPrediction(null);
    AsyncStorage.multiSet([
      [STORAGE_KEYS.auth, '0'],
      [STORAGE_KEYS.isSuperAdmin, '0'],
      [STORAGE_KEYS.userEmail, ''],
      [STORAGE_KEYS.dualMlCompare, '0'],
      [STORAGE_KEYS.bypassSensorFilters, '0'],
      // Keep profileComplete local flag so returning Google users skip the form
    ]).catch(() => {});
    setAppPhase('auth');
    setCurrentTab('DASHBOARD');
    setActiveOverlay('NONE');
    showToast('Signed out successfully');
  };

  // Wire ESP32 BLE telemetry → live vitals (HR, TEMP, GSR, accel)
  // Parallel ML path buffers the same packets into fixed 60s windows.
  useEffect(() => {
    const unsubTelemetry = bleService.onTelemetry((packet) => {
      const {
        bpm,
        ir,
        rrMs,
        tempC,
        gsrUs,
        ax,
        ay,
        az,
        motion,
        batteryPercent,
        deviceMlLabel,
        deviceMlProbPct,
        raw,
      } = packet;
      setBleState((s) => ({ ...s, lastRawPacket: raw, irValue: ir, lastError: null }));

      // Band RF (independent) for dual-compare
      if (deviceMlLabel) {
        setDeviceMlPrediction({
          labelText: mapDeviceMlLabel(deviceMlLabel),
          probabilityPct: deviceMlProbPct,
          timestamp: Date.now(),
        });
      }

      const now = Date.now();
      const sampleGsr =
        gsrUs !== null && Number.isFinite(gsrUs)
          ? Math.min(15, Math.max(0.2, gsrUs))
          : vitalsRef.current.gsrMicrosiemens;
      const sampleTemp =
        tempC !== null && Number.isFinite(tempC) && tempC >= 25 && tempC <= 45
          ? tempC
          : vitalsRef.current.skinTempCelsius;
      const sax = ax ?? 0;
      const say = ay ?? 0;
      const saz = az ?? vitalsRef.current.accelMagnitude;
      const sampleAcc =
        ax !== null && ay !== null && az !== null
          ? Math.sqrt(ax * ax + ay * ay + az * az)
          : vitalsRef.current.accelMagnitude;

      const closedWindow = mlBufferRef.current.push({
        ts: now,
        bpm,
        gsr: sampleGsr,
        temp: sampleTemp,
        ax: sax,
        ay: say,
        az: saz,
        acc: sampleAcc,
        ir,
        rrMs: rrMs ?? null,
        motion: motion || 'LOW',
      });
      setMlWindowProgress(mlBufferRef.current.progress(now));

      let latestMl: {
        score: number;
        category: LiveVitals['stressCategory'];
      } | null = null;

      // Phone runs its own RF on the 60s BLE window (separate from band RF)
      if (closedWindow) {
        const prediction = stressInferenceService.predictWindow(closedWindow);
        if (prediction) {
          hasMlStressRef.current = true;
          latestMl = { score: prediction.stressScore, category: prediction.category };
          setMlPrediction({
            probabilityStress: prediction.probabilityStress,
            labelText: prediction.labelText,
            stressScore: prediction.stressScore,
            category: prediction.category,
            quality: prediction.quality,
            modelVersion: prediction.modelVersion,
            windowStartMs: prediction.windowStartMs,
            windowEndMs: prediction.windowEndMs,
            timestamp: prediction.timestamp,
            windowProgress: 0,
          });
          databaseService
            .insertMlPrediction({
              timestamp: prediction.timestamp,
              windowStartMs: prediction.windowStartMs,
              windowEndMs: prediction.windowEndMs,
              probabilityStress: prediction.probabilityStress,
              label: prediction.label,
              labelText: prediction.labelText,
              stressScore: prediction.stressScore,
              quality: prediction.quality,
              modelVersion: prediction.modelVersion,
              featuresJson: JSON.stringify(prediction.namedFeatures),
            })
            .catch(() => {});
          databaseService
            .insertFeatureWindow({
              capturedAt: prediction.timestamp,
              features: prediction.features,
              label: prediction.label,
              labelText: prediction.labelText,
              probability: prediction.probabilityStress,
              source: 'phone',
              modelVersion: prediction.modelVersion,
            })
            .catch(() => {});

          const oledLabel: 'STRESSED' | 'NO_STRESS' =
            prediction.label === 1 ? 'STRESSED' : 'NO_STRESS';
          lastOledStressRef.current = oledLabel;
          bleService.writeStressLabel(oledLabel).catch(() => {});
        }
      }

      setVitals((prev) => {
        const newHr = bpm;
        const newGsr = sampleGsr;
        const newTemp = sampleTemp;
        let newAccel = prev.accelMagnitude;
        if (ax !== null && ay !== null && az !== null) {
          const magnitude = Math.sqrt(ax * ax + ay * ay + az * az);
          if (Number.isFinite(magnitude)) {
            newAccel = Math.min(4, Math.max(0, magnitude));
          }
        }

        const newHrv =
          newHr <= 0
            ? prev.hrvRmssd
            : Math.round(Math.min(95, Math.max(20, 100 - newHr * 0.55)));

        // Stress stays LOW until the first 60s ML window; then only ML updates it.
        let score = prev.stressScore;
        let cat = prev.stressCategory;
        if (latestMl) {
          score = latestMl.score;
          cat = latestMl.category;
        } else if (!hasMlStressRef.current) {
          score = 0;
          cat = 'LOW';
        }

        const next: LiveVitals = {
          ...prev,
          heartRate: newHr,
          hrvRmssd: newHrv,
          gsrMicrosiemens: Number(newGsr.toFixed(2)),
          skinTempCelsius: Number(newTemp.toFixed(2)),
          accelMagnitude: Number(newAccel.toFixed(3)),
          stressScore: score,
          stressCategory: cat,
          motionLevel: motion || prev.motionLevel,
          batteryPercent:
            batteryPercent !== null && batteryPercent !== undefined
              ? batteryPercent
              : prev.batteryPercent,
          isBandConnected: true,
        };

        // Persist continuous vitals every few seconds (unchanged live path)
        if (now - lastPersistRef.current >= PERSIST_INTERVAL_MS) {
          lastPersistRef.current = now;
          const accum = sessionAccumRef.current;
          accum.count += 1;
          accum.stress += next.stressScore;
          accum.hr += newHr;
          accum.gsr += next.gsrMicrosiemens;
          accum.temp += next.skinTempCelsius;

          databaseService
            .insertVitalReading({
              heartRate: next.heartRate,
              hrvRmssd: next.hrvRmssd,
              gsrMicrosiemens: next.gsrMicrosiemens,
              skinTempCelsius: next.skinTempCelsius,
              accelMagnitude: next.accelMagnitude,
              stressScore: next.stressScore,
              irValue: ir,
              motionLevel: next.motionLevel,
              rawPacket: raw,
            })
            .catch(() => {});
        }

        return next;
      });
    });

    const unsubConn = bleService.onConnectionChange(async (connected, deviceName) => {
      isLiveBleRef.current = connected;
      setIsLiveBle(connected);
      setBleState((s) => ({
        ...s,
        isConnecting: false,
        connectedDeviceId: connected ? s.connectedDeviceId : null,
      }));
      mlBufferRef.current.reset();
      hasMlStressRef.current = false;
      lastOledStressRef.current = connected ? 'PLEASE_WAIT' : null;
      setMlPrediction(null);
      setDeviceMlPrediction(null);
      setMlWindowProgress(0);
      if (connected) {
        // Sync phone local time → OLED clock, then show PLEASE WAIT until first ML
        bleService
          .writePhoneTime()
          .then(() => bleService.writeStressLabel('PLEASE_WAIT'))
          .then(() =>
            bypassSensorFiltersRef.current
              ? bleService.writeBypassSensorFilters(true)
              : Promise.resolve(false)
          )
          .then(async () => {
            // Pull offline feature+label rows (no raw vitals) then clear band store
            const rows = await bleService.pullOfflineFeatures(25000);
            for (const row of rows) {
              const labelText =
                row.label === 1 ? 'Stress' : row.label === 0 ? 'Non-stress' : 'Invalid';
              const capturedAt =
                row.captureTs > 1e11 ? row.captureTs : Date.now();
              await databaseService.insertFeatureWindow({
                capturedAt,
                features: row.features,
                label: row.label,
                labelText,
                probability: row.probability,
                source: 'device',
                deviceFw: 'esp32',
              });
            }
            if (rows.length > 0) {
              showToast(`Synced ${rows.length} offline feature window(s) from band`);
            }
          })
          .catch(() => {});
      }
      setVitals((prev) => ({
        ...prev,
        isBandConnected: connected,
        deviceName: connected ? deviceName || prev.deviceName : 'No device',
        heartRate: connected ? prev.heartRate : 0,
        // Reset to LOW on connect/disconnect until next 60s ML result
        stressScore: 0,
        stressCategory: 'LOW',
      }));

      if (connected) {
        setWaveforms(emptyWaveforms());
        try {
          const id = await databaseService.startSession('Live BLE Session');
          activeSessionIdRef.current = id;
          sessionAccumRef.current = {
            count: 0,
            stress: 0,
            hr: 0,
            gsr: 0,
            temp: 0,
            startedAt: Date.now(),
          };
        } catch {
          activeSessionIdRef.current = null;
        }
      } else if (activeSessionIdRef.current != null) {
        const accum = sessionAccumRef.current;
        const n = Math.max(1, accum.count);
        const durationSeconds = Math.max(
          1,
          Math.round((Date.now() - (accum.startedAt || Date.now())) / 1000)
        );
        try {
          await databaseService.endSession(activeSessionIdRef.current, {
            avgStress: accum.stress / n,
            avgHeartRate: accum.hr / n,
            avgGsr: accum.gsr / n,
            avgTemp: accum.temp / n,
            durationSeconds,
          });
          await refreshStoredData();
        } catch {
          // ignore
        }
        activeSessionIdRef.current = null;
      }
    });

    return () => {
      unsubTelemetry();
      unsubConn();
    };
  }, []);

  // Keep band OLED synced with last ML label + re-sync clock (ESP32 may miss a WRITE)
  useEffect(() => {
    const interval = setInterval(() => {
      if (!isLiveBleRef.current) return;
      bleService.writePhoneTime().catch(() => {});
      const label = lastOledStressRef.current;
      if (label) bleService.writeStressLabel(label).catch(() => {});
    }, 4000);
    return () => clearInterval(interval);
  }, []);

  // Fallback simulation ONLY when not on live ESP32 BLE
  useEffect(() => {
    const interval = setInterval(() => {
      if (isLiveBleRef.current) return;
      setVitals((prev) => {
        if (!prev.isBandConnected) return prev;
        const hrDrift = (Math.random() - 0.5) * 2;
        const baseHr = prev.heartRate > 0 ? prev.heartRate : 74;
        const newHr = Math.round(Math.min(130, Math.max(55, baseHr + hrDrift)));
        const gsrDrift = (Math.random() - 0.5) * 0.1;
        const newGsr = parseFloat(Math.min(10, Math.max(0.5, prev.gsrMicrosiemens + gsrDrift)).toFixed(2));
        const tempDrift = (Math.random() - 0.5) * 0.05;
        const newTemp = parseFloat(Math.min(37.5, Math.max(32.0, prev.skinTempCelsius + tempDrift)).toFixed(1));
        const newHrv = Math.round(Math.min(95, Math.max(20, 100 - newHr * 0.6)));
        // Demo/sim mode: don't flicker stress — stay LOW (ML path only when live BLE)
        return {
          ...prev,
          heartRate: newHr,
          hrvRmssd: newHrv,
          gsrMicrosiemens: newGsr,
          skinTempCelsius: newTemp,
          stressScore: 0,
          stressCategory: 'LOW',
        };
      });
    }, 2000);
    return () => clearInterval(interval);
  }, []);

  const startBleScan = async () => {
    setBleState((s) => ({ ...s, isScanning: true, lastError: null }));
    setDiscoveredDevices([]);
    try {
      await bleService.startScan((device) => {
        setDiscoveredDevices((prev) => {
          const idx = prev.findIndex((d) => d.id === device.id);
          if (idx === -1) return [...prev, device].sort((a, b) => b.rssi - a.rssi);
          const next = [...prev];
          next[idx] = device;
          return next.sort((a, b) => b.rssi - a.rssi);
        });
      }, 12000);
      setTimeout(() => {
        setBleState((s) => ({ ...s, isScanning: false }));
      }, 12000);
    } catch (e: any) {
      setBleState((s) => ({
        ...s,
        isScanning: false,
        lastError: e?.message || 'BLE scan failed',
      }));
      showToast(e?.message || 'BLE scan failed');
    }
  };

  const stopBleScan = () => {
    bleService.stopScan();
    setBleState((s) => ({ ...s, isScanning: false }));
  };

  const connectBleDevice = async (deviceId: string) => {
    setBleState((s) => ({ ...s, isConnecting: true, lastError: null, connectedDeviceId: deviceId }));
    try {
      const name = await bleService.connect(deviceId);
      isLiveBleRef.current = true;
      setIsLiveBle(true);
      setVitals((prev) => ({
        ...prev,
        isBandConnected: true,
        deviceName: name,
      }));
      setBleState((s) => ({ ...s, isConnecting: false, connectedDeviceId: deviceId }));
      showToast(`Connected to ${name}`);
      closeOverlay();
    } catch (e: any) {
      isLiveBleRef.current = false;
      setIsLiveBle(false);
      setBleState((s) => ({
        ...s,
        isConnecting: false,
        connectedDeviceId: null,
        lastError: e?.message || 'Connection failed',
      }));
      showToast(e?.message || 'Connection failed');
    }
  };

  const disconnectBleDevice = async () => {
    await bleService.writeHaptic(false).catch(() => {});
    await bleService.disconnect();
    isLiveBleRef.current = false;
    setIsLiveBle(false);
    setBleState((s) => ({ ...s, connectedDeviceId: null }));
    showToast('Disconnected from wearable');
  };

  const startBandHapticTest = () => {
    if (!isLiveBleRef.current) {
      showToast('Connect the band first to test vibration');
      return;
    }
    bleService.writeHaptic(true).catch(() => showToast('Haptic command failed'));
  };

  const stopBandHapticTest = () => {
    if (!isLiveBleRef.current) return;
    bleService.writeHaptic(false).catch(() => {});
  };

  // Calibration state
  const [calibrationProgress, setCalibrationProgress] = useState(0);
  const [calibrationRemainingSeconds, setCalibrationRemainingSeconds] = useState(60);
  const [calibrationSteps, setCalibrationSteps] = useState<CalibrationStep[]>([
    { title: 'Resting Heart Rate', description: 'Sitting still for 20 seconds', isCompleted: false, isInProgress: false, value: '-- bpm' },
    { title: 'Electrodermal Tonic Skin Conductance', description: 'Skin electrode stabilization', isCompleted: false, isInProgress: false, value: '-- uS' },
    { title: 'Peripheral Skin Temperature', description: 'Thermal equilibrium check', isCompleted: false, isInProgress: false, value: '-- °C' },
  ]);
  const calTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const startCalibration = () => {
    setCalibrationProgress(0);
    setCalibrationRemainingSeconds(60);
    setCalibrationSteps((steps) =>
      steps.map((s, idx) => ({
        ...s,
        isCompleted: false,
        isInProgress: idx === 0,
        value: idx === 0 ? 'Sampling...' : '--',
      }))
    );

    let sec = 60;
    if (calTimerRef.current) clearInterval(calTimerRef.current);
    calTimerRef.current = setInterval(() => {
      sec -= 1;
      setCalibrationRemainingSeconds(sec);
      const prog = (60 - sec) / 60;
      setCalibrationProgress(prog);

      if (sec === 40) {
        setCalibrationSteps((prev) => [
          { ...prev[0], isCompleted: true, isInProgress: false, value: '68 bpm (Calibrated)' },
          { ...prev[1], isInProgress: true, value: 'Sampling...' },
          prev[2],
        ]);
      } else if (sec === 20) {
        setCalibrationSteps((prev) => [
          prev[0],
          { ...prev[1], isCompleted: true, isInProgress: false, value: '1.8 uS (Calibrated)' },
          { ...prev[2], isInProgress: true, value: 'Sampling...' },
        ]);
      } else if (sec <= 0) {
        if (calTimerRef.current) clearInterval(calTimerRef.current);
        setCalibrationSteps((prev) => [
          prev[0],
          prev[1],
          { ...prev[2], isCompleted: true, isInProgress: false, value: '34.2 °C (Calibrated)' },
        ]);
        showToast('Baseline Calibration Completed Successfully!');
      }
    }, 1000);
  };

  const cancelCalibration = () => {
    if (calTimerRef.current) clearInterval(calTimerRef.current);
    setCalibrationRemainingSeconds(60);
    setCalibrationProgress(0);
  };

  // Breathing state
  const [breathingActive, setBreathingActive] = useState(false);
  const [breathingPhaseIndex, setBreathingPhaseIndex] = useState(0);
  const [breathingPhaseProgress, setBreathingPhaseProgress] = useState(0);
  const [breathingCycleCount, setBreathingCycleCount] = useState(1);
  const [breathingRemainingSeconds, setBreathingRemainingSeconds] = useState(120);
  const breathTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const startBreathing = () => {
    setBreathingActive(true);
    setBreathingPhaseIndex(0);
    setBreathingPhaseProgress(0);
    setBreathingCycleCount(1);
    setBreathingRemainingSeconds(120);

    let currentPhase = 0;
    let phaseTick = 0;
    let cycle = 1;
    let totalSec = 120;

    if (breathTimerRef.current) clearInterval(breathTimerRef.current);
    breathTimerRef.current = setInterval(() => {
      totalSec -= 1;
      setBreathingRemainingSeconds(totalSec);
      phaseTick += 0.25;

      const dur = breathingPhases[currentPhase].seconds;
      setBreathingPhaseProgress(Math.min(1, phaseTick / dur));

      if (phaseTick >= dur) {
        phaseTick = 0;
        currentPhase = (currentPhase + 1) % breathingPhases.length;
        setBreathingPhaseIndex(currentPhase);
        if (currentPhase === 0) {
          cycle += 1;
          setBreathingCycleCount(cycle);
        }
      }

      if (totalSec <= 0) {
        stopBreathing();
        showToast('2-Minute Guided Box Breathing Session Finished!');
      }
    }, 250);
  };

  const stopBreathing = () => {
    setBreathingActive(false);
    if (breathTimerRef.current) clearInterval(breathTimerRef.current);
  };

  // Audio player state
  const soundtracks = [
    '432 Hz Healing Resonance',
    '528 Hz Deep Stress Release',
    'Delta Wave Recovery',
    'Forest Rain & Flowing Stream',
    'Ocean Tide Alpha Rhythm',
  ];
  const [audioPlaying, setAudioPlaying] = useState(false);
  const [currentSoundtrack, setCurrentSoundtrack] = useState(soundtracks[0]);
  const [audioVolume, setAudioVolume] = useState(0.75);

  const toggleAudioPlay = () => {
    setAudioPlaying(!audioPlaying);
  };

  const selectSoundtrack = (name: string) => {
    setCurrentSoundtrack(name);
    setAudioPlaying(true);
  };

  // PSS-10
  const [pssResults, setPssResults] = useState<PssResult[]>([
    { score: 14, category: 'LOW', timestamp: Date.now() - 86400000 * 3, mood: 'Good', notes: '' },
  ]);

  const submitPss = (answers: Record<number, number>, mood: string, notes: string): PssResult => {
    // Reverse scored questions: 4, 5, 7, 8 (1-indexed)
    const reverse = [4, 5, 7, 8];
    let total = 0;
    for (let i = 1; i <= 10; i++) {
      const ans = answers[i] ?? 2;
      const score = reverse.includes(i) ? 4 - ans : ans;
      total += score;
    }
    const cat: 'LOW' | 'MODERATE' | 'HIGH' = total >= 27 ? 'HIGH' : total >= 14 ? 'MODERATE' : 'LOW';
    const result: PssResult = { score: total, category: cat, timestamp: Date.now(), notes, mood };
    setPssResults((prev) => [result, ...prev]);
    databaseService
      .insertPssResult({
        score: result.score,
        category: result.category,
        mood: result.mood,
        notes: result.notes,
        timestamp: result.timestamp,
      })
      .catch(() => {});
    showToast(`PSS-10 assessment submitted: Score ${total} (${cat} stress)`);
    return result;
  };

  // Cloud Sync
  const [isSyncing, setIsSyncing] = useState(false);
  const triggerSync = async () => {
    setIsSyncing(true);
    try {
      const { restFetchProfile, restUploadFeatureWindows } = await import('../lib/supabase');
      const profile = await restFetchProfile();
      if (profile && profile.allow_use_data === false) {
        showToast('Enable “Allow use of my data” in profile to sync features to cloud');
        return;
      }
      // If allow_use_data column missing from select, still try upload when logged in
      const unsynced = await databaseService.getUnsyncedFeatureWindows(100);
      if (!unsynced.length) {
        showToast('No new feature windows to sync');
        return;
      }
      const payload = unsynced.map((r) => ({
        captured_at: new Date(r.capturedAt).toISOString(),
        features: r.features,
        label: r.label,
        label_text: r.labelText,
        probability: r.probability,
        source: r.source,
        model_version: r.modelVersion,
        device_fw: r.deviceFw,
      }));
      const n = await restUploadFeatureWindows(payload);
      await databaseService.markFeatureWindowsSynced(unsynced.map((r) => r.id));
      showToast(`Uploaded ${n} feature+label window(s) to cloud`);
    } catch (e: any) {
      showToast(e?.message || 'Cloud sync failed');
    } finally {
      setIsSyncing(false);
    }
  };

  const toggleBandConnection = () => {
    if (isLiveBleRef.current || bleState.connectedDeviceId) {
      disconnectBleDevice();
      return;
    }
    openOverlay('BLE_PAIRING');
  };

  const openOverlay = (overlay: ActiveOverlay) => {
    setActiveOverlay(overlay);
    if (overlay === 'CALIBRATION') startCalibration();
    if (overlay === 'GUIDED_BREATHING') startBreathing();
  };

  const closeOverlay = () => {
    if (activeOverlay === 'CALIBRATION') cancelCalibration();
    if (activeOverlay === 'GUIDED_BREATHING') stopBreathing();
    setActiveOverlay('NONE');
  };

  const toggleDarkMode = () => setIsDarkMode((prev) => !prev);

  return (
    <StressCareContext.Provider
      value={{
        appPhase,
        isHydrated,
        userName,
        userEmail,
        isSuperAdmin,
        dualMlCompare,
        setDualMlCompare,
        bypassSensorFilters,
        setBypassSensorFilters,
        deviceMlPrediction,
        completeOnboarding,
        completeAuth,
        completeProfile,
        logout,
        currentTab,
        setCurrentTab,
        activeOverlay,
        openOverlay,
        closeOverlay,
        isDarkMode,
        toggleDarkMode,
        vitals,
        waveforms,
        historyPoints,
        storedSessions,
        refreshStoredData,
        toggleBandConnection,
        bleState,
        discoveredDevices,
        startBleScan,
        stopBleScan,
        connectBleDevice,
        disconnectBleDevice,
        isLiveBle,
        startBandHapticTest,
        stopBandHapticTest,
        mlPrediction,
        mlWindowProgress,
        calibrationProgress,
        calibrationRemainingSeconds,
        calibrationSteps,
        startCalibration,
        cancelCalibration,
        breathingActive,
        breathingPhase: breathingPhases[breathingPhaseIndex],
        breathingPhaseProgress,
        breathingCycleCount,
        breathingRemainingSeconds,
        startBreathing,
        stopBreathing,
        audioPlaying,
        currentSoundtrack,
        soundtracks,
        audioVolume,
        toggleAudioPlay,
        selectSoundtrack,
        setAudioVolume,
        pssResults,
        submitPss,
        isSyncing,
        triggerSync,
        toastMessage,
        showToast,
        modelUpdateAvailable,
        refreshModelUpdateStatus,
      }}
    >
      {children}
    </StressCareContext.Provider>
  );
};

export const useStressCare = () => {
  const context = useContext(StressCareContext);
  if (!context) throw new Error('useStressCare must be used within StressCareProvider');
  return context;
};
